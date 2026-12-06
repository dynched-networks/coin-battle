/**
 * Clanker Coin server.
 *
 * - Serves the static browser build from ./public and ./shared
 * - Hosts two-player rooms over WebSocket
 *
 * Design: movement runs on each client (so input feels instant), while the
 * server owns everything that can be scored: coins, coin blocks, scores and the
 * match clock. That keeps the two screens in sync and makes casual cheating
 * pointless without needing server-side physics.
 */

import http from 'node:http';
import path from 'node:path';
import { readFile, stat } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { randomBytes } from 'node:crypto';
import { WebSocketServer } from 'ws';
import { APP_VERSION } from './shared/version.js';
import {
  BLOCK_COOLDOWN_MS,
  BLOCK_REWARD,
  CLAIM_RADIUS,
  COIN_RESPAWN_MS,
  COUNTDOWN_MS,
  GRAB_RADIUS,
  MAX_PLAYERS,
  PLAYER,
  POWER_RESPAWN_MS,
  POWER_TYPES,
  RESPAWN_DELAY_MS,
  WIDTH,
  HEIGHT,
  buildLevel,
  normalizeLevelId,
  normalizeMatchSettings,
} from './shared/level.js';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '0.0.0.0';
const PUBLIC_DIR = path.join(ROOT, 'public');
const SHARED_DIR = path.join(ROOT, 'shared');

const rooms = new Map();

// ---------------------------------------------------------------------------
// Static files
// ---------------------------------------------------------------------------

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

/** Only these paths are reachable over HTTP. */
function resolveFile(pathname) {
  if (pathname === '/' || pathname === '/index.html') {
    return path.join(PUBLIC_DIR, 'index.html');
  }
  if (pathname === '/style.css') return path.join(PUBLIC_DIR, 'style.css');
  if (pathname === '/favicon.svg') return path.join(PUBLIC_DIR, 'favicon.svg');
  if (pathname.startsWith('/js/')) {
    const rel = pathname.slice('/js/'.length);
    if (!/^[a-z0-9._-]+$/i.test(rel) || rel.includes('..')) return null;
    return path.join(PUBLIC_DIR, 'js', rel);
  }
  if (pathname.startsWith('/shared/')) {
    const rel = pathname.slice('/shared/'.length);
    if (!/^[a-z0-9._-]+$/i.test(rel) || rel.includes('..')) return null;
    return path.join(SHARED_DIR, rel);
  }
  return null;
}

const server = http.createServer(async (req, res) => {
  let pathname;
  try {
    pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
  } catch {
    res.writeHead(400).end('Bad request');
    return;
  }

  if (pathname === '/healthz') {
    res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    res.end(
      JSON.stringify({ ok: true, version: APP_VERSION, rooms: rooms.size, players: playerCount() })
    );
    return;
  }

  if (pathname === '/api/rooms') {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { allow: 'GET, HEAD' }).end('Method not allowed');
      return;
    }
    const open = [...rooms.values()]
      .filter((room) => room.phase === 'lobby' && room.players.size < MAX_PLAYERS)
      .map((room) => {
        const host = room.players.get(room.hostId);
        return {
          code: room.code,
          hostName: host?.name || 'Host',
          levelId: room.levelId,
          levelName: room.level.name,
          goalScore: room.goalScore,
          matchSeconds: room.matchSeconds,
          flyers: room.flyers,
          mines: room.mines,
          players: room.players.size,
          maxPlayers: MAX_PLAYERS,
        };
      });
    res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    res.end(JSON.stringify({ rooms: open }));
    return;
  }

  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { allow: 'GET, HEAD' }).end('Method not allowed');
    return;
  }

  const file = resolveFile(pathname);
  if (!file) {
    res.writeHead(404, { 'content-type': 'text/plain' }).end('Not found');
    return;
  }

  try {
    const info = await stat(file);
    if (!info.isFile()) throw new Error('not a file');
    const body = await readFile(file);
    const ext = path.extname(file).toLowerCase();
    res.writeHead(200, {
      'content-type': MIME[ext] || 'application/octet-stream',
      'content-length': body.length,
      // Always fresh: this is a playtest build with no asset hashing.
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
    });
    res.end(req.method === 'HEAD' ? undefined : body);
  } catch {
    res.writeHead(404, { 'content-type': 'text/plain' }).end('Not found');
  }
});

// ---------------------------------------------------------------------------
// Rooms
// ---------------------------------------------------------------------------

const COLORS = ['#2ec4b6', '#ff6b6b'];
const WS_OPEN = 1;
const CARRY_MS = 5000;
const THROW_VX = 560;
const THROW_VY = -430;

function makeCode() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  do {
    code = '';
    for (let i = 0; i < 4; i++) {
      code += alphabet[Math.floor(Math.random() * alphabet.length)];
    }
  } while (rooms.has(code));
  return code;
}

function playerCount() {
  let total = 0;
  for (const room of rooms.values()) total += room.players.size;
  return total;
}

function cleanName(raw) {
  const name = String(raw ?? '')
    .replace(/[\u0000-\u001f\u007f<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 14);
  return name || 'Player';
}

function send(ws, message) {
  if (ws.readyState === WS_OPEN) {
    ws.send(JSON.stringify(message));
  }
}

function broadcast(room, message) {
  const text = JSON.stringify(message);
  for (const player of room.players.values()) {
    if (player.ws.readyState === WS_OPEN) player.ws.send(text);
  }
}

function relayToOthers(room, exceptId, message) {
  for (const player of room.players.values()) {
    if (player.id !== exceptId) send(player.ws, message);
  }
}

function scoresOf(room) {
  const scores = {};
  for (const player of room.players.values()) scores[player.id] = player.score;
  return scores;
}

function playerList(room) {
  return [...room.players.values()]
    .sort((a, b) => a.slot - b.slot)
    .map((p) => ({
      id: p.id,
      name: p.name,
      slot: p.slot,
      color: COLORS[p.slot] || COLORS[0],
      ready: p.ready,
      score: p.score,
      dead: p.dead,
    }));
}

function roomMessage(room) {
  return {
    t: 'room',
    code: room.code,
    hostId: room.hostId,
    phase: room.phase,
    levelId: room.levelId,
    goalScore: room.goalScore,
    matchSeconds: room.matchSeconds,
    flyers: room.flyers,
    mines: room.mines,
    players: playerList(room),
  };
}

function resetWorld(room) {
  for (const coin of room.level.coins) room.coinState.set(coin.id, null);
  for (const power of room.level.powerups) {
    room.powerState.set(power.id, power.floating ? 'available' : 'hidden');
  }
  room.blockUse.clear();
  room.carryUntil = 0;
}

function startMatch(room) {
  const now = Date.now();
  resetWorld(room);
  room.phase = 'countdown';
  room.startAt = now + COUNTDOWN_MS;
  room.endsAt = room.startAt + room.matchSeconds * 1000;
  room.lastTick = 0;
  for (const player of room.players.values()) {
    player.score = 0;
    player.ready = false;
    player.pos = null;
    player.face = 1;
    player.carrying = null;
    player.carriedBy = null;
    player.grab = false;
    player.dead = false;
    player.deadUntil = 0;
  }
  broadcast(room, {
    t: 'begin',
    startAt: room.startAt,
    endsAt: room.endsAt,
    serverNow: now,
    players: playerList(room),
    levelId: room.levelId,
    goalScore: room.goalScore,
    matchSeconds: room.matchSeconds,
    flyers: room.flyers,
    mines: room.mines,
    coins: room.level.coins.map((c) => c.id),
  });
}

function endMatch(room, reason) {
  if (room.phase === 'over') return;
  room.phase = 'over';
  room.carryUntil = 0;
  for (const player of room.players.values()) {
    player.ready = false;
    player.carrying = null;
    player.carriedBy = null;
  }
  const results = playerList(room)
    .map(({ id, name, slot, score, color }) => ({ id, name, slot, score, color }))
    .sort((a, b) => b.score - a.score);
  const best = results.length ? results[0].score : 0;
  const winnerIds = results.filter((r) => r.score === best).map((r) => r.id);
  broadcast(room, {
    t: 'over',
    reason,
    results,
    winnerIds,
    scores: scoresOf(room),
    serverNow: Date.now(),
  });
}

function err(ws, code, message) {
  send(ws, { t: 'error', code, message });
}

function findFreeSlot(room) {
  const used = new Set([...room.players.values()].map((p) => p.slot));
  for (let slot = 0; slot < MAX_PLAYERS; slot++) if (!used.has(slot)) return slot;
  return -1;
}

function handleJoin(ws, msg) {
  if (ws.roomCode) {
    err(ws, 'ALREADY_JOINED', 'You are already in a battle.');
    return;
  }

  let room;
  if (msg.mode === 'create') {
    const levelId = normalizeLevelId(msg.level);
    const rules = normalizeMatchSettings(msg, levelId);
    room = {
      code: makeCode(),
      players: new Map(),
      hostId: null,
      phase: 'lobby',
      startAt: 0,
      endsAt: 0,
      lastTick: 0,
      levelId,
      goalScore: rules.goalScore,
      matchSeconds: rules.matchSeconds,
      flyers: rules.flyers,
      mines: rules.mines,
      level: buildLevel(levelId, rules),
      coinState: new Map(),
      powerState: new Map(),
      blockUse: new Map(),
      carryUntil: 0,
    };
    rooms.set(room.code, room);
  } else {
    const code = String(msg.code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
    room = rooms.get(code);
    if (!room) {
      err(ws, 'NO_ROOM', 'No battle found with that code.');
      return;
    }
    if (room.phase === 'countdown' || room.phase === 'playing') {
      err(ws, 'IN_PROGRESS', 'That battle already started. Wait for it to finish or host a new one.');
      return;
    }
  }

  if (room.players.size >= MAX_PLAYERS) {
    err(ws, 'FULL', 'That battle is full.');
    return;
  }

  // A finished room accepts newcomers again as a fresh lobby.
  if (room.phase === 'over') {
    room.phase = 'lobby';
    for (const player of room.players.values()) {
      player.score = 0;
      player.ready = false;
    }
  }

  const slot = findFreeSlot(room);
  const id = `p${randomBytes(4).toString('hex')}`;
  const player = {
    id,
    name: cleanName(msg.name),
    slot,
    color: COLORS[slot],
    ready: false,
    score: 0,
    pos: null,
    face: 1,
    carrying: null,
    carriedBy: null,
    grab: false,
    dead: false,
    deadUntil: 0,
    lastRelayAt: 0,
    ws,
  };
  room.players.set(id, player);
  if (!room.hostId) room.hostId = id;

  ws.playerId = id;
  ws.roomCode = room.code;

  send(ws, {
    t: 'joined',
    code: room.code,
    youId: id,
    hostId: room.hostId,
    phase: room.phase,
    levelId: room.levelId,
    goalScore: room.goalScore,
    matchSeconds: room.matchSeconds,
    flyers: room.flyers,
    mines: room.mines,
    players: playerList(room),
    serverNow: Date.now(),
  });
  broadcast(room, roomMessage(room));
}

function handleReady(room, player, msg) {
  player.ready = Boolean(msg.ready);
  broadcast(room, roomMessage(room));
  if (room.phase === 'over') {
    const players = [...room.players.values()];
    if (players.length === MAX_PLAYERS && players.every((p) => p.ready)) {
      startMatch(room);
    }
  }
}

function handleStart(room, player) {
  if (player.id !== room.hostId) {
    err(player.ws, 'HOST_ONLY', 'Only the host can start the battle.');
    return;
  }
  if (room.phase !== 'lobby') return;
  const players = [...room.players.values()];
  if (players.length === 0) return;
  if (!players.every((p) => p.ready)) {
    err(player.ws, 'NOT_READY', 'Everyone needs to be ready first.');
    return;
  }
  startMatch(room);
}

function handlePosition(room, player, msg) {
  if (room.phase !== 'playing' && room.phase !== 'countdown') return;
  const x = Number(msg.x);
  const y = Number(msg.y);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return;
  const width = room.level.width ?? WIDTH;
  const pos = {
    x: Math.max(-40, Math.min(width + 40, x)),
    y: Math.max(-80, Math.min(HEIGHT + 80, y)),
  };
  player.pos = pos;
  player.face = msg.face === -1 ? -1 : 1;
  const now = Date.now();
  const dead = Boolean(msg.dead);
  if (dead && !player.dead) {
    player.dead = true;
    player.deadUntil = now + RESPAWN_DELAY_MS;
    if (player.carrying) releaseCarried(room, player, 'timeout');
    if (player.carriedBy) {
      const carrier = room.players.get(player.carriedBy);
      if (carrier) releaseCarried(room, carrier, 'timeout');
    }
    if (player.grab) {
      player.grab = false;
      broadcast(room, { t: 'grabLost', id: player.id, serverNow: now });
    }
  } else if (!dead && now >= player.deadUntil) {
    player.dead = false;
  }
  if (now - player.lastRelayAt < 30) return;
  player.lastRelayAt = now;
  relayToOthers(room, player.id, {
    t: 'peer',
    id: player.id,
    x: pos.x,
    y: pos.y,
    vx: clampNumber(msg.vx, -2000, 2000, 0),
    vy: clampNumber(msg.vy, -2000, 2000, 0),
    face: msg.face === -1 ? -1 : 1,
    anim: ['idle', 'run', 'jump', 'stun'].includes(msg.anim) ? msg.anim : 'idle',
    stun: clampNumber(msg.stun, 0, 2000, 0),
    dead: player.dead,
    serverNow: now,
  });
}

function clampNumber(value, min, max, fallback) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function goalReached(room) {
  const goal = room.goalScore || 0;
  return goal > 0 && [...room.players.values()].some((player) => player.score >= goal);
}

function distanceToPlayer(player, entity) {
  // Clients report their position from the countdown onward. A claim without a
  // known position is refused rather than trusted.
  if (!player.pos) return Infinity;
  const px = player.pos.x + PLAYER.w / 2;
  const py = player.pos.y + PLAYER.h / 2;
  return Math.hypot(px - entity.x, py - entity.y);
}

function handlePick(room, player, msg) {
  if (room.phase !== 'playing') return;
  const now = Date.now();
  if (player.dead || now < player.deadUntil) return;
  const kind = ['block', 'coin', 'power'].includes(msg.kind) ? msg.kind : null;
  const id = String(msg.id || '');
  if (!kind) return;

  if (kind === 'power') {
    const power = room.level.powerupById.get(id);
    if (!power) return;
    if (room.powerState.get(id) !== 'available') {
      send(player.ws, { t: 'deny', kind, id });
      return;
    }
    if (distanceToPlayer(player, power) > CLAIM_RADIUS) {
      send(player.ws, { t: 'deny', kind, id });
      return;
    }
    if (power.type === 'grab') {
      // A rider who already has a glove leaves this pickup for their rival.
      if (player.grab) {
        send(player.ws, { t: 'deny', kind, id });
        return;
      }
      room.powerState.set(id, now);
      player.grab = true;
      broadcast(room, {
        t: 'take',
        kind,
        id,
        by: player.id,
        type: 'grab',
        held: true,
        serverNow: now,
      });
      return;
    }
    room.powerState.set(id, now);
    broadcast(room, {
      t: 'take',
      kind,
      id,
      by: player.id,
      type: power.type,
      durationMs: POWER_TYPES[power.type].durationMs,
      serverNow: now,
    });
    return;
  }

  if (kind === 'coin') {
    const coin = room.level.coinById.get(id);
    if (!coin) return;
    if (room.coinState.get(id) !== null) {
      send(player.ws, { t: 'deny', kind, id });
      return;
    }
    if (distanceToPlayer(player, coin) > CLAIM_RADIUS) {
      send(player.ws, { t: 'deny', kind, id });
      return;
    }
    room.coinState.set(id, now);
    player.score += 1;
    broadcast(room, {
      t: 'take',
      kind,
      id,
      by: player.id,
      reward: 1,
      scores: scoresOf(room),
      respawnAt: now + COIN_RESPAWN_MS,
      serverNow: now,
    });
    if (goalReached(room)) endMatch(room, 'goal');
    return;
  }

  const block = room.level.blockById.get(id);
  if (!block) return;
  const key = `${player.id}:${id}`;
  if (now - (room.blockUse.get(key) || 0) < BLOCK_COOLDOWN_MS) {
    send(player.ws, { t: 'deny', kind, id });
    return;
  }
  if (distanceToPlayer(player, block) > CLAIM_RADIUS) {
    send(player.ws, { t: 'deny', kind, id });
    return;
  }
  room.blockUse.set(key, now);
  player.score += BLOCK_REWARD;

  const power = room.level.powerupByBlockId.get(block.id);
  let released = null;
  if (power && room.powerState.get(power.id) === 'hidden') {
    room.powerState.set(power.id, 'available');
    released = {
      id: power.id,
      blockId: power.blockId,
      type: power.type,
      durationMs: power.durationMs,
    };
  }

  broadcast(room, {
    t: 'take',
    kind,
    id,
    by: player.id,
    reward: BLOCK_REWARD,
    scores: scoresOf(room),
    ...(released ? { power: released } : {}),
    serverNow: now,
  });
  if (goalReached(room)) endMatch(room, 'goal');
}

function releaseCarried(room, carrier, reason) {
  const target = carrier.carrying ? room.players.get(carrier.carrying) : null;
  carrier.carrying = null;
  room.carryUntil = 0;
  if (!target) return;
  target.carriedBy = null;
  const face = carrier.face === -1 ? -1 : 1;
  const timeout = reason === 'timeout';
  broadcast(room, {
    t: 'thrown',
    by: carrier.id,
    target: target.id,
    vx: timeout ? 0 : face * THROW_VX,
    vy: timeout ? -150 : THROW_VY,
    reason,
    serverNow: Date.now(),
  });
}

function handleGrab(room, player) {
  if (room.phase !== 'playing' || player.carriedBy || player.dead) return;
  if (player.deadUntil && Date.now() < player.deadUntil) return;
  // Thrilling Spine grab/throw is a power-up: no glove, no grab.
  if (room.level.grabPower && !player.grab) return;
  if (player.carrying) {
    releaseCarried(room, player, 'throw');
    return;
  }

  const target = [...room.players.values()].find((p) => p.id !== player.id);
  if (!target || target.carrying || target.carriedBy || target.dead) return;
  if (!player.pos || !target.pos) return;

  const targetCenter = {
    x: target.pos.x + PLAYER.w / 2,
    y: target.pos.y + PLAYER.h / 2,
  };
  if (distanceToPlayer(player, targetCenter) > GRAB_RADIUS) {
    err(player.ws, 'TOO_FAR', 'Move closer to grab your rival.');
    return;
  }

  player.carrying = target.id;
  target.carriedBy = player.id;
  room.carryUntil = Date.now() + CARRY_MS;
  broadcast(room, {
    t: 'grab',
    by: player.id,
    target: target.id,
    serverNow: Date.now(),
  });
}

/** Called when a socket leaves a room, for any reason. */
function handleDetach(ws) {
  const room = rooms.get(ws.roomCode);
  if (!room) return;
  const player = room.players.get(ws.playerId);
  if (!player) return;

  if (player.carrying) {
    const held = room.players.get(player.carrying);
    if (held) held.carriedBy = null;
    room.carryUntil = 0;
  }
  if (player.carriedBy) {
    const carrier = room.players.get(player.carriedBy);
    if (carrier) carrier.carrying = null;
    room.carryUntil = 0;
  }

  room.players.delete(player.id);
  ws.roomCode = undefined;
  ws.playerId = undefined;

  if (room.players.size === 0) {
    rooms.delete(room.code);
    return;
  }

  if (room.hostId === player.id) {
    room.hostId = room.players.values().next().value.id;
  }

  if (room.phase === 'countdown' || room.phase === 'playing') {
    // Someone bailed mid-battle: hand the remaining player the result screen.
    endMatch(room, 'left');
  } else {
    broadcast(room, roomMessage(room));
  }
}

// ---------------------------------------------------------------------------
// WebSocket wiring
// ---------------------------------------------------------------------------

const wss = new WebSocketServer({ noServer: true });

server.on('upgrade', (req, socket, head) => {
  let pathname = '';
  try {
    pathname = new URL(req.url, 'http://localhost').pathname;
  } catch {
    socket.destroy();
    return;
  }
  if (pathname !== '/ws') {
    socket.write('HTTP/1.1 404 Not Found\r\n\r\n');
    socket.destroy();
    return;
  }
  wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
});

wss.on('connection', (ws) => {
  ws.isAlive = true;
  ws.roomCode = undefined;
  ws.playerId = undefined;
  ws.windowStarted = Date.now();
  ws.windowCount = 0;

  ws.on('pong', () => {
    ws.isAlive = true;
  });

  ws.on('message', (raw) => {
    if (raw.length > 4096) return;

    // Coarse flood guard: normal play stays far below this.
    const now = Date.now();
    if (now - ws.windowStarted > 1000) {
      ws.windowStarted = now;
      ws.windowCount = 0;
    }
    if (++ws.windowCount > 240) return;

    let msg;
    try {
      msg = JSON.parse(raw.toString());
    } catch {
      return;
    }
    if (!msg || typeof msg !== 'object') return;

    const room = rooms.get(ws.roomCode);
    const player = room?.players.get(ws.playerId);

    switch (msg.t) {
      case 'join':
        handleJoin(ws, msg);
        break;
      case 'ready':
        if (room && player) handleReady(room, player, msg);
        break;
      case 'start':
        if (room && player) handleStart(room, player);
        break;
      case 'pos':
        if (room && player) handlePosition(room, player, msg);
        break;
      case 'pick':
        if (room && player) handlePick(room, player, msg);
        break;
      case 'grab':
        if (room && player) handleGrab(room, player);
        break;
      case 'leave':
        handleDetach(ws);
        ws.close();
        break;
      default:
        break;
    }
  });

  ws.on('close', () => handleDetach(ws));
  ws.on('error', () => handleDetach(ws));
});

const heartbeat = setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.isAlive) {
      ws.terminate();
      continue;
    }
    ws.isAlive = false;
    ws.ping();
  }
}, 25_000);

const ticker = setInterval(() => {
  const now = Date.now();
  for (const room of rooms.values()) {
    if (room.phase === 'countdown' && now >= room.startAt) {
      room.phase = 'playing';
      broadcast(room, {
        t: 'phase',
        phase: 'playing',
        endsAt: room.endsAt,
        serverNow: now,
      });
      continue;
    }

    if (room.phase !== 'playing') continue;

    if (room.carryUntil && now >= room.carryUntil) {
      const carrier = [...room.players.values()].find((player) => player.carrying);
      if (carrier) releaseCarried(room, carrier, 'timeout');
      else room.carryUntil = 0;
    }

    const respawned = [];
    for (const [id, takenAt] of room.coinState) {
      if (takenAt !== null && now - takenAt >= COIN_RESPAWN_MS) {
        room.coinState.set(id, null);
        respawned.push(id);
      }
    }
    if (respawned.length) {
      broadcast(room, { t: 'respawn', kind: 'coin', ids: respawned, serverNow: now });
    }

    const respawnedPowers = [];
    for (const [id, takenAt] of room.powerState) {
      const power = room.level.powerupById.get(id);
      if (typeof takenAt === 'number' && now - takenAt >= POWER_RESPAWN_MS) {
        // Floating gloves come back on the rail; block powers hide in their block.
        room.powerState.set(id, power?.floating ? 'available' : 'hidden');
        respawnedPowers.push(id);
      }
    }
    if (respawnedPowers.length) {
      broadcast(room, { t: 'respawn', kind: 'power', ids: respawnedPowers, serverNow: now });
    }

    if (now >= room.endsAt) {
      endMatch(room, 'time');
      continue;
    }

    if (now - room.lastTick >= 500) {
      room.lastTick = now;
      broadcast(room, {
        t: 'tick',
        timeLeft: Math.max(0, room.endsAt - now),
        scores: scoresOf(room),
        serverNow: now,
      });
    }
  }
}, 100);

server.listen(PORT, HOST, () => {
  const address = server.address();
  const boundPort = address && typeof address === 'object' ? address.port : PORT;
  console.log(`Clanker Coin v${APP_VERSION} listening on http://${HOST}:${boundPort}`);
});

function shutdown() {
  clearInterval(heartbeat);
  clearInterval(ticker);
  for (const ws of wss.clients) ws.close();
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 3000).unref();
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

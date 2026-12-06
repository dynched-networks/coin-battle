/**
 * Match simulation.
 *
 * The local runner is simulated at a fixed 60 Hz with client-side movement so
 * controls feel immediate. The opponent is interpolated from 25 Hz snapshots.
 * Coins, coin blocks, scores and the clock live on the server; this module only
 * requests a pickup and applies the server's answer.
 */

import {
  ENEMY_H,
  ENEMY_W,
  HEIGHT,
  MATCH_SECONDS,
  PLAYER,
  POWER_TYPES,
  RESPAWN_DELAY_MS,
  SPAWNS,
  TILE,
  VIEW_WIDTH,
  WIDTH,
  coasterDeckY,
  coasterSurfaceY,
  isSolidAt,
} from '../shared/level.js';
import { Renderer } from './render.js';

const FIXED_STEP = 1 / 60;
const GRAVITY = 2300;
const MAX_FALL = 980;
const RUN_ACCEL = 2100;
const AIR_ACCEL = 1500;
const RUN_MAX = 265;
const AIR_MAX = 250;
const FRICTION = 2400;
const AIR_FRICTION = 420;
const JUMP_V = -715;
const JUMP_CUT = -250;
const COYOTE_TIME = 0.09;
const JUMP_BUFFER = 0.13;
const STUN_MS = 900;
const STUN_INVULN_MS = 1500;
const SPRING_V = -980;
const SPRINT_MULT = 1.35;
const MAX_PARTICLES = 260;
const TAU = Math.PI * 2;

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function approach(value, target, delta) {
  if (value < target) return Math.min(target, value + delta);
  if (value > target) return Math.max(target, value - delta);
  return value;
}

export class Game {
  constructor(canvas, level, callbacks = {}, input) {
    this.level = level;
    this.callbacks = callbacks;
    this.renderer = new Renderer(canvas, level);
    this.input = input;
    this.input.enabled = false;
    this.alive = true;
    this.raf = 0;
    this.coaster = null;
    this.width = level.width ?? WIDTH;
    this.goalScore = level.goalScore || 0;
    this.hazards = [];

    this.players = new Map();
    this.youId = null;
    this.mode = 'lobby';
    this.time = 0;
    this.acc = 0;
    this.lastFrame = performance.now();
    this.lastSend = 0;
    this.awake = false;
    this.shake = 0;
    this.cameraX = 0;
    this.cameraSet = false;
    this.scores = {};
    this.timeLeft = MATCH_SECONDS;
    this.startLocal = 0;
    this.endLocal = 0;
    this.goUntil = 0;

    this.coinsArr = [];
    this.coins = new Map();
    this.blocks = new Map();
    this.powerupsArr = [];
    this.powerups = new Map();
    this.springs = new Map();
    this.enemies = [];
    this.particles = [];
    this.popups = [];

    this.buildEntities();
    this.frame = this.frame.bind(this);
    this.raf = requestAnimationFrame(this.frame);
  }

  destroy() {
    this.alive = false;
    cancelAnimationFrame(this.raf);
    this.input.enabled = false;
    this.renderer.destroy?.();
  }

  buildEntities() {
    this.coinsArr = this.level.coins.map((coin, index) => ({
      ...coin,
      phase: index * 2.399,
      taken: false,
      hidden: false,
    }));
    this.coins = new Map(this.coinsArr.map((coin) => [coin.id, coin]));
    this.blocks = new Map(
      this.level.blocks.map((block) => [block.id, { ...block, bumpAt: 0 }])
    );
    this.powerupsArr = this.level.powerups.map((power, index) => ({
      ...power,
      phase: index * 1.7,
      // Floating gloves are already on the rail; block powers wait hidden.
      taken: !power.floating,
      revealAt: 0,
    }));
    this.powerups = new Map(this.powerupsArr.map((power) => [power.id, power]));
    this.springs = new Map(
      this.level.springs.map((spring) => [spring.id, { ...spring, pressedAt: 0 }])
    );
    this.resetEnemies();
    this.resetHazards();
    this.resetCoaster();
  }

  resetHazards() {
    this.hazards = (this.level.hazards || []).map((hazard, index) => ({
      ...hazard,
      x: hazard.baseX,
      y: hazard.baseY,
      phase: hazard.phase ?? index * 1.73,
    }));
  }

  spawnPoint(slot) {
    const spawns = this.level.spawns || SPAWNS;
    return spawns[slot] || spawns[0];
  }

  resetCoaster() {
    if (!this.level.coaster) {
      this.coaster = null;
      return;
    }
    const x = this.level.coaster.x ?? this.level.coaster.minX;
    this.coaster = {
      ...this.level.coaster,
      x,
      y: coasterDeckY(this.level.coaster, x + this.level.coaster.w / 2),
      dir: 1,
    };
  }

  updateCoaster() {
    if (!this.coaster || this.mode !== 'playing') return;
    const coaster = this.coaster;
    const span = coaster.maxX - coaster.minX;
    const oneWay = span / coaster.speed;
    const elapsed = Math.max(0, (performance.now() - this.startLocal) / 1000);
    const phase = elapsed % (oneWay * 2);
    const travel =
      phase <= oneWay
        ? phase * coaster.speed
        : span - (phase - oneWay) * coaster.speed;
    const nextX = coaster.minX + travel;
    const nextY = coasterDeckY(coaster, nextX + coaster.w / 2);
    const dx = nextX - coaster.x;
    const dy = nextY - coaster.y;
    coaster.x = nextX;
    coaster.y = nextY;
    coaster.dir = phase <= oneWay ? 1 : -1;

    const local = this.localPlayer();
    if (local && !local.heldBy && local.dead) return;
    if (local && !local.heldBy && !local.grounded && local.coasterAir) {
      // A rider who jumped keeps the cart's motion until they land, otherwise
      // the fast cart slides out from under them.
      local.x += dx;
      local.y += dy;
      local.targetX = local.x;
      local.targetY = local.y;
    } else if (local?.onPlatform && local.grounded) {
      local.x += dx;
      local.y = coasterSurfaceY(coaster, local.x + local.w / 2) - local.h;
      local.targetX = local.x;
      local.targetY = local.y;
      if (!this.overlapsCoaster(local)) {
        local.grounded = false;
        local.onPlatform = false;
      }
    }
  }

  overlapsCoaster(player) {
    const coaster = this.coaster;
    if (!coaster) return false;
    const surface = coasterSurfaceY(coaster, player.x + player.w / 2);
    return (
      player.x + player.w > coaster.x + 2 &&
      player.x < coaster.x + coaster.w - 2 &&
      Math.abs(player.y + player.h - surface) <= 8
    );
  }

  resetEnemies() {
    this.enemies = this.level.enemies.map((enemy) => ({
      ...enemy,
      w: ENEMY_W,
      h: ENEMY_H,
      x: enemy.startX,
      y: enemy.top - ENEMY_H,
      dir: enemy.dir,
      squashUntil: 0,
    }));
  }

  setAwake(value) {
    this.awake = value;
    this.input.enabled = value;
    if (value) {
      this.lastFrame = performance.now();
      this.acc = 0;
    }
  }

  // -------------------------------------------------------------------------
  // Room state
  // -------------------------------------------------------------------------

  setPlayers(list, youId) {
    this.youId = youId;
    const seen = new Set();
    for (const info of list) {
      seen.add(info.id);
      let player = this.players.get(info.id);
      if (!player) {
        const spawn = this.spawnPoint(info.slot);
        player = {
          id: info.id,
          name: info.name,
          slot: info.slot,
          color: info.color,
          x: spawn.x,
          y: spawn.y,
          w: PLAYER.w,
          h: PLAYER.h,
          vx: 0,
          vy: 0,
          face: info.slot === 1 ? -1 : 1,
          grounded: false,
          runPhase: 0,
          stunUntil: 0,
          invulnUntil: 0,
          squash: 0,
          jumpBuffer: 0,
          coyote: 0,
          jumping: false,
          stunMs: 0,
          targetX: spawn.x,
          targetY: spawn.y,
          safeX: spawn.x,
          safeY: spawn.y,
          peerFx: 1,
          peerAnim: 'idle',
          blockCooldowns: new Map(),
          power: null,
          airJumps: 0,
          carryingId: null,
          heldBy: null,
          onPlatform: false,
          coasterAir: false,
          hasGrab: false,
          dead: false,
          respawnAt: 0,
          deathX: spawn.x,
          deathY: spawn.y,
          deathCause: '',
        };
        this.players.set(info.id, player);
      } else {
        player.name = info.name;
        player.slot = info.slot;
        player.color = info.color;
      }
    }
    for (const id of [...this.players.keys()]) {
      if (!seen.has(id)) this.players.delete(id);
    }
    if (!this.cameraSet && this.localPlayer()) this.snapCamera();
  }

  localPlayer() {
    return this.youId ? this.players.get(this.youId) : null;
  }

  cameraTarget() {
    const player = this.localPlayer();
    if (!player) return 0;
    if (player.dead && this.coaster) {
      return clamp(
        this.coaster.x + this.coaster.w / 2 - VIEW_WIDTH / 2,
        0,
        this.width - VIEW_WIDTH
      );
    }
    return clamp(player.x + player.w / 2 - VIEW_WIDTH / 2, 0, this.width - VIEW_WIDTH);
  }

  snapCamera() {
    this.cameraX = this.cameraTarget();
    this.cameraSet = true;
  }

  updateCamera(dt) {
    const target = this.cameraTarget();
    if (!this.cameraSet) {
      this.cameraX = target;
      this.cameraSet = true;
      return;
    }
    this.cameraX += (target - this.cameraX) * Math.min(1, dt * 9);
  }

  beginMatch(msg) {
    // Keep every local deadline on the performance.now() clock; server times are
    // converted to "milliseconds from now" so the two clocks never mix.
    const now = performance.now();
    this.startLocal = now + (msg.startAt - msg.serverNow);
    this.endLocal = now + (msg.endsAt - msg.serverNow);
    this.mode = 'countdown';
    this.goalScore = Number(msg.goalScore) || this.level.goalScore || 0;
    this.scores = Object.fromEntries((msg.players || []).map((p) => [p.id, 0]));
    this.setPlayers(msg.players || [], this.youId);
    this.timeLeft = Math.max(0, (this.endLocal - now) / 1000);
    this.goUntil = 0;
    this.acc = 0;

    for (const coin of this.coinsArr) {
      coin.taken = false;
      coin.hidden = false;
    }
    for (const block of this.blocks.values()) block.bumpAt = 0;
    for (const power of this.powerupsArr) {
      power.taken = !power.floating;
      power.revealAt = 0;
    }
    for (const spring of this.springs.values()) spring.pressedAt = 0;
    this.resetEnemies();
    this.resetHazards();
    this.resetCoaster();
    for (const player of this.players.values()) {
      this.resetPlayer(player);
    }
    this.particles.length = 0;
    this.popups.length = 0;
    this.input.clear();
  }

  resetPlayer(player) {
    const spawn = this.spawnPoint(player.slot);
    player.x = spawn.x;
    player.y = spawn.y;
    player.vx = 0;
    player.vy = 0;
    player.face = player.slot === 1 ? -1 : 1;
    player.grounded = false;
    player.stunUntil = 0;
    player.invulnUntil = 0;
    player.stunMs = 0;
    player.squash = 0;
    player.jumpBuffer = 0;
    player.coyote = 0;
    player.jumping = false;
    player.runPhase = 0;
    player.targetX = spawn.x;
    player.targetY = spawn.y;
    player.safeX = spawn.x;
    player.safeY = spawn.y;
    player.peerAnim = 'idle';
    player.blockCooldowns.clear();
    player.power = null;
    player.hasGrab = false;
    player.airJumps = 0;
    player.carryingId = null;
    player.heldBy = null;
    player.onPlatform = false;
    player.coasterAir = false;
    player.dead = false;
    player.respawnAt = 0;
    player.deathX = spawn.x;
    player.deathY = spawn.y;
    player.deathCause = '';
    if (player.id === this.youId) this.snapCamera();
  }

  killPlayer(player, cause = 'fall') {
    if (player.dead) return;
    const now = performance.now();
    if (cause === 'hazard' && now < player.invulnUntil) return;
    if (cause === 'hazard' && (player.heldBy || player.carryingId)) return;
    if (player.carryingId) {
      const held = this.players.get(player.carryingId);
      if (held) held.heldBy = null;
    }
    if (player.heldBy) {
      const carrier = this.players.get(player.heldBy);
      if (carrier) carrier.carryingId = null;
    }
    player.dead = true;
    player.respawnAt = now + RESPAWN_DELAY_MS;
    player.deathX = player.x + player.w / 2;
    player.deathY = Math.min(HEIGHT - 54, Math.max(24, player.y));
    player.deathCause = cause;
    player.vx = 0;
    player.vy = 0;
    player.grounded = false;
    player.onPlatform = false;
    player.coasterAir = false;
    player.jumping = false;
    player.stunUntil = 0;
    player.stunMs = 0;
    player.carryingId = null;
    player.heldBy = null;
    player.hasGrab = false;
    if (player.id === this.youId) this.input.clear();
    this.burst(player.deathX, player.deathY + 20, '#ff8b95', 16, 210);
    this.popup(player.deathX, player.deathY - 8, cause === 'hazard' ? 'hazard KO!' : 'down!', '#ff9d9d');
    this.shake = Math.max(this.shake, 6);
    this.callbacks.onSound?.('hurt');
  }

  finishRespawn(player) {
    const spawn = this.spawnPoint(player.slot);
    let x = Number.isFinite(player.safeX) ? player.safeX : spawn.x;
    let y = Number.isFinite(player.safeY) ? player.safeY : spawn.y;
    if (this.coaster) {
      const coaster = this.coaster;
      const offset = player.slot === 0 ? -54 : 54;
      x = clamp(
        coaster.x + coaster.w / 2 - player.w / 2 + offset,
        coaster.x + 8,
        coaster.x + coaster.w - player.w - 8
      );
      y = coasterSurfaceY(coaster, x + player.w / 2) - player.h - 6;
    }
    const now = performance.now();
    player.dead = false;
    player.respawnAt = 0;
    player.onPlatform = false;
    player.coasterAir = false;
    player.x = x;
    player.y = y;
    player.vx = 0;
    player.vy = 0;
    player.grounded = false;
    player.jumping = false;
    player.jumpBuffer = 0;
    player.coyote = 0;
    player.stunUntil = 0;
    player.stunMs = 0;
    player.invulnUntil = now + 1000;
    player.squash = 0;
    player.targetX = x;
    player.targetY = y;
    this.burst(x + player.w / 2, y + player.h / 2, '#a9e7ff', 12, 150);
    this.popup(x + player.w / 2, y - 10, 'back!', '#bfe9ff');
    this.shake = Math.max(this.shake, 5);
    if (player.id === this.youId) this.snapCamera();
  }

  resetToLobby() {
    this.mode = 'lobby';
    this.goalScore = this.level.goalScore || 0;
    this.scores = {};
    this.timeLeft = MATCH_SECONDS;
    this.startLocal = 0;
    this.endLocal = 0;
    this.acc = 0;
    for (const coin of this.coinsArr) {
      coin.taken = false;
      coin.hidden = false;
    }
    for (const block of this.blocks.values()) block.bumpAt = 0;
    for (const power of this.powerupsArr) {
      power.taken = !power.floating;
      power.revealAt = 0;
    }
    for (const spring of this.springs.values()) spring.pressedAt = 0;
    this.resetEnemies();
    this.resetHazards();
    this.resetCoaster();
    for (const player of this.players.values()) this.resetPlayer(player);
    this.particles.length = 0;
    this.popups.length = 0;
    this.shake = 0;
  }

  setRemoteState(msg) {
    if (msg.id === this.youId) return;
    const player = this.players.get(msg.id);
    if (!player) return;
    player.targetX = msg.x;
    player.targetY = msg.y;
    player.peerVx = msg.vx;
    player.peerFx = msg.face === -1 ? -1 : 1;
    player.peerAnim = ['idle', 'run', 'jump', 'stun'].includes(msg.anim) ? msg.anim : 'idle';
    player.stunMs = Math.max(0, Number(msg.stun) || 0);
    player.dead = Boolean(msg.dead);
    if (!player.dead) player.respawnAt = 0;
    if (Math.abs(player.targetX - player.x) > 240 || Math.abs(player.targetY - player.y) > 180) {
      player.x = player.targetX;
      player.y = player.targetY;
    }
  }

  applyScores(scores) {
    if (scores && typeof scores === 'object') this.scores = { ...scores };
  }

  applyTimeLeft(ms) {
    const left = Math.max(0, Number(ms) || 0) / 1000;
    const now = performance.now();
    const localLeft = Math.max(0, (this.endLocal - now) / 1000);
    if (Math.abs(localLeft - left) > 0.35) {
      this.endLocal = now + left * 1000;
    }
  }

  serverPlaying(msg) {
    if (msg.endsAt && msg.serverNow) {
      this.endLocal = performance.now() + (msg.endsAt - msg.serverNow);
    }
    if (this.mode === 'countdown') {
      this.startLocal = performance.now();
    }
  }

  applyTake(msg) {
    this.applyScores(msg.scores);
    if (msg.kind === 'coin') {
      const coin = this.coins.get(msg.id);
      if (coin) {
        coin.taken = true;
        coin.hidden = false;
      }
      const by = this.players.get(msg.by);
      if (coin && by) this.popup(coin.x, coin.y - 20, '+1', by.color);
      if (by?.id === this.youId) this.callbacks.onSound?.('coin');
    } else if (msg.kind === 'block') {
      const block = this.blocks.get(msg.id);
      if (block) {
        block.bumpAt = performance.now();
        this.burst(block.x, block.y - 6, '#ffd75e', 10, 170);
      }
      if (msg.power) {
        const power = this.powerups.get(msg.power.id);
        if (power) {
          power.taken = false;
          power.revealAt = performance.now();
          this.burst(power.x, power.y, power.color || '#ffd75e', 8, 130);
        }
      }
      const by = this.players.get(msg.by);
      if (block && by) this.popup(block.x, block.y - 28, `+${msg.reward ?? 3}`, by.color);
      if (by && by.id === this.youId) {
        by.blockCooldowns.set(msg.id, performance.now() + 8000);
        this.callbacks.onSound?.('block');
      }
    } else if (msg.kind === 'power') {
      const power = this.powerups.get(msg.id);
      if (power) power.taken = true;
      const by = this.players.get(msg.by);
      if (by) {
        if (msg.type === 'grab') {
          by.hasGrab = true;
          const meta = POWER_TYPES.grab;
          this.burst(by.x + by.w / 2, by.y - 6, meta.color, 10, 150);
          this.popup(by.x + by.w / 2, by.y - 18, 'grab glove!', meta.color);
        } else {
          this.grantPower(by, msg.type, msg.durationMs);
        }
        if (by.id === this.youId) this.callbacks.onSound?.('power');
      }
    }
  }

  applyDeny(kind, id) {
    if (kind === 'power') {
      const power = this.powerups.get(id);
      if (power && !power.taken) {
        this.burst(power.x, power.y, power.color || '#ffd75e', 4, 90);
      }
      return;
    }
    if (kind === 'coin') {
      const coin = this.coins.get(id);
      if (coin && !coin.taken) {
        coin.hidden = false;
        this.burst(coin.x, coin.y, '#ffd75e', 3, 70);
      }
      return;
    }
    const player = this.localPlayer();
    if (player) player.blockCooldowns.set(id, performance.now() + 1000);
    const block = this.blocks.get(id);
    if (block) this.popup(block.x, block.y - 18, 'not yet', '#b9c7dd');
  }

  applyRespawn(kind, ids) {
    if (kind === 'power') {
      for (const id of ids) {
        const power = this.powerups.get(id);
        if (!power) continue;
        power.taken = !power.floating;
        power.revealAt = 0;
        if (power.floating) this.burst(power.x, power.y, power.color || '#ffd75e', 8, 120);
      }
      return;
    }
    for (const id of ids) {
      const coin = this.coins.get(id);
      if (!coin) continue;
      coin.taken = false;
      coin.hidden = false;
      this.burst(coin.x, coin.y, '#ffe27a', 5, 90);
    }
  }

  applyGrabLost(id) {
    const player = this.players.get(id);
    if (player) player.hasGrab = false;
  }

  applyGrab(msg) {
    const carrier = this.players.get(msg.by);
    const target = this.players.get(msg.target);
    if (!carrier || !target || carrier.dead || target.dead) return;

    carrier.carryingId = target.id;
    target.heldBy = carrier.id;
    target.vx = 0;
    target.vy = 0;
    target.grounded = false;
    target.jumping = false;
    target.onPlatform = false;
    target.coasterAir = false;

    if (target.id === this.youId) this.input.clear();
    this.callbacks.onSound?.('grab');
    const cx = target.x + target.w / 2;
    if (carrier.id === this.youId) this.popup(cx, carrier.y - 10, 'gotcha!', '#ffd75e');
    else if (target.id === this.youId) this.popup(cx, target.y - 10, 'picked up!', '#ffd75e');
  }

  applyThrown(msg) {
    const carrier = this.players.get(msg.by);
    const target = this.players.get(msg.target);
    if (!carrier || !target || target.dead) return;

    carrier.carryingId = null;
    target.heldBy = null;
    target.vx = clamp(Number(msg.vx) || 0, -900, 900);
    target.vy = clamp(Number(msg.vy) || -300, -1100, 600);
    target.grounded = false;
    target.jumping = false;
    target.onPlatform = false;
    target.coasterAir = false;
    target.invulnUntil = performance.now() + 700;

    this.callbacks.onSound?.('throw');
    const cx = target.x + target.w / 2;
    if (target.id === this.youId) {
      this.input.clear();
      this.snapCamera();
      this.popup(cx, target.y - 10, 'thrown!', '#ffb86b');
    } else if (carrier.id === this.youId) {
      this.popup(cx, target.y - 10, 'away!', '#ffd75e');
    }
  }

  applyOver() {
    this.mode = 'over';
    this.input.clear();
    this.acc = 0;
  }

  activePower(player, now = performance.now()) {
    return player?.power && player.power.until > now ? player.power : null;
  }

  grantPower(player, type, durationMs) {
    const meta = POWER_TYPES[type];
    if (!meta) return;
    const now = performance.now();
    const duration = Math.max(1000, Number(durationMs) || meta.durationMs);
    player.power = { type, until: now + duration, durationMs: duration };
    player.airJumps = type === 'doubleJump' ? 1 : 0;
    player.squash = Math.max(player.squash, 0.22);
    const cx = player.x + player.w / 2;
    this.burst(cx, player.y + player.h / 2, meta.color, 16, 210);
    this.popup(cx, player.y - 10, meta.label.toUpperCase(), meta.color);
  }

  // -------------------------------------------------------------------------
  // Frame loop
  // -------------------------------------------------------------------------

  frame(timestamp) {
    if (!this.alive) return;
    this.raf = requestAnimationFrame(this.frame);
    const dt = Math.min(0.05, Math.max(0, (timestamp - this.lastFrame) / 1000));
    this.lastFrame = timestamp;
    if (!this.awake) return;

    this.time += dt;
    this.update(dt);
    this.renderer.draw(this);

    this.callbacks.onHud?.({
      mode: this.mode,
      timeLeft: this.timeLeft,
      goalScore: this.goalScore,
      respawnIn: (() => {
        const local = this.localPlayer();
        return local?.dead ? Math.max(0, local.respawnAt - performance.now()) : 0;
      })(),
      countdown:
        this.mode === 'countdown'
          ? clamp(Math.ceil((this.startLocal - performance.now()) / 1000), 1, 3)
          : 0,
      go: performance.now() < this.goUntil,
      players: [...this.players.values()]
        .sort((a, b) => a.slot - b.slot)
        .map((p) => ({
          id: p.id,
          name: p.name,
          slot: p.slot,
          color: p.color,
          score: this.scores[p.id] || 0,
        })),
      powers: (() => {
        if (this.mode !== 'playing' && this.mode !== 'countdown') return [];
        const local = this.localPlayer();
        if (!local) return [];
        const list = [];
        const active = this.activePower(local);
        if (active) {
          const meta = POWER_TYPES[active.type];
          list.push({
            type: active.type,
            label: meta?.label || 'Power',
            color: meta?.color || '#ffd75e',
            remaining: Math.max(0, active.until - performance.now()),
            duration: active.durationMs || meta?.durationMs || 0,
          });
        }
        if (local.hasGrab) {
          const meta = POWER_TYPES.grab;
          list.push({
            type: 'grab',
            label: meta.label,
            color: meta.color,
            remaining: 0,
            duration: 0,
          });
        }
        return list;
      })(),
    });
  }

  update(dt) {
    const now = performance.now();

    if (this.mode === 'countdown' && now >= this.startLocal) {
      this.mode = 'playing';
      this.goUntil = now + 700;
      this.input.takeJump();
      this.callbacks.onSound?.('go');
    }

    if (this.mode === 'playing' || this.mode === 'countdown') {
      this.timeLeft = Math.max(0, (this.endLocal - now) / 1000);
      if (this.mode === 'playing' && this.timeLeft <= 0) {
        this.timeLeft = 0;
        this.mode = 'over';
        this.input.clear();
      }
    }

    for (const player of this.players.values()) {
      if (player.id === this.youId && player.dead && player.respawnAt && now >= player.respawnAt) {
        this.finishRespawn(player);
      }
      if (player.dead) continue;
      if (player.id === this.youId) {
        player.stunMs = Math.max(0, player.stunUntil - now);
      } else {
        player.stunMs = Math.max(0, player.stunMs - dt * 1000);
      }
      player.squash = Math.max(0, player.squash - dt * 3.2);
      if (player.power && now >= player.power.until) {
        player.power = null;
        player.airJumps = 0;
      }
    }

    this.updateCoaster();
    this.updateHazards(now);
    this.updateRemote(dt);
    this.updateCarry();
    this.updateEnemies(dt);
    this.updateEffects(dt);
    this.shake = Math.max(0, this.shake - dt * 18);

    if (this.mode === 'playing') {
      const local = this.localPlayer();
      if (local?.heldBy || local?.dead) {
        this.acc = 0;
      } else {
        this.acc += dt;
        let steps = 0;
        while (this.acc >= FIXED_STEP && steps < 5) {
          this.step(FIXED_STEP);
          this.acc -= FIXED_STEP;
          steps += 1;
        }
      }
    } else {
      this.acc = 0;
    }

    this.updateCamera(dt);
    this.sendState(now);
  }

  updateRemote(dt) {
    for (const player of this.players.values()) {
      if (player.id === this.youId) continue;
      const k = Math.min(1, dt * 15);
      player.x += (player.targetX - player.x) * k;
      player.y += (player.targetY - player.y) * k;
      player.face = player.peerFx || 1;
      player.vx = player.peerVx || 0;
      player.grounded = player.peerAnim !== 'jump';
      player.runPhase += Math.abs(player.vx) * dt * 0.06;
    }
  }

  updateCarry() {
    const local = this.localPlayer();
    if (!local) return;

    if (local.carryingId) {
      const held = this.players.get(local.carryingId);
      if (!held) {
        local.carryingId = null;
      } else {
        held.x = local.x + local.w / 2 - held.w / 2;
        held.y = local.y - held.h + 2;
        held.vx = 0;
        held.vy = 0;
        held.grounded = false;
        held.jumping = false;
        held.onPlatform = false;
        held.coasterAir = false;
        held.targetX = held.x;
        held.targetY = held.y;
      }
    }

    if (local.heldBy) {
      const carrier = this.players.get(local.heldBy);
      if (!carrier) {
        local.heldBy = null;
      } else {
        local.x = carrier.x + carrier.w / 2 - local.w / 2;
        local.y = carrier.y - local.h + 2;
        local.vx = 0;
        local.vy = 0;
        local.grounded = false;
        local.jumping = false;
        local.onPlatform = false;
        local.coasterAir = false;
        local.targetX = local.x;
        local.targetY = local.y;
      }
    }
  }

  updateEnemies(dt) {
    const now = performance.now();
    for (const enemy of this.enemies) {
      if (now < enemy.squashUntil) continue;
      enemy.x += enemy.dir * enemy.speed * dt;
      if (enemy.x < enemy.minX) {
        enemy.x = enemy.minX;
        enemy.dir = 1;
      }
      if (enemy.x + enemy.w > enemy.maxX) {
        enemy.x = enemy.maxX - enemy.w;
        enemy.dir = -1;
      }
    }
  }

  step(dt) {
    const player = this.localPlayer();
    if (!player || player.dead) return;
    const now = performance.now();
    const stunned = now < player.stunUntil;
    const direction = stunned ? 0 : (this.input.right ? 1 : 0) - (this.input.left ? 1 : 0);
    const power = this.activePower(player, now);
    const sprinting = power?.type === 'sprint';

    const grabPressed = this.input.takeGrab();
    const canGrab = !this.level.grabPower || player.hasGrab;
    if (grabPressed && !stunned && canGrab) this.callbacks.onGrab?.();

    if (!stunned) {
      if (this.input.takeJump()) player.jumpBuffer = JUMP_BUFFER;
    } else {
      this.input.takeJump();
    }
    player.jumpBuffer = Math.max(0, player.jumpBuffer - dt);
    if (player.grounded) player.coyote = COYOTE_TIME;
    else player.coyote = Math.max(0, player.coyote - dt);

    if (direction !== 0) {
      const boost = (sprinting ? SPRINT_MULT : 1) * (player.carryingId ? 0.72 : 1);
      const max = (player.grounded ? RUN_MAX : AIR_MAX) * boost;
      const accel = (player.grounded ? RUN_ACCEL : AIR_ACCEL) * boost;
      player.vx = approach(player.vx, direction * max, accel * dt);
      player.face = direction;
    } else {
      player.vx = approach(player.vx, 0, (player.grounded ? FRICTION : AIR_FRICTION) * dt);
    }

    if (player.jumpBuffer > 0 && player.coyote > 0 && !stunned) {
      player.vy = JUMP_V;
      player.grounded = false;
      player.coasterAir = player.onPlatform;
      player.onPlatform = false;
      player.coyote = 0;
      player.jumpBuffer = 0;
      player.jumping = true;
      this.dust(player.x + player.w / 2, player.y + player.h, 4, 0.5);
      this.callbacks.onSound?.('jump');
    }

    if (player.jumpBuffer > 0 && !player.grounded && player.airJumps > 0 && !stunned) {
      player.vy = JUMP_V * 0.92;
      player.airJumps -= 1;
      player.jumpBuffer = 0;
      player.jumping = true;
      this.burst(player.x + player.w / 2, player.y + player.h - 4, '#ff9ff3', 10, 160);
      this.popup(player.x + player.w / 2, player.y - 8, 'double!', '#ffb8f6');
      this.callbacks.onSound?.('double');
    }

    // Only a jump the player started gets cut short; stomp bounces and stun
    // knockback must keep their full arc even with jump released.
    if (player.jumping && !this.input.jumpHeld && player.vy < JUMP_CUT) {
      player.vy = JUMP_CUT;
    }

    player.vy = Math.min(MAX_FALL, player.vy + GRAVITY * dt);
    const fallSpeed = player.vy;

    this.moveX(player, player.vx * dt);
    if (player.onPlatform && player.grounded && this.coaster) {
      player.y = coasterSurfaceY(this.coaster, player.x + player.w / 2) - player.h;
      player.vy = 0;
    }
    const dy = player.vy * dt;
    const result = this.moveY(player, dy);
    if (dy > 0) {
      if (result.spring) {
        const spring = this.springs.get(`s${result.tx}-${result.ty}`);
        if (spring) spring.pressedAt = now;
        player.vy = SPRING_V;
        player.grounded = false;
        player.onPlatform = false;
        player.coasterAir = false;
        player.jumping = false;
        player.coyote = 0;
        player.squash = 0.32;
        this.burst(player.x + player.w / 2, player.y + player.h, '#b7ff8a', 12, 190);
        this.popup(player.x + player.w / 2, player.y - 8, 'boing!', '#b7ff8a');
        this.shake = Math.max(this.shake, 3);
        this.callbacks.onSound?.('spring');
      } else {
        if (result.landed && !player.grounded) {
          player.squash = Math.min(0.5, fallSpeed / 1900);
          if (fallSpeed > 420) {
            this.dust(player.x + player.w / 2, player.y + player.h, 6, 0.9);
            this.shake = Math.max(this.shake, Math.min(4, fallSpeed / 260));
          }
        }
        player.grounded = result.landed;
        player.onPlatform = result.landed && !!result.platform;
        if (result.landed) player.coasterAir = false;
        if (player.grounded) {
          player.jumping = false;
          player.airJumps = power?.type === 'doubleJump' ? 1 : 0;
        }
      }
    } else if (dy < 0) {
      player.grounded = false;
      player.onPlatform = false;
    }

    if (player.y > HEIGHT + 90) {
      this.killPlayer(player, 'fall');
      return;
    }
    if (player.grounded && !player.onPlatform) {
      player.safeX = player.x;
      player.safeY = player.y;
    }

    if (player.grounded && Math.abs(player.vx) > 40) {
      player.runPhase += Math.abs(player.vx) * dt * 0.06;
      if (Math.random() < dt * 9) this.dust(player.x + player.w / 2, player.y + player.h, 1, 0.3);
    }

    this.collectCoins(player);
    this.collectPowerups(player);
    this.checkEnemies(player);

    if (sprinting && Math.abs(player.vx) > 80 && Math.random() < dt * 22) {
      this.pushParticle({
        x: player.x + player.w / 2 - player.face * 12,
        y: player.y + player.h * 0.6,
        vx: -player.face * (60 + Math.random() * 50),
        vy: (Math.random() - 0.5) * 30,
        life: 0.22,
        max: 0.22,
        size: 1.8 + Math.random() * 1.6,
        color: 'rgba(255, 218, 94, 0.82)',
        gravity: 0,
        kind: 'circle',
      });
    }
  }

  moveX(player, dx) {
    if (dx === 0) {
      player.x = clamp(player.x, 0, this.width - player.w);
      return;
    }
    player.x += dx;
    const top = Math.floor(player.y / TILE);
    const bottom = Math.floor((player.y + player.h - 1) / TILE);
    const startX = Math.floor((player.x - dx) / TILE);

    if (dx > 0) {
      const right = Math.floor((player.x + player.w - 1) / TILE);
      for (let tx = startX; tx <= right; tx++) {
        for (let ty = top; ty <= bottom; ty++) {
          if (isSolidAt(this.level, tx, ty)) {
            player.x = tx * TILE - player.w;
            player.vx = 0;
            return;
          }
        }
      }
    } else {
      const left = Math.floor(player.x / TILE);
      for (let tx = startX; tx >= left; tx--) {
        for (let ty = top; ty <= bottom; ty++) {
          if (isSolidAt(this.level, tx, ty)) {
            player.x = (tx + 1) * TILE;
            player.vx = 0;
            return;
          }
        }
      }
    }

    if (player.x < 0) {
      player.x = 0;
      player.vx = 0;
    }
    if (player.x + player.w > this.width) {
      player.x = this.width - player.w;
      player.vx = 0;
    }
  }

  moveY(player, dy) {
    if (dy === 0) return { landed: false };
    const prevFeet = player.y + player.h;
    player.y += dy;

    if (dy > 0 && this.coaster) {
      const coaster = this.coaster;
      const feet = player.y + player.h;
      const surface = coasterSurfaceY(coaster, player.x + player.w / 2);
      if (
        player.x + player.w > coaster.x + 2 &&
        player.x < coaster.x + coaster.w - 2 &&
        prevFeet <= surface + 8 &&
        feet >= surface
      ) {
        player.y = surface - player.h;
        player.vy = 0;
        player.onPlatform = true;
        player.coasterAir = false;
        return { landed: true, platform: true };
      }
    }

    const left = Math.floor(player.x / TILE);
    const right = Math.floor((player.x + player.w - 1) / TILE);

    if (dy > 0) {
      // Include the feet row: when the feet are exactly on a surface (or a
      // fraction of a pixel into it) the landing must resolve every frame,
      // otherwise the player alternates between grounded and airborne.
      const bottom = Math.floor((player.y + player.h) / TILE);
      for (let ty = Math.floor(player.y / TILE); ty <= bottom; ty++) {
        for (let tx = left; tx <= right; tx++) {
          if (isSolidAt(this.level, tx, ty)) {
            player.y = ty * TILE - player.h;
            player.vy = 0;
            player.onPlatform = false;
            player.coasterAir = false;
            return {
              landed: true,
              spring: this.level.tiles[ty][tx] === 'S',
              tx,
              ty,
            };
          }
        }
      }
      return { landed: false };
    }

    const top = Math.floor(player.y / TILE);
    for (let ty = Math.floor((player.y + player.h - 1) / TILE); ty >= top; ty--) {
      for (let tx = left; tx <= right; tx++) {
        if (isSolidAt(this.level, tx, ty)) {
          player.y = (ty + 1) * TILE;
          player.vy = 0;
          player.jumping = false;
          if (this.level.tiles[ty][tx] === '?') this.hitBlock(tx, ty);
          return { landed: false };
        }
      }
    }
    return { landed: false };
  }

  hitBlock(tx, ty) {
    const id = `b${tx}-${ty}`;
    const block = this.blocks.get(id);
    const player = this.localPlayer();
    if (!block || !player) return;
    const now = performance.now();
    const readyAt = player.blockCooldowns.get(id) || 0;
    block.bumpAt = now;
    if (now < readyAt) {
      this.popup(block.x, block.y - 16, 'wait', '#c2cfe2');
      return;
    }
    player.blockCooldowns.set(id, now + 700);
    this.burst(block.x, block.y - 8, '#ffd75e', 5, 120);
    this.callbacks.onPick?.('block', id);
  }

  collectCoins(player) {
    const cx = player.x + player.w / 2;
    const cy = player.y + player.h / 2;
    for (const coin of this.coinsArr) {
      if (coin.taken || coin.hidden) continue;
      if (Math.abs(coin.x - cx) < player.w / 2 + 12 && Math.abs(coin.y - cy) < player.h / 2 + 12) {
        coin.hidden = true;
        this.burst(coin.x, coin.y, '#ffe27a', 7, 130);
        this.callbacks.onPick?.('coin', coin.id);
      }
    }
  }

  collectPowerups(player) {
    const cx = player.x + player.w / 2;
    const cy = player.y + player.h / 2;
    for (const power of this.powerupsArr) {
      if (power.taken) continue;
      if (power.type === 'grab' && player.hasGrab) continue;
      if (Math.abs(power.x - cx) < player.w / 2 + 18 && Math.abs(power.y - cy) < player.h / 2 + 18) {
        power.taken = true;
        this.burst(power.x, power.y, power.color || '#ffd75e', 10, 150);
        this.callbacks.onPick?.('power', power.id);
      }
    }
  }

  checkEnemies(player) {
    const now = performance.now();
    if (now < player.invulnUntil || now < player.stunUntil) return;
    const power = this.activePower(player, now);
    for (const enemy of this.enemies) {
      if (now < enemy.squashUntil) continue;
      const overlap =
        player.x < enemy.x + enemy.w &&
        player.x + player.w > enemy.x &&
        player.y < enemy.y + enemy.h &&
        player.y + player.h > enemy.y;
      if (!overlap) continue;

      const stomping = player.vy > 120 && player.y + player.h - enemy.y < 26;
      if (stomping) {
        player.vy = -520;
        player.grounded = false;
        player.jumping = false;
        player.y = enemy.y - player.h - 2;
        enemy.squashUntil = now + 5000;
        this.burst(enemy.x + enemy.w / 2, enemy.y + 8, '#c6a6ff', 9, 170);
        this.shake = Math.max(this.shake, 3);
        this.callbacks.onSound?.('stomp');
      } else if (power?.type === 'shield') {
        player.power = null;
        player.airJumps = 0;
        player.invulnUntil = now + 900;
        const away = player.x + player.w / 2 < enemy.x + enemy.w / 2 ? -1 : 1;
        player.vx = away * 270;
        player.vy = -300;
        player.grounded = false;
        player.jumping = false;
        this.shake = Math.max(this.shake, 5);
        this.burst(player.x + player.w / 2, player.y + 10, '#7ee8ff', 14, 210);
        this.popup(player.x + player.w / 2, player.y - 10, 'shield saved!', '#7ee8ff');
        this.callbacks.onSound?.('shield');
      } else {
        player.stunUntil = now + STUN_MS;
        player.invulnUntil = now + STUN_INVULN_MS;
        const away = player.x + player.w / 2 < enemy.x + enemy.w / 2 ? -1 : 1;
        player.vx = away * 240;
        player.vy = -330;
        player.grounded = false;
        player.jumping = false;
        this.shake = Math.max(this.shake, 6);
        this.burst(player.x + player.w / 2, player.y + 12, '#ff9d7a', 9, 180);
        this.popup(player.x + player.w / 2, player.y - 8, 'stunned', '#ff9d7a');
        this.callbacks.onSound?.('hurt');
      }
      break;
    }
  }

  sendState(now) {
    if (this.mode !== 'playing' && this.mode !== 'countdown') return;
    if (now - this.lastSend < 38) return;
    const player = this.localPlayer();
    if (!player) return;
    this.lastSend = now;
    const moving = Math.abs(player.vx) > 20;
    const anim = player.stunMs > 0 ? 'stun' : !player.grounded ? 'jump' : moving ? 'run' : 'idle';
    this.callbacks.onState?.({
      x: player.x,
      y: player.y,
      vx: player.vx,
      vy: player.vy,
      face: player.face,
      anim,
      stun: Math.round(player.stunMs),
      dead: player.dead,
    });
  }

  updateHazards(now) {
    if (!this.hazards.length || this.mode !== 'playing') return;
    const player = this.localPlayer();
    const elapsed = Math.max(0, (now - this.startLocal) / 1000);
    for (const hazard of this.hazards) {
      hazard.x = hazard.baseX + Math.sin(elapsed * hazard.speed + hazard.phase) * hazard.rangeX;
      hazard.y =
        hazard.baseY +
        Math.sin(elapsed * hazard.speed * 1.6 + hazard.phase * 1.3) * hazard.rangeY;
    }
    if (!player || player.dead || player.heldBy || now < player.invulnUntil) return;
    for (const hazard of this.hazards) {
      if (
        player.x < hazard.x + hazard.w &&
        player.x + player.w > hazard.x &&
        player.y < hazard.y + hazard.h &&
        player.y + player.h > hazard.y
      ) {
        this.killPlayer(player, 'hazard');
        return;
      }
    }
  }

  // -------------------------------------------------------------------------
  // Effects
  // -------------------------------------------------------------------------

  burst(x, y, color, count, speed) {
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * TAU;
      const velocity = speed * (0.35 + Math.random() * 0.75);
      this.pushParticle({
        x,
        y,
        vx: Math.cos(angle) * velocity,
        vy: Math.sin(angle) * velocity - speed * 0.25,
        life: 0.35 + Math.random() * 0.4,
        max: 0.75,
        size: 1.8 + Math.random() * 2.6,
        color,
        gravity: 700,
        kind: Math.random() > 0.6 ? 'star' : 'circle',
      });
    }
  }

  dust(x, y, count, power) {
    for (let i = 0; i < count; i++) {
      this.pushParticle({
        x: x + (Math.random() * 2 - 1) * 9,
        y: y - 2,
        vx: (Math.random() * 2 - 1) * 40 * power,
        vy: -20 - Math.random() * 55 * power,
        life: 0.25 + Math.random() * 0.25,
        max: 0.5,
        size: 2 + Math.random() * 2.4,
        color: 'rgba(240, 234, 214, 0.75)',
        gravity: 120,
        kind: 'circle',
      });
    }
  }

  popup(x, y, text, color) {
    this.popups.push({ x, y, text, color, life: 0.9, max: 0.9 });
    if (this.popups.length > 30) this.popups.shift();
  }

  pushParticle(particle) {
    if (this.particles.length >= MAX_PARTICLES) this.particles.shift();
    this.particles.push({ rotation: Math.random() * TAU, ...particle, life: particle.life, max: particle.life });
  }

  updateEffects(dt) {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const particle = this.particles[i];
      particle.life -= dt;
      if (particle.life <= 0) {
        this.particles.splice(i, 1);
        continue;
      }
      particle.vy += (particle.gravity ?? 500) * dt;
      particle.x += particle.vx * dt;
      particle.y += particle.vy * dt;
      particle.vx *= 1 - 1.6 * dt;
      if (particle.kind === 'square') particle.rotation += dt * 6;
    }
    for (let i = this.popups.length - 1; i >= 0; i--) {
      const popup = this.popups[i];
      popup.life -= dt;
      popup.y -= dt * 26;
      if (popup.life <= 0) this.popups.splice(i, 1);
    }
  }
}

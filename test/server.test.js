import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';
import { buildLevel } from '../shared/level.js';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Runners are 30px wide. With these top-left positions the centers are 63px
// apart (just outside the 62px grab radius) and 61px apart (just inside).
const HOST_X = 100;
const HOST_Y = 200;
const GUEST_JUST_OUTSIDE_X = 163;
const GUEST_JUST_INSIDE_X = 161;
const GUEST_CLOSE_X = 120;

function startServer() {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['server.js'], {
      cwd: ROOT,
      env: { ...process.env, HOST: '127.0.0.1', PORT: '0', NODE_ENV: 'test' },
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    let output = '';
    let settled = false;
    const fail = (error) => {
      if (settled) return;
      settled = true;
      child.kill('SIGTERM');
      reject(error);
    };
    const timer = setTimeout(() => {
      fail(new Error(`Test server did not start in time.\n${output}`));
    }, 5000);

    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk) => {
      output += chunk;
      const match = output.match(/listening on http:\/\/127\.0\.0\.1:(\d+)/);
      if (!match || settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({ child, port: Number(match[1]) });
    });
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (chunk) => {
      output += chunk;
    });
    child.once('error', fail);
    child.once('exit', (code) => {
      if (!settled) fail(new Error(`Test server exited with code ${code}.\n${output}`));
    });
  });
}

function connectClient(url) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    ws.once('open', () => resolve(new Client(ws)));
    ws.once('error', reject);
  });
}

class Client {
  constructor(ws) {
    this.ws = ws;
    this.messages = [];
    this.waiters = [];
    ws.on('message', (data) => {
      let message;
      try {
        message = JSON.parse(data.toString());
      } catch {
        return;
      }
      this.messages.push(message);
      this.flushWaiters();
    });
  }

  send(message) {
    this.ws.send(JSON.stringify(message));
  }

  clear() {
    this.messages.length = 0;
  }

  waitFor(type, predicate = () => true, timeout = 3000) {
    const existing = this.messages.find((message) => message.t === type && predicate(message));
    if (existing) return Promise.resolve(existing);

    return new Promise((resolve, reject) => {
      const waiter = { type, predicate, resolve, reject };
      waiter.timer = setTimeout(() => {
        this.waiters = this.waiters.filter((entry) => entry !== waiter);
        reject(new Error(`Timed out waiting for WebSocket message "${type}"`));
      }, timeout);
      this.waiters.push(waiter);
    });
  }

  flushWaiters() {
    for (const waiter of [...this.waiters]) {
      const match = this.messages.find(
        (message) => message.t === waiter.type && waiter.predicate(message)
      );
      if (!match) continue;
      clearTimeout(waiter.timer);
      this.waiters = this.waiters.filter((entry) => entry !== waiter);
      waiter.resolve(match);
    }
  }

  close() {
    if (this.ws.readyState === WebSocket.CLOSED) return Promise.resolve();
    return new Promise((resolve) => {
      const timer = setTimeout(resolve, 1000);
      this.ws.once('close', () => {
        clearTimeout(timer);
        resolve();
      });
      this.ws.close();
    });
  }
}

function sendPosition(client, x, y, face = 1) {
  client.send({ t: 'pos', x, y, face, vx: 0, vy: 0, anim: 'idle' });
}

async function stopServer(child) {
  if (!child || child.exitCode !== null) return;
  child.kill('SIGTERM');
  await new Promise((resolve) => {
    const timer = setTimeout(resolve, 2000);
    child.once('exit', () => {
      clearTimeout(timer);
      resolve();
    });
  });
}

test('server rules enforce grabs, power-up blocks and the carry timeout', { timeout: 30000 }, async (t) => {
  let server;
  const clients = [];

  try {
    server = await startServer();
    const host = await connectClient(`ws://127.0.0.1:${server.port}/ws`);
    clients.push(host);
    const guest = await connectClient(`ws://127.0.0.1:${server.port}/ws`);
    clients.push(guest);

    host.send({
      t: 'join',
      mode: 'create',
      name: 'Host',
      goalScore: 75,
      matchSeconds: 90,
      flyers: false,
      mines: true,
    });
    const hostJoined = await host.waitFor('joined');
    assert.equal(hostJoined.goalScore, 75);
    assert.equal(hostJoined.matchSeconds, 90);
    assert.equal(hostJoined.flyers, false);
    assert.equal(hostJoined.mines, true);

    const listedBefore = await fetch(`http://127.0.0.1:${server.port}/api/rooms`).then((res) => res.json());
    assert.equal(listedBefore.rooms.length, 1);
    assert.equal(listedBefore.rooms[0].code, hostJoined.code);
    assert.equal(listedBefore.rooms[0].players, 1);
    assert.equal(listedBefore.rooms[0].flyers, false);
    assert.equal(listedBefore.rooms[0].mines, true);

    guest.send({ t: 'join', mode: 'join', code: hostJoined.code, name: 'Rival' });
    const guestJoined = await guest.waitFor('joined');
    assert.equal(guestJoined.goalScore, 75);
    assert.equal(guestJoined.matchSeconds, 90);
    assert.equal(guestJoined.flyers, false);
    assert.equal(guestJoined.mines, true);
    const listedFull = await fetch(`http://127.0.0.1:${server.port}/api/rooms`).then((res) => res.json());
    assert.equal(listedFull.rooms.length, 0, 'full rooms are not joinable');

    host.send({ t: 'ready', ready: true });
    guest.send({ t: 'ready', ready: true });
    await host.waitFor(
      'room',
      (message) => message.players.length === 2 && message.players.every((player) => player.ready)
    );
    host.send({ t: 'start' });
    const begin = await host.waitFor('begin');
    assert.equal(begin.goalScore, 75);
    assert.equal(begin.matchSeconds, 90);
    assert.equal(begin.flyers, false);
    assert.equal(begin.mines, true);
    assert.equal(begin.endsAt - begin.startAt, 90_000);
    await host.waitFor('phase', (message) => message.phase === 'playing', 6000);

    await t.test('relays each player position to the other client', async () => {
      host.clear();
      guest.clear();
      sendPosition(host, HOST_X, HOST_Y);
      const hostPeer = await guest.waitFor('peer', (message) => message.id === hostJoined.youId);
      assert.equal(hostPeer.x, HOST_X);
      assert.equal(hostPeer.y, HOST_Y);

      sendPosition(guest, GUEST_CLOSE_X, HOST_Y, -1);
      const guestPeer = await host.waitFor('peer', (message) => message.id === guestJoined.youId);
      assert.equal(guestPeer.x, GUEST_CLOSE_X);
      assert.equal(guestPeer.y, HOST_Y);
      assert.equal(guestPeer.face, -1);
    });

    const placePlayers = async (guestX) => {
      host.clear();
      guest.clear();
      sendPosition(host, HOST_X, HOST_Y);
      sendPosition(guest, guestX, HOST_Y, -1);
      // Host and guest are separate sockets; give the server time to record both.
      await delay(100);
    };

    await t.test('rejects a grab just outside the 62px radius', async () => {
      await placePlayers(GUEST_JUST_OUTSIDE_X);

      host.send({ t: 'grab' });
      const error = await host.waitFor('error', (message) => message.code === 'TOO_FAR');
      assert.equal(error.code, 'TOO_FAR');
      assert.match(error.message, /closer/i);
      assert.equal(
        host.messages.some((message) => message.t === 'grab'),
        false,
        'a rejected grab must not start a carry'
      );
    });

    await t.test('accepts a grab just inside the radius and throws on the second grab', async () => {
      await placePlayers(GUEST_JUST_INSIDE_X);

      host.send({ t: 'grab' });
      const grab = await host.waitFor('grab');
      assert.equal(grab.by, hostJoined.youId);
      assert.equal(grab.target, guestJoined.youId);
      assert.equal((await guest.waitFor('grab')).target, guestJoined.youId);

      host.clear();
      guest.clear();
      host.send({ t: 'grab' });
      const thrown = await host.waitFor('thrown');
      assert.equal(thrown.by, hostJoined.youId);
      assert.equal(thrown.target, guestJoined.youId);
      assert.equal(thrown.reason, 'throw');
      assert.equal(thrown.vx, 560);
      assert.equal(thrown.vy, -430);
      assert.equal((await guest.waitFor('thrown')).reason, 'throw');
    });

    await t.test('releases a power-up from a ? block and grants it on pickup', async () => {
      host.clear();
      guest.clear();
      sendPosition(host, 321, 260);
      await delay(100);

      host.send({ t: 'pick', kind: 'block', id: 'b10-7' });
      const block = await host.waitFor(
        'take',
        (message) => message.kind === 'block' && message.id === 'b10-7'
      );
      assert.equal(block.reward, 3);
      assert.equal(block.power.id, 'p0');
      assert.equal(block.power.blockId, 'b10-7');
      assert.equal(block.power.type, 'sprint');

      host.send({ t: 'pick', kind: 'power', id: 'p0' });
      const power = await host.waitFor(
        'take',
        (message) => message.kind === 'power' && message.id === 'p0'
      );
      assert.equal(power.by, hostJoined.youId);
      assert.equal(power.type, 'sprint');
    });

    await t.test('releases a carried rival after five seconds', async () => {
      await placePlayers(GUEST_CLOSE_X);

      host.send({ t: 'grab' });
      const grab = await host.waitFor('grab');
      const thrown = await host.waitFor('thrown', () => true, 6500);
      const elapsed = thrown.serverNow - grab.serverNow;
      assert.equal(thrown.reason, 'timeout');
      assert.equal(thrown.vx, 0);
      assert.equal(thrown.vy, -150);
      assert.ok(elapsed >= 4900, `carry timeout fired too early: ${elapsed}ms`);
      assert.ok(elapsed < 6000, `carry timeout fired too late: ${elapsed}ms`);
    });
  } finally {
    await Promise.all(clients.map((client) => client.close()));
    await stopServer(server?.child);
  }
});

test('Thrilling Spine grab needs a Grab Glove and loses it on death', { timeout: 30000 }, async (t) => {
  let server;
  const clients = [];

  try {
    server = await startServer();
    const host = await connectClient(`ws://127.0.0.1:${server.port}/ws`);
    clients.push(host);
    const guest = await connectClient(`ws://127.0.0.1:${server.port}/ws`);
    clients.push(guest);

    const spine = buildLevel('thrilling-spine');
    const [glove0, glove1] = spine.powerups;

    host.send({
      t: 'join',
      mode: 'create',
      name: 'Host',
      level: 'thrilling-spine',
      goalScore: 100,
      matchSeconds: 120,
      flyers: false,
      mines: false,
    });
    const hostJoined = await host.waitFor('joined');
    guest.send({ t: 'join', mode: 'join', code: hostJoined.code, name: 'Rival' });
    const guestJoined = await guest.waitFor('joined');

    host.send({ t: 'ready', ready: true });
    guest.send({ t: 'ready', ready: true });
    await host.waitFor(
      'room',
      (message) => message.players.length === 2 && message.players.every((player) => player.ready)
    );
    host.send({ t: 'start' });
    await host.waitFor('begin');
    await host.waitFor('phase', (message) => message.phase === 'playing', 6000);

    const place = async (hostX, hostY, guestX, guestY) => {
      host.clear();
      guest.clear();
      sendPosition(host, hostX, hostY);
      sendPosition(guest, guestX, guestY, -1);
      await delay(100);
    };

    await t.test('a rider without a glove cannot grab', async () => {
      await place(HOST_X, HOST_Y, GUEST_JUST_INSIDE_X, HOST_Y);

      host.send({ t: 'grab' });
      await delay(250);
      assert.equal(
        host.messages.some((message) => message.t === 'grab'),
        false,
        'an empty-handed grab must be ignored'
      );
    });

    await t.test('the floating glove grants grab and is left for the rival', async () => {
      host.clear();
      sendPosition(host, glove0.x - 15, glove0.y - 24);
      await delay(100);
      host.send({ t: 'pick', kind: 'power', id: glove0.id });
      const taken = await host.waitFor(
        'take',
        (message) => message.kind === 'power' && message.id === glove0.id
      );
      assert.equal(taken.type, 'grab');
      assert.equal(taken.held, true);
      assert.equal(taken.by, hostJoined.youId);

      // A rider who already holds a glove does not consume the next one.
      host.clear();
      sendPosition(host, glove1.x - 15, glove1.y - 24);
      await delay(100);
      host.send({ t: 'pick', kind: 'power', id: glove1.id });
      await host.waitFor('deny', (message) => message.kind === 'power' && message.id === glove1.id);
      assert.equal(
        host.messages.some((message) => message.t === 'take' && message.id === glove1.id),
        false,
        'a held glove leaves the next pickup on the rail'
      );

      guest.clear();
      sendPosition(guest, glove1.x - 15, glove1.y - 24);
      await delay(100);
      guest.send({ t: 'pick', kind: 'power', id: glove1.id });
      const rivalTake = await guest.waitFor(
        'take',
        (message) => message.kind === 'power' && message.id === glove1.id
      );
      assert.equal(rivalTake.type, 'grab');
      assert.equal(rivalTake.by, guestJoined.youId);
    });

    await t.test('throwing keeps the glove, dying removes it', async () => {
      await place(HOST_X, HOST_Y, GUEST_JUST_INSIDE_X, HOST_Y);

      host.send({ t: 'grab' });
      await host.waitFor('grab', (message) => message.by === hostJoined.youId);
      host.send({ t: 'grab' });
      await host.waitFor('thrown', (message) => message.by === hostJoined.youId);

      host.clear();
      guest.clear();
      host.send({ t: 'grab' });
      await host.waitFor('grab', (message) => message.by === hostJoined.youId);
      host.send({ t: 'grab' });
      await host.waitFor('thrown', (message) => message.by === hostJoined.youId);

      host.clear();
      host.send({
        t: 'pos',
        x: HOST_X,
        y: HOST_Y,
        face: 1,
        vx: 0,
        vy: 0,
        anim: 'idle',
        dead: true,
      });
      await host.waitFor('grabLost', (message) => message.id === hostJoined.youId);

      await delay(1650);
      host.clear();
      host.send({
        t: 'pos',
        x: HOST_X,
        y: HOST_Y,
        face: 1,
        vx: 0,
        vy: 0,
        anim: 'idle',
        dead: false,
      });
      await delay(80);
      host.send({ t: 'grab' });
      await delay(250);
      assert.equal(
        host.messages.some((message) => message.t === 'grab'),
        false,
        'the respawned rider needs a new glove'
      );
    });
  } finally {
    await Promise.all(clients.map((client) => client.close()));
    await stopServer(server?.child);
  }
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildLevel,
  COLS,
  ROWS,
  WIDTH,
  SPAWNS,
  PLAYER,
  TILE,
  ENEMY_W,
  isSolidAt,
} from '../shared/level.js';

const level = buildLevel();

test('builds a symmetric six-screen-wide course', () => {
  assert.equal(COLS, 240);
  assert.equal(WIDTH, COLS * TILE);
  assert.equal(level.tiles.length, ROWS);
  for (const row of level.tiles) {
    assert.equal(row.length, COLS);
    assert.equal(row.join(''), [...row].reverse().join(''), 'course mirrors around the middle');
  }
});

test('spawns both players on clear, solid ground', () => {
  for (const spawn of SPAWNS) {
    const feet = Math.floor((spawn.y + PLAYER.h) / TILE);
    for (const tx of [
      Math.floor(spawn.x / TILE),
      Math.floor((spawn.x + PLAYER.w - 1) / TILE),
    ]) {
      assert.equal(isSolidAt(level, tx, feet), true, `ground under spawn ${spawn.x}`);
      assert.equal(isSolidAt(level, tx, 12), false, `clear body above spawn ${spawn.x}`);
      assert.equal(isSolidAt(level, tx, 13), false, `clear feet above spawn ${spawn.x}`);
    }
  }
});

test('keeps coins, power-ups and blocks mirrored and out of solids', () => {
  assert.equal(level.coins.length, 120);
  assert.equal(new Set(level.coins.map((coin) => coin.id)).size, level.coins.length);
  for (const coin of level.coins) {
    assert.ok(coin.tx >= 0 && coin.tx < COLS);
    assert.ok(coin.ty >= 0 && coin.ty < ROWS);
    assert.equal(isSolidAt(level, coin.tx, coin.ty), false, `coin ${coin.id} is reachable`);
  }
  assert.equal(level.blocks.length, 34);
  for (const block of level.blocks) {
    assert.equal(level.tiles[block.ty][block.tx], '?');
  }

  assert.equal(level.powerups.length, 6);
  assert.deepEqual(
    [...new Set(level.powerups.map((power) => power.type))].sort(),
    ['doubleJump', 'shield', 'sprint']
  );
  assert.equal(new Set(level.powerups.map((power) => power.id)).size, level.powerups.length);
  for (const power of level.powerups) {
    assert.equal(isSolidAt(level, power.tx, power.ty), false, `power-up ${power.id} is reachable`);
  }
  for (let i = 0; i < level.powerups.length; i += 2) {
    const left = level.powerups[i];
    const right = level.powerups[i + 1];
    assert.equal(left.type, right.type, 'power-up types mirror');
    assert.equal(left.tx + right.tx, COLS - 1, 'power-up positions mirror');
    assert.equal(left.ty, right.ty);
  }

  assert.equal(level.springs.length, 4);
  for (const spring of level.springs) {
    assert.equal(level.tiles[spring.ty][spring.tx], 'S');
  }
  for (let i = 0; i < level.springs.length / 2; i++) {
    const left = level.springs[i];
    const right = level.springs[level.springs.length - 1 - i];
    assert.equal(left.tx + right.tx, COLS - 1, 'springs mirror');
    assert.equal(left.ty, right.ty);
  }
});

test('has pits and mirrored enemy patrols', () => {
  let pitColumns = 0;
  for (let tx = 0; tx < COLS; tx++) {
    if (level.tiles[14][tx] === '.' && level.tiles[15][tx] === '.') pitColumns += 1;
  }
  assert.equal(pitColumns, 30, 'ten three-tile pits');
  assert.equal(level.enemies.length, 22);
  assert.equal(new Set(level.enemies.map((enemy) => enemy.id)).size, level.enemies.length);
  for (const enemy of level.enemies) {
    assert.ok(enemy.minX >= 0 && enemy.maxX <= WIDTH);
    assert.ok(enemy.startX >= enemy.minX);
    assert.ok(enemy.startX + ENEMY_W <= enemy.maxX);
    assert.ok(enemy.top > 0 && enemy.top <= 14 * TILE);
  }
});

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

test('builds a symmetric four-screen-wide course', () => {
  assert.equal(COLS, 160);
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

test('keeps coins and blocks mirrored and out of solids', () => {
  assert.equal(level.coins.length, 80);
  assert.equal(new Set(level.coins.map((coin) => coin.id)).size, level.coins.length);
  for (const coin of level.coins) {
    assert.ok(coin.tx >= 0 && coin.tx < COLS);
    assert.ok(coin.ty >= 0 && coin.ty < ROWS);
    assert.equal(isSolidAt(level, coin.tx, coin.ty), false, `coin ${coin.id} is reachable`);
  }
  assert.equal(level.blocks.length, 18);
  for (const block of level.blocks) {
    assert.equal(level.tiles[block.ty][block.tx], '?');
  }
});

test('has pits and mirrored enemy patrols', () => {
  let pitColumns = 0;
  for (let tx = 0; tx < COLS; tx++) {
    if (level.tiles[14][tx] === '.' && level.tiles[15][tx] === '.') pitColumns += 1;
  }
  assert.equal(pitColumns, 18, 'six three-tile pits');
  assert.equal(level.enemies.length, 14);
  assert.equal(new Set(level.enemies.map((enemy) => enemy.id)).size, level.enemies.length);
  for (const enemy of level.enemies) {
    assert.ok(enemy.minX >= 0 && enemy.maxX <= WIDTH);
    assert.ok(enemy.startX >= enemy.minX);
    assert.ok(enemy.startX + ENEMY_W <= enemy.maxX);
    assert.ok(enemy.top > 0 && enemy.top <= 14 * TILE);
  }
});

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
  ENEMY_H,
  DEFAULT_LEVEL_ID,
  LEVELS,
  normalizeLevelId,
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

test('keeps pickups mirrored and power-ups inside ? blocks', () => {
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
  assert.equal(level.powerupByBlockId.size, level.powerups.length);
  for (const power of level.powerups) {
    assert.equal(level.tiles[power.ty][power.tx], '?', `power-up ${power.id} sits in a ? block`);
    const block = level.blockById.get(power.blockId);
    assert.ok(block, `power-up ${power.id} has a matching block`);
    assert.equal(block.tx, power.tx);
    assert.equal(block.ty, power.ty);
    assert.equal(power.x, power.tx * TILE + TILE / 2);
    assert.ok(power.y < power.blockY, `power-up ${power.id} releases above its block`);
    assert.equal(
      isSolidAt(level, power.tx, power.ty - 1),
      false,
      `power-up ${power.id} releases into clear air`
    );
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

test('registers two selectable courses and normalizes unknown choices', () => {
  assert.deepEqual(Object.keys(LEVELS), ['golden-gulch', 'thrilling-spine']);
  assert.equal(DEFAULT_LEVEL_ID, 'golden-gulch');
  assert.equal(buildLevel().id, DEFAULT_LEVEL_ID);
  assert.equal(normalizeLevelId('thrilling-spine'), 'thrilling-spine');
  assert.equal(normalizeLevelId('not-a-course'), DEFAULT_LEVEL_ID);
  assert.equal(normalizeLevelId(undefined), DEFAULT_LEVEL_ID);
});

test('builds the Thrilling Spine as a rideable coaster over a bottomless mine', () => {
  const spine = buildLevel('thrilling-spine');
  assert.equal(spine.id, 'thrilling-spine');
  assert.equal(spine.theme, 'mine');
  assert.equal(spine.coaster.id, 'spine-coaster');
  assert.equal(spine.tiles.length, ROWS);
  for (const row of spine.tiles) {
    assert.equal(row.length, COLS);
    assert.equal(row.every((tile) => tile === '.'), true, 'the mine has no floor tiles');
  }

  const coaster = spine.coaster;
  assert.ok(coaster.maxX > coaster.minX);
  assert.ok(coaster.minX >= 0);
  assert.ok(coaster.maxX + coaster.w <= WIDTH);
  assert.ok(coaster.x >= coaster.minX && coaster.x <= coaster.maxX);
  assert.ok(coaster.speed >= 350, 'the ride is fast');
  assert.equal(spine.spawns.length, 2);
  for (const spawn of spine.spawns) {
    assert.ok(spawn.x >= coaster.x, 'rider starts over the cart');
    assert.ok(spawn.x + PLAYER.w <= coaster.x + coaster.w, 'rider starts over the cart');
    assert.equal(spawn.y + PLAYER.h, coaster.y, 'rider starts on the cart deck');
  }

  assert.ok(spine.coins.length >= 100, 'the mine is packed with coin arcs');
  assert.equal(new Set(spine.coins.map((coin) => coin.id)).size, spine.coins.length);
  for (const coin of spine.coins) {
    assert.ok(coin.tx >= 0 && coin.tx < COLS);
    assert.ok(coin.ty >= 0 && coin.ty < ROWS);
    assert.ok(coin.y < coaster.y, `coin ${coin.id} hovers above the ride`);
    assert.equal(isSolidAt(spine, coin.tx, coin.ty), false, `coin ${coin.id} is reachable`);
  }
  assert.equal(spine.blocks.length, 0);
  assert.equal(spine.powerups.length, 0);
  assert.equal(spine.springs.length, 0);
  assert.equal(spine.enemies.length, 0);
});

test('has pits and unobstructed mirrored enemy patrols', () => {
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

    const topTy = enemy.top / TILE;
    assert.equal(Number.isInteger(topTy), true);
    const bodyTop = Math.floor((enemy.top - ENEMY_H) / TILE);
    const firstTx = Math.floor(enemy.minX / TILE);
    const lastTx = Math.floor((enemy.maxX - 1) / TILE);
    for (let tx = firstTx; tx <= lastTx; tx++) {
      assert.equal(
        isSolidAt(level, tx, topTy),
        true,
        `enemy ${enemy.id} has floor beneath its patrol at tile ${tx},${topTy}`
      );
      for (let ty = bodyTop; ty < topTy; ty++) {
        assert.equal(
          isSolidAt(level, tx, ty),
          false,
          `enemy ${enemy.id} intersects solid tile ${tx},${ty}`
        );
      }
    }
  }
});

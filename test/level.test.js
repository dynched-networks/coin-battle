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
  RESPAWN_DELAY_MS,
  coasterAngle,
  coasterDeckY,
  coasterSurfaceY,
  normalizeLevelId,
  normalizeMatchSettings,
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
  assert.equal(level.goalScore, 60);
  assert.equal(level.grabPower, false, 'Golden Gulch grab is always available');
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
  assert.equal(LEVELS['golden-gulch'].goalScore, 60);
  assert.equal(LEVELS['thrilling-spine'].goalScore, 100);
  assert.equal(RESPAWN_DELAY_MS, 1500);
  assert.equal(normalizeLevelId('thrilling-spine'), 'thrilling-spine');
  assert.equal(normalizeLevelId('not-a-course'), DEFAULT_LEVEL_ID);
  assert.equal(normalizeLevelId(undefined), DEFAULT_LEVEL_ID);
});

test('normalizes configurable coin goals and match timers', () => {
  assert.deepEqual(normalizeMatchSettings({}, 'golden-gulch'), {
    goalScore: 60,
    matchSeconds: 120,
    flyers: true,
    mines: true,
  });
  assert.deepEqual(
    normalizeMatchSettings(
      { goalScore: '85', matchSeconds: '240', flyers: 'off', mines: false },
      'thrilling-spine'
    ),
    { goalScore: 85, matchSeconds: 240, flyers: false, mines: false }
  );
  assert.deepEqual(normalizeMatchSettings({ goalScore: 1, matchSeconds: 1 }, 'golden-gulch'), {
    goalScore: 10,
    matchSeconds: 30,
    flyers: true,
    mines: true,
  });
  assert.deepEqual(normalizeMatchSettings({ goalScore: 999, matchSeconds: 9999 }, 'thrilling-spine'), {
    goalScore: 200,
    matchSeconds: 600,
    flyers: true,
    mines: true,
  });
  assert.deepEqual(
    normalizeMatchSettings({ goalScore: 'nope', matchSeconds: 'nope' }, 'thrilling-spine'),
    { goalScore: 100, matchSeconds: 120, flyers: true, mines: true }
  );
  assert.deepEqual(normalizeMatchSettings({ goalScore: '', matchSeconds: '' }, 'golden-gulch'), {
    goalScore: 60,
    matchSeconds: 120,
    flyers: true,
    mines: true,
  });
});

test('can switch flyers and mines off independently', () => {
  const noFlyers = buildLevel('thrilling-spine', { flyers: false });
  assert.deepEqual(noFlyers.hazardSettings, { flyers: false, mines: true });
  assert.equal(noFlyers.hazards.some((hazard) => hazard.type === 'flyer'), false);
  assert.ok(noFlyers.hazards.filter((hazard) => hazard.type === 'mine').length >= 8);

  const noMines = buildLevel('thrilling-spine', { mines: false });
  assert.deepEqual(noMines.hazardSettings, { flyers: true, mines: false });
  assert.equal(noMines.hazards.some((hazard) => hazard.type === 'mine'), false);
  assert.ok(noMines.hazards.filter((hazard) => hazard.type === 'flyer').length >= 24);

  const bareTrack = buildLevel('thrilling-spine', { flyers: false, mines: false });
  assert.deepEqual(bareTrack.hazardSettings, { flyers: false, mines: false });
  assert.deepEqual(bareTrack.hazards, []);
  assert.deepEqual(buildLevel().hazards, []);
  assert.deepEqual(level.hazardSettings, { flyers: true, mines: true });
});

test('builds the longer Thrilling Spine as a rideable bone coaster', () => {
  const spine = buildLevel('thrilling-spine');
  assert.equal(spine.id, 'thrilling-spine');
  assert.equal(spine.theme, 'mine');
  assert.equal(spine.coaster.id, 'spine-coaster');
  assert.equal(spine.tiles.length, ROWS);
  assert.equal(spine.cols, 480);
  assert.equal(spine.width, spine.cols * TILE);
  assert.ok(spine.width >= WIDTH * 2, 'the mine is much longer than Golden Gulch');
  for (const row of spine.tiles) {
    assert.equal(row.length, spine.cols);
    assert.equal(row.every((tile) => tile === '.'), true, 'the mine has no floor tiles');
  }

  const coaster = spine.coaster;
  assert.equal(coaster.w, 416, 'the platform is twice the original width');
  assert.ok(coaster.maxX > coaster.minX);
  assert.ok(coaster.minX >= 0);
  assert.ok(coaster.maxX + coaster.w <= spine.width);
  assert.ok(coaster.x >= coaster.minX && coaster.x <= coaster.maxX);
  assert.ok(coaster.speed >= 350, 'the ride is fast');
  assert.equal(spine.spawns.length, 2);
  for (const spawn of spine.spawns) {
    assert.ok(spawn.x >= coaster.x, 'rider starts over the cart');
    assert.ok(spawn.x + PLAYER.w <= coaster.x + coaster.w, 'rider starts over the cart');
    assert.equal(
      spawn.y + PLAYER.h,
      coasterSurfaceY(coaster, spawn.x + PLAYER.w / 2),
      'rider starts on the pitched cart deck'
    );
  }

  assert.ok(coaster.profile.points.length >= 14, 'the rail is a hand-authored profile');
  assert.equal(coaster.waves, undefined, 'the rail no longer uses a repeating sine wave');
  const deckSamples = Array.from({ length: 160 }, (_, i) =>
    coasterDeckY(coaster, coaster.minX + (i / 159) * (coaster.maxX - coaster.minX))
  );
  assert.ok(Math.max(...deckSamples) - Math.min(...deckSamples) > 150, 'the track has real drops');
  assert.ok(
    new Set(deckSamples.map((y) => y.toFixed(1))).size > 100,
    'the track does not repeat a single simple wave'
  );
  const trackAngles = Array.from({ length: 160 }, (_, i) =>
    Math.abs(coasterAngle(coaster, coaster.minX + (i / 159) * (coaster.maxX - coaster.minX)))
  );
  assert.ok(Math.max(...trackAngles) > 0.14, 'the rail still has visible ramps');

  assert.ok(spine.coins.length >= 170, 'the long mine has enough coins for a real race');
  assert.ok(spine.coins.length <= 230, 'coins are scattered rather than carpeting the track');
  assert.equal(new Set(spine.coins.map((coin) => coin.id)).size, spine.coins.length);
  const lifts = spine.coins.map((coin) => coasterDeckY(coaster, coin.x) - coin.y);
  assert.ok(lifts.filter((lift) => lift > 60).length >= 120, 'most coins need a jump');
  assert.ok(lifts.filter((lift) => lift <= 60).length >= 10, 'a few low coins stay collectable');
  assert.ok(new Set(lifts.map((lift) => Math.floor(lift / 15))).size >= 6, 'coin heights vary');
  for (const coin of spine.coins) {
    assert.ok(coin.tx >= 0 && coin.tx < spine.cols);
    assert.ok(coin.ty >= 0 && coin.ty < ROWS);
    const deck = coasterDeckY(coaster, coin.x);
    assert.ok(coin.y < deck - 40, `coin ${coin.id} hovers above the ride`);
    assert.ok(coin.y > deck - 145, `coin ${coin.id} stays reachable`);
    assert.equal(isSolidAt(spine, coin.tx, coin.ty), false, `coin ${coin.id} is reachable`);
  }
  const coinGaps = spine.coins.slice(1).map((coin, index) => coin.x - spine.coins[index].x);
  assert.ok(Math.max(...coinGaps) > 250, 'coin droughts break up the rhythm');
  assert.ok(Math.min(...coinGaps) < 50, 'some coins still sit close together');
  const coinsByX = new Map();
  for (const coin of spine.coins) {
    coinsByX.set(coin.x, (coinsByX.get(coin.x) ?? 0) + 1);
  }
  assert.ok(
    [...coinsByX.values()].filter((count) => count === 2).length >= 12,
    'two-row coin caches stand in for the reference platforms'
  );

  const flyers = spine.hazards.filter((hazard) => hazard.type === 'flyer');
  const mines = spine.hazards.filter((hazard) => hazard.type === 'mine');
  assert.ok(flyers.length >= 24, 'the mine has plenty of flying enemies');
  assert.ok(mines.length >= 8, 'the mine has low floating mines');
  for (const flyer of flyers) {
    assert.equal(flyer.w, 30);
    assert.equal(flyer.h, 22);
    assert.ok(flyer.baseX > coaster.minX && flyer.baseX < coaster.maxX);
    assert.ok(flyer.baseY < coasterDeckY(coaster, flyer.baseX), 'flyer hovers above the cart');
  }
  for (const mine of mines) {
    assert.equal(mine.w, 24);
    assert.equal(mine.h, 24);
    assert.ok(mine.baseX > coaster.minX && mine.baseX < coaster.maxX);
    assert.ok(mine.baseY > coasterDeckY(coaster, mine.baseX) - 55, 'mine floats low over the deck');
    assert.ok(mine.baseY < coasterDeckY(coaster, mine.baseX) - 20, 'mine leaves room to jump');
    assert.equal(
      flyers.some((flyer) => {
        const mineLeft = mine.baseX - mine.rangeX;
        const mineRight = mine.baseX + mine.rangeX + mine.w;
        const flyerLeft = flyer.baseX - flyer.rangeX;
        const flyerRight = flyer.baseX + flyer.rangeX + flyer.w;
        return flyerRight > mineLeft && flyerLeft < mineRight;
      }),
      false,
      `mine ${mine.id} is not stacked under a flyer patrol`
    );
  }

  // Cache columns must not sit under a patrol corridor: a player going for the
  // high row should never have to take a forced mine or flyer hit.
  const cacheColumns = [...new Set(
    spine.coins
      .filter((coin) => spine.coins.filter((other) => other.x === coin.x).length === 2)
      .map((coin) => coin.x)
  )].sort((a, b) => a - b);
  const cacheZones = [];
  for (const x of cacheColumns) {
    const zone = cacheZones[cacheZones.length - 1];
    if (zone && x - zone.end < 60) zone.end = x;
    else cacheZones.push({ start: x, end: x });
  }
  assert.equal(cacheZones.length, 5, 'five two-row caches');
  for (const hazard of spine.hazards) {
    const left = hazard.baseX - hazard.rangeX;
    const right = hazard.baseX + hazard.rangeX + hazard.w;
    for (const zone of cacheZones) {
      assert.ok(
        right <= zone.start - 32 || left >= zone.end + 32,
        `${hazard.id} leaves the cache at ${Math.round((zone.start + zone.end) / 2)} clear`
      );
    }
  }

  assert.equal(spine.blocks.length, 0);
  assert.equal(spine.grabPower, true, 'Thrilling Spine grab needs a glove');
  assert.equal(spine.powerups.length, 2, 'two Grab Gloves float on the rail');
  for (const power of spine.powerups) {
    assert.equal(power.type, 'grab');
    assert.equal(power.floating, true);
    assert.equal(power.y, coasterDeckY(spine.coaster, power.x) - 58, 'glove floats above the deck');
    assert.ok(power.x > spine.coaster.minX && power.x < spine.coaster.maxX);
    assert.ok(
      cacheZones.every((zone) => power.x < zone.start - 32 || power.x > zone.end + 32),
      `glove ${power.id} stays out of the coin caches`
    );
    assert.equal(spine.powerupById.get(power.id), power);
  }
  assert.equal(spine.springs.length, 0);
  assert.equal(spine.enemies.length, 0);
  assert.equal(spine.goalScore, 100);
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

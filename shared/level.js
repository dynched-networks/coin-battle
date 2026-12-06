/**
 * Course data shared by the server and the browser.
 *
 * Everything here is deterministic and side-effect-free so the server can validate
 * coin + block grabs against the exact same layout the client renders.
 */

export const TILE = 32;
export const ROWS = 16;
export const VIEW_COLS = 40;
export const VIEW_WIDTH = VIEW_COLS * TILE; // 1280, the scrolling viewport
export const COLS = 240;
export const WIDTH = COLS * TILE; // 7680
export const HEIGHT = ROWS * TILE; // 512
export const VIEW_HEIGHT = HEIGHT;

export const MATCH_SECONDS = 120;
export const MIN_GOAL_SCORE = 10;
export const MAX_GOAL_SCORE = 200;
export const MIN_MATCH_SECONDS = 30;
export const MAX_MATCH_SECONDS = 600;
export const COUNTDOWN_MS = 3200;
export const RESPAWN_DELAY_MS = 1500;
export const COIN_RESPAWN_MS = 7000;
export const BLOCK_COOLDOWN_MS = 8000;
export const BLOCK_REWARD = 3;
export const POWER_RESPAWN_MS = 18000;
export const MAX_PLAYERS = 2;
export const CLAIM_RADIUS = 130;
export const GRAB_RADIUS = 62;

export const POWER_TYPES = {
  sprint: {
    label: 'Sprint',
    short: 'SPD',
    color: '#ffd24d',
    durationMs: 9000,
    blurb: 'Run faster for nine seconds.',
  },
  shield: {
    label: 'Shield',
    short: 'SHD',
    color: '#6ee7ff',
    durationMs: 12000,
    blurb: 'Absorbs one grump hit.',
  },
  doubleJump: {
    label: 'Double Jump',
    short: '2X',
    color: '#ff9ff3',
    durationMs: 12000,
    blurb: 'Adds one extra jump in the air.',
  },
};

const TAU = Math.PI * 2;

/** Small deterministic RNG so both sides generate the exact same course. */
function makeRng(seed) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

const between = (rng, min, max) => min + rng() * (max - min);

export const DEFAULT_LEVEL_ID = 'golden-gulch';
export const LEVELS = {
  'golden-gulch': {
    id: 'golden-gulch',
    name: 'Golden Gulch',
    short: 'Mirrored meadow run',
    description:
      'Long mirrored meadow course with coin shelves, pipes, springs, and grumps.',
    theme: 'meadow',
    goalScore: 60,
  },
  'thrilling-spine': {
    id: 'thrilling-spine',
    name: 'Thrilling Spine',
    short: 'Runaway mine coaster',
    description:
      'A long, wavy mine coaster over a bottomless cavern. Leap for coin arcs, dodge flyers and throw your rival off the ride.',
    theme: 'mine',
    goalScore: 100,
  },
};
export const LEVEL_LIST = Object.values(LEVELS);

export function normalizeLevelId(value) {
  return typeof value === 'string' && LEVELS[value] ? value : DEFAULT_LEVEL_ID;
}

function clampWhole(value, fallback, min, max) {
  if (value === null || value === undefined) return fallback;
  if (typeof value === 'string' && value.trim() === '') return fallback;
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
}

/** Resolve host-picked rules to safe values, falling back to the course defaults. */
export function normalizeMatchSettings(settings = {}, levelId = DEFAULT_LEVEL_ID) {
  const meta = LEVELS[normalizeLevelId(levelId)];
  return {
    goalScore: clampWhole(settings.goalScore, meta.goalScore, MIN_GOAL_SCORE, MAX_GOAL_SCORE),
    matchSeconds: clampWhole(
      settings.matchSeconds,
      MATCH_SECONDS,
      MIN_MATCH_SECONDS,
      MAX_MATCH_SECONDS
    ),
  };
}

/** Deck height of the mine coaster at a given world x. */
export function coasterDeckY(coaster, x) {
  if (coaster.waves?.length) {
    let y = coaster.baseY;
    for (const wave of coaster.waves) {
      y += wave.amplitude * Math.sin(((x - coaster.minX) / wave.wavelength) * TAU + wave.phase);
    }
    return y;
  }
  const wavelength = coaster.wavelength || 1800;
  return (
    coaster.baseY +
    Math.sin(((x - coaster.minX) / wavelength) * TAU) * coaster.amplitude
  );
}

/** Pitch of the rail at a given world x. */
export function coasterAngle(coaster, x) {
  let slope = 0;
  if (coaster.waves?.length) {
    for (const wave of coaster.waves) {
      slope +=
        wave.amplitude *
        (TAU / wave.wavelength) *
        Math.cos(((x - coaster.minX) / wave.wavelength) * TAU + wave.phase);
    }
    return Math.atan(slope);
  }
  const wavelength = coaster.wavelength || 1800;
  slope =
    coaster.amplitude * (TAU / wavelength) *
    Math.cos(((x - coaster.minX) / wavelength) * TAU);
  return Math.atan(slope);
}

/** Rigid deck surface at a world x, using the cart's centre as the pivot. */
export function coasterSurfaceY(coaster, x) {
  const centerX = coaster.x + coaster.w / 2;
  return coaster.y + Math.tan(coasterAngle(coaster, centerX)) * (x - centerX);
}

/*
 * Tile legend
 *   .  air
 *   G  grass-capped ground
 *   D  dirt
 *   B  brick platform
 *   ?  coin block (solid, bump from below for +3)
 *   T  pipe rim
 *   P  pipe body
 *   S  spring pad (solid, bounces you high on landing)
 *
 * A half-course is built from three 40-tile sections: an opening run with a
 * low brick shelf, a pipe and a first pit; an inner run with a high shelf and
 * another pit; then a core run with two more gaps and spring pads. The second
 * half is a mirror of the first, so both spawns get the same route and the
 * centre meets itself across the seam.
 */
const SECTION_COLS = 40;
const CORE_START_COL = SECTION_COLS * 2;

const blankSection = () =>
  Array.from({ length: ROWS }, () => Array.from({ length: SECTION_COLS }, () => '.'));

const fill = (grid, ty, from, to, ch) => {
  for (let tx = from; tx <= to; tx++) grid[ty][tx] = ch;
};

const ground = (grid, from, to) => {
  fill(grid, 14, from, to, 'G');
  fill(grid, 15, from, to, 'D');
};

const rowsOf = (grid) => grid.map((row) => row.join(''));

const outer = blankSection();
ground(outer, 0, 27);
ground(outer, 31, 39);
fill(outer, 11, 8, 14, 'B');
fill(outer, 7, 10, 10, '?');
fill(outer, 7, 12, 12, '?');
fill(outer, 12, 20, 21, 'T');
fill(outer, 13, 20, 21, 'P');
fill(outer, 11, 33, 36, 'B');
fill(outer, 7, 35, 35, '?');

const inner = blankSection();
ground(inner, 0, 3);
ground(inner, 7, 29);
ground(inner, 33, 39);
fill(inner, 11, 8, 14, 'B');
fill(inner, 7, 10, 10, '?');
fill(inner, 7, 12, 12, '?');
fill(inner, 9, 15, 17, 'B');
fill(inner, 12, 17, 18, 'T');
fill(inner, 13, 17, 18, 'P');
fill(inner, 11, 22, 28, 'B');
fill(inner, 7, 24, 24, '?');
fill(inner, 7, 26, 26, '?');
fill(inner, 11, 34, 39, 'B');
fill(inner, 7, 36, 36, '?');
fill(inner, 7, 38, 38, '?');

const core = blankSection();
ground(core, 0, 7);
ground(core, 11, 21);
ground(core, 25, 39);
fill(core, 11, 2, 7, 'B');
fill(core, 7, 4, 4, '?');
fill(core, 7, 6, 6, '?');
fill(core, 10, 12, 17, 'B');
fill(core, 6, 13, 13, '?');
fill(core, 6, 15, 15, '?');
fill(core, 12, 19, 20, 'T');
fill(core, 13, 19, 20, 'P');
fill(core, 11, 26, 31, 'B');
fill(core, 7, 27, 27, '?');
fill(core, 7, 29, 29, '?');
fill(core, 9, 33, 37, 'B');
fill(core, 5, 34, 34, '?');
fill(core, 5, 36, 36, '?');
fill(core, 13, 11, 11, 'S');
fill(core, 13, 32, 32, 'S');

const OUTER_ROWS = rowsOf(outer);
const INNER_ROWS = rowsOf(inner);
const CORE_ROWS = rowsOf(core);
const HALF_MAP = OUTER_ROWS.map((row, ty) => row + INNER_ROWS[ty] + CORE_ROWS[ty]);
const MAP = HALF_MAP.map((row) => row + [...row].reverse().join(''));

// Coins for the left half; the right half is mirrored from these.
const LEFT_COINS = [
  { tx: 3, ty: 13 },
  { tx: 4, ty: 13 },
  { tx: 5, ty: 13 },
  { tx: 9, ty: 10 },
  { tx: 11, ty: 10 },
  { tx: 13, ty: 10 },
  { tx: 17, ty: 13 },
  { tx: 20, ty: 11 },
  { tx: 21, ty: 11 },
  { tx: 24, ty: 13 },
  { tx: 25, ty: 13 },
  { tx: 28, ty: 12 },
  { tx: 29, ty: 12 },
  { tx: 30, ty: 12 },
  { tx: 34, ty: 10 },
  { tx: 35, ty: 10 },
  { tx: 36, ty: 10 },
  { tx: 38, ty: 13 },
  { tx: 42, ty: 13 },
  { tx: 44, ty: 12 },
  { tx: 45, ty: 12 },
  { tx: 46, ty: 12 },
  { tx: 49, ty: 10 },
  { tx: 51, ty: 10 },
  { tx: 53, ty: 10 },
  { tx: 55, ty: 8 },
  { tx: 56, ty: 8 },
  { tx: 57, ty: 8 },
  { tx: 57, ty: 11 },
  { tx: 58, ty: 11 },
  { tx: 60, ty: 13 },
  { tx: 63, ty: 10 },
  { tx: 65, ty: 10 },
  { tx: 67, ty: 10 },
  { tx: 70, ty: 12 },
  { tx: 71, ty: 12 },
  { tx: 72, ty: 12 },
  { tx: 75, ty: 10 },
  { tx: 77, ty: 10 },
  { tx: 79, ty: 10 },
  { tx: 2, ty: 13 },
  { tx: 3, ty: 13 },
  { tx: 5, ty: 9 },
  { tx: 6, ty: 9 },
  { tx: 9, ty: 12 },
  { tx: 10, ty: 12 },
  { tx: 13, ty: 9 },
  { tx: 14, ty: 9 },
  { tx: 16, ty: 9 },
  { tx: 19, ty: 11 },
  { tx: 20, ty: 11 },
  { tx: 23, ty: 12 },
  { tx: 24, ty: 12 },
  { tx: 27, ty: 8 },
  { tx: 28, ty: 8 },
  { tx: 30, ty: 8 },
  { tx: 34, ty: 8 },
  { tx: 35, ty: 8 },
  { tx: 36, ty: 8 },
  { tx: 38, ty: 13 },
];

export const SOLID_TILES = new Set(['G', 'D', 'B', '?', 'T', 'P', 'S']);
export const isSolidChar = (ch) => SOLID_TILES.has(ch);

export const PLAYER = { w: 30, h: 48 };
export const ENEMY_W = 26;
export const ENEMY_H = 24;

export const SPAWNS = [
  { x: 48, y: 14 * TILE - PLAYER.h },
  { x: WIDTH - 48 - PLAYER.w, y: 14 * TILE - PLAYER.h },
];

// Patrols for the left half. Right-half patrols are mirrored in buildLevel().
const LEFT_ENEMIES = [
  { minX: 15 * TILE + 10, maxX: 19 * TILE - 10, top: 14 * TILE, startX: 16 * TILE, dir: 1, speed: 48 },
  { minX: 9 * TILE + 10, maxX: 13 * TILE - 10, top: 11 * TILE, startX: 10 * TILE, dir: -1, speed: 44 },
  { minX: 32 * TILE + 10, maxX: 38 * TILE - 10, top: 14 * TILE, startX: 35 * TILE, dir: -1, speed: 50 },
  { minX: 48 * TILE + 10, maxX: 55 * TILE - 10, top: 14 * TILE, startX: 50 * TILE, dir: 1, speed: 46 },
  { minX: 48 * TILE + 10, maxX: 54 * TILE - 10, top: 11 * TILE, startX: 49 * TILE, dir: -1, speed: 42 },
  { minX: 62 * TILE + 10, maxX: 69 * TILE - 10, top: 14 * TILE, startX: 64 * TILE, dir: 1, speed: 52 },
  { minX: 75 * TILE + 10, maxX: 79 * TILE - 10, top: 11 * TILE, startX: 76 * TILE, dir: -1, speed: 44 },
  { minX: (CORE_START_COL + 12) * TILE + 10, maxX: (CORE_START_COL + 18) * TILE - 10, top: 14 * TILE, startX: (CORE_START_COL + 13) * TILE, dir: 1, speed: 50 },
  { minX: (CORE_START_COL + 12) * TILE + 10, maxX: (CORE_START_COL + 17) * TILE - 10, top: 10 * TILE, startX: (CORE_START_COL + 14) * TILE, dir: -1, speed: 42 },
  { minX: (CORE_START_COL + 25) * TILE + 10, maxX: (CORE_START_COL + 31) * TILE - 10, top: 14 * TILE, startX: (CORE_START_COL + 28) * TILE, dir: -1, speed: 52 },
  { minX: (CORE_START_COL + 33) * TILE + 10, maxX: (CORE_START_COL + 37) * TILE - 10, top: 9 * TILE, startX: (CORE_START_COL + 34) * TILE, dir: 1, speed: 40 },
];

// Power-ups for the left half. Each lives in one of the gold ? blocks;
// right-half pickups are mirrored in buildLevel().
const LEFT_POWERUPS = [
  { tx: 10, ty: 7, type: 'sprint' },
  { tx: SECTION_COLS + 24, ty: 7, type: 'shield' },
  { tx: CORE_START_COL + 27, ty: 7, type: 'doubleJump' },
];

/** Built Golden Gulch: tiles, coins, coin blocks, power-ups, springs and patrols. */
function buildGoldenGulch() {
  const tiles = MAP.map((row, y) => {
    if (row.length !== COLS) {
      throw new Error(`Level row ${y} is ${row.length} columns, expected ${COLS}`);
    }
    return row.split('');
  });
  if (tiles.length !== ROWS) {
    throw new Error(`Level has ${tiles.length} rows, expected ${ROWS}`);
  }

  const coins = [];
  const addCoin = (tx, ty) => {
    coins.push({
      id: `c${coins.length}`,
      tx,
      ty,
      x: tx * TILE + TILE / 2,
      y: ty * TILE + TILE / 2,
    });
  };
  for (const spot of LEFT_COINS) {
    addCoin(spot.tx, spot.ty);
    addCoin(COLS - 1 - spot.tx, spot.ty);
  }

  const powerups = [];
  const addPower = (tx, ty, type) => {
    const meta = POWER_TYPES[type];
    powerups.push({
      id: `p${powerups.length}`,
      blockId: `b${tx}-${ty}`,
      tx,
      ty,
      type,
      label: meta.label,
      color: meta.color,
      durationMs: meta.durationMs,
      blockY: ty * TILE + TILE / 2,
      // Released item rests just above the ? block.
      x: tx * TILE + TILE / 2,
      y: ty * TILE - 24,
    });
  };
  for (const spot of LEFT_POWERUPS) {
    addPower(spot.tx, spot.ty, spot.type);
    addPower(COLS - 1 - spot.tx, spot.ty, spot.type);
  }

  const springs = [];
  for (let ty = 0; ty < ROWS; ty++) {
    for (let tx = 0; tx < COLS; tx++) {
      if (tiles[ty][tx] !== 'S') continue;
      springs.push({
        id: `s${tx}-${ty}`,
        tx,
        ty,
        x: tx * TILE + TILE / 2,
        y: ty * TILE + TILE / 2,
      });
    }
  }

  const blocks = [];
  for (let ty = 0; ty < ROWS; ty++) {
    for (let tx = 0; tx < COLS; tx++) {
      if (tiles[ty][tx] === '?') {
        blocks.push({
          id: `b${tx}-${ty}`,
          tx,
          ty,
          x: tx * TILE + TILE / 2,
          y: ty * TILE + TILE / 2,
        });
      }
    }
  }

  const mirroredEnemies = LEFT_ENEMIES.map((enemy) => ({
    minX: WIDTH - enemy.maxX,
    maxX: WIDTH - enemy.minX,
    top: enemy.top,
    startX: WIDTH - enemy.startX - ENEMY_W,
    dir: -enemy.dir,
    speed: enemy.speed,
  }));
  const enemies = [...LEFT_ENEMIES, ...mirroredEnemies].map((enemy, i) => ({
    ...enemy,
    id: `e${i}`,
  }));

  return {
    id: 'golden-gulch',
    name: LEVELS['golden-gulch'].name,
    theme: LEVELS['golden-gulch'].theme,
    tiles,
    coins,
    blocks,
    powerups,
    springs,
    enemies,
    hazards: [],
    spawns: SPAWNS,
    coaster: null,
    width: WIDTH,
    cols: COLS,
    goalScore: LEVELS['golden-gulch'].goalScore,
    coinById: new Map(coins.map((c) => [c.id, c])),
    blockById: new Map(blocks.map((b) => [b.id, b])),
    powerupById: new Map(powerups.map((p) => [p.id, p])),
    powerupByBlockId: new Map(powerups.map((p) => [p.blockId, p])),
  };
}

/**
 * Thrilling Spine: a long, bottomless mine with one fast coaster and flyers.
 * The cart is the only platform, so a throw over the side is a real setback.
 */
function buildThrillingSpine() {
  const cols = 480;
  const width = cols * TILE;
  const tiles = Array.from({ length: ROWS }, () => Array.from({ length: cols }, () => '.'));
  const coaster = {
    id: 'spine-coaster',
    x: 260,
    y: 10 * TILE,
    w: 416,
    h: 18,
    minX: 260,
    maxX: width - 260 - 416,
    speed: 430,
    baseY: 10 * TILE,
    waves: [
      { amplitude: 24, wavelength: 2100, phase: 0.45 },
      { amplitude: 14, wavelength: 3400, phase: 2.2 },
      { amplitude: 8, wavelength: 5300, phase: 4.1 },
    ],
  };
  coaster.y = coasterDeckY(coaster, coaster.x + coaster.w / 2);
  const spawns = [
    { x: coaster.x + 34 },
    { x: coaster.x + coaster.w - 34 - PLAYER.w },
  ].map((spawn) => ({
    ...spawn,
    y: coasterSurfaceY(coaster, spawn.x + PLAYER.w / 2) - PLAYER.h,
  }));

  const coins = [];
  const addCoin = (x, y) => {
    coins.push({
      id: `c${coins.length}`,
      tx: Math.floor(x / TILE),
      ty: Math.floor(y / TILE),
      x,
      y,
    });
  };

  // Irregular clusters replace the old metronomic five-coin arcs. Some sit
  // low over the deck, some arc high, and the gaps jump around.
  const coinRng = makeRng(0xc01f5eed);
  for (let cursor = coaster.minX + 160; cursor < coaster.maxX + coaster.w - 160; ) {
    const count = 4 + Math.floor(coinRng() * 6);
    const spacing = between(coinRng, 26, 46);
    const clusterSpan = (count - 1) * spacing;
    if (cursor + clusterSpan > coaster.maxX + coaster.w - 160) break;
    const style = coinRng();
    const baseLift = between(coinRng, 52, 92);
    const arc = between(coinRng, 26, 58);
    for (let i = 0; i < count; i++) {
      const x = cursor + i * spacing;
      const deck = coasterDeckY(coaster, x);
      let lift;
      if (style < 0.55) {
        lift = baseLift + Math.sin((i / Math.max(1, count - 1)) * Math.PI) * arc;
      } else if (style < 0.8) {
        lift = baseLift + between(coinRng, -16, 20);
      } else {
        lift = baseLift + (i % 2 === 0 ? between(coinRng, 8, 22) : between(coinRng, 48, 86));
      }
      lift += between(coinRng, -9, 9);
      if (coinRng() < 0.09) lift += 24;
      addCoin(x, deck - Math.max(46, Math.min(138, lift)));
    }
    cursor += clusterSpan + between(coinRng, 52, 142);
  }

  const hazards = [];
  const hazardRng = makeRng(0x5ca1ab1e);
  let hazardId = 0;
  for (
    let x = coaster.minX + 430;
    x < coaster.maxX + coaster.w - 120;
    x += between(hazardRng, 320, 690)
  ) {
    const deck = coasterDeckY(coaster, x);
    hazards.push({
      id: `f${hazardId++}`,
      type: 'flyer',
      baseX: x,
      baseY: deck - between(hazardRng, 62, 158),
      x,
      y: 0,
      w: 30,
      h: 22,
      rangeX: between(hazardRng, 32, 82),
      rangeY: between(hazardRng, 18, 58),
      speed: between(hazardRng, 0.95, 1.75),
      phase: between(hazardRng, 0, TAU),
    });
  }

  // Low floating mines force a timed jump without blocking the cart itself.
  for (
    let x = coaster.minX + 940;
    x < coaster.maxX - 140;
    x += between(hazardRng, 850, 1500)
  ) {
    const deck = coasterDeckY(coaster, x);
    hazards.push({
      id: `m${hazardId++}`,
      type: 'mine',
      baseX: x,
      baseY: deck - 36,
      x,
      y: 0,
      w: 24,
      h: 24,
      rangeX: between(hazardRng, 4, 14),
      rangeY: between(hazardRng, 3, 8),
      speed: between(hazardRng, 1.2, 1.9),
      phase: between(hazardRng, 0, TAU),
    });
  }
  for (const hazard of hazards) hazard.y = hazard.baseY;

  return {
    id: 'thrilling-spine',
    name: LEVELS['thrilling-spine'].name,
    theme: LEVELS['thrilling-spine'].theme,
    tiles,
    coins,
    blocks: [],
    powerups: [],
    springs: [],
    enemies: [],
    hazards,
    spawns,
    coaster,
    width,
    cols,
    goalScore: LEVELS['thrilling-spine'].goalScore,
    coinById: new Map(coins.map((c) => [c.id, c])),
    blockById: new Map(),
    powerupById: new Map(),
    powerupByBlockId: new Map(),
  };
}

export function buildLevel(levelId = DEFAULT_LEVEL_ID) {
  return normalizeLevelId(levelId) === 'thrilling-spine'
    ? buildThrillingSpine()
    : buildGoldenGulch();
}

/** Is the tile at tx/ty solid? Outside the map counts as empty. */
export function isSolidAt(level, tx, ty) {
  if (tx < 0 || ty < 0 || ty >= ROWS) return false;
  const row = level.tiles[ty];
  if (!row || tx >= row.length) return false;
  return isSolidChar(row[tx]);
}

/**
 * Golden Gulch — the single course used by both the server and the browser.
 *
 * Everything here is deterministic and side-effect free so the server can
 * validate coin + block grabs against the exact same layout the client renders.
 *
 * The course is 160 tiles wide (four screens) and mirrored around the middle.
 * Each player starts at an outer end and can explore toward the centre; the
 * mirrored layout keeps the two halves equally generous.
 */

export const TILE = 32;
export const ROWS = 16;
export const VIEW_COLS = 40;
export const VIEW_WIDTH = VIEW_COLS * TILE; // 1280, the scrolling viewport
export const COLS = 160;
export const WIDTH = COLS * TILE; // 5120
export const HEIGHT = ROWS * TILE; // 512
export const VIEW_HEIGHT = HEIGHT;

export const MATCH_SECONDS = 90;
export const COUNTDOWN_MS = 3200;
export const COIN_RESPAWN_MS = 7000;
export const BLOCK_COOLDOWN_MS = 8000;
export const BLOCK_REWARD = 3;
export const MAX_PLAYERS = 2;
export const CLAIM_RADIUS = 130;

/*
 * Tile legend
 *   .  air
 *   G  grass-capped ground
 *   D  dirt
 *   B  brick platform
 *   ?  coin block (solid, bump from below for +3)
 *   T  pipe rim
 *   P  pipe body
 *
 * A half-course is built from two 40-tile sections: an opening run with a low
 * brick shelf, a pipe and a first pit, then an inner run with a high shelf,
 * another pit and a raised centre bridge. The second half is a mirror of the
 * first, so both spawns get the same route and the centre bridge meets itself
 * across the seam.
 */
const SECTION_COLS = 40;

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

const OUTER_ROWS = rowsOf(outer);
const INNER_ROWS = rowsOf(inner);
const HALF_MAP = OUTER_ROWS.map((row, ty) => row + INNER_ROWS[ty]);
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
];

export const SOLID_TILES = new Set(['G', 'D', 'B', '?', 'T', 'P']);
export const isSolidChar = (ch) => SOLID_TILES.has(ch);

export const PLAYER = { w: 30, h: 48 };
export const ENEMY_W = 26;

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
];

/** Built level data: tiles, coins, coin blocks, enemy patrols. */
export function buildLevel() {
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
    tiles,
    coins,
    blocks,
    enemies,
    coinById: new Map(coins.map((c) => [c.id, c])),
    blockById: new Map(blocks.map((b) => [b.id, b])),
  };
}

/** Is the tile at tx/ty solid? Outside the map counts as empty. */
export function isSolidAt(level, tx, ty) {
  if (tx < 0 || tx >= COLS || ty < 0 || ty >= ROWS) return false;
  return isSolidChar(level.tiles[ty][tx]);
}

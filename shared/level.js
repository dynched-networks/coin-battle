/**
 * Golden Gulch — the single arena used by both the server and the browser.
 *
 * Everything here is deterministic and side-effect free so the server can
 * validate coin + block grabs against the exact same layout the client renders.
 */

export const TILE = 32;
export const COLS = 40;
export const ROWS = 16;
export const WIDTH = COLS * TILE; // 1280
export const HEIGHT = ROWS * TILE; // 512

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
 * Layout is mirrored around the centre column, with a raised brick bridge in
 * the middle that can only be reached by hopping the side platforms. The two
 * blocks over the bridge are a launchpad for the high coins. The four-tile dip
 * in the middle of the floor hides two easy coins.
 */
const MAP = [
  '........................................',
  '........................................',
  '........................................',
  '........................................',
  '........................................',
  '........................................',
  '........................................',
  '.......??.........?..?.........??.......',
  '........................................',
  '........................................',
  '.....BBBBBBBB...BBBBBBBB...BBBBBBBB.....',
  '........................................',
  '...TT..............................TT...',
  '...PP..............................PP...',
  'GGGGGGGGGGGGGGGGGG....GGGGGGGGGGGGGGGGGG',
  'DDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDD',
];

// Coins on the left half are mirrored to the right so both spawns are equal.
const LEFT_COINS = [
  { tx: 3, ty: 11 },
  { tx: 4, ty: 11 },
  { tx: 7, ty: 13 },
  { tx: 10, ty: 13 },
  { tx: 14, ty: 13 },
  { tx: 6, ty: 9 },
  { tx: 9, ty: 9 },
  { tx: 12, ty: 9 },
];

// Centre coins are contested by both players.
const CENTER_COINS = [
  { tx: 17, ty: 9 },
  { tx: 19, ty: 9 },
  { tx: 22, ty: 9 },
  { tx: 19, ty: 13 },
  { tx: 20, ty: 13 },
  { tx: 18, ty: 3 },
  { tx: 21, ty: 3 },
];

export const SOLID_TILES = new Set(['G', 'D', 'B', '?', 'T', 'P']);
export const isSolidChar = (ch) => SOLID_TILES.has(ch);

export const PLAYER = { w: 30, h: 48 };

export const SPAWNS = [
  { x: 48, y: 14 * TILE - PLAYER.h },
  { x: WIDTH - 48 - PLAYER.w, y: 14 * TILE - PLAYER.h },
];

// Ground/prop positions measured in pixels, feet on top of the surface.
export const ENEMY_PATROLS = [
  { minX: 5 * TILE + 10, maxX: 13 * TILE - 10, top: 10 * TILE, startX: 7 * TILE, dir: 1, speed: 46 },
  { minX: 27 * TILE + 10, maxX: 35 * TILE - 10, top: 10 * TILE, startX: 32 * TILE, dir: -1, speed: 46 },
  { minX: 14 * TILE + 10, maxX: 18 * TILE - 10, top: 14 * TILE, startX: 15 * TILE, dir: 1, speed: 55 },
  { minX: 22 * TILE + 10, maxX: 26 * TILE - 10, top: 14 * TILE, startX: 25 * TILE, dir: -1, speed: 55 },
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
  for (const spot of CENTER_COINS) addCoin(spot.tx, spot.ty);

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

  return {
    tiles,
    coins,
    blocks,
    enemies: ENEMY_PATROLS.map((e, i) => ({ ...e, id: `e${i}` })),
    coinById: new Map(coins.map((c) => [c.id, c])),
    blockById: new Map(blocks.map((b) => [b.id, b])),
  };
}

/** Is the tile at tx/ty solid? Outside the map counts as empty. */
export function isSolidAt(level, tx, ty) {
  if (tx < 0 || tx >= COLS || ty < 0 || ty >= ROWS) return false;
  return isSolidChar(level.tiles[ty][tx]);
}

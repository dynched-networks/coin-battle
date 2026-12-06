/**
 * Canvas renderer. Everything is drawn with simple shapes, so the game needs no
 * image assets and stays sharp at any canvas size.
 */

import {
  TILE,
  COLS,
  ROWS,
  WIDTH,
  HEIGHT,
  VIEW_WIDTH,
  POWER_TYPES,
  GRAB_RADIUS,
  coasterAngle,
  coasterDeckY,
} from '../shared/level.js';

const TAU = Math.PI * 2;

const PALETTES = [
  {
    suit: '#2ec4b6',
    suitDark: '#177f76',
    suitLight: '#9df7ec',
    cap: '#20b3a6',
    scarf: '#ffd23f',
    boot: '#123b46',
    skin: '#ffd6a5',
  },
  {
    suit: '#ff6b6b',
    suitDark: '#b84646',
    suitLight: '#ffc4bc',
    cap: '#e85858',
    scarf: '#ffd23f',
    boot: '#4a1d22',
    skin: '#f7c996',
  },
];

function roundedPath(ctx, x, y, w, h, r) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function hash(x, y) {
  let n = x * 374761393 + y * 668265263;
  n = (n ^ (n >> 13)) * 1274126177;
  return ((n ^ (n >> 16)) >>> 0) / 4294967295;
}

function drawStar(ctx, x, y, radius, color) {
  ctx.save();
  ctx.fillStyle = color;
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const angle = (i * Math.PI) / 4 - Math.PI / 2;
    const r = i % 2 === 0 ? radius : radius * 0.42;
    const px = x + Math.cos(angle) * r;
    const py = y + Math.sin(angle) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

export class Renderer {
  constructor(canvas, level) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.level = level;
    this.width = level.width ?? WIDTH;
    this.scale = 1;
    this.backdrop = this.buildBackdrop();
    this.resize = this.resize.bind(this);
    window.addEventListener('resize', this.resize);
    if ('ResizeObserver' in window) {
      this.observer = new ResizeObserver(this.resize);
      this.observer.observe(canvas);
    }
    this.resize();
  }

  destroy() {
    window.removeEventListener('resize', this.resize);
    this.observer?.disconnect();
  }

  resize() {
    const rect = this.canvas.getBoundingClientRect();
    const cssWidth = rect.width || VIEW_WIDTH;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const scale = (cssWidth * dpr) / VIEW_WIDTH;
    const width = Math.max(1, Math.round(VIEW_WIDTH * scale));
    const height = Math.max(1, Math.round((width * HEIGHT) / VIEW_WIDTH));
    if (this.canvas.width !== width || this.canvas.height !== height) {
      this.canvas.width = width;
      this.canvas.height = height;
    }
    this.scale = width / VIEW_WIDTH;
  }

  // -------------------------------------------------------------------------
  // Static background
  // -------------------------------------------------------------------------

  buildBackdrop() {
    if (this.level.theme === 'mine') return this.buildMineBackdrop();

    const canvas = document.createElement('canvas');
    canvas.width = WIDTH;
    canvas.height = HEIGHT;
    const g = canvas.getContext('2d');

    const sky = g.createLinearGradient(0, 0, 0, HEIGHT);
    sky.addColorStop(0, '#4a9fe0');
    sky.addColorStop(0.42, '#7cc8f5');
    sky.addColorStop(0.78, '#c5ecff');
    sky.addColorStop(1, '#e9fbff');
    g.fillStyle = sky;
    g.fillRect(0, 0, WIDTH, HEIGHT);

    for (let x = 120; x < WIDTH; x += 360) {
      const i = Math.round(x / 360);
      this.drawCloud(g, x, 52 + (i % 4) * 34, 0.6 + (i % 3) * 0.16, 0.7 + (i % 2) * 0.12);
    }
    for (let x = 300; x < WIDTH; x += 520) {
      const i = Math.round(x / 520);
      this.drawCloud(g, x, 168 + (i % 3) * 22, 0.42 + (i % 2) * 0.12, 0.5);
    }

    // Distant hills
    this.drawHillBand(g, 452, 210, '#8fd39f', 0.55);
    this.drawHillBand(g, 462, 165, '#77c489', 0.7);
    this.drawHillBand(g, 470, 118, '#5fb273', 0.85);

    // Bushes tucked behind the ground
    for (let x = 36; x < WIDTH; x += 96) {
      const r = 22 + (x % 5) * 2;
      g.fillStyle = '#3f9e56';
      g.beginPath();
      g.arc(x, 452, r, Math.PI, 0);
      g.arc(x + r * 0.8, 452, r * 0.7, Math.PI, 0);
      g.fill();
      g.fillStyle = '#54bb67';
      g.beginPath();
      g.arc(x - r * 0.25, 448, r * 0.62, Math.PI, 0);
      g.fill();
    }

    // Give the central floor dip a dirt backdrop so it reads as a recess
    // instead of a hole showing the bushes behind it.
    for (let tx = 0; tx < COLS; tx++) {
      if (this.level.tiles[14][tx] !== '.' || this.level.tiles[15][tx] === '.') continue;
      const px = tx * TILE;
      const pit = g.createLinearGradient(0, 14 * TILE, 0, 15 * TILE);
      pit.addColorStop(0, '#38200f');
      pit.addColorStop(0.55, '#573019');
      pit.addColorStop(1, '#7b4927');
      g.fillStyle = pit;
      g.fillRect(px, 14 * TILE, TILE, TILE);
      g.fillStyle = 'rgba(0, 0, 0, 0.38)';
      g.fillRect(px, 14 * TILE, TILE, 7);
      g.fillStyle = 'rgba(255, 255, 255, 0.07)';
      g.fillRect(px, 14 * TILE + 7, 2, TILE - 7);
      g.fillStyle = '#3f2412';
      g.fillRect(px + 8, 14 * TILE + 17, 4, 3);
      g.fillRect(px + 21, 14 * TILE + 24, 5, 3);
    }

    // Real pits: both floor rows are missing, so give the gap a dark chasm.
    for (let tx = 0; tx < COLS; tx++) {
      if (this.level.tiles[14][tx] !== '.' || this.level.tiles[15][tx] !== '.') continue;
      const px = tx * TILE;
      const chasm = g.createLinearGradient(0, 14 * TILE, 0, HEIGHT);
      chasm.addColorStop(0, '#1b1009');
      chasm.addColorStop(0.45, '#2e190d');
      chasm.addColorStop(1, '#120a06');
      g.fillStyle = chasm;
      g.fillRect(px, 14 * TILE, TILE, HEIGHT - 14 * TILE);
      g.fillStyle = 'rgba(255, 255, 255, 0.06)';
      g.fillRect(px, 14 * TILE, TILE, 2);
      g.fillStyle = 'rgba(0, 0, 0, 0.35)';
      g.fillRect(px, 14 * TILE, 3, HEIGHT - 14 * TILE);
    }

    for (let ty = 0; ty < ROWS; ty++) {
      for (let tx = 0; tx < COLS; tx++) {
        const tile = this.level.tiles[ty][tx];
        if (tile === '.' || tile === '?' || tile === 'S') continue;
        const x = tx * TILE;
        const y = ty * TILE;
        if (tile === 'G' || tile === 'D') this.drawGround(g, x, y, tx, ty, tile === 'G');
        else if (tile === 'B') this.drawBrick(g, x, y, tx, ty);
        else if (tile === 'T' || tile === 'P') this.drawPipe(g, x, y, tx, ty, tile === 'T');
      }
    }

    return canvas;
  }

  buildMineBackdrop() {
    const width = this.width;
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = HEIGHT;
    const g = canvas.getContext('2d');

    const cave = g.createLinearGradient(0, 0, 0, HEIGHT);
    cave.addColorStop(0, '#120d1c');
    cave.addColorStop(0.3, '#27162f');
    cave.addColorStop(0.58, '#4a2940');
    cave.addColorStop(0.82, '#2a1725');
    cave.addColorStop(1, '#100b12');
    g.fillStyle = cave;
    g.fillRect(0, 0, width, HEIGHT);

    // Warm pockets of lantern light keep the long cavern from going flat.
    for (let x = 180; x < width; x += 540) {
      const glow = g.createRadialGradient(x, 300, 20, x, 300, 220);
      glow.addColorStop(0, 'rgba(255, 155, 92, 0.16)');
      glow.addColorStop(0.55, 'rgba(204, 74, 118, 0.08)');
      glow.addColorStop(1, 'rgba(20, 8, 22, 0)');
      g.fillStyle = glow;
      g.fillRect(x - 230, 70, 460, 430);
    }

    // Stalactites and stalagmites.
    for (let x = 0; x < width; x += 58) {
      const h = 24 + hash(x, 11) * 58;
      g.fillStyle = x % 116 === 0 ? '#1b1124' : '#21142b';
      g.beginPath();
      g.moveTo(x, 0);
      g.lineTo(x + 34, 0);
      g.lineTo(x + 17, h);
      g.closePath();
      g.fill();
    }
    for (let x = 28; x < width; x += 74) {
      const h = 20 + hash(x, 31) * 50;
      g.fillStyle = '#180e1d';
      g.beginPath();
      g.moveTo(x, HEIGHT);
      g.lineTo(x + 36, HEIGHT);
      g.lineTo(x + 18, HEIGHT - h);
      g.closePath();
      g.fill();
    }

    // Crystals in the rock face.
    for (let x = 94; x < width; x += 192) {
      const y = 170 + hash(x, 5) * 220;
      const color = x % 384 === 94 ? '#7ef0ff' : '#ff8bd4';
      g.save();
      g.globalAlpha = 0.38;
      g.fillStyle = color;
      g.beginPath();
      g.moveTo(x, y - 14);
      g.lineTo(x + 8, y);
      g.lineTo(x, y + 16);
      g.lineTo(x - 8, y);
      g.closePath();
      g.fill();
      g.restore();
      g.fillStyle = 'rgba(255, 255, 255, 0.18)';
      g.fillRect(x - 1, y - 10, 2, 12);
    }

    // A faint haze over the drop.
    const haze = g.createLinearGradient(0, 360, 0, HEIGHT);
    haze.addColorStop(0, 'rgba(255, 143, 176, 0)');
    haze.addColorStop(1, 'rgba(255, 143, 176, 0.08)');
    g.fillStyle = haze;
    g.fillRect(0, 360, width, HEIGHT - 360);

    this.drawCoasterTrack(g);

    const vignette = g.createLinearGradient(0, 0, 0, HEIGHT);
    vignette.addColorStop(0, 'rgba(0, 0, 0, 0.4)');
    vignette.addColorStop(0.22, 'rgba(0, 0, 0, 0)');
    vignette.addColorStop(0.8, 'rgba(0, 0, 0, 0)');
    vignette.addColorStop(1, 'rgba(0, 0, 0, 0.5)');
    g.fillStyle = vignette;
    g.fillRect(0, 0, width, HEIGHT);

    return canvas;
  }

  drawCoasterTrack(g) {
    const coaster = this.level.coaster;
    if (!coaster) return;
    const left = coaster.minX - 100;
    const right = coaster.maxX + coaster.w + 100;
    const railY = (x) => coasterDeckY(coaster, x) + coaster.h + 8;
    const strokePath = (offset, style, lineWidth) => {
      g.strokeStyle = style;
      g.lineWidth = lineWidth;
      g.beginPath();
      for (let x = left; x <= right; x += 12) {
        const y = railY(x) + offset;
        if (x === left) g.moveTo(x, y);
        else g.lineTo(x, y);
      }
      g.stroke();
    };

    g.save();
    g.lineCap = 'round';
    g.lineJoin = 'round';
    strokePath(0, 'rgba(255, 167, 94, 0.14)', 14);
    strokePath(0, '#45303f', 4);

    g.strokeStyle = '#6f5364';
    g.lineWidth = 2;
    for (let x = left; x <= right; x += 30) {
      const y = railY(x);
      g.beginPath();
      g.moveTo(x, y - 6);
      g.lineTo(x + 9, y + 9);
      g.stroke();
    }

    strokePath(-5, '#cfdbe8', 2.2);
    strokePath(3, '#cfdbe8', 2.2);
    strokePath(-5, 'rgba(255, 255, 255, 0.32)', 1);
    g.restore();
  }

  drawCoaster(ctx, game) {
    const coaster = game.coaster;
    if (!coaster) return;
    const { x, y, w, h } = coaster;
    const centerX = x + w / 2;
    const angle = coasterAngle(coaster, centerX);

    ctx.save();
    ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
    ctx.beginPath();
    ctx.ellipse(centerX, y + h + 17, w * 0.48, 8, 0, 0, TAU);
    ctx.fill();

    // The whole cart pitches with the rail so its deck stays on the track.
    ctx.translate(centerX, y + h / 2);
    ctx.rotate(angle);
    const left = -w / 2;
    const top = -h / 2;

    const body = ctx.createLinearGradient(0, top, 0, top + h);
    body.addColorStop(0, '#c76a43');
    body.addColorStop(0.45, '#8c3d2c');
    body.addColorStop(1, '#3d1b20');
    ctx.fillStyle = body;
    roundedPath(ctx, left, top, w, h, 6);
    ctx.fill();
    ctx.strokeStyle = '#2a1118';
    ctx.lineWidth = 2.5;
    ctx.stroke();

    // Planks along the side of the cart.
    ctx.strokeStyle = 'rgba(255, 197, 126, 0.22)';
    ctx.lineWidth = 1.5;
    for (let px = left + 16; px < left + w - 10; px += 24) {
      ctx.beginPath();
      ctx.moveTo(px, top + 3);
      ctx.lineTo(px, top + h - 3);
      ctx.stroke();
    }

    ctx.fillStyle = 'rgba(255, 255, 255, 0.18)';
    roundedPath(ctx, left + 6, top + 2, w - 12, 4, 2);
    ctx.fill();

    // Headlamp and its glow face the direction of travel.
    const front = coaster.dir >= 0 ? left + w - 14 : left + 14;
    const lamp = ctx.createRadialGradient(front, top + 7, 1, front, top + 7, 34);
    lamp.addColorStop(0, 'rgba(255, 238, 173, 0.75)');
    lamp.addColorStop(1, 'rgba(255, 238, 173, 0)');
    ctx.fillStyle = lamp;
    ctx.beginPath();
    ctx.arc(front, top + 7, 34, 0, TAU);
    ctx.fill();
    ctx.fillStyle = '#ffe8a0';
    ctx.beginPath();
    ctx.arc(front, top + 7, 4.5, 0, TAU);
    ctx.fill();

    for (const wheelX of [left + 32, left + w - 32]) {
      const wheelY = top + h + 7;
      ctx.fillStyle = '#1b1118';
      ctx.beginPath();
      ctx.arc(wheelX, wheelY, 9, 0, TAU);
      ctx.fill();
      ctx.strokeStyle = '#6c5866';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.fillStyle = '#a58a94';
      ctx.beginPath();
      ctx.arc(wheelX, wheelY, 3, 0, TAU);
      ctx.fill();
    }

    ctx.restore();
  }

  drawCloud(g, x, y, scale, alpha) {
    g.save();
    g.globalAlpha = alpha;
    g.fillStyle = '#ffffff';
    g.beginPath();
    g.arc(x, y, 26 * scale, 0, TAU);
    g.arc(x + 30 * scale, y - 12 * scale, 32 * scale, 0, TAU);
    g.arc(x + 66 * scale, y + 2 * scale, 24 * scale, 0, TAU);
    g.arc(x + 34 * scale, y + 12 * scale, 24 * scale, 0, TAU);
    g.fill();
    g.globalAlpha = alpha * 0.5;
    g.fillStyle = '#d9f0ff';
    g.beginPath();
    g.arc(x + 36 * scale, y + 16 * scale, 22 * scale, 0, TAU);
    g.fill();
    g.restore();
  }

  drawHillBand(g, baseY, height, color, alpha) {
    g.save();
    g.globalAlpha = alpha;
    g.fillStyle = color;
    const step = 260;
    for (let i = 0; i < Math.ceil(WIDTH / step) + 2; i++) {
      const x = -40 + i * step;
      const size = 0.78 + ((i * 7) % 5) * 0.11;
      g.beginPath();
      g.arc(x, baseY, height * size, Math.PI, 0);
      g.fill();
    }
    g.fillRect(0, baseY - 2, WIDTH, HEIGHT - baseY);
    g.restore();
  }

  drawGround(g, x, y, tx, ty, grass) {
    g.fillStyle = '#a9643c';
    g.fillRect(x, y, TILE, TILE);

    for (let i = 0; i < 4; i++) {
      const h = hash(tx * 4 + i, ty * 7 + i);
      g.fillStyle = h > 0.55 ? '#95542f' : '#bd7a4e';
      const px = x + 3 + Math.floor(hash(tx + i, ty * 3 + i) * 25);
      const py = y + 14 + Math.floor(hash(ty + i, tx * 5 + i) * 15);
      g.fillRect(px, py, 4, 3);
    }

    if (grass) {
      g.fillStyle = '#4fb85a';
      g.fillRect(x, y, TILE, 12);
      g.fillStyle = '#77e07a';
      g.fillRect(x, y, TILE, 4);
      g.fillStyle = '#3f9e4d';
      for (let i = 0; i < 4; i++) {
        g.beginPath();
        g.arc(x + i * 8 + 4, y + 12, 4.2, 0, Math.PI);
        g.fill();
      }
      g.fillStyle = 'rgba(18, 60, 22, 0.25)';
      g.fillRect(x, y + 19, TILE, 2);
      // Grass tufts
      const h = hash(tx, ty);
      if (h > 0.55) {
        g.strokeStyle = '#79e37d';
        g.lineWidth = 2;
        g.beginPath();
        g.moveTo(x + 9, y + 4);
        g.lineTo(x + 7, y - 3);
        g.moveTo(x + 14, y + 4);
        g.lineTo(x + 16, y - 2);
        g.stroke();
      }
    } else if (ty > 0 && this.level.tiles[ty - 1][tx] === '.') {
      g.fillStyle = '#c07a4c';
      g.fillRect(x, y, TILE, 5);
    }
  }

  drawBrick(g, x, y, tx, ty) {
    const tint = hash(tx, ty);
    g.fillStyle = tint > 0.5 ? '#c97750' : '#c06f49';
    g.fillRect(x, y, TILE, TILE);
    g.fillStyle = 'rgba(255, 255, 255, 0.18)';
    g.fillRect(x, y, TILE, 3);
    g.fillStyle = 'rgba(0, 0, 0, 0.16)';
    g.fillRect(x, y + TILE - 3, TILE, 3);

    g.strokeStyle = '#8c4b2d';
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(x, y + 11);
    g.lineTo(x + TILE, y + 11);
    g.moveTo(x, y + 22);
    g.lineTo(x + TILE, y + 22);
    g.moveTo(x + 16, y);
    g.lineTo(x + 16, y + 11);
    g.moveTo(x + 8, y + 11);
    g.lineTo(x + 8, y + 22);
    g.moveTo(x + 24, y + 11);
    g.lineTo(x + 24, y + 22);
    g.moveTo(x + 16, y + 22);
    g.lineTo(x + 16, y + TILE);
    g.stroke();

    g.fillStyle = 'rgba(255, 255, 255, 0.1)';
    g.fillRect(x + 3, y + 13, 5, 2);
    g.fillRect(x + 19, y + 24, 5, 2);
  }

  drawPipe(g, x, y, tx, ty, rim) {
    const gradient = g.createLinearGradient(x, 0, x + TILE, 0);
    gradient.addColorStop(0, '#21702e');
    gradient.addColorStop(0.18, '#3f9c48');
    gradient.addColorStop(0.36, '#8ceb8d');
    gradient.addColorStop(0.68, '#4bb256');
    gradient.addColorStop(0.88, '#2f833a');
    gradient.addColorStop(1, '#175523');
    g.fillStyle = gradient;
    g.fillRect(x, y, TILE, TILE);

    const leftOpen = tx === 0 || !'TP'.includes(this.level.tiles[ty][tx - 1]);
    const rightOpen = tx === COLS - 1 || !'TP'.includes(this.level.tiles[ty][tx + 1]);

    if (rim) {
      g.fillStyle = 'rgba(255, 255, 255, 0.4)';
      g.fillRect(x, y + 3, TILE, 3);
      g.fillStyle = 'rgba(9, 44, 14, 0.55)';
      g.fillRect(x, y + 25, TILE, 4);
      g.fillStyle = 'rgba(255, 255, 255, 0.14)';
      g.fillRect(x, y + 9, TILE, 12);
    }

    g.strokeStyle = 'rgba(10, 48, 16, 0.75)';
    g.lineWidth = 3;
    g.beginPath();
    if (leftOpen) {
      g.moveTo(x + 1.5, y + (rim ? 1.5 : 0));
      g.lineTo(x + 1.5, y + TILE);
    }
    if (rightOpen) {
      g.moveTo(x + TILE - 1.5, y + (rim ? 1.5 : 0));
      g.lineTo(x + TILE - 1.5, y + TILE);
    }
    if (rim) {
      g.moveTo(x, y + 1.5);
      g.lineTo(x + TILE, y + 1.5);
    }
    g.stroke();
  }

  // -------------------------------------------------------------------------
  // Frame
  // -------------------------------------------------------------------------

  draw(game) {
    const ctx = this.ctx;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    ctx.setTransform(this.scale, 0, 0, this.scale, 0, 0);

    ctx.save();
    if (game.shake > 0.2) {
      const s = game.shake;
      ctx.translate((Math.random() * 2 - 1) * s, (Math.random() * 2 - 1) * s);
    }

    const cameraX = Math.max(0, Math.min(this.width - VIEW_WIDTH, game.cameraX || 0));
    ctx.drawImage(this.backdrop, cameraX, 0, VIEW_WIDTH, HEIGHT, 0, 0, VIEW_WIDTH, HEIGHT);
    if (this.level.theme !== 'mine') this.drawSun(ctx);
    ctx.translate(-cameraX, 0);

    this.drawSprings(ctx, game);
    this.drawBlocks(ctx, game);
    this.drawCoins(ctx, game);
    this.drawPowerups(ctx, game);
    this.drawEnemies(ctx, game);
    this.drawCoaster(ctx, game);
    this.drawHazards(ctx, game);
    this.drawPlayers(ctx, game);
    this.drawParticles(ctx, game);
    this.drawPopups(ctx, game);

    ctx.restore();
  }

  drawSun(ctx) {
    const x = VIEW_WIDTH - 204;
    const y = 78;
    const glow = ctx.createRadialGradient(x, y, 8, x, y, 170);
    glow.addColorStop(0, 'rgba(255, 247, 196, 0.85)');
    glow.addColorStop(0.45, 'rgba(255, 240, 170, 0.22)');
    glow.addColorStop(1, 'rgba(255, 240, 170, 0)');
    ctx.fillStyle = glow;
    ctx.fillRect(x - 216, 0, 420, 300);
    ctx.fillStyle = '#fff5c8';
    ctx.beginPath();
    ctx.arc(x, y, 40, 0, TAU);
    ctx.fill();
  }

  drawBlocks(ctx, game) {
    const now = performance.now();
    for (const block of game.blocks.values()) {
      const x = block.tx * TILE;
      let y = block.ty * TILE;
      if (block.bumpAt) {
        const p = (now - block.bumpAt) / 280;
        if (p < 1) y -= Math.sin(p * Math.PI) * 10;
      }
      this.drawCoinBlock(ctx, x, y, block.x, block.y, game.time, block.bumpAt, now);
    }
  }

  drawCoinBlock(ctx, x, y, cx, cy, time, bumpAt, now) {
    const gradient = ctx.createLinearGradient(x, y, x, y + TILE);
    gradient.addColorStop(0, '#ffe98f');
    gradient.addColorStop(0.5, '#f8c341');
    gradient.addColorStop(1, '#e3a01f');
    ctx.fillStyle = gradient;
    roundedPath(ctx, x + 1.5, y + 1.5, TILE - 3, TILE - 3, 7);
    ctx.fill();
    ctx.strokeStyle = '#8d5a10';
    ctx.lineWidth = 3;
    ctx.stroke();

    ctx.fillStyle = 'rgba(255, 255, 255, 0.5)';
    roundedPath(ctx, x + 4, y + 4, TILE - 8, 4, 2);
    ctx.fill();

    // Corner rivets
    ctx.fillStyle = '#b87a16';
    for (const [rx, ry] of [
      [x + 6, y + 6],
      [x + TILE - 6, y + 6],
      [x + 6, y + TILE - 6],
      [x + TILE - 6, y + TILE - 6],
    ]) {
      ctx.beginPath();
      ctx.arc(rx, ry, 2, 0, TAU);
      ctx.fill();
    }

    // Pulsing question mark
    const pulse = 1 + Math.sin(time * 3.2 + x * 0.01) * 0.04;
    ctx.save();
    ctx.translate(cx, cy + 1);
    ctx.scale(pulse, pulse);
    ctx.fillStyle = '#7a4a0c';
    ctx.font = '900 20px "Trebuchet MS", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('?', 0, 0);
    ctx.restore();

    // Shine sweep
    if (bumpAt) {
      const p = (now - bumpAt) / 260;
      if (p < 1) {
        ctx.save();
        ctx.globalAlpha = (1 - p) * 0.7;
        ctx.fillStyle = '#fff8cf';
        roundedPath(ctx, x + 3, y + 3, TILE - 6, TILE - 6, 6);
        ctx.fill();
        ctx.restore();
      }
    }
  }

  drawSprings(ctx, game) {
    const now = performance.now();
    for (const spring of game.springs.values()) {
      const x = spring.tx * TILE;
      const y = spring.ty * TILE;
      const p = spring.pressedAt ? Math.min(1, (now - spring.pressedAt) / 220) : 1;
      const squash = spring.pressedAt && p < 1 ? Math.sin(p * Math.PI) * 6 : 0;

      ctx.save();
      ctx.fillStyle = 'rgba(4, 16, 20, 0.32)';
      ctx.beginPath();
      ctx.ellipse(x + TILE / 2, y + TILE - 2, 13, 3.5, 0, 0, TAU);
      ctx.fill();

      ctx.fillStyle = '#123d33';
      roundedPath(ctx, x + 3, y + TILE - 10, TILE - 6, 8, 3);
      ctx.fill();
      ctx.strokeStyle = '#071c18';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.strokeStyle = '#d5ff8a';
      ctx.lineWidth = 2.4;
      for (let i = 0; i < 3; i++) {
        const coilY = y + TILE - 15 - i * 4 + squash * (i / 3);
        ctx.beginPath();
        ctx.moveTo(x + 7, coilY);
        ctx.lineTo(x + TILE - 7, coilY - 3);
        ctx.stroke();
      }

      ctx.fillStyle = '#9ef26f';
      roundedPath(ctx, x + 2, y + 3 + squash, TILE - 4, 11, 4);
      ctx.fill();
      ctx.strokeStyle = '#3f8c39';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.fillStyle = 'rgba(255, 255, 255, 0.55)';
      roundedPath(ctx, x + 5, y + 5 + squash, TILE - 10, 3, 1.5);
      ctx.fill();
      ctx.restore();
    }
  }

  drawPowerups(ctx, game) {
    const now = performance.now();
    for (const power of game.powerupsArr) {
      if (power.taken) continue;
      const meta = POWER_TYPES[power.type] || { color: '#ffd75e', short: '?' };
      const emerge = power.revealAt ? Math.min(1, (now - power.revealAt) / 280) : 1;
      const lift = 1 - Math.pow(1 - emerge, 3);
      const bob = Math.sin(game.time * 2.1 + power.phase) * 3 * lift;
      const x = power.x;
      const y = power.y + (1 - lift) * ((power.blockY ?? power.y) - power.y) + bob;

      ctx.save();
      ctx.globalAlpha = 0.2;
      ctx.fillStyle = meta.color;
      ctx.beginPath();
      ctx.arc(x, y, 25, 0, TAU);
      ctx.fill();
      ctx.globalAlpha = 0.55 + Math.sin(now * 3 + power.phase) * 0.12;
      ctx.strokeStyle = meta.color;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(x, y, 17, 0, TAU);
      ctx.stroke();
      ctx.restore();

      ctx.save();
      ctx.translate(x, y);
      ctx.shadowColor = meta.color;
      ctx.shadowBlur = 16;
      ctx.fillStyle = meta.color;
      ctx.strokeStyle = 'rgba(4, 15, 24, 0.75)';
      ctx.lineWidth = 1.8;
      this.drawPowerIcon(ctx, power.type, meta);
      ctx.restore();

      ctx.save();
      ctx.fillStyle = meta.color;
      ctx.font = '900 8px "Trebuchet MS", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(meta.short || '', x, y + 25);
      ctx.restore();
    }
  }

  drawPowerIcon(ctx, type, meta) {
    if (type === 'sprint') {
      ctx.beginPath();
      ctx.moveTo(3, -13);
      ctx.lineTo(-6, 1);
      ctx.lineTo(-1, 1);
      ctx.lineTo(-4, 13);
      ctx.lineTo(7, -3);
      ctx.lineTo(1, -3);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      return;
    }

    if (type === 'shield') {
      ctx.beginPath();
      ctx.moveTo(0, -14);
      ctx.lineTo(11, -9);
      ctx.lineTo(9, 3);
      ctx.quadraticCurveTo(6, 9, 0, 14);
      ctx.quadraticCurveTo(-6, 9, -9, 3);
      ctx.lineTo(-11, -9);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.8)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(0, -9);
      ctx.lineTo(0, 8);
      ctx.stroke();
      return;
    }

    if (type === 'grab') {
      // Mitten: three fingers and a thumb behind a rounded palm.
      for (let i = 0; i < 3; i++) {
        roundedPath(ctx, -9 + i * 5, -13, 4.2, 11, 2);
        ctx.fill();
        ctx.stroke();
      }
      roundedPath(ctx, 6, -2, 7, 5.5, 2.4);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(-11, 0);
      ctx.quadraticCurveTo(-11, -5, -6, -5);
      ctx.lineTo(7, -5);
      ctx.quadraticCurveTo(11, -5, 10, 2);
      ctx.lineTo(8, 11);
      ctx.quadraticCurveTo(7, 14, 2, 14);
      ctx.lineTo(-5, 14);
      ctx.quadraticCurveTo(-10, 14, -10, 9);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      return;
    }

    ctx.strokeStyle = meta.color;
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    for (const offset of [-1, 7]) {
      ctx.beginPath();
      ctx.moveTo(-8, -5 + offset);
      ctx.lineTo(0, -12 + offset);
      ctx.lineTo(8, -5 + offset);
      ctx.stroke();
    }
  }

  drawCoins(ctx, game) {
    for (const coin of game.coinsArr) {
      if (coin.taken || coin.hidden) continue;
      const t = game.time;
      const spin = Math.abs(Math.cos(t * 2.1 + coin.phase));
      const width = 8 + 12 * spin;
      const cx = coin.x;
      const cy = coin.y + Math.sin(t * 2.2 + coin.phase) * 2.4;

      const glow = ctx.createRadialGradient(cx, cy, 1, cx, cy, 24);
      glow.addColorStop(0, 'rgba(255, 214, 90, 0.38)');
      glow.addColorStop(1, 'rgba(255, 214, 90, 0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(cx, cy, 24, 0, TAU);
      ctx.fill();

      const body = ctx.createLinearGradient(cx - 10, cy - 12, cx + 10, cy + 12);
      body.addColorStop(0, '#fff4b8');
      body.addColorStop(0.35, '#ffd95c');
      body.addColorStop(0.75, '#eeae24');
      body.addColorStop(1, '#c98812');

      ctx.beginPath();
      ctx.ellipse(cx, cy, Math.max(1.6, width / 2), 11, 0, 0, TAU);
      ctx.fillStyle = body;
      ctx.fill();
      ctx.strokeStyle = '#a06a10';
      ctx.lineWidth = 1.6;
      ctx.stroke();

      if (width > 10) {
        ctx.beginPath();
        ctx.ellipse(cx, cy, width / 2 - 3.5, 7.2, 0, 0, TAU);
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
        ctx.lineWidth = 1.3;
        ctx.stroke();
      }
      if (spin > 0.55) {
        ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
        ctx.beginPath();
        ctx.ellipse(cx - width * 0.18, cy - 4.2, 1.9, 2.7, -0.4, 0, TAU);
        ctx.fill();
      }
    }
  }

  drawEnemies(ctx, game) {
    const now = performance.now();
    for (const enemy of game.enemies) {
      this.drawGrump(ctx, enemy, game.time, now);
    }
  }

  drawGrump(ctx, enemy, time, now) {
    const cx = enemy.x + enemy.w / 2;
    const feet = enemy.y + enemy.h;
    const squashed = now < enemy.squashUntil;

    ctx.save();
    ctx.globalAlpha = 0.18;
    ctx.fillStyle = '#081420';
    ctx.beginPath();
    ctx.ellipse(cx, feet - 1, 14, 4, 0, 0, TAU);
    ctx.fill();
    ctx.restore();

    if (squashed) {
      ctx.fillStyle = '#7b58bb';
      ctx.beginPath();
      ctx.ellipse(cx, feet - 4, 16, 5.5, 0, 0, TAU);
      ctx.fill();
      ctx.strokeStyle = '#4d3384';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.strokeStyle = '#2c1c4d';
      ctx.lineWidth = 1.8;
      for (const ox of [-5, 5]) {
        ctx.beginPath();
        ctx.moveTo(cx + ox - 2.5, feet - 8);
        ctx.lineTo(cx + ox + 2.5, feet - 3);
        ctx.moveTo(cx + ox + 2.5, feet - 8);
        ctx.lineTo(cx + ox - 2.5, feet - 3);
        ctx.stroke();
      }
      return;
    }

    const wobble = Math.sin(time * 7 + enemy.x * 0.03) * 1.3;
    const lift = feet - 13 + wobble;

    // Feet
    ctx.fillStyle = '#4b3183';
    ctx.beginPath();
    ctx.ellipse(cx - 7 + Math.sin(time * 9 + enemy.x) * 1.5, feet - 2, 6.5, 3.5, 0, 0, TAU);
    ctx.ellipse(cx + 7 - Math.sin(time * 9 + enemy.x) * 1.5, feet - 2, 6.5, 3.5, 0, 0, TAU);
    ctx.fill();

    // Body
    const body = ctx.createLinearGradient(cx, lift - 13, cx, lift + 12);
    body.addColorStop(0, '#a681e8');
    body.addColorStop(1, '#6f49b5');
    ctx.fillStyle = body;
    ctx.beginPath();
    ctx.ellipse(cx, lift, 14, 12, 0, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = '#4c3182';
    ctx.lineWidth = 2;
    ctx.stroke();

    // Angry brows
    const look = enemy.dir >= 0 ? 1.4 : -1.4;
    ctx.strokeStyle = '#3a2563';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(cx - 9, lift - 7);
    ctx.lineTo(cx - 3, lift - 4.5);
    ctx.moveTo(cx + 9, lift - 7);
    ctx.lineTo(cx + 3, lift - 4.5);
    ctx.stroke();

    // Eyes
    for (const ox of [-5.5, 5.5]) {
      ctx.fillStyle = '#fffaf0';
      ctx.beginPath();
      ctx.arc(cx + ox, lift - 1.5, 4.4, 0, TAU);
      ctx.fill();
      ctx.fillStyle = '#2a1b45';
      ctx.beginPath();
      ctx.arc(cx + ox + look, lift - 1, 2.2, 0, TAU);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,.9)';
      ctx.beginPath();
      ctx.arc(cx + ox + look - 0.7, lift - 2.2, 0.8, 0, TAU);
      ctx.fill();
    }

    // Teeth
    ctx.fillStyle = '#fff8e7';
    ctx.fillRect(cx - 4, lift + 5, 3.4, 3.2);
    ctx.fillRect(cx + 0.8, lift + 5, 3.4, 3.2);
  }

  drawHazards(ctx, game) {
    for (const hazard of game.hazards || []) {
      if (hazard.type === 'mine') this.drawMine(ctx, hazard, game.time);
      else this.drawFlyer(ctx, hazard, game.time);
    }
  }

  drawMine(ctx, hazard, time) {
    const cx = hazard.x + hazard.w / 2;
    const cy = hazard.y + hazard.h / 2;
    const pulse = 0.65 + Math.sin(time * 6 + hazard.phase) * 0.35;
    ctx.save();

    ctx.globalAlpha = 0.25 * pulse;
    ctx.fillStyle = '#ff9b5e';
    ctx.beginPath();
    ctx.arc(cx, cy, 25, 0, TAU);
    ctx.fill();
    ctx.globalAlpha = 1;

    ctx.fillStyle = '#31283b';
    ctx.strokeStyle = '#17121f';
    ctx.lineWidth = 2;
    for (let i = 0; i < 8; i++) {
      const angle = (i / 8) * TAU + time * 0.35;
      const inner = 10;
      const outer = 19;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(angle - 0.22) * inner, cy + Math.sin(angle - 0.22) * inner);
      ctx.lineTo(cx + Math.cos(angle) * outer, cy + Math.sin(angle) * outer);
      ctx.lineTo(cx + Math.cos(angle + 0.22) * inner, cy + Math.sin(angle + 0.22) * inner);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }

    const shell = ctx.createRadialGradient(cx - 3, cy - 4, 1, cx, cy, 11);
    shell.addColorStop(0, '#7a647e');
    shell.addColorStop(0.55, '#3b2d45');
    shell.addColorStop(1, '#17111d');
    ctx.fillStyle = shell;
    ctx.beginPath();
    ctx.arc(cx, cy, 11, 0, TAU);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = `rgba(255, 95, 73, ${0.45 + pulse * 0.55})`;
    ctx.beginPath();
    ctx.arc(cx, cy, 4.2, 0, TAU);
    ctx.fill();
    ctx.restore();
  }

  drawFlyer(ctx, hazard, time) {
    const cx = hazard.x + hazard.w / 2;
    const cy = hazard.y + hazard.h / 2;
    const flap = Math.sin(time * 11 + hazard.phase) * 0.75;
    ctx.save();

    ctx.globalAlpha = 0.2;
    ctx.fillStyle = '#ff7b9e';
    ctx.beginPath();
    ctx.arc(cx, cy, 24, 0, TAU);
    ctx.fill();
    ctx.globalAlpha = 1;

    ctx.fillStyle = '#5b2f67';
    ctx.strokeStyle = '#2a132f';
    ctx.lineWidth = 2;
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(cx, cy + 1);
      ctx.quadraticCurveTo(cx + side * 20, cy - 13 - flap * 10, cx + side * 24, cy + 3);
      ctx.quadraticCurveTo(cx + side * 16, cy + 5, cx + side * 9, cy + 7);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }

    const body = ctx.createLinearGradient(cx, cy - 11, cx, cy + 12);
    body.addColorStop(0, '#c071d0');
    body.addColorStop(1, '#71357f');
    ctx.fillStyle = body;
    ctx.beginPath();
    ctx.ellipse(cx, cy, 10, 12, 0, 0, TAU);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#ffecf5';
    for (const ox of [-4, 4]) {
      ctx.beginPath();
      ctx.arc(cx + ox, cy - 2, 2.6, 0, TAU);
      ctx.fill();
    }
    ctx.fillStyle = '#2b102d';
    for (const ox of [-4, 4]) {
      ctx.beginPath();
      ctx.arc(cx + ox, cy - 2, 1.2, 0, TAU);
      ctx.fill();
    }
    ctx.fillStyle = '#fff1bb';
    for (const ox of [-4, 4]) {
      ctx.beginPath();
      ctx.moveTo(cx + ox - 2, cy + 5);
      ctx.lineTo(cx + ox + 2, cy + 5);
      ctx.lineTo(cx + ox, cy + 9);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  drawPlayers(ctx, game) {
    const list = [...game.players.values()];
    list.sort((a, b) => (a.id === game.youId ? 1 : 0) - (b.id === game.youId ? 1 : 0));
    for (const player of list) {
      if (player.dead) continue;
      drawRunner(ctx, player, game.time);
      if (player.hasGrab) this.drawHeldGrab(ctx, player, game.time);
      const isLocal = player.id === game.youId;
      drawNameTag(ctx, player, player.name || 'Player', isLocal ? '#ffd24d' : player.color || '#9fb4d2');
    }
    this.drawGrabPrompt(ctx, game);
  }

  drawHeldGrab(ctx, player, time) {
    const meta = POWER_TYPES.grab;
    ctx.save();
    ctx.translate(player.x + player.w / 2, player.y - 20 + Math.sin(time * 3 + player.slot) * 2);
    ctx.scale(0.58, 0.58);
    ctx.shadowColor = meta.color;
    ctx.shadowBlur = 14;
    ctx.fillStyle = meta.color;
    ctx.strokeStyle = 'rgba(4, 15, 24, 0.8)';
    ctx.lineWidth = 2;
    this.drawPowerIcon(ctx, 'grab', meta);
    ctx.restore();
  }

  drawGrabPrompt(ctx, game) {
    if (game.mode !== 'playing') return;
    const local = game.localPlayer();
    if (!local || local.dead || local.heldBy || local.carryingId) return;
    if (game.level.grabPower && !local.hasGrab) return;
    const rival = [...game.players.values()].find((player) => player.id !== local.id);
    if (!rival || rival.dead || rival.heldBy || rival.carryingId) return;

    const dx = local.x + local.w / 2 - (rival.x + rival.w / 2);
    const dy = local.y + local.h / 2 - (rival.y + rival.h / 2);
    if (Math.hypot(dx, dy) > GRAB_RADIUS) return;

    const label = 'E · GRAB';
    const cx = rival.x + rival.w / 2;
    const y = rival.y - 49;
    ctx.save();
    ctx.font = '800 9px "Trebuchet MS", sans-serif';
    const width = ctx.measureText(label).width + 16;
    roundedPath(ctx, cx - width / 2, y, width, 17, 8);
    ctx.fillStyle = 'rgba(5, 13, 24, 0.88)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 207, 77, 0.75)';
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.fillStyle = '#ffd75e';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, cx, y + 9);
    ctx.restore();
  }

  drawParticles(ctx, game) {
    for (const particle of game.particles) {
      const alpha = Math.max(0, particle.life / particle.max);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.fillStyle = particle.color;
      if (particle.kind === 'star') {
        drawStar(ctx, particle.x, particle.y, particle.size, particle.color);
      } else if (particle.kind === 'square') {
        ctx.translate(particle.x, particle.y);
        ctx.rotate(particle.rotation || 0);
        ctx.fillRect(-particle.size / 2, -particle.size / 2, particle.size, particle.size);
      } else {
        ctx.beginPath();
        ctx.arc(particle.x, particle.y, particle.size, 0, TAU);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  drawPopups(ctx, game) {
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const popup of game.popups) {
      const alpha = Math.max(0, Math.min(1, popup.life / 0.35));
      ctx.globalAlpha = alpha;
      ctx.font = '900 17px "Trebuchet MS", sans-serif';
      ctx.lineWidth = 4;
      ctx.strokeStyle = 'rgba(7, 16, 30, 0.75)';
      ctx.strokeText(popup.text, popup.x, popup.y);
      ctx.fillStyle = popup.color;
      ctx.fillText(popup.text, popup.x, popup.y);
    }
    ctx.restore();
  }
}

// ---------------------------------------------------------------------------
// Characters
// ---------------------------------------------------------------------------

function drawRunner(ctx, player, time) {
  const palette = PALETTES[player.slot % PALETTES.length];
  const cx = player.x + player.w / 2;
  const feet = player.y + player.h;
  const stunned = (player.stunMs || 0) > 0;
  const moving = Math.abs(player.vx) > 25 && player.grounded && !stunned;
  const airborne = !player.grounded && !stunned;
  const phase = player.runPhase || 0;
  const squash = player.squash || 0;
  const blinking =
    player.invulnUntil && performance.now() < player.invulnUntil && Math.floor(time * 18) % 2 === 0;

  // Ground shadow
  ctx.save();
  ctx.globalAlpha = player.grounded ? 0.22 : 0.1;
  ctx.fillStyle = '#08131f';
  ctx.beginPath();
  ctx.ellipse(cx, feet - 2, player.grounded ? 24 : 16, 5.5, 0, 0, TAU);
  ctx.fill();
  ctx.restore();

  const activePower =
    player.power && player.power.until > performance.now() ? player.power.type : null;

  if (activePower === 'shield') {
    const pulse = 1 + Math.sin(time * 5) * 0.04;
    ctx.save();
    ctx.strokeStyle = 'rgba(110, 231, 255, 0.82)';
    ctx.lineWidth = 2.5;
    ctx.shadowColor = '#6ee7ff';
    ctx.shadowBlur = 16;
    ctx.fillStyle = 'rgba(110, 231, 255, 0.1)';
    ctx.beginPath();
    ctx.ellipse(cx, feet - 24, 24 * pulse, 31 * pulse, 0, 0, TAU);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  } else if (activePower === 'sprint') {
    ctx.save();
    ctx.strokeStyle = 'rgba(255, 218, 94, 0.82)';
    ctx.lineWidth = 2.2;
    ctx.lineCap = 'round';
    for (let i = 0; i < 3; i++) {
      const y = feet - 34 + i * 8;
      ctx.beginPath();
      ctx.moveTo(cx - player.face * (18 + i * 3), y);
      ctx.lineTo(cx - player.face * (34 + i * 5), y + Math.sin(time * 12 + i) * 2);
      ctx.stroke();
    }
    ctx.restore();
  } else if (activePower === 'doubleJump') {
    const flutter = Math.sin(time * 8) * 2.5;
    ctx.save();
    ctx.fillStyle = 'rgba(255, 159, 243, 0.42)';
    ctx.strokeStyle = 'rgba(255, 210, 250, 0.7)';
    ctx.lineWidth = 1.2;
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(cx + side * 9, feet - 31);
      ctx.lineTo(cx + side * (28 + flutter), feet - 38);
      ctx.lineTo(cx + side * 23, feet - 19);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
  }

  if (blinking) return;

  ctx.save();
  ctx.translate(cx, feet);
  if (player.face === -1) ctx.scale(-1, 1);
  if (stunned) ctx.rotate(Math.sin(time * 22) * 0.11);
  ctx.scale(1 + squash * 0.3, 1 - squash * 0.4);
  const bob = player.grounded && !moving && !stunned ? Math.sin(time * 3 + (player.slot || 0) * 2) * 1.1 : 0;
  ctx.translate(0, bob);

  const swing = airborne ? 0.5 : moving ? Math.sin(phase) * 0.62 : 0;
  drawLeg(ctx, -5.5, swing, palette);
  drawLeg(ctx, 5.5, -swing, palette);

  // Scarf tail behind the body
  const flutter = Math.sin(time * 9 + phase) * 2.6;
  ctx.fillStyle = palette.scarf;
  ctx.beginPath();
  ctx.moveTo(-6, -30);
  ctx.quadraticCurveTo(-18, -31 + flutter, -25, -22 + flutter * 0.7);
  ctx.quadraticCurveTo(-16, -23 + flutter * 0.6, -6, -24);
  ctx.closePath();
  ctx.fill();

  // Body
  ctx.fillStyle = palette.suit;
  roundedPath(ctx, -11, -30, 22, 19, 8);
  ctx.fill();
  ctx.strokeStyle = palette.suitDark;
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.fillStyle = palette.suitLight;
  roundedPath(ctx, -6.5, -28.5, 13, 8, 4);
  ctx.fill();
  ctx.fillStyle = 'rgba(3, 12, 20, 0.2)';
  ctx.fillRect(-11, -16, 22, 4);
  ctx.fillStyle = palette.scarf;
  ctx.fillRect(-11, -13.5, 22, 3);

  const armSwing = airborne ? -1.1 : moving ? -swing * 0.8 : Math.sin(time * 2.5) * 0.1;
  drawArm(ctx, -10, -27, armSwing, palette, true);
  drawArm(ctx, 10, -27, -armSwing, palette, false);

  // Head
  ctx.fillStyle = palette.skin;
  ctx.beginPath();
  ctx.arc(0, -40, 13, 0, TAU);
  ctx.fill();
  ctx.strokeStyle = 'rgba(80, 44, 16, 0.18)';
  ctx.lineWidth = 1.4;
  ctx.stroke();

  // Cap
  ctx.fillStyle = palette.cap;
  ctx.beginPath();
  ctx.arc(0, -41, 13.4, Math.PI * 1.02, Math.PI * 1.98);
  ctx.closePath();
  ctx.fill();
  roundedPath(ctx, 4, -44, 15, 6, 3);
  ctx.fill();
  ctx.fillStyle = 'rgba(255, 255, 255, 0.24)';
  roundedPath(ctx, -8, -51, 12, 3.6, 1.8);
  ctx.fill();

  // Goggle band + lenses
  ctx.fillStyle = 'rgba(12, 26, 38, 0.85)';
  roundedPath(ctx, -8, -45.5, 18, 4, 2);
  ctx.fill();
  drawLens(ctx, 1, -42.5, stunned);
  drawLens(ctx, 8.5, -42.5, stunned);

  // Mouth
  ctx.strokeStyle = 'rgba(92, 42, 20, 0.8)';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  if (stunned) {
    ctx.arc(4.5, -32.5, 2.4, 0, TAU);
  } else {
    ctx.arc(4.5, -34, 3.2, Math.PI * 0.15, Math.PI * 0.75);
  }
  ctx.stroke();

  ctx.restore();

  if (stunned) {
    for (let i = 0; i < 3; i++) {
      const angle = time * 6 + i * (TAU / 3);
      drawStar(ctx, cx + Math.cos(angle) * 17, player.y - 5 + Math.sin(angle) * 4.5, 3.2, '#ffd85c');
    }
  }
}

function drawLeg(ctx, x, angle, palette) {
  ctx.save();
  ctx.translate(x, -16);
  ctx.rotate(angle);
  ctx.fillStyle = palette.suitDark;
  roundedPath(ctx, -3, 0, 6, 12, 3);
  ctx.fill();
  ctx.fillStyle = palette.boot;
  roundedPath(ctx, -5.5, 10.5, 12, 6, 3);
  ctx.fill();
  ctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
  roundedPath(ctx, -4.5, 10.8, 10, 1.6, 0.8);
  ctx.fill();
  ctx.restore();
}

function drawArm(ctx, x, y, angle, palette, back) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.fillStyle = back ? palette.suitDark : palette.suit;
  roundedPath(ctx, -2.8, 0, 5.6, 12, 2.8);
  ctx.fill();
  ctx.fillStyle = palette.skin;
  ctx.beginPath();
  ctx.arc(0, 13, 3.3, 0, TAU);
  ctx.fill();
  ctx.restore();
}

function drawLens(ctx, x, y, stunned) {
  ctx.fillStyle = '#e8b93b';
  ctx.beginPath();
  ctx.arc(x, y, 4.6, 0, TAU);
  ctx.fill();
  ctx.fillStyle = stunned ? '#1d2a36' : '#20344a';
  ctx.beginPath();
  ctx.arc(x, y, 3.2, 0, TAU);
  ctx.fill();
  if (stunned) {
    ctx.strokeStyle = '#ffd9a6';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x - 1.5, y - 1.5);
    ctx.lineTo(x + 1.5, y + 1.5);
    ctx.moveTo(x + 1.5, y - 1.5);
    ctx.lineTo(x - 1.5, y + 1.5);
    ctx.stroke();
  } else {
    ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
    ctx.beginPath();
    ctx.arc(x - 1, y - 1, 1, 0, TAU);
    ctx.fill();
  }
}

function drawNameTag(ctx, player, name, color) {
  const label = name.length > 14 ? `${name.slice(0, 13)}…` : name;
  ctx.save();
  ctx.font = '800 11px "Trebuchet MS", sans-serif';
  const width = Math.min(160, ctx.measureText(label).width + 24);
  const x = player.x + player.w / 2 - width / 2;
  const y = player.y - 23;
  roundedPath(ctx, x, y, width, 18, 9);
  ctx.fillStyle = 'rgba(5, 13, 24, 0.78)';
  ctx.fill();
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.4;
  ctx.stroke();
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(x + 9, y + 9, 3, 0, TAU);
  ctx.fill();
  ctx.fillStyle = '#ecf5ff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, x + width / 2 + 4, y + 9.5);
  ctx.restore();
}

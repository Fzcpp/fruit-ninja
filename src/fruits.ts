import type { FruitDef, FruitId, SpecialId } from './types';
import {
  TAU,
  clamp,
  createCanvas,
  fillPolygon,
  mixColor,
  mulberry32,
  shadeColor,
  withAlpha,
} from './util';

const SIZE = 400;
const CENTER = 200;
const R = 166;

/** 精灵画布宽度 / 水果屏幕半径。 */
export const SPRITE_DRAW = SIZE / R;

export const FRUIT_DEFS: Record<FruitId, FruitDef> = {
  watermelon: {
    id: 'watermelon',
    name: '西瓜',
    size: 1.18,
    points: 10,
    shape: 'melon',
    colors: {
      base: '#36a057',
      light: '#83e07b',
      dark: '#176238',
      outline: '#092418',
      leaf: '#83d45f',
      flesh: '#ff5a6e',
      fleshAlt: '#ffc3c8',
      juice: '#ff4d68',
      seed: '#241312',
    },
  },
  orange: {
    id: 'orange',
    name: '橙子',
    size: 0.94,
    points: 10,
    shape: 'citrus',
    colors: {
      base: '#ff9f2e',
      light: '#ffc968',
      dark: '#cc6410',
      outline: '#572703',
      leaf: '#69b84b',
      flesh: '#ffb347',
      fleshAlt: '#ffe6a6',
      juice: '#ff9f2e',
      seed: '#fff0c8',
    },
  },
  apple: {
    id: 'apple',
    name: '苹果',
    size: 0.93,
    points: 10,
    shape: 'apple',
    colors: {
      base: '#e63b4c',
      light: '#ff7a76',
      dark: '#9b1d2e',
      outline: '#3c0911',
      leaf: '#6cbf4a',
      flesh: '#f7e9c6',
      fleshAlt: '#fff8e2',
      juice: '#ff6b5f',
      seed: '#4a2a16',
    },
  },
  kiwi: {
    id: 'kiwi',
    name: '猕猴桃',
    size: 0.8,
    points: 10,
    shape: 'kiwi',
    colors: {
      base: '#976a3e',
      light: '#ca9a63',
      dark: '#573920',
      outline: '#23150b',
      leaf: '#6fae4e',
      flesh: '#8ed84f',
      fleshAlt: '#e1f7b5',
      juice: '#9adf4d',
      seed: '#1d2612',
    },
  },
  strawberry: {
    id: 'strawberry',
    name: '草莓',
    size: 0.8,
    points: 10,
    shape: 'berry',
    colors: {
      base: '#e5324e',
      light: '#ff7079',
      dark: '#9f1c35',
      outline: '#3c0712',
      leaf: '#62b84a',
      flesh: '#ff9290',
      fleshAlt: '#ffd0c8',
      juice: '#ff3d5d',
      seed: '#ffd86a',
    },
  },
  pineapple: {
    id: 'pineapple',
    name: '菠萝',
    size: 1.06,
    points: 10,
    shape: 'pine',
    colors: {
      base: '#edb037',
      light: '#ffd86f',
      dark: '#a86c12',
      outline: '#3f2304',
      leaf: '#4f9a3e',
      flesh: '#ffe066',
      fleshAlt: '#fff2b0',
      juice: '#ffc93c',
      seed: '#9c620d',
    },
  },
  dragonfruit: {
    id: 'dragonfruit',
    name: '火龙果',
    size: 1,
    points: 10,
    shape: 'dragon',
    colors: {
      base: '#ef5590',
      light: '#ff96bd',
      dark: '#a82057',
      outline: '#3b071d',
      leaf: '#8dcf5a',
      flesh: '#f5f0e6',
      fleshAlt: '#ffffff',
      juice: '#ff5fa2',
      seed: '#2b2328',
    },
  },
  pear: {
    id: 'pear',
    name: '梨',
    size: 0.92,
    points: 10,
    shape: 'pear',
    colors: {
      base: '#c2d855',
      light: '#edf48e',
      dark: '#7f9728',
      outline: '#28320b',
      leaf: '#6b9e35',
      flesh: '#f0edc8',
      fleshAlt: '#fffce4',
      juice: '#d7e565',
      seed: '#4e3a1d',
    },
  },
  lemon: {
    id: 'lemon',
    name: '柠檬',
    size: 0.86,
    points: 10,
    shape: 'lemon',
    colors: {
      base: '#f4d13c',
      light: '#fff08a',
      dark: '#b99714',
      outline: '#43370a',
      leaf: '#69a83c',
      flesh: '#fff0a8',
      fleshAlt: '#fff9d9',
      juice: '#ffe25a',
      seed: '#c9a72a',
    },
  },
};

export const FRUIT_LIST: FruitDef[] = Object.values(FRUIT_DEFS);

const FRUIT_WEIGHTS: Record<FruitId, number> = {
  watermelon: 14,
  orange: 15,
  apple: 14,
  kiwi: 11,
  strawberry: 11,
  pineapple: 10,
  dragonfruit: 8,
  pear: 8,
  lemon: 5,
};

const WEIGHT_TOTAL = Object.values(FRUIT_WEIGHTS).reduce((sum, value) => sum + value, 0);

export function randomFruitDef(): FruitDef {
  let roll = Math.random() * WEIGHT_TOTAL;
  for (const def of FRUIT_LIST) {
    roll -= FRUIT_WEIGHTS[def.id];
    if (roll <= 0) return def;
  }
  return FRUIT_DEFS.orange;
}

export interface FruitArt {
  canvas: HTMLCanvasElement;
  /** 归一化轮廓，半径 1。用于裁切切面。 */
  silhouette: Array<[number, number]>;
}

const fruitCache = new Map<FruitId, FruitArt>();
const bananaCache = new Map<SpecialId, HTMLCanvasElement>();
let bombArt: HTMLCanvasElement | null = null;

function hashString(value: string): number {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function shapePoint(def: FruitDef, angle: number): [number, number] {
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  let radius = 1;
  let sx = 1;
  let sy = 1;

  switch (def.shape) {
    case 'melon':
      sx = 1.07;
      sy = 0.94;
      radius = 1 + 0.018 * Math.cos(angle * 5);
      break;
    case 'citrus':
      radius = 1 + 0.014 * Math.cos(angle * 6);
      break;
    case 'apple': {
      const topDist = Math.abs(angle + Math.PI / 2);
      radius = 1 - 0.17 * Math.exp(-((topDist / 0.3) ** 2));
      sy = 1.01;
      break;
    }
    case 'kiwi':
      sx = 1.05;
      sy = 0.92;
      radius = 0.985 + 0.02 * Math.cos(angle * 4);
      break;
    case 'berry':
      radius = 1.03 - 0.26 * (0.5 + 0.5 * sin);
      sy = 1.06;
      break;
    case 'pine':
      sx = 0.92;
      sy = 1.09;
      radius = 1 + 0.018 * Math.cos(angle * 7);
      break;
    case 'dragon':
      radius = 1 + 0.02 * Math.cos(angle * 5);
      break;
    case 'pear':
      radius = 0.8 + 0.23 * (0.5 + 0.5 * sin);
      sy = 1.06;
      break;
    case 'lemon':
      sx = 1.08;
      sy = 0.84;
      radius = 1 + 0.13 * Math.abs(cos) ** 7;
      break;
    default:
      break;
  }

  return [cos * radius * sx, sin * radius * sy];
}

function silhouettePath(points: ReadonlyArray<[number, number]>, scale = 1): Path2D {
  const path = new Path2D();
  points.forEach(([x, y], index) => {
    if (index === 0) path.moveTo(x * scale, y * scale);
    else path.lineTo(x * scale, y * scale);
  });
  path.closePath();
  return path;
}

function facetColor(def: FruitDef, angle: number, noise: number): string {
  const nx = Math.cos(angle);
  const ny = Math.sin(angle);
  const light = Math.max(0, nx * -0.58 + ny * -0.81);
  const t = clamp(0.12 + light * 0.76 + (noise - 0.5) * 0.18, 0, 1);
  if (t < 0.5) return mixColor(def.colors.dark, def.colors.base, t * 2);
  return mixColor(def.colors.base, def.colors.light, clamp((t - 0.5) * 1.3, 0, 0.68));
}

function drawLeaf(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  angle: number,
  length: number,
  width: number,
  color: string,
  outline: string,
): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  const path = new Path2D();
  path.moveTo(0, 0);
  path.quadraticCurveTo(length * 0.42, -width, length, 0);
  path.quadraticCurveTo(length * 0.42, width, 0, 0);
  ctx.fillStyle = color;
  ctx.fill(path);
  ctx.strokeStyle = outline;
  ctx.lineWidth = 2.2;
  ctx.lineJoin = 'round';
  ctx.stroke(path);
  ctx.strokeStyle = withAlpha('#ffffff', 0.22);
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(length * 0.08, 0);
  ctx.lineTo(length * 0.84, 0);
  ctx.stroke();
  ctx.restore();
}

function drawStem(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  length: number,
  angle: number,
  color = '#5b3a22',
): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.strokeStyle = color;
  ctx.lineWidth = 8;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.quadraticCurveTo(length * 0.3, -length * 0.35, length, -length * 0.5);
  ctx.stroke();
  ctx.strokeStyle = withAlpha('#ffffff', 0.16);
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.moveTo(2, -2);
  ctx.quadraticCurveTo(length * 0.3, -length * 0.33, length * 0.9, -length * 0.45);
  ctx.stroke();
  ctx.restore();
}

function drawCrown(ctx: CanvasRenderingContext2D, def: FruitDef, rnd: () => number): void {
  const baseY = -R * 0.7;
  for (let i = 0; i < 8; i += 1) {
    const spread = (i - 3.5) / 3.5;
    const angle = -Math.PI / 2 + spread * 0.78;
    const length = R * (0.38 + rnd() * 0.17);
    const width = R * (0.06 + rnd() * 0.028);
    drawLeaf(ctx, spread * R * 0.07, baseY, angle, length, width, def.colors.leaf, def.colors.outline);
  }
}

function drawPineCrown(ctx: CanvasRenderingContext2D, def: FruitDef, rnd: () => number): void {
  drawCrown(ctx, def, rnd);
}

function drawFruitDetails(
  ctx: CanvasRenderingContext2D,
  def: FruitDef,
  path: Path2D,
  rnd: () => number,
): void {
  ctx.save();
  ctx.clip(path);

  switch (def.shape) {
    case 'melon': {
      for (let stripe = -2; stripe <= 2; stripe += 1) {
        const offset = stripe * R * 0.21;
        const phase = stripe * 0.8;
        ctx.beginPath();
        for (let y = -R * 1.15; y <= R * 1.15; y += R * 0.14) {
          const x = offset + Math.sin(y / R * 2.2 + phase) * R * 0.055;
          if (y === -R * 1.15) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.strokeStyle = withAlpha(def.colors.dark, 0.68);
        ctx.lineWidth = R * 0.052;
        ctx.lineCap = 'round';
        ctx.stroke();
        ctx.strokeStyle = withAlpha(def.colors.light, 0.18);
        ctx.lineWidth = R * 0.012;
        ctx.stroke();
      }
      break;
    }
    case 'citrus': {
      for (let i = 0; i < 30; i += 1) {
        const angle = rnd() * TAU;
        const distance = Math.sqrt(rnd()) * R * 0.86;
        const size = R * (0.006 + rnd() * 0.013);
        ctx.fillStyle = withAlpha(def.colors.dark, 0.2 + rnd() * 0.16);
        ctx.beginPath();
        ctx.arc(Math.cos(angle) * distance, Math.sin(angle) * distance, size, 0, TAU);
        ctx.fill();
      }
      break;
    }
    case 'apple': {
      const dimple = ctx.createRadialGradient(0, -R * 0.82, 2, 0, -R * 0.82, R * 0.3);
      dimple.addColorStop(0, withAlpha(def.colors.dark, 0.72));
      dimple.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = dimple;
      ctx.fillRect(-R * 0.4, -R * 1.05, R * 0.8, R * 0.5);
      break;
    }
    case 'kiwi': {
      for (let i = 0; i < 64; i += 1) {
        const angle = rnd() * TAU;
        const distance = Math.sqrt(rnd()) * R * 0.92;
        const x = Math.cos(angle) * distance;
        const y = Math.sin(angle) * distance;
        ctx.strokeStyle = withAlpha(rnd() > 0.5 ? def.colors.light : def.colors.dark, 0.35);
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + (rnd() - 0.5) * R * 0.035, y + (rnd() - 0.5) * R * 0.035);
        ctx.stroke();
      }
      break;
    }
    case 'berry': {
      for (let row = 0; row < 5; row += 1) {
        for (let col = 0; col < 5; col += 1) {
          const x = (col - 2) * R * 0.23 + (row % 2) * R * 0.11;
          const y = (row - 2) * R * 0.22 + R * 0.06;
          ctx.save();
          ctx.translate(x, y);
          ctx.rotate(-0.2 + rnd() * 0.4);
          ctx.fillStyle = def.colors.seed;
          ctx.beginPath();
          ctx.ellipse(0, 0, R * 0.018, R * 0.033, 0, 0, TAU);
          ctx.fill();
          ctx.fillStyle = withAlpha('#ffffff', 0.45);
          ctx.beginPath();
          ctx.ellipse(-R * 0.004, -R * 0.012, R * 0.005, R * 0.009, 0, 0, TAU);
          ctx.fill();
          ctx.restore();
        }
      }
      break;
    }
    case 'pine': {
      ctx.strokeStyle = withAlpha(def.colors.dark, 0.42);
      ctx.lineWidth = 2.4;
      for (let offset = -R * 1.6; offset <= R * 1.6; offset += R * 0.19) {
        ctx.beginPath();
        ctx.moveTo(-R, offset - R);
        ctx.lineTo(R, offset + R);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(-R, offset + R);
        ctx.lineTo(R, offset - R);
        ctx.stroke();
      }
      break;
    }
    case 'dragon': {
      for (let i = 0; i < 24; i += 1) {
        const angle = rnd() * TAU;
        const distance = Math.sqrt(rnd()) * R * 0.86;
        ctx.fillStyle = withAlpha(rnd() > 0.45 ? def.colors.light : def.colors.dark, 0.2);
        ctx.beginPath();
        ctx.arc(Math.cos(angle) * distance, Math.sin(angle) * distance, R * (0.012 + rnd() * 0.02), 0, TAU);
        ctx.fill();
      }
      break;
    }
    case 'pear': {
      for (let i = 0; i < 32; i += 1) {
        const angle = rnd() * TAU;
        const distance = Math.sqrt(rnd()) * R * 0.9;
        ctx.fillStyle = withAlpha(def.colors.dark, 0.18 + rnd() * 0.16);
        ctx.beginPath();
        ctx.arc(Math.cos(angle) * distance, Math.sin(angle) * distance, R * (0.006 + rnd() * 0.012), 0, TAU);
        ctx.fill();
      }
      break;
    }
    case 'lemon': {
      for (let i = 0; i < 26; i += 1) {
        const angle = rnd() * TAU;
        const distance = Math.sqrt(rnd()) * R * 0.86;
        ctx.fillStyle = withAlpha(def.colors.dark, 0.16 + rnd() * 0.14);
        ctx.beginPath();
        ctx.arc(Math.cos(angle) * distance, Math.sin(angle) * distance, R * (0.006 + rnd() * 0.01), 0, TAU);
        ctx.fill();
      }
      break;
    }
    default:
      break;
  }

  // 统一的高光三角面，让每种水果都有低多边形切面感。
  ctx.fillStyle = withAlpha(def.colors.light, 0.2);
  fillPolygon(ctx, [
    [-R * 0.62, -R * 0.5],
    [-R * 0.2, -R * 0.83],
    [R * 0.02, -R * 0.54],
    [-R * 0.32, -R * 0.27],
  ], withAlpha(def.colors.light, 0.2));

  ctx.restore();
}

function drawFruitStem(
  ctx: CanvasRenderingContext2D,
  def: FruitDef,
  rnd: () => number,
): void {
  switch (def.shape) {
    case 'melon':
      drawStem(ctx, 0, -R * 0.9, R * 0.16, -0.12, '#4f3920');
      drawLeaf(ctx, R * 0.02, -R * 1.02, -2.5, R * 0.3, R * 0.09, def.colors.leaf, def.colors.outline);
      break;
    case 'citrus':
      drawStem(ctx, 0, -R * 0.94, R * 0.11, 0.1, '#4d341d');
      drawLeaf(ctx, R * 0.01, -R * 1.0, -2.35, R * 0.34, R * 0.1, def.colors.leaf, def.colors.outline);
      break;
    case 'apple':
      drawStem(ctx, 0, -R * 0.83, R * 0.19, 0.16, '#4c2e19');
      drawLeaf(ctx, R * 0.03, -R * 0.98, -2.15, R * 0.36, R * 0.11, def.colors.leaf, def.colors.outline);
      break;
    case 'pear':
      drawStem(ctx, 0, -R * 0.84, R * 0.18, 0.08, '#4c2e19');
      drawLeaf(ctx, R * 0.02, -R * 0.97, -2.3, R * 0.32, R * 0.09, def.colors.leaf, def.colors.outline);
      break;
    case 'lemon':
      drawLeaf(ctx, -R * 0.72, -R * 0.34, -1.9, R * 0.28, R * 0.075, def.colors.leaf, def.colors.outline);
      break;
    case 'pine':
      drawPineCrown(ctx, def, rnd);
      break;
    case 'berry': {
      drawStem(ctx, 0, -R * 0.94, R * 0.12, -0.08, '#4b6b2e');
      for (let i = 0; i < 5; i += 1) {
        const spread = (i - 2) / 2;
        drawLeaf(
          ctx,
          spread * R * 0.04,
          -R * 0.86,
          -Math.PI / 2 + spread * 0.8,
          R * (0.27 + rnd() * 0.05),
          R * 0.075,
          def.colors.leaf,
          def.colors.outline,
        );
      }
      break;
    }
    case 'dragon': {
      const points: Array<[number, number]> = [];
      for (let i = 0; i < 16; i += 1) {
        const angle = -Math.PI / 2 + (i / 16) * TAU;
        points.push(shapePoint(def, angle));
      }
      for (let i = 0; i < 16; i += 2) {
        const p0 = points[i];
        const p1 = points[(i + 1) % 16];
        const midX = (p0[0] + p1[0]) * 0.5 * R;
        const midY = (p0[1] + p1[1]) * 0.5 * R;
        const length = Math.hypot(midX, midY) || 1;
        const tipX = midX + (midX / length) * R * 0.16;
        const tipY = midY + (midY / length) * R * 0.16;
        fillPolygon(ctx, [
          [p0[0] * R * 0.97, p0[1] * R * 0.97],
          [tipX, tipY],
          [p1[0] * R * 0.97, p1[1] * R * 0.97],
        ], def.colors.leaf);
        ctx.strokeStyle = def.colors.outline;
        ctx.lineWidth = 1.8;
        ctx.stroke();
      }
      break;
    }
    default:
      break;
  }
}

function buildFruitArt(def: FruitDef): FruitArt {
  const [canvas, ctx] = createCanvas(SIZE, SIZE);
  const rnd = mulberry32(hashString(def.id));
  ctx.translate(CENTER, CENTER);

  const count = 16;
  const points: Array<[number, number]> = [];
  for (let i = 0; i < count; i += 1) {
    const angle = -Math.PI / 2 + (i / count) * TAU;
    const [x, y] = shapePoint(def, angle);
    const jitter = 0.988 + rnd() * 0.026;
    points.push([x * R * jitter, y * R * jitter]);
  }

  const silhouette = points.map(([x, y]) => [x / R, y / R] as [number, number]);
  const path = silhouettePath(points);

  ctx.fillStyle = mixColor(def.colors.dark, def.colors.base, 0.68);
  ctx.fill(path);

  const inner: Array<[number, number]> = points.map(([x, y]) => {
    const length = Math.hypot(x, y) || 1;
    const factor = 0.46 + rnd() * 0.13;
    return [x * factor + (rnd() - 0.5) * R * 0.025, y * factor + (rnd() - 0.5) * R * 0.025];
  });

  fillPolygon(ctx, inner, shadeColor(def.colors.base, -0.04));

  for (let i = 0; i < count; i += 1) {
    const p0 = points[i];
    const p1 = points[(i + 1) % count];
    const n0 = inner[i];
    const n1 = inner[(i + 1) % count];
    const midAngle = Math.atan2((p0[1] + p1[1]) * 0.5, (p0[0] + p1[0]) * 0.5);
    fillPolygon(ctx, [n0, p0, p1], facetColor(def, midAngle, rnd()));
    fillPolygon(ctx, [n0, p1, n1], facetColor(def, midAngle + 0.14, rnd()));
  }

  ctx.save();
  ctx.clip(path);
  const shade = ctx.createRadialGradient(-R * 0.3, -R * 0.36, R * 0.08, 0, 0, R * 1.08);
  shade.addColorStop(0, 'rgba(255,255,255,0.12)');
  shade.addColorStop(0.46, 'rgba(255,255,255,0)');
  shade.addColorStop(0.78, 'rgba(0,0,0,0.12)');
  shade.addColorStop(1, 'rgba(0,0,0,0.34)');
  ctx.fillStyle = shade;
  ctx.fillRect(-R * 1.3, -R * 1.3, R * 2.6, R * 2.6);
  ctx.restore();

  drawFruitDetails(ctx, def, path, rnd);

  ctx.strokeStyle = def.colors.outline;
  ctx.lineWidth = 5;
  ctx.lineJoin = 'round';
  ctx.stroke(path);

  ctx.strokeStyle = withAlpha(def.colors.light, 0.4);
  ctx.lineWidth = 1.6;
  ctx.stroke(path);

  drawFruitStem(ctx, def, rnd);

  return { canvas, silhouette };
}

export function warmupFruitArt(): void {
  for (const def of FRUIT_LIST) getFruitArt(def);
  getBombArt();
  getBananaArt('freeze');
  getBananaArt('double');
  getBananaArt('frenzy');
}

export function getFruitArt(def: FruitDef): FruitArt {
  const cached = fruitCache.get(def.id);
  if (cached) return cached;
  const art = buildFruitArt(def);
  fruitCache.set(def.id, art);
  return art;
}

function drawSeed(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  color: string,
  angle = 0,
): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.ellipse(0, 0, size * 0.55, size, 0, 0, TAU);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.18)';
  ctx.beginPath();
  ctx.ellipse(-size * 0.12, -size * 0.28, size * 0.18, size * 0.34, 0, 0, TAU);
  ctx.fill();
  ctx.restore();
}

/**
 * 在局部坐标里画一条切面：x 轴沿刀线，y 轴指向法线。
 * 调用方负责旋转/平移到刀线，并裁切到果块轮廓。
 */
export function drawCutFaceBand(
  ctx: CanvasRenderingContext2D,
  def: FruitDef,
  r: number,
  halfLength = r * 0.94,
): void {
  const h = Math.max(3.2, r * 0.29);
  const len = Math.max(halfLength, r * 0.16);
  const rind = def.shape === 'melon' ? '#1d6b3a' : shadeColor(def.colors.base, -0.16);

  ctx.save();

  ctx.fillStyle = withAlpha(def.colors.outline, 0.5);
  ctx.fillRect(-len, -h / 2 - 1.4, len * 2, h + 2.8);

  const gradient = ctx.createLinearGradient(0, -h / 2, 0, h / 2);
  gradient.addColorStop(0, shadeColor(def.colors.flesh, 0.28));
  gradient.addColorStop(0.32, def.colors.flesh);
  gradient.addColorStop(0.72, def.colors.flesh);
  gradient.addColorStop(1, shadeColor(def.colors.flesh, -0.24));
  ctx.fillStyle = gradient;
  ctx.fillRect(-len, -h / 2, len * 2, h);

  const rindWidth = Math.max(2.6, r * 0.115);
  ctx.fillStyle = rind;
  ctx.fillRect(-len, -h / 2, rindWidth, h);
  ctx.fillRect(len - rindWidth, -h / 2, rindWidth, h);

  if (def.shape === 'melon') {
    ctx.fillStyle = 'rgba(230,255,210,0.5)';
    ctx.fillRect(-len + rindWidth, -h / 2, Math.max(1, r * 0.018), h);
    ctx.fillRect(len - rindWidth - Math.max(1, r * 0.018), -h / 2, Math.max(1, r * 0.018), h);
  }

  switch (def.shape) {
    case 'melon': {
      const seeds = [
        [-0.52, -0.15],
        [-0.18, 0.2],
        [0.18, -0.2],
        [0.52, 0.14],
      ];
      for (const [sx, sy] of seeds) {
        drawSeed(ctx, sx * r, sy * h, Math.max(1.6, r * 0.035), def.colors.seed, sx * 0.8);
      }
      break;
    }
    case 'citrus': {
      ctx.fillStyle = 'rgba(255,248,224,0.72)';
      ctx.fillRect(-len + rindWidth, -h * 0.07, len * 2 - rindWidth * 2, Math.max(1.4, h * 0.14));
      ctx.strokeStyle = 'rgba(255,248,224,0.55)';
      ctx.lineWidth = 1.1;
      for (let i = -3; i <= 3; i += 1) {
        if (i === 0) continue;
        const x = (i / 3.6) * (len - rindWidth);
        ctx.beginPath();
        ctx.moveTo(x, -h * 0.46);
        ctx.lineTo(x + r * 0.04, h * 0.46);
        ctx.stroke();
      }
      break;
    }
    case 'apple':
    case 'pear': {
      drawSeed(ctx, -r * 0.14, h * 0.08, Math.max(1.5, r * 0.032), def.colors.seed, -0.45);
      drawSeed(ctx, r * 0.14, -h * 0.06, Math.max(1.5, r * 0.032), def.colors.seed, 0.5);
      break;
    }
    case 'kiwi': {
      ctx.fillStyle = 'rgba(255,255,240,0.72)';
      ctx.fillRect(-len + rindWidth, -h * 0.13, len * 2 - rindWidth * 2, Math.max(1.6, h * 0.26));
      for (let i = -3; i <= 3; i += 1) {
        drawSeed(ctx, (i / 4) * (len - rindWidth), (i % 2 === 0 ? -1 : 1) * h * 0.24, Math.max(1.2, r * 0.026), def.colors.seed, 0.2);
      }
      break;
    }
    case 'berry': {
      for (let i = -2; i <= 2; i += 1) {
        drawSeed(ctx, (i / 2.6) * (len - rindWidth), (i % 2 === 0 ? -1 : 1) * h * 0.18, Math.max(1.1, r * 0.022), def.colors.fleshAlt, 0.1);
      }
      break;
    }
    case 'pine': {
      ctx.fillStyle = withAlpha(def.colors.seed, 0.7);
      for (let i = -3; i <= 3; i += 1) {
        const x = (i / 3.4) * (len - rindWidth);
        const y = (i % 2 === 0 ? -1 : 1) * h * 0.2;
        ctx.beginPath();
        ctx.moveTo(x, y - 2);
        ctx.lineTo(x + 2.4, y);
        ctx.lineTo(x, y + 2);
        ctx.lineTo(x - 2.4, y);
        ctx.closePath();
        ctx.fill();
      }
      break;
    }
    case 'dragon': {
      for (let i = -4; i <= 4; i += 1) {
        drawSeed(ctx, (i / 4.4) * (len - rindWidth), (i % 3 === 0 ? 1 : -1) * h * (0.12 + (Math.abs(i) % 2) * 0.14), Math.max(1, r * 0.022), def.colors.seed, i * 0.5);
      }
      break;
    }
    case 'lemon': {
      ctx.fillStyle = 'rgba(255,255,235,0.66)';
      ctx.fillRect(-len + rindWidth, -h * 0.06, len * 2 - rindWidth * 2, Math.max(1.2, h * 0.12));
      ctx.strokeStyle = 'rgba(255,255,235,0.5)';
      ctx.lineWidth = 1;
      for (let i = -3; i <= 3; i += 1) {
        if (i === 0) continue;
        const x = (i / 3.5) * (len - rindWidth);
        ctx.beginPath();
        ctx.moveTo(x, -h * 0.42);
        ctx.lineTo(x + r * 0.03, h * 0.42);
        ctx.stroke();
      }
      break;
    }
    default:
      break;
  }

  ctx.strokeStyle = 'rgba(255,255,255,0.3)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(-len, -h / 2 + 0.7);
  ctx.lineTo(len, -h / 2 + 0.7);
  ctx.stroke();

  ctx.restore();
}

function buildBombArt(): HTMLCanvasElement {
  const [canvas, ctx] = createCanvas(SIZE, SIZE);
  const rnd = mulberry32(0xb0b5);
  ctx.translate(CENTER, CENTER);

  // 引线
  ctx.strokeStyle = '#4b3726';
  ctx.lineWidth = 6;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(R * 0.12, -R * 0.72);
  ctx.quadraticCurveTo(R * 0.42, -R * 0.94, R * 0.34, -R * 1.12);
  ctx.stroke();
  ctx.strokeStyle = '#2a1c12';
  ctx.lineWidth = 2;
  ctx.stroke();

  // 金属盖
  fillPolygon(ctx, [
    [-R * 0.2, -R * 0.78],
    [R * 0.18, -R * 0.8],
    [R * 0.24, -R * 0.9],
    [-R * 0.14, -R * 0.9],
  ], '#68707c');
  fillPolygon(ctx, [
    [-R * 0.2, -R * 0.78],
    [R * 0.18, -R * 0.8],
    [R * 0.16, -R * 0.72],
    [-R * 0.22, -R * 0.7],
  ], '#363c46');

  const sphereR = R * 0.82;
  const count = 16;
  const points: Array<[number, number]> = [];
  for (let i = 0; i < count; i += 1) {
    const angle = -Math.PI / 2 + (i / count) * TAU;
    const jitter = 0.985 + rnd() * 0.03;
    points.push([Math.cos(angle) * sphereR * jitter, Math.sin(angle) * sphereR * jitter + R * 0.06]);
  }
  const path = silhouettePath(points);
  ctx.fillStyle = '#20242c';
  ctx.fill(path);

  const inner = points.map(([x, y]) => [x * (0.46 + rnd() * 0.12), y * (0.46 + rnd() * 0.12) + R * 0.012] as [number, number]);
  fillPolygon(ctx, inner, '#272c35');
  for (let i = 0; i < count; i += 1) {
    const p0 = points[i];
    const p1 = points[(i + 1) % count];
    const n0 = inner[i];
    const n1 = inner[(i + 1) % count];
    const mid = Math.atan2((p0[1] + p1[1]) * 0.5, (p0[0] + p1[0]) * 0.5);
    const light = Math.max(0, Math.cos(mid) * -0.6 + Math.sin(mid) * -0.8);
    const fill = mixColor('#101218', '#565f6d', 0.12 + light * 0.72);
    fillPolygon(ctx, [n0, p0, p1], fill);
    fillPolygon(ctx, [n0, p1, n1], shadeColor(fill, -0.12));
  }
  ctx.strokeStyle = '#05060a';
  ctx.lineWidth = 5;
  ctx.lineJoin = 'round';
  ctx.stroke(path);

  ctx.save();
  ctx.clip(path);
  const glow = ctx.createRadialGradient(-R * 0.3, -R * 0.3, R * 0.06, 0, 0, R * 0.95);
  glow.addColorStop(0, 'rgba(255,90,110,0.22)');
  glow.addColorStop(0.5, 'rgba(255,90,110,0.03)');
  glow.addColorStop(1, 'rgba(0,0,0,0.38)');
  ctx.fillStyle = glow;
  ctx.fillRect(-R, -R, R * 2, R * 2);
  ctx.restore();

  // 危险标志
  const ty = R * 0.08;
  fillPolygon(ctx, [
    [0, ty - R * 0.28],
    [R * 0.3, ty + R * 0.24],
    [-R * 0.3, ty + R * 0.24],
  ], '#e3354b');
  ctx.strokeStyle = '#ffd8d8';
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.fillStyle = '#fff2e6';
  ctx.font = `900 ${Math.round(R * 0.34)}px "Arial Black", "Microsoft YaHei", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('!', 0, ty + R * 0.045);

  // 引线火花
  ctx.fillStyle = '#ffcf5c';
  ctx.beginPath();
  ctx.arc(R * 0.34, -R * 1.12, R * 0.055, 0, TAU);
  ctx.fill();
  ctx.fillStyle = '#fff6cc';
  ctx.beginPath();
  ctx.arc(R * 0.34, -R * 1.12, R * 0.026, 0, TAU);
  ctx.fill();

  return canvas;
}

export function getBombArt(): HTMLCanvasElement {
  if (!bombArt) bombArt = buildBombArt();
  return bombArt;
}

function drawSpecialIcon(ctx: CanvasRenderingContext2D, special: SpecialId, color: string): void {
  ctx.save();
  ctx.translate(0, R * 0.16);
  ctx.strokeStyle = '#161008';
  ctx.fillStyle = color;

  if (special === 'freeze') {
    ctx.lineWidth = 7;
    ctx.lineCap = 'round';
    for (let i = 0; i < 3; i += 1) {
      const angle = (i / 3) * Math.PI;
      ctx.save();
      ctx.rotate(angle);
      ctx.beginPath();
      ctx.moveTo(-R * 0.14, 0);
      ctx.lineTo(R * 0.14, 0);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(R * 0.07, -R * 0.05);
      ctx.lineTo(R * 0.14, 0);
      ctx.lineTo(R * 0.07, R * 0.05);
      ctx.stroke();
      ctx.restore();
    }
  } else if (special === 'double') {
    ctx.font = `900 ${Math.round(R * 0.28)}px "Arial Black", "Microsoft YaHei", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 7;
    ctx.strokeStyle = '#161008';
    ctx.strokeText('×2', 0, 0);
    ctx.fillStyle = '#fff6cf';
    ctx.fillText('×2', 0, 0);
  } else {
    fillPolygon(ctx, [
      [R * 0.04, -R * 0.24],
      [-R * 0.1, R * 0.02],
      [0, R * 0.02],
      [-R * 0.05, R * 0.25],
      [R * 0.12, -R * 0.03],
      [R * 0.02, -R * 0.03],
    ], color);
    ctx.strokeStyle = '#161008';
    ctx.lineWidth = 3;
    ctx.stroke();
  }

  ctx.restore();
}

function buildBananaArt(special: SpecialId): HTMLCanvasElement {
  const [canvas, ctx] = createCanvas(SIZE, SIZE);
  ctx.translate(CENTER, CENTER);
  ctx.rotate(-0.16);

  const outer: Array<[number, number]> = [];
  const inner: Array<[number, number]> = [];
  const steps = 14;
  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps;
    const x = (t - 0.5) * R * 1.72;
    const centerY = Math.sin(Math.PI * t) * R * 0.36 + R * 0.04;
    const half = Math.pow(Math.sin(Math.PI * t), 0.62) * R * 0.23 + R * 0.014;
    outer.push([x, centerY + half]);
    inner.push([x, centerY - half]);
  }

  const shape: Array<[number, number]> = [...outer, ...inner.slice().reverse()];
  const path = new Path2D();
  shape.forEach(([x, y], i) => (i === 0 ? path.moveTo(x, y) : path.lineTo(x, y)));
  path.closePath();

  const body = ctx.createLinearGradient(0, -R * 0.3, 0, R * 0.58);
  body.addColorStop(0, '#ffe88a');
  body.addColorStop(0.45, '#ffd24c');
  body.addColorStop(1, '#d8951d');
  ctx.fillStyle = body;
  ctx.fill(path);

  ctx.save();
  ctx.clip(path);
  for (let i = 0; i < 5; i += 1) {
    const x = (i - 2) * R * 0.28;
    fillPolygon(ctx, [
      [x - R * 0.1, -R * 0.3],
      [x + R * 0.035, -R * 0.3],
      [x + R * 0.16, R * 0.6],
      [x + R * 0.02, R * 0.6],
    ], withAlpha(i % 2 === 0 ? '#b9780f' : '#fff0a0', i % 2 === 0 ? 0.2 : 0.26));
  }
  ctx.restore();

  ctx.strokeStyle = '#5f3d0b';
  ctx.lineWidth = 5;
  ctx.lineJoin = 'round';
  ctx.stroke(path);

  // 两端深色果蒂
  for (const t of [0, 1]) {
    const x = (t - 0.5) * R * 1.72;
    const y = Math.sin(Math.PI * t) * R * 0.36 + R * 0.04;
    ctx.fillStyle = '#6d4a13';
    ctx.beginPath();
    ctx.arc(x, y, R * 0.045, 0, TAU);
    ctx.fill();
  }

  // 高光
  ctx.strokeStyle = 'rgba(255,255,225,0.45)';
  ctx.lineWidth = 4;
  ctx.lineCap = 'round';
  ctx.beginPath();
  for (let i = 1; i < steps; i += 1) {
    const t = i / steps;
    const x = (t - 0.5) * R * 1.72;
    const y = Math.sin(Math.PI * t) * R * 0.36 - Math.pow(Math.sin(Math.PI * t), 0.62) * R * 0.14;
    if (i === 1) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();

  // 特殊图标底
  ctx.fillStyle = 'rgba(22,16,8,0.82)';
  ctx.beginPath();
  ctx.ellipse(0, R * 0.16, R * 0.26, R * 0.2, 0, 0, TAU);
  ctx.fill();
  ctx.strokeStyle = special === 'freeze' ? '#6ce8ff' : special === 'double' ? '#ffcf5c' : '#b78cff';
  ctx.lineWidth = 3;
  ctx.stroke();

  drawSpecialIcon(
    ctx,
    special,
    special === 'freeze' ? '#bff5ff' : special === 'double' ? '#ffcf5c' : '#e0c2ff',
  );

  // 外发光圈
  ctx.strokeStyle = special === 'freeze' ? 'rgba(108,232,255,0.5)' : special === 'double' ? 'rgba(255,207,92,0.5)' : 'rgba(183,140,255,0.5)';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.arc(0, 0, R * 0.94, 0, TAU);
  ctx.stroke();

  return canvas;
}

export function getBananaArt(special: SpecialId): HTMLCanvasElement {
  const cached = bananaCache.get(special);
  if (cached) return cached;
  const art = buildBananaArt(special);
  bananaCache.set(special, art);
  return art;
}

export const SPECIAL_COLORS: Record<SpecialId, { color: string; glow: string; label: string; icon: string }> = {
  freeze: { color: '#6ce8ff', glow: 'rgba(108,232,255,0.55)', label: '冰冻', icon: '❄' },
  double: { color: '#ffcf5c', glow: 'rgba(255,207,92,0.55)', label: '双倍', icon: '×2' },
  frenzy: { color: '#b78cff', glow: 'rgba(183,140,255,0.55)', label: '狂热', icon: '⚡' },
};

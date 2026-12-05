export const TAU = Math.PI * 2;

export const clamp = (value: number, min: number, max: number): number =>
  value < min ? min : value > max ? max : value;

export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

export const rand = (min: number, max: number): number => min + Math.random() * (max - min);

export const randInt = (min: number, max: number): number => Math.floor(rand(min, max + 1));

export const pick = <T>(items: readonly T[]): T => items[Math.floor(Math.random() * items.length)];

export const chance = (probability: number): boolean => Math.random() < probability;

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function createCanvas(width: number, height: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('canvas 2d context unavailable');
  return [canvas, ctx];
}

export function polygonPath(ctx: CanvasRenderingContext2D, points: readonly number[][]): void {
  ctx.beginPath();
  for (let i = 0; i < points.length; i += 1) {
    const [x, y] = points[i];
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
}

export function fillPolygon(
  ctx: CanvasRenderingContext2D,
  points: readonly number[][],
  fill: string | CanvasGradient,
): void {
  polygonPath(ctx, points);
  ctx.fillStyle = fill;
  ctx.fill();
}

interface RGB {
  r: number;
  g: number;
  b: number;
}

const rgbCache = new Map<string, RGB>();

export function hexToRgb(hex: string): RGB {
  const cached = rgbCache.get(hex);
  if (cached) return cached;
  const normalized = hex.replace('#', '');
  const full = normalized.length === 3
    ? normalized.split('').map((char) => char + char).join('')
    : normalized;
  const value = Number.parseInt(full, 16);
  const rgb = {
    r: (value >> 16) & 255,
    g: (value >> 8) & 255,
    b: value & 255,
  };
  rgbCache.set(hex, rgb);
  return rgb;
}

const toHex = (value: number): string =>
  Math.round(clamp(value, 0, 255)).toString(16).padStart(2, '0');

export function mixColor(a: string, b: string, t: number): string {
  const from = hexToRgb(a);
  const to = hexToRgb(b);
  const amount = clamp(t, 0, 1);
  return `#${toHex(lerp(from.r, to.r, amount))}${toHex(lerp(from.g, to.g, amount))}${toHex(lerp(from.b, to.b, amount))}`;
}

/** amount > 0 提亮，< 0 压暗。 */
export function shadeColor(hex: string, amount: number): string {
  return amount >= 0 ? mixColor(hex, '#ffffff', amount) : mixColor(hex, '#000000', -amount);
}

export function withAlpha(hex: string, alpha: number): string {
  const { r, g, b } = hexToRgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${clamp(alpha, 0, 1)})`;
}

export function segmentCircleHit(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  cx: number,
  cy: number,
  radius: number,
): boolean {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lengthSq = dx * dx + dy * dy;
  if (lengthSq < 0.0001) {
    const ox = cx - x1;
    const oy = cy - y1;
    return ox * ox + oy * oy <= radius * radius;
  }
  let t = ((cx - x1) * dx + (cy - y1) * dy) / lengthSq;
  t = clamp(t, 0, 1);
  const px = x1 + dx * t;
  const py = y1 + dy * t;
  const ox = cx - px;
  const oy = cy - py;
  return ox * ox + oy * oy <= radius * radius;
}

export function formatScore(value: number): string {
  return Math.max(0, Math.round(value)).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

export function readStorage<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw == null ? fallback : (JSON.parse(raw) as T);
  } catch {
    return fallback;
  }
}

export function writeStorage(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // iframe / 隐私模式下可能不可用，静默忽略。
  }
}

export function easeOutCubic(t: number): number {
  return 1 - (1 - t) ** 3;
}

export function easeOutBack(t: number): number {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * (t - 1) ** 3 + c1 * (t - 1) ** 2;
}

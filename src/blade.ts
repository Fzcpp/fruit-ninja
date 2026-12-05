import { TAU, withAlpha } from './util';

interface TrailPoint {
  x: number;
  y: number;
  t: number;
}

export interface SliceSegment {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  speed: number;
  angle: number;
}

const TRAIL_MS = 250;

/** 鼠标 / 触摸的刀锋轨迹，同时产出用于命中判定的线段。 */
export class Blade {
  private points: TrailPoint[] = [];
  private active = false;
  private pointerId = -1;
  private lastTime = 0;

  get isActive(): boolean {
    return this.active;
  }

  get activePointer(): number {
    return this.pointerId;
  }

  start(x: number, y: number, pointerId: number, now: number): void {
    this.active = true;
    this.pointerId = pointerId;
    this.lastTime = now;
    this.points = [{ x, y, t: now }];
  }

  move(x: number, y: number, now: number): SliceSegment | null {
    if (!this.active) return null;
    const last = this.points[this.points.length - 1];
    if (!last) {
      this.points.push({ x, y, t: now });
      return null;
    }
    const dx = x - last.x;
    const dy = y - last.y;
    const distance = Math.hypot(dx, dy);
    if (distance < 1.4) return null;
    const dt = Math.max(1, now - this.lastTime);
    const speed = distance / (dt / 1000);
    this.lastTime = now;
    this.points.push({ x, y, t: now });
    if (this.points.length > 48) this.points.shift();
    return {
      x1: last.x,
      y1: last.y,
      x2: x,
      y2: y,
      speed,
      angle: Math.atan2(dy, dx),
    };
  }

  end(now: number): void {
    if (!this.active) return;
    this.active = false;
    const last = this.points[this.points.length - 1];
    if (last) last.t = Math.min(last.t, now - TRAIL_MS * 0.35);
    this.pointerId = -1;
  }

  reset(): void {
    this.points = [];
    this.active = false;
    this.pointerId = -1;
    this.lastTime = 0;
  }

  update(now: number): void {
    this.points = this.points.filter((point) => now - point.t <= TRAIL_MS);
  }

  draw(ctx: CanvasRenderingContext2D, now: number, accent: string): void {
    const points = this.points.filter((point) => now - point.t <= TRAIL_MS);
    if (points.length === 0) return;

    if (points.length === 1) {
      const point = points[0];
      const age = (now - point.t) / TRAIL_MS;
      const alpha = 1 - age;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.fillStyle = accent;
      ctx.shadowColor = accent;
      ctx.shadowBlur = 18;
      ctx.beginPath();
      ctx.arc(point.x, point.y, 4.5, 0, TAU);
      ctx.fill();
      ctx.restore();
      return;
    }

    const ribbon = this.makeRibbon(points, 1);
    const core = this.makeRibbon(points, 0.32);
    const first = points[0];
    const last = points[points.length - 1];
    const gradient = ctx.createLinearGradient(first.x, first.y, last.x, last.y);
    gradient.addColorStop(0, withAlpha(accent, 0));
    gradient.addColorStop(0.55, withAlpha(accent, 0.48));
    gradient.addColorStop(1, withAlpha(accent, 0.92));

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = gradient;
    ctx.shadowColor = accent;
    ctx.shadowBlur = 20;
    ctx.fill(ribbon);
    ctx.restore();

    ctx.save();
    ctx.fillStyle = gradient;
    ctx.globalAlpha = 0.52;
    ctx.fill(ribbon);
    ctx.restore();

    const coreGradient = ctx.createLinearGradient(first.x, first.y, last.x, last.y);
    coreGradient.addColorStop(0, 'rgba(255,255,255,0)');
    coreGradient.addColorStop(0.5, 'rgba(255,255,255,0.38)');
    coreGradient.addColorStop(1, 'rgba(255,255,255,0.95)');
    ctx.save();
    ctx.fillStyle = coreGradient;
    ctx.fill(core);
    ctx.restore();

    // 刀尖光点
    const headAlpha = this.active ? 1 : Math.max(0, 1 - (now - last.t) / TRAIL_MS);
    if (headAlpha > 0) {
      ctx.save();
      ctx.globalAlpha = headAlpha;
      ctx.globalCompositeOperation = 'lighter';
      const glow = ctx.createRadialGradient(last.x, last.y, 0, last.x, last.y, 16);
      glow.addColorStop(0, 'rgba(255,255,255,0.9)');
      glow.addColorStop(0.3, withAlpha(accent, 0.55));
      glow.addColorStop(1, withAlpha(accent, 0));
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(last.x, last.y, 16, 0, TAU);
      ctx.fill();
      ctx.restore();
    }
  }

  private makeRibbon(points: TrailPoint[], thicknessScale: number): Path2D {
    const left: Array<[number, number]> = [];
    const right: Array<[number, number]> = [];
    const count = points.length;

    for (let i = 0; i < count; i += 1) {
      const point = points[i];
      const prev = points[Math.max(0, i - 1)];
      const next = points[Math.min(count - 1, i + 1)];
      let dx = next.x - prev.x;
      let dy = next.y - prev.y;
      const length = Math.hypot(dx, dy) || 1;
      dx /= length;
      dy /= length;
      const nx = -dy;
      const ny = dx;
      const t = i / (count - 1);
      const width = (1.4 + 7.6 * t ** 0.72) * thicknessScale;
      left.push([point.x + nx * width * 0.5, point.y + ny * width * 0.5]);
      right.push([point.x - nx * width * 0.5, point.y - ny * width * 0.5]);
    }

    const path = new Path2D();
    path.moveTo(left[0][0], left[0][1]);
    for (let i = 1; i < left.length; i += 1) path.lineTo(left[i][0], left[i][1]);
    for (let i = right.length - 1; i >= 0; i -= 1) path.lineTo(right[i][0], right[i][1]);
    path.closePath();
    return path;
  }
}

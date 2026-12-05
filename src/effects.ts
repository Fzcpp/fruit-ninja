import type { FruitDef, SpecialId } from './types';
import {
  TAU,
  clamp,
  createCanvas,
  easeOutCubic,
  rand,
  withAlpha,
} from './util';

type ParticleType = 'juice' | 'rind' | 'spark' | 'smoke' | 'ice' | 'ember' | 'confetti';

interface Particle {
  type: ParticleType;
  x: number;
  y: number;
  vx: number;
  vy: number;
  gravity: number;
  drag: number;
  age: number;
  life: number;
  size: number;
  color: string;
  rot: number;
  vr: number;
  grow: number;
}

interface Blob {
  x: number;
  y: number;
  r: number;
  points: Array<[number, number]>;
}

interface Splat {
  x: number;
  y: number;
  angle: number;
  age: number;
  life: number;
  color: string;
  blobs: Blob[];
  highlights: Array<[number, number, number]>;
  art: HTMLCanvasElement;
  artSize: number;
}

interface Popup {
  x: number;
  y: number;
  text: string;
  sub: string;
  color: string;
  size: number;
  age: number;
  life: number;
}

interface Ring {
  x: number;
  y: number;
  r0: number;
  r1: number;
  width: number;
  color: string;
  age: number;
  life: number;
}

function blobPoints(radius: number): Array<[number, number]> {
  const count = 7;
  const points: Array<[number, number]> = [];
  for (let i = 0; i < count; i += 1) {
    const angle = (i / count) * TAU;
    const length = radius * rand(0.72, 1.16);
    points.push([Math.cos(angle) * length, Math.sin(angle) * length]);
  }
  return points;
}

function makeSplat(x: number, y: number, radius: number, color: string): Splat {
  const blobs: Blob[] = [
    { x: 0, y: 0, r: radius * 0.62, points: blobPoints(radius * 0.62) },
  ];
  const satellites = 3 + Math.floor(Math.random() * 4);
  for (let i = 0; i < satellites; i += 1) {
    const angle = rand(0, TAU);
    const distance = radius * rand(0.42, 0.96);
    const size = radius * rand(0.12, 0.34);
    blobs.push({
      x: Math.cos(angle) * distance,
      y: Math.sin(angle) * distance,
      r: size,
      points: blobPoints(size),
    });
  }
  const highlights: Array<[number, number, number]> = [];
  for (let i = 0; i < 3; i += 1) {
    highlights.push([rand(-radius * 0.4, radius * 0.4), rand(-radius * 0.4, radius * 0.4), rand(1, 2.4)]);
  }
  return {
    x,
    y,
    angle: rand(0, TAU),
    age: 0,
    life: rand(9, 15),
    color,
    blobs,
    highlights,
    art: document.createElement('canvas'),
    artSize: 0,
  };
}

/**
 * 游戏世界特效：果汁、污渍、冲击波、飘字、震屏和全屏闪光。
 * 粒子数量有上限，避免长时间游玩后掉帧。
 */
export class Effects {
  private particles: Particle[] = [];
  private splats: Splat[] = [];
  private popups: Popup[] = [];
  private rings: Ring[] = [];
  private shake = 0;
  private flashColor = '#ffffff';
  private flashAlpha = 0;
  private flashDecay = 2;
  private readonly maxParticles = 420;
  private readonly maxSplats = 26;
  private dpr = 1;
  private reducedMotion = false;

  setDpr(dpr: number): void {
    this.dpr = clamp(dpr, 1, 1.5);
  }

  setReducedMotion(value: boolean): void {
    this.reducedMotion = value;
  }

  /** 污渍形状不再变化；生成时烘焙，之后每帧只 drawImage。 */
  private bakeSplat(splat: Splat): void {
    const radius = Math.max(8, splat.blobs[0]?.r / 0.62 || 8);
    const logicalSize = Math.ceil(radius * 2.8);
    const scale = this.dpr;
    const [canvas, ctx] = createCanvas(logicalSize * scale, logicalSize * scale);
    ctx.setTransform(scale, 0, 0, scale, canvas.width / 2, canvas.height / 2);
    ctx.rotate(splat.angle);

    ctx.globalAlpha = 0.42;
    ctx.fillStyle = splat.color;
    for (const blob of splat.blobs) {
      ctx.beginPath();
      blob.points.forEach(([x, y], index) => {
        if (index === 0) ctx.moveTo(blob.x + x, blob.y + y);
        else ctx.lineTo(blob.x + x, blob.y + y);
      });
      ctx.closePath();
      ctx.fill();
    }

    ctx.globalAlpha = 0.21;
    ctx.fillStyle = withAlpha('#ffffff', 0.8);
    for (const [x, y, size] of splat.highlights) {
      ctx.beginPath();
      ctx.arc(x, y, size, 0, TAU);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    splat.art = canvas;
    splat.artSize = logicalSize;
  }

  clearSplats(): void {
    this.splats = [];
  }

  reset(): void {
    this.particles = [];
    this.splats = [];
    this.popups = [];
    this.rings = [];
    this.shake = 0;
    this.flashAlpha = 0;
  }

  update(dt: number): void {
    for (const particle of this.particles) {
      particle.age += dt;
      particle.vx *= Math.max(0, 1 - particle.drag * dt);
      particle.vy += particle.gravity * dt;
      particle.x += particle.vx * dt;
      particle.y += particle.vy * dt;
      particle.rot += particle.vr * dt;
      if (particle.grow !== 0) particle.size += particle.grow * dt;
    }
    this.particles = this.particles.filter((particle) => particle.age < particle.life);

    for (const splat of this.splats) splat.age += dt;
    this.splats = this.splats.filter((splat) => splat.age < splat.life);

    for (const popup of this.popups) {
      popup.age += dt;
      popup.y -= 44 * dt;
    }
    this.popups = this.popups.filter((popup) => popup.age < popup.life);

    for (const ring of this.rings) ring.age += dt;
    this.rings = this.rings.filter((ring) => ring.age < ring.life);

    this.shake = Math.max(0, this.shake - dt * 26);
    this.flashAlpha = Math.max(0, this.flashAlpha - this.flashDecay * dt);
  }

  getShake(): [number, number] {
    if (this.shake <= 0.1) return [0, 0];
    return [rand(-this.shake, this.shake), rand(-this.shake, this.shake)];
  }

  flash(color: string, alpha: number, decay = 2.2): void {
    this.flashColor = color;
    this.flashAlpha = Math.max(this.flashAlpha, alpha);
    this.flashDecay = decay;
  }

  addShake(amount: number): void {
    this.shake = Math.max(this.shake, amount);
  }

  addSplat(x: number, y: number, radius: number, color: string, life = 11): void {
    const splat = makeSplat(x, y, radius, color);
    splat.life = life;
    this.bakeSplat(splat);
    this.splats.push(splat);
    if (this.splats.length > this.maxSplats) this.splats.shift();
  }

  addPopup(x: number, y: number, text: string, color: string, size = 22, sub = '', life = 1.1): void {
    this.popups.push({ x, y, text, sub, color, size, age: 0, life });
  }

  addRing(
    x: number,
    y: number,
    r0: number,
    r1: number,
    color: string,
    life = 0.45,
    width = 2.5,
  ): void {
    this.rings.push({ x, y, r0, r1, color, age: 0, life, width });
  }

  sliceBurst(x: number, y: number, radius: number, def: FruitDef, cutAngle: number, power = 1): void {
    const normal = cutAngle + Math.PI / 2;
    const count = this.reducedMotion ? Math.max(3, Math.round(4 * power)) : Math.round(12 * power);
    for (let i = 0; i < count; i += 1) {
      const angle = normal + rand(-0.85, 0.85) + (i % 2 === 0 ? 0 : Math.PI);
      const speed = rand(60, 250) * power;
      this.addParticle({
        type: 'juice',
        x: x + rand(-radius * 0.3, radius * 0.3),
        y: y + rand(-radius * 0.3, radius * 0.3),
        vx: Math.cos(angle) * speed + rand(-40, 40),
        vy: Math.sin(angle) * speed - rand(20, 100),
        gravity: 950,
        drag: 0.45,
        life: rand(0.5, 1.05),
        size: rand(2.2, 6.2),
        color: Math.random() > 0.32 ? def.colors.juice : def.colors.flesh,
      });
    }

    const rindCount = this.reducedMotion ? 1 : Math.max(1, Math.round((radius / 10) * power));
    for (let i = 0; i < rindCount; i += 1) {
      const angle = rand(0, TAU);
      this.addParticle({
        type: 'rind',
        x,
        y,
        vx: Math.cos(angle) * rand(40, 170),
        vy: Math.sin(angle) * rand(30, 140) - 40,
        gravity: 900,
        drag: 0.2,
        life: rand(0.45, 0.9),
        size: rand(2.5, 5.5),
        color: Math.random() > 0.4 ? def.colors.base : def.colors.dark,
        rot: rand(0, TAU),
        vr: rand(-10, 10),
      });
    }

    // 整果第一刀 power 较大；继续切小块时把污渍、果皮和冲击环都收小，避免满屏粉色。
    this.addSplat(
      x,
      y,
      radius * (0.75 + power * 0.55) * rand(1, 1.35),
      def.colors.juice,
      power < 0.6 ? 6 : 11,
    );
    this.addRing(x, y, radius * 0.35, radius * (1.2 + power * 0.25), withAlpha('#ffffff', 0.7), 0.24, 2);
  }

  bananaBurst(x: number, y: number, radius: number, special: SpecialId): void {
    const burstCount = this.reducedMotion ? 8 : 22;
    const palette = special === 'freeze'
      ? ['#bff7ff', '#6ce8ff', '#ffffff']
      : special === 'double'
        ? ['#ffe9a8', '#ffcf5c', '#fff6d9']
        : ['#e0c2ff', '#b78cff', '#ffcf5c'];
    for (let i = 0; i < burstCount; i += 1) {
      const angle = rand(0, TAU);
      const speed = rand(60, 250);
      this.addParticle({
        type: special === 'freeze' ? 'ice' : 'spark',
        x,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        gravity: special === 'freeze' ? 300 : 120,
        drag: 0.6,
        life: rand(0.45, 1),
        size: rand(2, 5),
        color: palette[i % palette.length],
        rot: rand(0, TAU),
        vr: rand(-8, 8),
      });
    }
    this.addRing(x, y, radius * 0.4, radius * 2.4, special === 'freeze' ? '#bff7ff' : special === 'double' ? '#ffcf5c' : '#d3b5ff', 0.55, 3);
    this.flash(special === 'freeze' ? '#bff7ff' : special === 'double' ? '#ffcf5c' : '#c9a6ff', 0.16, 3.2);
  }

  bomb(x: number, y: number, radius: number): void {
    this.addShake(24);
    this.flash('#fff1d6', 0.74, 2.4);
    for (let i = 0; i < 34; i += 1) {
      const angle = rand(0, TAU);
      const speed = rand(80, 460);
      this.addParticle({
        type: i % 3 === 0 ? 'ember' : 'spark',
        x,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        gravity: 520,
        drag: 0.3,
        life: rand(0.35, 0.95),
        size: rand(1.8, 5),
        color: i % 3 === 0 ? '#ff9d3d' : i % 2 === 0 ? '#ffcf5c' : '#fff3cc',
      });
    }
    for (let i = 0; i < 18; i += 1) {
      const angle = rand(0, TAU);
      const speed = rand(25, 150);
      this.addParticle({
        type: 'smoke',
        x: x + rand(-radius * 0.3, radius * 0.3),
        y: y + rand(-radius * 0.3, radius * 0.3),
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 30,
        gravity: -28,
        drag: 0.8,
        life: rand(0.8, 1.7),
        size: rand(8, 20),
        color: i % 2 === 0 ? '#2a211b' : '#46332a',
        grow: 22,
      });
    }
    this.addRing(x, y, radius * 0.4, radius * 3.4, '#ffd28a', 0.45, 4);
    this.addRing(x, y, radius * 0.2, radius * 2.1, '#ffffff', 0.28, 2);
    this.addSplat(x + rand(-20, 20), y + rand(-20, 20), radius * 1.8, '#1c130e', 16);
  }

  freezeBurst(width: number, height: number): void {
    this.flash('#bff7ff', 0.24, 2.6);
    for (let i = 0; i < 32; i += 1) {
      this.addParticle({
        type: 'ice',
        x: rand(0, width),
        y: rand(-30, height * 0.55),
        vx: rand(-18, 18),
        vy: rand(20, 70),
        gravity: 40,
        drag: 0.15,
        life: rand(0.8, 2),
        size: rand(1.5, 4.2),
        color: Math.random() > 0.5 ? '#bff7ff' : '#6ce8ff',
        rot: rand(0, TAU),
        vr: rand(-5, 5),
      });
    }
    this.addRing(width / 2, height * 0.5, 20, Math.max(width, height) * 0.75, withAlpha('#bff7ff', 0.35), 0.75, 2);
  }

  frenzyBurst(width: number, height: number): void {
    this.flash('#d3b5ff', 0.14, 3);
    const burstCount = this.reducedMotion ? 8 : 22;
    for (let i = 0; i < burstCount; i += 1) {
      this.addParticle({
        type: 'confetti',
        x: rand(0, width),
        y: rand(-20, height * 0.4),
        vx: rand(-40, 40),
        vy: rand(20, 90),
        gravity: 160,
        drag: 0.2,
        life: rand(1, 2.4),
        size: rand(2, 5),
        color: ['#b78cff', '#ffcf5c', '#ff5a6e'][i % 3],
        rot: rand(0, TAU),
        vr: rand(-8, 8),
      });
    }
  }

  drawSplats(ctx: CanvasRenderingContext2D): void {
    let hasDrawn = false;
    for (const splat of this.splats) {
      const fadeStart = splat.life * 0.55;
      const alpha = splat.age < fadeStart
        ? 1
        : 1 - (splat.age - fadeStart) / (splat.life - fadeStart);
      if (alpha <= 0 || splat.artSize <= 0) continue;
      const half = splat.artSize / 2;
      ctx.globalAlpha = clamp(alpha, 0, 1);
      ctx.drawImage(splat.art, splat.x - half, splat.y - half, splat.artSize, splat.artSize);
      hasDrawn = true;
    }
    if (hasDrawn) ctx.globalAlpha = 1;
  }

  draw(ctx: CanvasRenderingContext2D): void {
    // 烟雾在普通层
    for (const particle of this.particles) {
      const t = particle.age / particle.life;
      if (t >= 1) continue;
      const alpha = particle.type === 'smoke' ? (1 - t) * 0.16 : (1 - t);
      if (particle.type === 'smoke') {
        ctx.globalAlpha = alpha;
        ctx.fillStyle = particle.color;
        ctx.beginPath();
        ctx.arc(particle.x, particle.y, particle.size, 0, TAU);
        ctx.fill();
      }
    }
    ctx.globalAlpha = 1;

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const ring of this.rings) {
      const t = clamp(ring.age / ring.life, 0, 1);
      const radius = ring.r0 + (ring.r1 - ring.r0) * easeOutCubic(t);
      ctx.globalAlpha = (1 - t) * 0.75;
      ctx.strokeStyle = ring.color;
      ctx.lineWidth = ring.width * (1 - t * 0.5);
      ctx.beginPath();
      ctx.arc(ring.x, ring.y, radius, 0, TAU);
      ctx.stroke();
    }
    ctx.restore();
    ctx.globalAlpha = 1;

    for (const particle of this.particles) {
      const t = particle.age / particle.life;
      if (t >= 1 || particle.type === 'smoke') continue;
      const alpha = 1 - t;
      ctx.save();
      ctx.translate(particle.x, particle.y);

      if (particle.type === 'juice') {
        ctx.rotate(particle.rot);
        ctx.globalAlpha = alpha;
        ctx.fillStyle = particle.color;
        const s = particle.size;
        ctx.beginPath();
        ctx.moveTo(0, -s * 1.2);
        ctx.lineTo(s * 0.72, 0);
        ctx.lineTo(0, s);
        ctx.lineTo(-s * 0.72, 0);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,0.35)';
        ctx.beginPath();
        ctx.arc(-s * 0.18, -s * 0.28, s * 0.22, 0, TAU);
        ctx.fill();
      } else if (particle.type === 'rind') {
        ctx.rotate(particle.rot);
        ctx.globalAlpha = alpha;
        ctx.fillStyle = particle.color;
        const s = particle.size;
        ctx.beginPath();
        ctx.moveTo(-s, -s * 0.5);
        ctx.lineTo(s, so(particle.age, s));
        ctx.lineTo(-s * 0.2, s);
        ctx.closePath();
        ctx.fill();
      } else if (particle.type === 'ice') {
        ctx.rotate(particle.rot);
        ctx.globalAlpha = alpha * 0.9;
        ctx.fillStyle = particle.color;
        const s = particle.size;
        ctx.beginPath();
        ctx.moveTo(0, -s * 1.4);
        ctx.lineTo(s, 0);
        ctx.lineTo(0, s * 1.4);
        ctx.lineTo(-s, 0);
        ctx.closePath();
        ctx.fill();
      } else if (particle.type === 'confetti') {
        ctx.rotate(particle.rot);
        ctx.globalAlpha = alpha;
        ctx.fillStyle = particle.color;
        ctx.fillRect(-particle.size, -particle.size * 0.45, particle.size * 2, particle.size * 0.9);
      } else if (particle.type === 'ember') {
        ctx.globalAlpha = alpha;
        ctx.fillStyle = particle.color;
        ctx.beginPath();
        ctx.arc(0, 0, particle.size, 0, TAU);
        ctx.fill();
        ctx.fillStyle = 'rgba(255,255,235,0.85)';
        ctx.beginPath();
        ctx.arc(0, 0, particle.size * 0.36, 0, TAU);
        ctx.fill();
      } else {
        ctx.globalAlpha = alpha;
        ctx.strokeStyle = particle.color;
        ctx.lineWidth = Math.max(1.2, particle.size * 0.5);
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(-particle.vx * 0.018, -particle.vy * 0.018);
        ctx.stroke();
      }
      ctx.restore();
    }

    for (const popup of this.popups) {
      const t = popup.age / popup.life;
      let alpha = 1;
      if (t > 0.68) alpha = 1 - (t - 0.68) / 0.32;
      const scale = popup.age < 0.16 ? 0.6 + 0.4 * easeOutCubic(popup.age / 0.16) + 0.08 * Math.sin((popup.age / 0.16) * Math.PI) : 1;
      ctx.save();
      ctx.translate(popup.x, popup.y);
      ctx.scale(scale, scale);
      ctx.globalAlpha = clamp(alpha, 0, 1);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = `900 ${popup.size}px "Bahnschrift", "Arial Black", "Microsoft YaHei", sans-serif`;
      ctx.lineWidth = Math.max(3, popup.size * 0.18);
      ctx.strokeStyle = 'rgba(8,6,5,0.72)';
      ctx.lineJoin = 'round';
      ctx.strokeText(popup.text, 0, 0);
      ctx.fillStyle = popup.color;
      ctx.fillText(popup.text, 0, 0);
      if (popup.sub) {
        ctx.font = `700 ${Math.max(9, popup.size * 0.42)}px "Cascadia Code", Consolas, monospace`;
        ctx.lineWidth = 2.5;
        ctx.strokeStyle = 'rgba(8,6,5,0.6)';
        ctx.strokeText(popup.sub, 0, popup.size * 0.78);
        ctx.fillStyle = 'rgba(243,234,216,0.82)';
        ctx.fillText(popup.sub, 0, popup.size * 0.78);
      }
      ctx.restore();
    }
    ctx.globalAlpha = 1;
  }

  drawFlash(ctx: CanvasRenderingContext2D, width: number, height: number): void {
    if (this.flashAlpha <= 0.002) return;
    ctx.save();
    ctx.globalAlpha = clamp(this.flashAlpha, 0, 1);
    ctx.fillStyle = this.flashColor;
    ctx.fillRect(0, 0, width, height);
    ctx.restore();
  }

  private addParticle(options: Partial<Particle> & Pick<Particle, 'type' | 'x' | 'y' | 'life'>): void {
    this.particles.push({
      vx: 0,
      vy: 0,
      gravity: 0,
      drag: 0,
      age: 0,
      size: 3,
      color: '#ffffff',
      rot: 0,
      vr: 0,
      grow: 0,
      ...options,
    });
    if (this.particles.length > this.maxParticles) {
      this.particles.splice(0, this.particles.length - this.maxParticles);
    }
  }
}

// 让果皮碎片在飞行时轻微变形，纯视觉。
function so(age: number, size: number): number {
  return size * (0.36 + Math.sin(age * 20) * 0.12);
}

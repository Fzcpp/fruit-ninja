import { TAU, createCanvas, fillPolygon, rand } from './util';

interface Mote {
  x: number;
  y: number;
  size: number;
  speed: number;
  drift: number;
  phase: number;
  alpha: number;
}

interface Leaf {
  x: number;
  y: number;
  vx: number;
  vy: number;
  rot: number;
  vr: number;
  size: number;
  alpha: number;
}

/**
 * 夜间道场背景：全部用 Canvas 多边形程序化绘制，尺寸变化时重新烘焙。
 * 静态层画到离屏画布，运行时只叠加灯笼呼吸、尘埃和落叶。
 */
export class DojoBackground {
  private width = 0;
  private height = 0;
  private scale = 1;
  private canvas: HTMLCanvasElement | null = null;
  private motes: Mote[] = [];
  private leaves: Leaf[] = [];
  private time = 0;
  private reducedMotion = false;

  setReducedMotion(value: boolean): void {
    this.reducedMotion = value;
  }
  private lanterns: Array<[number, number, number]> = [];

  resize(width: number, height: number, dpr: number): void {
    const pixelScale = Math.sqrt(4_500_000 / (width * height));
    const scale = Math.max(0.7, Math.min(dpr, 1.6, pixelScale));
    if (this.width === width && this.height === height && this.scale === scale) return;
    this.width = width;
    this.height = height;
    this.scale = scale;
    this.build();
    this.seedMotes();
    this.seedLeaves();
  }

  update(dt: number): void {
    if (this.reducedMotion) return;
    this.time += dt;
    const { width, height } = this;

    for (const mote of this.motes) {
      mote.y -= mote.speed * dt;
      mote.phase += dt * 0.7;
      mote.x += Math.sin(mote.phase) * mote.drift * dt;
      if (mote.y < -8) {
        mote.y = height + 8;
        mote.x = rand(0, width);
      }
    }

    for (const leaf of this.leaves) {
      leaf.x += leaf.vx * dt;
      leaf.y += leaf.vy * dt;
      leaf.rot += leaf.vr * dt;
      leaf.vx += Math.sin(this.time * 0.8 + leaf.y * 0.01) * 5 * dt;
      if (leaf.y > height + 40 || leaf.x < -60 || leaf.x > width + 60) {
        const fromLeft = Math.random() > 0.5;
        leaf.x = fromLeft ? -20 : width + 20;
        leaf.y = rand(-40, height * 0.4);
        leaf.vx = (fromLeft ? 1 : -1) * rand(10, 24);
        leaf.vy = rand(18, 38);
        leaf.rot = rand(0, TAU);
        leaf.vr = rand(-1.2, 1.2);
        leaf.size = rand(5, 11);
        leaf.alpha = rand(0.1, 0.26);
      }
    }
  }

  draw(ctx: CanvasRenderingContext2D): void {
    if (!this.canvas) {
      ctx.fillStyle = '#060810';
      ctx.fillRect(0, 0, this.width, this.height);
      return;
    }
    ctx.drawImage(this.canvas, 0, 0, this.width, this.height);
  }

  drawDynamic(ctx: CanvasRenderingContext2D): void {
    const { width, height } = this;

    for (const [x, y, radius] of this.lanterns) {
      const pulse = 0.06 + Math.sin(this.time * 1.4 + x * 0.01) * 0.018;
      const glow = ctx.createRadialGradient(x, y, radius * 0.15, x, y, radius * 3.1);
      glow.addColorStop(0, `rgba(255,178,94,${pulse})`);
      glow.addColorStop(0.55, `rgba(255,132,60,${pulse * 0.42})`);
      glow.addColorStop(1, 'rgba(255,120,50,0)');
      ctx.fillStyle = glow;
      ctx.fillRect(x - radius * 3.2, y - radius * 3.2, radius * 6.4, radius * 6.4);
    }

    for (const leaf of this.leaves) {
      ctx.save();
      ctx.translate(leaf.x, leaf.y);
      ctx.rotate(leaf.rot);
      ctx.fillStyle = `rgba(150,190,110,${leaf.alpha})`;
      ctx.beginPath();
      ctx.moveTo(-leaf.size, 0);
      ctx.quadraticCurveTo(0, -leaf.size * 0.45, leaf.size, 0);
      ctx.quadraticCurveTo(0, leaf.size * 0.32, -leaf.size, 0);
      ctx.fill();
      ctx.restore();
    }

    for (const mote of this.motes) {
      const alpha = mote.alpha * (0.62 + 0.38 * Math.sin(mote.phase));
      ctx.fillStyle = `rgba(255,220,160,${alpha})`;
      ctx.beginPath();
      ctx.arc(mote.x, mote.y, mote.size, 0, TAU);
      ctx.fill();
    }

    // 地面薄雾
    const mist = ctx.createLinearGradient(0, height * 0.62, 0, height);
    mist.addColorStop(0, 'rgba(120,150,180,0)');
    mist.addColorStop(0.68, 'rgba(120,150,180,0.025)');
    mist.addColorStop(1, 'rgba(120,150,180,0.055)');
    ctx.fillStyle = mist;
    ctx.fillRect(0, height * 0.62, width, height * 0.38);
  }

  private build(): void {
    const { width: w, height: h, scale } = this;
    const [canvas, ctx] = createCanvas(w * scale, h * scale);
    ctx.scale(scale, scale);
    this.canvas = canvas;
    this.lanterns = [];

    const sky = ctx.createLinearGradient(0, 0, 0, h);
    sky.addColorStop(0, '#05070d');
    sky.addColorStop(0.48, '#0c1220');
    sky.addColorStop(0.7, '#0a0d14');
    sky.addColorStop(1, '#06070a');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, h);

    this.drawShoji(ctx, w, h);
    this.drawBeams(ctx, w, h);
    this.drawScroll(ctx, w, h);
    this.drawLanterns(ctx, w, h);
    this.drawFloor(ctx, w, h);
    this.drawBamboo(ctx, w, h);
    this.drawAtmosphere(ctx, w, h);
  }

  private drawShoji(ctx: CanvasRenderingContext2D, w: number, h: number): void {
    const top = h * 0.06;
    const bottom = h * 0.68;
    const left = w * 0.055;
    const right = w * 0.945;
    const columns = 4;
    const rows = 3;
    const cellW = (right - left) / columns;
    const cellH = (bottom - top) / rows;

    ctx.fillStyle = '#0b111b';
    ctx.fillRect(left, top, right - left, bottom - top);

    // 月亮和夜色透过右侧障子
    const moonX = left + cellW * 3.48;
    const moonY = top + cellH * 0.95;
    const moonR = Math.min(w, h) * 0.105;
    const moonGlow = ctx.createRadialGradient(moonX, moonY, moonR * 0.2, moonX, moonY, moonR * 3.2);
    moonGlow.addColorStop(0, 'rgba(255,229,170,0.3)');
    moonGlow.addColorStop(0.35, 'rgba(255,214,140,0.1)');
    moonGlow.addColorStop(1, 'rgba(255,200,120,0)');
    ctx.fillStyle = moonGlow;
    ctx.fillRect(moonX - moonR * 3.2, moonY - moonR * 3.2, moonR * 6.4, moonR * 6.4);
    ctx.fillStyle = 'rgba(246,228,186,0.88)';
    ctx.beginPath();
    ctx.arc(moonX, moonY, moonR, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,232,178,0.2)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(moonX, moonY, moonR * 1.05, 0, TAU);
    ctx.stroke();
    ctx.fillStyle = 'rgba(196,172,128,0.3)';
    ctx.beginPath();
    ctx.arc(moonX - moonR * 0.28, moonY - moonR * 0.18, moonR * 0.22, 0, TAU);
    ctx.arc(moonX + moonR * 0.34, moonY + moonR * 0.24, moonR * 0.16, 0, TAU);
    ctx.fill();
    ctx.fillStyle = 'rgba(184,158,116,0.22)';
    fillPolygon(ctx, [
      [moonX - moonR * 0.62, moonY + moonR * 0.04],
      [moonX - moonR * 0.3, moonY - moonR * 0.36],
      [moonX - moonR * 0.08, moonY + moonR * 0.08],
      [moonX - moonR * 0.42, moonY + moonR * 0.38],
    ], 'rgba(184,158,116,0.22)');
    fillPolygon(ctx, [
      [moonX + moonR * 0.16, moonY + moonR * 0.44],
      [moonX + moonR * 0.46, moonY + moonR * 0.08],
      [moonX + moonR * 0.62, moonY + moonR * 0.46],
    ], 'rgba(200,174,132,0.16)');

    for (let col = 0; col < columns; col += 1) {
      for (let row = 0; row < rows; row += 1) {
        const x = left + col * cellW;
        const y = top + row * cellH;
        const paper = ctx.createLinearGradient(x, y, x + cellW, y + cellH);
        const warm = col === 3 && row === 0 ? 0.16 : 0.05;
        paper.addColorStop(0, `rgba(82,100,124,${0.26 + warm})`);
        paper.addColorStop(0.45, `rgba(40,52,70,${0.42 + warm})`);
        paper.addColorStop(1, 'rgba(12,18,28,0.78)');
        ctx.fillStyle = paper;
        ctx.fillRect(x + 6, y + 6, cellW - 12, cellH - 12);

        ctx.strokeStyle = 'rgba(6,9,15,0.66)';
        ctx.lineWidth = 1.3;
        for (let i = 1; i < 4; i += 1) {
          ctx.beginPath();
          ctx.moveTo(x + (cellW * i) / 4, y + 7);
          ctx.lineTo(x + (cellW * i) / 4, y + cellH - 7);
          ctx.stroke();
        }
        for (let i = 1; i < 3; i += 1) {
          ctx.beginPath();
          ctx.moveTo(x + 7, y + (cellH * i) / 3);
          ctx.lineTo(x + cellW - 7, y + (cellH * i) / 3);
          ctx.stroke();
        }

        ctx.strokeStyle = 'rgba(150,160,170,0.06)';
        ctx.lineWidth = 1;
        ctx.strokeRect(x + 7, y + 7, cellW - 14, cellH - 14);
      }
    }

    // 障子木框
    ctx.strokeStyle = '#1c130d';
    ctx.lineWidth = 9;
    for (let col = 0; col <= columns; col += 1) {
      const x = left + col * cellW;
      ctx.beginPath();
      ctx.moveTo(x, top);
      ctx.lineTo(x, bottom);
      ctx.stroke();
    }
    for (let row = 0; row <= rows; row += 1) {
      const y = top + row * cellH;
      ctx.beginPath();
      ctx.moveTo(left, y);
      ctx.lineTo(right, y);
      ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(120,86,58,0.22)';
    ctx.lineWidth = 2;
    ctx.strokeRect(left + 3, top + 3, right - left - 6, bottom - top - 6);
  }

  private drawBeams(ctx: CanvasRenderingContext2D, w: number, h: number): void {
    // 顶部横梁
    const topBeam = ctx.createLinearGradient(0, 0, 0, h * 0.065);
    topBeam.addColorStop(0, '#07090d');
    topBeam.addColorStop(0.5, '#281a11');
    topBeam.addColorStop(1, '#120c08');
    ctx.fillStyle = topBeam;
    ctx.fillRect(0, 0, w, h * 0.065);
    ctx.fillStyle = 'rgba(255,180,100,0.08)';
    ctx.fillRect(0, h * 0.052, w, 2);

    // 侧柱
    for (const side of [0, 1]) {
      const x = side === 0 ? 0 : w - w * 0.052;
      const pillar = ctx.createLinearGradient(x, 0, x + w * 0.052, 0);
      pillar.addColorStop(0, '#07090d');
      pillar.addColorStop(0.42, '#22160e');
      pillar.addColorStop(1, '#0c0906');
      ctx.fillStyle = pillar;
      ctx.fillRect(x, 0, w * 0.052, h * 0.72);
      ctx.fillStyle = 'rgba(255,190,120,0.06)';
      ctx.fillRect(side === 0 ? x + w * 0.044 : x + w * 0.004, 0, 2, h * 0.72);

      ctx.fillStyle = 'rgba(0,0,0,0.35)';
      for (let i = 0; i < 5; i += 1) {
        const gx = x + w * (0.008 + i * 0.008);
        ctx.fillRect(gx, h * 0.07, 1, h * 0.64);
      }
    }

    // 前景横梁 / 阴影
    ctx.fillStyle = 'rgba(2,3,5,0.58)';
    ctx.fillRect(0, h * 0.68, w, h * 0.035);
    ctx.fillStyle = 'rgba(255,180,100,0.05)';
    ctx.fillRect(0, h * 0.68, w, 1.5);
  }

  private drawScroll(ctx: CanvasRenderingContext2D, w: number, h: number): void {
    const x = w * 0.135;
    const y = h * 0.13;
    const sw = w * 0.095;
    const sh = h * 0.31;

    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.fillRect(x + 4, y + 5, sw, sh);
    const paper = ctx.createLinearGradient(x, y, x + sw, y + sh);
    paper.addColorStop(0, '#d8c9a6');
    paper.addColorStop(0.52, '#c3b18b');
    paper.addColorStop(1, '#a99570');
    ctx.fillStyle = paper;
    ctx.fillRect(x, y, sw, sh);

    ctx.fillStyle = 'rgba(90,60,36,0.16)';
    for (let i = 0; i < 4; i += 1) {
      ctx.fillRect(x + 5 + i * 2, y, 1, sh);
    }

    ctx.strokeStyle = '#3a2414';
    ctx.lineWidth = 5;
    ctx.strokeRect(x, y, sw, sh);
    ctx.fillStyle = '#2a1a0f';
    ctx.fillRect(x - sw * 0.08, y - 5, sw * 1.16, 8);
    ctx.fillRect(x - sw * 0.08, y + sh - 3, sw * 1.16, 8);

    // 円相
    ctx.save();
    ctx.translate(x + sw * 0.5, y + sh * 0.46);
    ctx.strokeStyle = 'rgba(38,26,18,0.72)';
    ctx.lineWidth = Math.max(4, sw * 0.07);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(0, 0, sw * 0.26, -2.4, 2.1);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(38,26,18,0.3)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, sw * 0.33, -2.2, 1.3);
    ctx.stroke();
    ctx.restore();

    // 朱印
    ctx.save();
    ctx.translate(x + sw * 0.76, y + sh * 0.78);
    ctx.rotate(-0.06);
    ctx.fillStyle = 'rgba(168,42,38,0.85)';
    ctx.fillRect(-sw * 0.11, -sw * 0.11, sw * 0.22, sw * 0.22);
    ctx.fillStyle = 'rgba(235,210,180,0.9)';
    ctx.font = `700 ${Math.round(sw * 0.16)}px "Microsoft YaHei", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('斬', 0, 1);
    ctx.restore();
  }

  private drawLanterns(ctx: CanvasRenderingContext2D, w: number, h: number): void {
    const positions: Array<[number, number, number]> = [
      [w * 0.235, h * 0.27, Math.min(w, h) * 0.055],
      [w * 0.79, h * 0.205, Math.min(w, h) * 0.047],
    ];

    for (const [x, y, r] of positions) {
      this.lanterns.push([x, y, r]);
      const ropeTop = h * 0.065;
      ctx.strokeStyle = '#1a120c';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(x, ropeTop);
      ctx.lineTo(x, y - r * 0.9);
      ctx.stroke();

      const glow = ctx.createRadialGradient(x, y, r * 0.2, x, y, r * 3.4);
      glow.addColorStop(0, 'rgba(255,184,104,0.16)');
      glow.addColorStop(0.5, 'rgba(255,142,70,0.06)');
      glow.addColorStop(1, 'rgba(255,120,50,0)');
      ctx.fillStyle = glow;
      ctx.fillRect(x - r * 3.4, y - r * 3.4, r * 6.8, r * 6.8);

      ctx.fillStyle = '#20140c';
      ctx.fillRect(x - r * 0.46, y - r * 1.02, r * 0.92, r * 0.16);
      ctx.fillRect(x - r * 0.4, y + r * 0.9, r * 0.8, r * 0.14);

      const body = ctx.createLinearGradient(x - r, y, x + r, y);
      body.addColorStop(0, '#a85225');
      body.addColorStop(0.38, '#ed9c55');
      body.addColorStop(0.62, '#ffbe78');
      body.addColorStop(1, '#8e3d1d');
      ctx.fillStyle = body;
      ctx.beginPath();
      ctx.ellipse(x, y, r * 0.78, r, 0, 0, TAU);
      ctx.fill();

      ctx.strokeStyle = 'rgba(92,42,18,0.45)';
      ctx.lineWidth = 1.6;
      for (let i = -3; i <= 3; i += 1) {
        const ry = (i / 3.4) * r;
        const rx = Math.sqrt(Math.max(0.02, 1 - (ry / r) ** 2)) * r * 0.78;
        ctx.beginPath();
        ctx.ellipse(x, y + ry, rx, r * 0.05, 0, 0, Math.PI);
        ctx.stroke();
      }

      ctx.fillStyle = 'rgba(255,245,210,0.7)';
      ctx.beginPath();
      ctx.ellipse(x - r * 0.22, y - r * 0.25, r * 0.11, r * 0.24, -0.4, 0, TAU);
      ctx.fill();

      ctx.strokeStyle = '#3a1c0d';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(x, y + r * 1.02);
      ctx.lineTo(x, y + r * 1.3);
      ctx.stroke();
      ctx.fillStyle = '#9b2c24';
      ctx.beginPath();
      ctx.moveTo(x - r * 0.13, y + r * 1.28);
      ctx.lineTo(x + r * 0.13, y + r * 1.28);
      ctx.lineTo(x, y + r * 1.52);
      ctx.closePath();
      ctx.fill();
    }
  }

  private drawFloor(ctx: CanvasRenderingContext2D, w: number, h: number): void {
    const horizon = h * 0.66;
    const vanishX = w * 0.5;
    const floor = ctx.createLinearGradient(0, horizon, 0, h);
    floor.addColorStop(0, '#17100a');
    floor.addColorStop(0.5, '#23170d');
    floor.addColorStop(1, '#0d0805');
    ctx.fillStyle = floor;
    ctx.fillRect(0, horizon, w, h - horizon);

    const planks = 14;
    for (let i = 0; i <= planks; i += 1) {
      const t = i / planks;
      const bottomX = -w * 0.26 + t * w * 1.52;
      const topX = vanishX + (bottomX - vanishX) * 0.19;
      const nextT = (i + 1) / planks;
      const nextBottomX = -w * 0.26 + nextT * w * 1.52;
      const nextTopX = vanishX + (nextBottomX - vanishX) * 0.19;
      if (i === planks) continue;
      ctx.fillStyle = i % 2 === 0 ? 'rgba(55,35,20,0.38)' : 'rgba(18,11,6,0.3)';
      fillPolygon(ctx, [
        [topX, horizon],
        [nextTopX, horizon],
        [nextBottomX, h],
        [bottomX, h],
      ], i % 2 === 0 ? 'rgba(55,35,20,0.27)' : 'rgba(9,6,3,0.24)');
      ctx.strokeStyle = 'rgba(255,180,110,0.035)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(topX, horizon);
      ctx.lineTo(bottomX, h);
      ctx.stroke();
    }

    for (const t of [0.1, 0.24, 0.44, 0.7, 1]) {
      const y = horizon + (h - horizon) * t;
      ctx.strokeStyle = `rgba(3,2,1,${0.24 + t * 0.18})`;
      ctx.lineWidth = 1 + t * 2;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }

    // 地面暖光反射
    const reflection = ctx.createRadialGradient(w * 0.5, h * 0.82, 10, w * 0.5, h * 0.82, w * 0.5);
    reflection.addColorStop(0, 'rgba(255,150,70,0.055)');
    reflection.addColorStop(0.55, 'rgba(255,130,60,0.018)');
    reflection.addColorStop(1, 'rgba(255,120,50,0)');
    ctx.fillStyle = reflection;
    ctx.fillRect(0, horizon, w, h - horizon);

    // 前景压暗
    const shade = ctx.createLinearGradient(0, h * 0.82, 0, h);
    shade.addColorStop(0, 'rgba(0,0,0,0)');
    shade.addColorStop(1, 'rgba(0,0,0,0.38)');
    ctx.fillStyle = shade;
    ctx.fillRect(0, h * 0.82, w, h * 0.18);
  }

  private drawBamboo(ctx: CanvasRenderingContext2D, w: number, h: number): void {
    const drawStalk = (x: number, base: number, top: number, width: number, alpha: number): void => {
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = '#152b1c';
      ctx.lineWidth = width;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(x, base);
      ctx.quadraticCurveTo(x + width * 0.3, (base + top) * 0.5, x + width * 0.1, top);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(126,178,104,0.16)';
      ctx.lineWidth = Math.max(1, width * 0.14);
      ctx.beginPath();
      ctx.moveTo(x - width * 0.16, base);
      ctx.quadraticCurveTo(x + width * 0.1, (base + top) * 0.5, x - width * 0.08, top);
      ctx.stroke();

      for (let i = 0; i < 4; i += 1) {
        const y = top + (base - top) * (0.16 + i * 0.2);
        const dir = i % 2 === 0 ? -1 : 1;
        fillPolygon(ctx, [
          [x, y],
          [x + dir * width * 5.2, y - width * 1.2],
          [x + dir * width * 4.2, y + width * 0.4],
        ], 'rgba(21,43,28,0.9)');
      }
      ctx.restore();
    };

    drawStalk(w * 0.025, h * 1.02, h * 0.18, 9, 0.85);
    drawStalk(w * 0.093, h * 1.06, h * 0.29, 6, 0.7);
    drawStalk(w * 0.965, h * 1.04, h * 0.16, 10, 0.85);
    drawStalk(w * 0.9, h * 1.02, h * 0.32, 6, 0.62);
  }

  private drawAtmosphere(ctx: CanvasRenderingContext2D, w: number, h: number): void {
    const topShade = ctx.createLinearGradient(0, 0, 0, h * 0.24);
    topShade.addColorStop(0, 'rgba(0,0,0,0.5)');
    topShade.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = topShade;
    ctx.fillRect(0, 0, w, h * 0.24);

    const sideShade = ctx.createLinearGradient(0, 0, w, 0);
    sideShade.addColorStop(0, 'rgba(0,0,0,0.3)');
    sideShade.addColorStop(0.16, 'rgba(0,0,0,0)');
    sideShade.addColorStop(0.84, 'rgba(0,0,0,0)');
    sideShade.addColorStop(1, 'rgba(0,0,0,0.3)');
    ctx.fillStyle = sideShade;
    ctx.fillRect(0, 0, w, h);

    // 微弱纸纹
    for (let i = 0; i < 70; i += 1) {
      const x = rand(0, w);
      const y = rand(0, h * 0.68);
      ctx.fillStyle = `rgba(255,255,255,${rand(0.008, 0.022)})`;
      ctx.fillRect(x, y, rand(1, 3), 1);
    }

    // 中心柔光，让水果区更亮
    const centerGlow = ctx.createRadialGradient(w * 0.5, h * 0.52, 20, w * 0.5, h * 0.52, Math.max(w, h) * 0.58);
    centerGlow.addColorStop(0, 'rgba(255,196,130,0.065)');
    centerGlow.addColorStop(0.55, 'rgba(255,160,90,0.02)');
    centerGlow.addColorStop(1, 'rgba(255,140,70,0)');
    ctx.fillStyle = centerGlow;
    ctx.fillRect(0, 0, w, h);
  }

  private seedMotes(): void {
    const count = Math.round(24 + Math.min(30, this.width / 40));
    this.motes = Array.from({ length: count }, () => ({
      x: rand(0, this.width),
      y: rand(0, this.height),
      size: rand(0.7, 2.1),
      speed: rand(5, 18),
      drift: rand(3, 10),
      phase: rand(0, TAU),
      alpha: rand(0.08, 0.3),
    }));
  }

  private seedLeaves(): void {
    this.leaves = Array.from({ length: 6 }, () => ({
      x: rand(-20, this.width + 20),
      y: rand(-40, this.height),
      vx: rand(8, 22),
      vy: rand(16, 34),
      rot: rand(0, TAU),
      vr: rand(-1.2, 1.2),
      size: rand(5, 11),
      alpha: rand(0.1, 0.26),
    }));
  }
}

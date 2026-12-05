import { AudioEngine } from './audio';
import { Blade, type SliceSegment } from './blade';
import { DojoBackground } from './background';
import { Effects } from './effects';
import {
  FRUIT_DEFS,
  SPECIAL_COLORS,
  SPRITE_DRAW,
  drawCutFace,
  getBananaArt,
  getBombArt,
  getFruitArt,
  randomFruitDef,
  warmupFruitArt,
} from './fruits';
import type {
  BuffSnapshot,
  FruitDef,
  FruitEntity,
  GameResult,
  GameStats,
  HalfEntity,
  HudSnapshot,
  ModeId,
  Phase,
  SpecialId,
} from './types';
import {
  TAU,
  chance,
  clamp,
  easeOutCubic,
  rand,
  readStorage,
  segmentCircleHit,
  withAlpha,
  writeStorage,
} from './util';

export interface GameEvents {
  onPhase: (phase: Phase, mode: ModeId) => void;
  onGameOver: (result: GameResult) => void;
  onCombo: (count: number, bonus: number) => void;
  onToast: (message: string, tone: 'bad' | 'good' | 'gold' | 'cool') => void;
}

interface ModeConfig {
  duration: number | null;
  lives: number;
}

const MODE_CONFIG: Record<ModeId, ModeConfig> = {
  classic: { duration: null, lives: 3 },
  arcade: { duration: 60, lives: 0 },
  zen: { duration: 90, lives: 0 },
};

const BEST_KEY = 'fruit-ninja:bests:v1';

function loadBests(): Record<ModeId, number> {
  const stored = readStorage<Partial<Record<ModeId, number>>>(BEST_KEY, {});
  const clean = (value: unknown): number => (typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.floor(value) : 0);
  return {
    classic: clean(stored.classic),
    arcade: clean(stored.arcade),
    zen: clean(stored.zen),
  };
}

/**
 * 一局游戏的全部状态。Game 不碰 DOM，界面通过 GameEvents 和 getHud() 通信。
 */
export class Game {
  readonly background = new DojoBackground();
  readonly effects = new Effects();
  readonly blade = new Blade();

  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly audio: AudioEngine;
  private readonly events: GameEvents;

  private width = 0;
  private height = 0;
  private dpr = 1;

  private phase: Phase = 'menu';
  private mode: ModeId = 'classic';
  private resumePhase: Phase = 'playing';

  private fruits: FruitEntity[] = [];
  private halves: HalfEntity[] = [];
  private nextUid = 1;

  private score = 0;
  private lives = 0;
  private maxLives = 0;
  private timeLeft: number | null = null;
  private elapsed = 0;
  private stats: GameStats = { cut: 0, maxCombo: 0, misses: 0, bombs: 0 };
  private bests: Record<ModeId, number> = loadBests();

  private spawnTimer = 0;
  private attractTimer = 0;
  private readyTimer = 0;
  private readyCount = 0;
  private goBanner = 0;
  private pendingEnd: { timer: number; reason: GameResult['reason'] } | null = null;

  private freezeTimer = 0;
  private doubleTimer = 0;
  private frenzyTimer = 0;

  private strokeSlices = 0;
  private strokeHadBomb = false;
  private lastPointer = { x: 0, y: 0, has: false };
  private lastWhoosh = 0;

  constructor(canvas: HTMLCanvasElement, audio: AudioEngine, events: GameEvents) {
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) throw new Error('canvas 2d context unavailable');
    this.canvas = canvas;
    this.ctx = ctx;
    this.audio = audio;
    this.events = events;
    warmupFruitArt();
  }

  resize(width: number, height: number, dpr: number): void {
    if (width <= 0 || height <= 0) return;
    const oldWidth = this.width;
    const oldHeight = this.height;

    this.width = width;
    this.height = height;
    // 4K / 高 DPR 屏上限制绘图缓冲体积，避免几十 MB 的 canvas 内存。
    const dprLimit = Math.sqrt(8_500_000 / (width * height));
    this.dpr = clamp(Math.min(dpr, dprLimit), 0.85, 2);
    this.canvas.width = Math.round(width * this.dpr);
    this.canvas.height = Math.round(height * this.dpr);

    if (oldWidth > 0 && oldHeight > 0 && (oldWidth !== width || oldHeight !== height)) {
      const sx = width / oldWidth;
      const sy = height / oldHeight;
      const s = Math.min(sx, sy);
      for (const fruit of this.fruits) {
        fruit.x *= sx;
        fruit.y *= sy;
        fruit.vx *= sx;
        fruit.vy *= sy;
        fruit.r *= s;
        fruit.gravity *= sy;
      }
      for (const half of this.halves) {
        half.x *= sx;
        half.y *= sy;
        half.vx *= sx;
        half.vy *= sy;
        half.r *= s;
        half.gravity *= sy;
      }
    }

    this.background.resize(width, height, this.dpr);
    this.effects.clearSplats();
    this.blade.reset();
  }

  // ------------------------------------------------------------------ 状态切换

  start(mode: ModeId): void {
    this.mode = mode;
    const config = MODE_CONFIG[mode];
    this.score = 0;
    this.stats = { cut: 0, maxCombo: 0, misses: 0, bombs: 0 };
    this.lives = config.lives;
    this.maxLives = config.lives;
    this.timeLeft = config.duration;
    this.elapsed = 0;
    this.spawnTimer = 0.8;
    this.readyTimer = 1.8;
    this.readyCount = 0;
    this.goBanner = 0;
    this.pendingEnd = null;
    this.freezeTimer = 0;
    this.doubleTimer = 0;
    this.frenzyTimer = 0;
    this.strokeSlices = 0;
    this.strokeHadBomb = false;
    this.lastPointer = { x: 0, y: 0, has: false };
    this.fruits = [];
    this.halves = [];
    this.effects.reset();
    this.blade.reset();
    this.setPhase('ready');
    this.audio.playCountdown(false);
  }

  pause(): void {
    if (this.phase !== 'playing' && this.phase !== 'ready') return;
    this.resumePhase = this.phase;
    this.blade.reset();
    this.strokeSlices = 0;
    this.setPhase('paused');
  }

  resume(): void {
    if (this.phase !== 'paused') return;
    this.setPhase(this.resumePhase);
    void this.audio.ensure();
  }

  restart(): void {
    this.start(this.mode);
  }

  toMenu(): void {
    this.fruits = [];
    this.halves = [];
    this.effects.reset();
    this.blade.reset();
    this.score = 0;
    this.lives = 0;
    this.maxLives = 0;
    this.timeLeft = null;
    this.pendingEnd = null;
    this.attractTimer = 0.6;
    this.strokeSlices = 0;
    this.strokeHadBomb = false;
    this.readyTimer = 0;
    this.goBanner = 0;
    this.freezeTimer = 0;
    this.doubleTimer = 0;
    this.frenzyTimer = 0;
    this.setPhase('menu');
  }

  getPhase(): Phase {
    return this.phase;
  }

  getMode(): ModeId {
    return this.mode;
  }

  getBests(): Record<ModeId, number> {
    return { ...this.bests };
  }

  getHud(): HudSnapshot {
    const buffs: BuffSnapshot[] = [];
    if (this.freezeTimer > 0) buffs.push({ kind: 'freeze', left: this.freezeTimer, total: 5.5 });
    if (this.doubleTimer > 0) buffs.push({ kind: 'double', left: this.doubleTimer, total: 8 });
    if (this.frenzyTimer > 0) buffs.push({ kind: 'frenzy', left: this.frenzyTimer, total: 4.5 });

    return {
      mode: this.mode,
      score: this.score,
      best: Math.max(this.bests[this.mode], this.score),
      lives: this.lives,
      maxLives: this.maxLives,
      timeLeft: this.timeLeft == null ? null : Math.max(0, this.timeLeft),
      buffs,
    };
  }

  // ------------------------------------------------------------------ 输入

  pointerDown(x: number, y: number, pointerId: number, now: number): void {
    if (this.phase !== 'playing') return;
    this.blade.start(x, y, pointerId, now);
    this.lastPointer = { x, y, has: true };
    this.strokeSlices = 0;
    this.strokeHadBomb = false;
    this.lastWhoosh = now;
    this.audio.playWhoosh(0.4);
  }

  pointerMove(x: number, y: number, pointerId: number, now: number): void {
    if (!this.blade.isActive || this.blade.activePointer !== pointerId) return;
    this.lastPointer = { x, y, has: true };
    const segment = this.blade.move(x, y, now);
    if (!segment) return;
    if (segment.speed > 130 && now - this.lastWhoosh > 110) {
      this.audio.playWhoosh(clamp(segment.speed / 1500, 0.2, 1));
      this.lastWhoosh = now;
    }
    this.trySlice(segment);
  }

  pointerUp(now: number): void {
    if (!this.blade.isActive) return;
    this.blade.end(now);
    this.finishStroke();
  }

  pointerCancel(now: number): void {
    if (!this.blade.isActive) return;
    this.blade.end(now);
    this.strokeSlices = 0;
    this.strokeHadBomb = false;
  }

  // ------------------------------------------------------------------ 更新

  update(dtRaw: number): void {
    const dt = clamp(dtRaw, 0, 0.05);
    const now = performance.now();
    this.audio.update(dt);
    this.blade.update(now);

    if (this.phase === 'paused') return;

    this.background.update(dt);

    if (this.phase === 'menu') {
      this.attractTimer -= dt;
      if (this.attractTimer <= 0) {
        this.attractTimer = rand(1.5, 2.7);
        if (this.fruits.length < 6) this.spawnEntity('fruit', null, true);
      }
      this.updateWorld(dt * 0.72, false);
      this.effects.update(dt);
      return;
    }

    if (this.phase === 'ready') {
      this.readyTimer -= dt;
      const count = Math.ceil(this.readyTimer / 0.6);
      if (count > 0 && count !== this.readyCount) {
        this.readyCount = count;
        this.audio.playCountdown(false);
      }
      this.effects.update(dt);
      if (this.readyTimer <= 0) {
        this.readyTimer = 0;
        this.goBanner = 0.62;
        this.spawnTimer = 0.35;
        this.setPhase('playing');
        this.audio.playCountdown(true);
      }
      return;
    }

    if (this.phase === 'ending') {
      if (this.pendingEnd) {
        this.pendingEnd.timer -= dt;
        if (this.pendingEnd.timer <= 0) {
          this.finishGame();
          return;
        }
      }
      this.updateWorld(dt * 0.6, false);
      this.effects.update(dt);
      return;
    }

    if (this.phase === 'over') {
      this.updateWorld(dt * 0.45, false);
      this.effects.update(dt);
      return;
    }

    // playing
    this.elapsed += dt;
    this.goBanner = Math.max(0, this.goBanner - dt);
    this.updateBuffs(dt);

    if (this.timeLeft != null) {
      this.timeLeft -= dt;
      if (this.timeLeft <= 0) {
        this.timeLeft = 0;
        this.startEnd('time');
        return;
      }
    }

    this.spawnTimer -= dt;
    if (this.spawnTimer <= 0) {
      const limit = this.frenzyTimer > 0 ? 18 : 13;
      if (this.fruits.length < limit) this.spawnWave();
      this.spawnTimer = this.nextSpawnDelay();
    }

    this.updateWorld(dt * (this.freezeTimer > 0 ? 0.34 : 1), true);
    this.effects.update(dt);
  }

  private updateBuffs(dt: number): void {
    this.freezeTimer = Math.max(0, this.freezeTimer - dt);
    this.doubleTimer = Math.max(0, this.doubleTimer - dt);
    this.frenzyTimer = Math.max(0, this.frenzyTimer - dt);
  }

  private updateWorld(dt: number, scorable: boolean): void {
    const { width, height } = this;

    for (const fruit of this.fruits) {
      fruit.age += dt;
      fruit.x += fruit.vx * dt;
      fruit.y += fruit.vy * dt;
      fruit.vy += fruit.gravity * dt;
      fruit.rot += fruit.vr * dt;
      fruit.fuse += dt;
    }

    const keepFruits: FruitEntity[] = [];
    for (const fruit of this.fruits) {
      if (fruit.y - fruit.r > height + 80 && fruit.vy > 0) {
        if (scorable && this.phase === 'playing' && fruit.kind === 'fruit') {
          this.registerMiss(fruit);
        }
        continue;
      }
      if (fruit.x < -width * 0.4 || fruit.x > width * 1.4) continue;
      keepFruits.push(fruit);
    }
    this.fruits = keepFruits;

    for (const half of this.halves) {
      half.age += dt;
      half.x += half.vx * dt;
      half.y += half.vy * dt;
      half.vy += half.gravity * dt;
      half.rot += half.vr * dt;
    }
    this.halves = this.halves.filter(
      (half) => half.age < half.life && half.y - half.r < height + 120,
    );
  }

  private registerMiss(fruit: FruitEntity): void {
    this.stats.misses += 1;
    if (this.mode !== 'classic') return;
    this.lives = Math.max(0, this.lives - 1);
    this.effects.addPopup(fruit.x, this.height - 72, '×', '#ff5a6e', 30, '漏掉了');
    this.effects.addShake(4);
    this.audio.playMiss();
    if (this.lives <= 0) this.startEnd('lives');
  }

  // ------------------------------------------------------------------ 生成

  private nextSpawnDelay(): number {
    if (this.frenzyTimer > 0) return 0.15;
    if (this.mode === 'arcade') return clamp(1.1 - this.elapsed * 0.008, 0.48, 1.1) * rand(0.86, 1.16);
    if (this.mode === 'zen') return clamp(1.6 - this.elapsed * 0.004, 0.9, 1.6) * rand(0.9, 1.16);
    return clamp(1.3 - this.elapsed * 0.006, 0.62, 1.3) * rand(0.86, 1.16);
  }

  private spawnWave(): void {
    if (this.frenzyTimer > 0) {
      this.spawnEntity('fruit');
      if (chance(0.35)) this.spawnEntity('fruit');
      return;
    }

    let group = 1;
    const ramp = clamp(this.elapsed / 45, 0, 1);
    if (chance(0.28 + ramp * 0.35)) group += 1;
    if (this.mode === 'arcade' && chance(0.16 + ramp * 0.22)) group += 1;
    if (this.mode === 'zen') group = chance(0.3) ? 2 : 1;
    group = Math.min(group, 3);

    for (let i = 0; i < group; i += 1) {
      if (this.fruits.length >= 16) break;
      const activeBanana = this.fruits.some((fruit) => fruit.kind === 'banana');
      const activeBombs = this.fruits.filter((fruit) => fruit.kind === 'bomb').length;

      if (!activeBanana && this.elapsed > 7 && this.mode !== 'zen' && chance(this.mode === 'arcade' ? 0.06 : 0.021)) {
        this.spawnEntity('banana', chance(0.4) ? 'freeze' : chance(0.5) ? 'double' : 'frenzy');
        continue;
      }

      if (this.mode !== 'zen' && this.elapsed > 6 && activeBombs < 2) {
        const bombChance = this.mode === 'arcade'
          ? 0.075 + Math.min(0.09, this.elapsed * 0.001)
          : 0.03 + Math.min(0.07, this.elapsed * 0.0011);
        if (chance(bombChance)) {
          this.spawnEntity('bomb');
          continue;
        }
      }

      this.spawnEntity('fruit');
    }
  }

  private spawnEntity(
    kind: FruitEntity['kind'],
    special: SpecialId | null = null,
    menu = false,
  ): void {
    const { width, height } = this;
    const def = kind === 'fruit' ? randomFruitDef() : null;
    const base = clamp(Math.min(width, height) * 0.069, 25, 56);
    const depth = rand(0.12, 1);
    const depthScale = 0.87 + depth * 0.18;
    const r = kind === 'bomb'
      ? base * 1.08 * depthScale
      : kind === 'banana'
        ? base * 0.92 * depthScale
        : base * (def?.size ?? 1) * depthScale;

    const x = rand(width * 0.13, width * 0.87);
    const direction = x < width / 2 ? 1 : -1;
    const targetX = clamp(x + direction * rand(width * 0.06, width * 0.3), width * 0.08, width * 0.92);
    const gravity = height * (menu ? 1.08 : 1.55);
    const apex = height * (menu ? rand(0.55, 0.76) : rand(0.72, 0.9));
    const vy = -Math.sqrt(2 * gravity * apex);
    const timeUp = -vy / gravity;
    const vx = ((targetX - x) / (2 * timeUp)) * rand(0.82, 1.18);

    this.fruits.push({
      uid: this.nextUid++,
      kind,
      def,
      special: kind === 'banana' ? special ?? (chance(0.4) ? 'freeze' : chance(0.5) ? 'double' : 'frenzy') : null,
      x,
      y: height + r + 14,
      vx,
      vy,
      gravity,
      r,
      rot: rand(0, TAU),
      vr: rand(-2.4, 2.4) * (kind === 'bomb' ? 0.5 : 1),
      depth,
      age: 0,
      fuse: 0,
    });
  }

  // ------------------------------------------------------------------ 切割

  private trySlice(segment: SliceSegment): void {
    if (this.phase !== 'playing') return;
    if (segment.speed < 85) return;

    const hits = this.fruits.filter((fruit) => {
      const radius = fruit.kind === 'bomb' ? fruit.r * 0.88 : fruit.r;
      return segmentCircleHit(segment.x1, segment.y1, segment.x2, segment.y2, fruit.x, fruit.y, radius);
    });

    for (const fruit of hits) {
      const index = this.fruits.indexOf(fruit);
      if (index === -1) continue;
      this.fruits.splice(index, 1);

      if (fruit.kind === 'bomb') {
        this.hitBomb(fruit);
        if (this.phase !== 'playing') break;
      } else if (fruit.kind === 'banana') {
        this.hitBanana(fruit);
      } else {
        this.hitFruit(fruit, segment.angle);
      }
    }
  }

  private hitFruit(fruit: FruitEntity, cutAngle: number): void {
    if (!fruit.def) return;
    const critical = chance(0.085);
    const double = this.doubleTimer > 0;
    const points = fruit.def.points * (critical ? 2 : 1) * (double ? 2 : 1);
    this.score += points;
    this.stats.cut += 1;
    this.strokeSlices += 1;

    const subParts: string[] = [];
    if (critical) subParts.push('会心');
    if (double) subParts.push('双倍');
    this.effects.addPopup(
      fruit.x,
      fruit.y - fruit.r * 0.5,
      `+${points}`,
      critical ? '#ffcf5c' : double ? '#ffe9a8' : '#f3ead8',
      clamp(fruit.r * 0.7, 18, 30),
      subParts.join(' · '),
    );
    this.effects.sliceBurst(fruit.x, fruit.y, fruit.r, fruit.def, cutAngle, clamp(fruit.r / 38, 0.7, 1.4));
    this.audio.playSlice(clamp(fruit.r / 48, 0.25, 1));
    if (critical) this.audio.playCritical();

    const normalX = Math.cos(cutAngle + Math.PI / 2);
    const normalY = Math.sin(cutAngle + Math.PI / 2);
    for (const side of [-1, 1] as const) {
      const imp = rand(55, 120);
      this.halves.push({
        def: fruit.def,
        x: fruit.x + normalX * side * fruit.r * 0.08,
        y: fruit.y + normalY * side * fruit.r * 0.08,
        vx: fruit.vx + normalX * side * imp + rand(-16, 16),
        vy: fruit.vy * 0.55 + normalY * side * imp - rand(6, 26),
        gravity: fruit.gravity,
        r: fruit.r,
        rot: fruit.rot,
        vr: fruit.vr + side * rand(1.4, 3.6),
        cutAngle,
        side,
        depth: fruit.depth,
        age: 0,
        life: rand(5.5, 7.2),
      });
    }
  }

  private hitBomb(fruit: FruitEntity): void {
    this.stats.bombs += 1;
    this.effects.bomb(fruit.x, fruit.y, fruit.r);
    this.audio.playBomb();
    this.strokeSlices = 0;
    this.strokeHadBomb = true;

    if (this.mode === 'classic') {
      this.events.onToast('炸弹！经典模式结束', 'bad');
      this.startEnd('bomb');
    } else {
      this.score = Math.max(0, this.score - 20);
      this.effects.addPopup(fruit.x, fruit.y - fruit.r * 0.5, '−20', '#ff5a6e', clamp(fruit.r * 0.7, 20, 30), '炸弹');
      this.events.onToast('炸弹！−20 分', 'bad');
    }
  }

  private hitBanana(fruit: FruitEntity): void {
    const special = fruit.special ?? 'freeze';
    this.stats.cut += 1;
    this.effects.bananaBurst(fruit.x, fruit.y, fruit.r, special);
    this.audio.playSpecial(special);

    if (special === 'freeze') {
      this.freezeTimer = Math.max(this.freezeTimer, 5.5);
      this.effects.freezeBurst(this.width, this.height);
      this.events.onToast('冰冻香蕉！水果慢下来了', 'cool');
    } else if (special === 'double') {
      this.doubleTimer = Math.max(this.doubleTimer, 8);
      this.events.onToast('双倍香蕉！得分 ×2', 'gold');
    } else {
      this.frenzyTimer = Math.max(this.frenzyTimer, 4.5);
      this.spawnTimer = Math.min(this.spawnTimer, 0.1);
      this.effects.frenzyBurst(this.width, this.height);
      this.events.onToast('狂热香蕉！水果暴走', 'good');
    }

    this.effects.addPopup(
      fruit.x,
      fruit.y - fruit.r * 0.5,
      SPECIAL_COLORS[special].label,
      SPECIAL_COLORS[special].color,
      clamp(fruit.r * 0.55, 16, 24),
    );
  }

  private finishStroke(): void {
    if (this.strokeHadBomb) {
      this.strokeSlices = 0;
      this.strokeHadBomb = false;
      return;
    }
    if (this.strokeSlices >= 3 && this.phase === 'playing') {
      const multiplier = this.doubleTimer > 0 ? 2 : 1;
      const bonus = this.strokeSlices * 10 * multiplier;
      this.score += bonus;
      this.stats.maxCombo = Math.max(this.stats.maxCombo, this.strokeSlices);
      this.events.onCombo(this.strokeSlices, bonus);
      this.audio.playCombo(this.strokeSlices);
      this.effects.addRing(
        this.lastPointer.x,
        this.lastPointer.y,
        10,
        90 + this.strokeSlices * 14,
        withAlpha('#ffcf5c', 0.7),
        0.5,
        3,
      );
    }
    this.strokeSlices = 0;
  }

  private startEnd(reason: GameResult['reason']): void {
    if (this.phase === 'ending' || this.phase === 'over') return;
    this.blade.reset();
    this.strokeSlices = 0;
    this.pendingEnd = {
      timer: reason === 'bomb' ? 1 : reason === 'lives' ? 0.55 : 0.4,
      reason,
    };
    this.setPhase('ending');
  }

  private finishGame(): void {
    const reason = this.pendingEnd?.reason ?? 'time';
    this.pendingEnd = null;
    this.freezeTimer = 0;
    this.doubleTimer = 0;
    this.frenzyTimer = 0;
    const previous = this.bests[this.mode];
    const newBest = this.score > previous && this.score > 0;
    if (newBest) {
      this.bests[this.mode] = this.score;
      writeStorage(BEST_KEY, this.bests);
    }
    this.phase = 'over';
    this.blade.reset();
    this.audio.playGameOver();
    this.events.onGameOver({
      mode: this.mode,
      score: this.score,
      best: Math.max(previous, this.score),
      newBest,
      reason,
      stats: { ...this.stats },
    });
    this.events.onPhase(this.phase, this.mode);
  }

  private setPhase(phase: Phase): void {
    this.phase = phase;
    this.events.onPhase(phase, this.mode);
  }

  // ------------------------------------------------------------------ 渲染

  render(now: number): void {
    if (this.width <= 0 || this.height <= 0) return;
    const ctx = this.ctx;
    const { width, height } = this;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    const [shakeX, shakeY] = this.effects.getShake();
    ctx.save();
    ctx.translate(shakeX, shakeY);

    this.background.draw(ctx);
    this.background.drawDynamic(ctx);
    this.effects.drawSplats(ctx);
    this.drawEntities(ctx, now);
    this.effects.draw(ctx);
    this.drawBuffTint(ctx);
    this.blade.draw(ctx, now, this.bladeAccent());
    ctx.restore();

    if (this.phase === 'ready') this.drawCountdown(ctx);
    if (this.goBanner > 0 && this.phase === 'playing') this.drawGoBanner(ctx);
    this.effects.drawFlash(ctx, width, height);
  }

  private drawEntities(ctx: CanvasRenderingContext2D, now: number): void {
    const items: Array<{ depth: number; run: () => void }> = [];
    for (const fruit of this.fruits) {
      items.push({ depth: fruit.depth, run: () => this.drawFruitEntity(ctx, fruit, now) });
    }
    for (const half of this.halves) {
      items.push({ depth: half.depth, run: () => this.drawHalf(ctx, half) });
    }
    items.sort((a, b) => a.depth - b.depth);
    for (const item of items) item.run();
  }

  private drawFruitEntity(ctx: CanvasRenderingContext2D, fruit: FruitEntity, now: number): void {
    const { x, y, r, rot } = fruit;
    const pulse = 0.5 + 0.5 * Math.sin(now * 0.006 + fruit.uid);

    ctx.save();
    ctx.translate(x, y);

    if (fruit.kind === 'bomb') {
      const aura = ctx.createRadialGradient(0, 0, r * 0.2, 0, 0, r * 1.9);
      aura.addColorStop(0, `rgba(255,90,110,${0.12 + pulse * 0.08})`);
      aura.addColorStop(1, 'rgba(255,90,110,0)');
      ctx.fillStyle = aura;
      ctx.beginPath();
      ctx.arc(0, 0, r * 1.9, 0, TAU);
      ctx.fill();
      ctx.strokeStyle = `rgba(255,90,110,${0.2 + pulse * 0.24})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, r * 1.16, 0, TAU);
      ctx.stroke();
    } else if (fruit.kind === 'banana' && fruit.special) {
      const special = SPECIAL_COLORS[fruit.special];
      const aura = ctx.createRadialGradient(0, 0, r * 0.1, 0, 0, r * 2.2);
      aura.addColorStop(0, special.glow);
      aura.addColorStop(0.45, withAlpha(special.color, 0.16));
      aura.addColorStop(1, withAlpha(special.color, 0));
      ctx.fillStyle = aura;
      ctx.beginPath();
      ctx.arc(0, 0, r * 2.2, 0, TAU);
      ctx.fill();
      ctx.strokeStyle = withAlpha(special.color, 0.38 + pulse * 0.25);
      ctx.lineWidth = 2;
      ctx.setLineDash([5, 7]);
      ctx.beginPath();
      ctx.arc(0, 0, r * 1.24, now * 0.001, now * 0.001 + TAU);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    ctx.rotate(rot);

    if (fruit.kind === 'fruit' && fruit.def) {
      const art = getFruitArt(fruit.def);
      ctx.drawImage(
        art.canvas,
        -r * SPRITE_DRAW / 2,
        -r * SPRITE_DRAW / 2,
        r * SPRITE_DRAW,
        r * SPRITE_DRAW,
      );
    } else if (fruit.kind === 'bomb') {
      ctx.drawImage(
        getBombArt(),
        -r * SPRITE_DRAW / 2,
        -r * SPRITE_DRAW / 2,
        r * SPRITE_DRAW,
        r * SPRITE_DRAW,
      );
      // 引线火花
      const flick = 1.6 + pulse * 2.4;
      ctx.fillStyle = 'rgba(255,150,60,0.42)';
      ctx.beginPath();
      ctx.arc(r * 0.34, -r * 1.12, flick * 2.6, 0, TAU);
      ctx.fill();
      ctx.fillStyle = '#ffe27a';
      ctx.beginPath();
      ctx.arc(r * 0.34, -r * 1.12, flick, 0, TAU);
      ctx.fill();
      ctx.fillStyle = '#fffbe8';
      ctx.beginPath();
      ctx.arc(r * 0.34, -r * 1.12, flick * 0.42, 0, TAU);
      ctx.fill();
    } else if (fruit.kind === 'banana' && fruit.special) {
      ctx.drawImage(
        getBananaArt(fruit.special),
        -r * SPRITE_DRAW / 2,
        -r * SPRITE_DRAW / 2,
        r * SPRITE_DRAW,
        r * SPRITE_DRAW,
      );
    }

    ctx.restore();
  }

  private drawHalf(ctx: CanvasRenderingContext2D, half: HalfEntity): void {
    const art = getFruitArt(half.def);
    const fade = half.age > half.life - 0.45 ? clamp((half.life - half.age) / 0.45, 0, 1) : 1;
    if (fade <= 0) return;

    const localCut = half.cutAngle - half.rot;
    const cos = Math.cos(localCut);
    const sin = Math.sin(localCut);
    const nx = -sin;
    const ny = cos;
    const span = half.r * 3.4;
    const offset = span * half.side;

    ctx.save();
    ctx.globalAlpha = fade;
    ctx.translate(half.x, half.y);
    ctx.rotate(half.rot);

    const halfClip = new Path2D();
    halfClip.moveTo(-cos * span, -sin * span);
    halfClip.lineTo(cos * span, sin * span);
    halfClip.lineTo(cos * span + nx * offset, sin * span + ny * offset);
    halfClip.lineTo(-cos * span + nx * offset, -sin * span + ny * offset);
    halfClip.closePath();
    ctx.clip(halfClip);

    ctx.drawImage(
      art.canvas,
      -half.r * SPRITE_DRAW / 2,
      -half.r * SPRITE_DRAW / 2,
      half.r * SPRITE_DRAW,
      half.r * SPRITE_DRAW,
    );

    // 切面只画在水果轮廓内，避免溢出到叶子外。
    const silhouette = new Path2D();
    art.silhouette.forEach(([x, y], index) => {
      const px = x * half.r;
      const py = y * half.r;
      if (index === 0) silhouette.moveTo(px, py);
      else silhouette.lineTo(px, py);
    });
    silhouette.closePath();
    ctx.save();
    ctx.clip(silhouette);
    drawCutFace(ctx, half.def, half.r, localCut);
    ctx.restore();

    // 切口高光
    ctx.strokeStyle = 'rgba(255,255,255,0.24)';
    ctx.lineWidth = Math.max(1, half.r * 0.02);
    ctx.beginPath();
    ctx.moveTo(-cos * half.r * 0.9, -sin * half.r * 0.9);
    ctx.lineTo(cos * half.r * 0.9, sin * half.r * 0.9);
    ctx.stroke();

    ctx.restore();
  }

  private drawCountdown(ctx: CanvasRenderingContext2D): void {
    const { width, height } = this;
    const count = Math.max(1, Math.ceil(this.readyTimer / 0.6));
    const frac = 1 - ((this.readyTimer % 0.6) / 0.6);
    const size = Math.min(width, height) * 0.2;
    const scale = 0.88 + frac * 0.18;
    const alpha = 0.38 + 0.62 * (1 - frac);

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(width / 2, height * 0.47);
    ctx.scale(scale, scale);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    const ring = size * 0.92;
    ctx.strokeStyle = 'rgba(255,90,110,0.35)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(0, 0, ring, -Math.PI / 2, -Math.PI / 2 + TAU * (1 - (this.readyTimer % 0.6) / 0.6));
    ctx.stroke();

    ctx.font = `900 ${size}px "Bahnschrift", "Arial Black", "Microsoft YaHei", sans-serif`;
    ctx.lineWidth = size * 0.08;
    ctx.strokeStyle = 'rgba(4,5,9,0.7)';
    ctx.lineJoin = 'round';
    ctx.strokeText(String(count), 0, size * 0.03);
    ctx.fillStyle = '#f3ead8';
    ctx.fillText(String(count), 0, size * 0.03);

    ctx.font = '700 12px "Cascadia Code", Consolas, monospace';
    ctx.fillStyle = 'rgba(243,234,216,0.58)';
    ctx.fillText('准 备', 0, -size * 0.85);
    ctx.restore();
  }

  private drawGoBanner(ctx: CanvasRenderingContext2D): void {
    const { width, height } = this;
    const t = 1 - this.goBanner / 0.62;
    const alpha = clamp(1 - t * 1.1, 0, 1);
    const size = Math.min(width, height) * 0.15;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(width / 2, height * 0.47);
    ctx.scale(0.9 + easeOutCubic(clamp(t * 1.8, 0, 1)) * 0.16, 0.9 + easeOutCubic(clamp(t * 1.8, 0, 1)) * 0.16);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `900 ${size}px "Bahnschrift", "Arial Black", "Microsoft YaHei", sans-serif`;
    ctx.lineWidth = size * 0.08;
    ctx.strokeStyle = 'rgba(4,5,9,0.72)';
    ctx.lineJoin = 'round';
    ctx.strokeText('开斩', 0, 0);
    const gradient = ctx.createLinearGradient(-size, 0, size, 0);
    gradient.addColorStop(0, '#ff8491');
    gradient.addColorStop(0.5, '#ffcf5c');
    gradient.addColorStop(1, '#ff5a6e');
    ctx.fillStyle = gradient;
    ctx.fillText('开斩', 0, 0);
    ctx.restore();
  }

  private drawBuffTint(ctx: CanvasRenderingContext2D): void {
    const { width, height } = this;
    if (this.freezeTimer > 0) {
      const frost = ctx.createRadialGradient(width / 2, height / 2, Math.min(width, height) * 0.14, width / 2, height / 2, Math.max(width, height) * 0.72);
      frost.addColorStop(0, 'rgba(108,232,255,0.015)');
      frost.addColorStop(0.55, 'rgba(90,200,255,0.055)');
      frost.addColorStop(1, 'rgba(120,225,255,0.22)');
      ctx.fillStyle = frost;
      ctx.fillRect(0, 0, width, height);
    }
    if (this.frenzyTimer > 0) {
      const pulse = 0.04 + 0.025 * Math.sin(performance.now() * 0.008);
      const frenzy = ctx.createRadialGradient(width / 2, height / 2, Math.min(width, height) * 0.2, width / 2, height / 2, Math.max(width, height) * 0.7);
      frenzy.addColorStop(0, 'rgba(183,140,255,0)');
      frenzy.addColorStop(1, `rgba(183,140,255,${pulse})`);
      ctx.fillStyle = frenzy;
      ctx.fillRect(0, 0, width, height);
    }
    if (this.doubleTimer > 0) {
      const gold = ctx.createRadialGradient(width / 2, height / 2, Math.min(width, height) * 0.25, width / 2, height / 2, Math.max(width, height) * 0.72);
      gold.addColorStop(0, 'rgba(255,207,92,0)');
      gold.addColorStop(1, 'rgba(255,207,92,0.07)');
      ctx.fillStyle = gold;
      ctx.fillRect(0, 0, width, height);
    }
  }

  private bladeAccent(): string {
    if (this.freezeTimer > 0) return '#bff7ff';
    if (this.frenzyTimer > 0) return '#e0c2ff';
    if (this.doubleTimer > 0) return '#ffe9a8';
    return '#ffe4e8';
  }

  // ------------------------------------------------------------------ 调试

  debugSnapshot(): Record<string, unknown> {
    return {
      phase: this.phase,
      mode: this.mode,
      score: this.score,
      lives: this.lives,
      timeLeft: this.timeLeft,
      fruits: this.fruits.map((fruit) => ({
        uid: fruit.uid,
        kind: fruit.kind,
        x: fruit.x,
        y: fruit.y,
        r: fruit.r,
        special: fruit.special,
      })),
      halves: this.halves.length,
      stats: { ...this.stats },
      freeze: this.freezeTimer,
      double: this.doubleTimer,
      frenzy: this.frenzyTimer,
      width: this.width,
      height: this.height,
    };
  }

  debugSpawn(
    kind: FruitEntity['kind'] = 'fruit',
    fruitId?: string,
    x?: number,
    y?: number,
    special: SpecialId = 'freeze',
  ): number {
    const def: FruitDef | null = kind === 'fruit'
      ? (fruitId && fruitId in FRUIT_DEFS ? FRUIT_DEFS[fruitId as keyof typeof FRUIT_DEFS] : randomFruitDef())
      : null;
    const r = clamp(Math.min(this.width, this.height) * 0.069, 25, 56) * (def?.size ?? 1);
    const entity: FruitEntity = {
      uid: this.nextUid++,
      kind,
      def,
      special: kind === 'banana' ? special : null,
      x: x ?? this.width / 2,
      y: y ?? this.height * 0.42,
      vx: 0,
      vy: 0,
      gravity: 0,
      r,
      rot: 0,
      vr: 0,
      depth: 0.8,
      age: 0,
      fuse: 0,
    };
    this.fruits.push(entity);
    return entity.uid;
  }

  debugSlice(x1: number, y1: number, x2: number, y2: number): void {
    const angle = Math.atan2(y2 - y1, x2 - x1);
    this.trySlice({ x1, y1, x2, y2, speed: 1400, angle });
  }

  debugLoseLife(): void {
    if (this.mode === 'classic' && this.phase === 'playing') {
      this.lives = Math.max(0, this.lives - 1);
      this.stats.misses += 1;
      if (this.lives <= 0) this.startEnd('lives');
    }
  }

  debugExpire(): void {
    if (this.timeLeft != null) this.timeLeft = 0.05;
  }

  debugFinish(): void {
    if (this.phase === 'playing' || this.phase === 'ending') {
      this.pendingEnd = { timer: 0, reason: 'time' };
      this.finishGame();
    }
  }
}

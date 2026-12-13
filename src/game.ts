import { AudioEngine } from './audio';
import { Blade, type SliceSegment } from './blade';
import { DojoBackground } from './background';
import { Effects } from './effects';
import {
  FRUIT_DEFS,
  SPECIAL_COLORS,
  SPRITE_DRAW,
  drawCutFaceBand,
  getBananaArt,
  getBombArt,
  getFruitArt,
  randomFruitDef,
  warmupFruitArt,
} from './fruits';
import type {
  BuffSnapshot,
  CareerStats,
  CutPlane,
  FruitDef,
  FruitEntity,
  FruitId,
  GameResult,
  GameStats,
  HudSnapshot,
  ModeId,
  Phase,
  PieceEntity,
  SpecialId,
} from './types';
import {
  TAU,
  chance,
  clamp,
  createCanvas,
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

const LEGACY_BEST_KEY = 'fruit-ninja:bests:v1';
const SCORES_KEY = 'fruit-ninja:scores:v2';
const CAREER_KEY = 'fruit-ninja:career:v1';
const TOP_COUNT = 5;
const MODES: ModeId[] = ['classic', 'arcade', 'zen'];
const FRUIT_PITCH: Record<FruitId, number> = {
  watermelon: 0.82,
  orange: 1.05,
  apple: 1.15,
  kiwi: 0.95,
  strawberry: 1.25,
  pineapple: 0.9,
  dragonfruit: 1.1,
  pear: 1.18,
  lemon: 1.3,
};
const MAX_PIECE_CUTS = 4;
const MAX_PIECES = 56;
/** 每一块至少要保留整果轮廓面积的这个比例，避免切出细到看不见的碎屑。 */
const MIN_PIECE_AREA_RATIO = 0.012;

interface ScoreEntry {
  score: number;
  at: number;
}

function cleanInt(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
}

function loadScores(): Record<ModeId, ScoreEntry[]> {
  const stored = readStorage<Partial<Record<ModeId, ScoreEntry[]>>>(SCORES_KEY, {});
  const legacy = readStorage<Partial<Record<ModeId, number>>>(LEGACY_BEST_KEY, {});
  const result = {} as Record<ModeId, ScoreEntry[]>;
  for (const mode of MODES) {
    const list = stored[mode];
    if (Array.isArray(list)) {
      result[mode] = list
        .map((entry): ScoreEntry | null => {
          const score = cleanInt(entry?.score);
          const at = typeof entry?.at === 'number' && Number.isFinite(entry.at) ? entry.at : 0;
          return score > 0 ? { score, at } : null;
        })
        .filter((entry): entry is ScoreEntry => entry !== null)
        .sort((a, b) => b.score - a.score || a.at - b.at)
        .slice(0, TOP_COUNT);
    } else {
      const oldBest = cleanInt(legacy[mode]);
      result[mode] = oldBest > 0 ? [{ score: oldBest, at: 0 }] : [];
    }
  }
  return result;
}

function loadCareer(): CareerStats {
  const stored = readStorage<Partial<CareerStats>>(CAREER_KEY, {});
  return {
    games: cleanInt(stored.games),
    cuts: cleanInt(stored.cuts),
    bombs: cleanInt(stored.bombs),
    bestCombo: cleanInt(stored.bestCombo),
  };
}

interface LocalCut extends CutPlane {
  /** sprite 局部坐标里沿刀锋的单位方向。 */
  tx: number;
  ty: number;
  speed: number;
}

interface SliceSource {
  def: FruitDef;
  r: number;
  rot: number;
  vx: number;
  vy: number;
  vr: number;
  gravity: number;
  depth: number;
  centroid: [number, number];
  cuts: CutPlane[];
  poly: Array<[number, number]>;
  spriteX: number;
  spriteY: number;
}

interface PolygonStats {
  area: number;
  centroid: [number, number];
  boundR: number;
}

interface SplitAttempt {
  nx: number;
  ny: number;
  d: number;
  polyA: Array<[number, number]>;
  polyB: Array<[number, number]>;
  a: PolygonStats;
  b: PolygonStats;
}

interface ChordInfo {
  center: number;
  halfLength: number;
}

interface StrokeGuard {
  x: number;
  y: number;
  r: number;
  pieces: PieceEntity[];
}

/** 用半平面 n·p <= d 裁多边形（Sutherland–Hodgman）。 */
function clipPolygon(
  poly: Array<[number, number]>,
  nx: number,
  ny: number,
  d: number,
): Array<[number, number]> {
  if (poly.length < 3) return [];
  const output: Array<[number, number]> = [];
  const epsilon = 1e-7;

  for (let i = 0; i < poly.length; i += 1) {
    const current = poly[i];
    const previous = poly[(i + poly.length - 1) % poly.length];
    const currentDistance = nx * current[0] + ny * current[1] - d;
    const previousDistance = nx * previous[0] + ny * previous[1] - d;
    const currentInside = currentDistance <= epsilon;
    const previousInside = previousDistance <= epsilon;

    if (currentInside !== previousInside) {
      const denominator = previousDistance - currentDistance;
      const t = Math.abs(denominator) < 1e-12 ? 0 : previousDistance / denominator;
      output.push([
        previous[0] + (current[0] - previous[0]) * t,
        previous[1] + (current[1] - previous[1]) * t,
      ]);
    }
    if (currentInside) output.push(current);
  }

  const cleaned: Array<[number, number]> = [];
  for (const point of output) {
    const last = cleaned[cleaned.length - 1];
    if (!last || Math.hypot(point[0] - last[0], point[1] - last[1]) > 1e-7) {
      cleaned.push(point);
    }
  }
  if (cleaned.length > 1) {
    const first = cleaned[0];
    const last = cleaned[cleaned.length - 1];
    if (Math.hypot(first[0] - last[0], first[1] - last[1]) <= 1e-7) cleaned.pop();
  }
  return cleaned.length >= 3 ? cleaned : [];
}

function polygonStats(poly: Array<[number, number]>): PolygonStats {
  if (poly.length < 3) return { area: 0, centroid: [0, 0], boundR: 0 };
  let signedArea = 0;
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < poly.length; i += 1) {
    const [x0, y0] = poly[i];
    const [x1, y1] = poly[(i + 1) % poly.length];
    const cross = x0 * y1 - x1 * y0;
    signedArea += cross;
    cx += (x0 + x1) * cross;
    cy += (y0 + y1) * cross;
  }
  const area = Math.abs(signedArea) * 0.5;
  if (area < 1e-9) return { area: 0, centroid: [0, 0], boundR: 0 };
  const divisor = 3 * signedArea;
  const centroid: [number, number] = [cx / divisor, cy / divisor];
  let boundR = 0;
  for (const [x, y] of poly) {
    boundR = Math.max(boundR, Math.hypot(x - centroid[0], y - centroid[1]));
  }
  return { area, centroid, boundR };
}

/** 线 n·p=d 与基础轮廓相交弦的中点（沿切线）和半长，单位都是基础半径。 */
function polygonChord(
  poly: Array<[number, number]>,
  nx: number,
  ny: number,
  d: number,
): ChordInfo | null {
  const tx = -ny;
  const ty = nx;
  let min = Infinity;
  let max = -Infinity;
  const add = (x: number, y: number): void => {
    const s = tx * x + ty * y;
    if (s < min) min = s;
    if (s > max) max = s;
  };

  for (let i = 0; i < poly.length; i += 1) {
    const p0 = poly[i];
    const p1 = poly[(i + 1) % poly.length];
    const f0 = nx * p0[0] + ny * p0[1] - d;
    const f1 = nx * p1[0] + ny * p1[1] - d;
    if (Math.abs(f0) < 1e-7) add(p0[0], p0[1]);
    if (Math.abs(f1) < 1e-7) add(p1[0], p1[1]);
    if (f0 * f1 < 0) {
      const t = f0 / (f0 - f1);
      add(p0[0] + (p1[0] - p0[0]) * t, p0[1] + (p1[1] - p0[1]) * t);
    }
  }

  if (!Number.isFinite(min) || max - min < 0.02) return null;
  return { center: (min + max) * 0.5, halfLength: (max - min) * 0.5 };
}

/** 把世界坐标刀锋线段转成 sprite 局部归一化切面。 */
function lineFromSegment(
  segment: SliceSegment,
  spriteX: number,
  spriteY: number,
  rot: number,
  r: number,
): LocalCut {
  const cos = Math.cos(rot);
  const sin = Math.sin(rot);
  const dx = segment.x2 - segment.x1;
  const dy = segment.y2 - segment.y1;
  const localDx = dx * cos + dy * sin;
  const localDy = -dx * sin + dy * cos;
  const length = Math.hypot(localDx, localDy) || 1;
  const tx = localDx / length;
  const ty = localDy / length;
  const nx = -ty;
  const ny = tx;

  const rx = segment.x1 - spriteX;
  const ry = segment.y1 - spriteY;
  const localX = (rx * cos + ry * sin) / r;
  const localY = (-rx * sin + ry * cos) / r;
  return { nx, ny, d: nx * localX + ny * localY, tx, ty, speed: segment.speed };
}

function pieceSpriteCenter(piece: PieceEntity): { x: number; y: number } {
  const cos = Math.cos(piece.rot);
  const sin = Math.sin(piece.rot);
  const cx = piece.centroid[0] * piece.r;
  const cy = piece.centroid[1] * piece.r;
  return {
    x: piece.x - (cos * cx - sin * cy),
    y: piece.y - (sin * cx + cos * cy),
  };
}

/**
 * 在已经平移到果块重心的 ctx 上画它最终的静态外观。
 * 只在果块创建时调用一次；运行时 drawPiece 只 drawImage 烘焙结果。
 */
function renderPieceArtTo(ctx: CanvasRenderingContext2D, piece: PieceEntity): void {
  const art = getFruitArt(piece.def);
  const r = piece.r;
  const [cx, cy] = piece.centroid;
  const big = r * 4;

  for (const cut of piece.cuts) {
    const dq = r * (cut.d - cut.nx * cx - cut.ny * cy);
    const nx = cut.nx;
    const ny = cut.ny;
    const tx = -ny;
    const ty = nx;
    const lineX = nx * dq;
    const lineY = ny * dq;
    const path = new Path2D();
    path.moveTo(lineX + tx * big, lineY + ty * big);
    path.lineTo(lineX - tx * big, lineY - ty * big);
    path.lineTo(lineX - tx * big - nx * big, lineY - ty * big - ny * big);
    path.lineTo(lineX + tx * big - nx * big, lineY + ty * big - ny * big);
    path.closePath();
    ctx.clip(path);
  }

  const spriteX = -cx * r;
  const spriteY = -cy * r;
  ctx.drawImage(
    art.canvas,
    spriteX - (r * SPRITE_DRAW) / 2,
    spriteY - (r * SPRITE_DRAW) / 2,
    r * SPRITE_DRAW,
    r * SPRITE_DRAW,
  );

  const silhouette = new Path2D();
  art.silhouette.forEach(([x, y], index) => {
    const px = (x - cx) * r;
    const py = (y - cy) * r;
    if (index === 0) silhouette.moveTo(px, py);
    else silhouette.lineTo(px, py);
  });
  silhouette.closePath();
  ctx.save();
  ctx.clip(silhouette);

  for (const cut of piece.cuts) {
    const chord = polygonChord(art.silhouette, cut.nx, cut.ny, cut.d);
    if (!chord) continue;
    const dq = r * (cut.d - cut.nx * cx - cut.ny * cy);
    const tx = -cut.ny;
    const ty = cut.nx;
    const bandX = cut.nx * dq + tx * chord.center * r;
    const bandY = cut.ny * dq + ty * chord.center * r;
    ctx.save();
    ctx.translate(bandX, bandY);
    ctx.rotate(Math.atan2(ty, tx));
    drawCutFaceBand(ctx, piece.def, r, chord.halfLength * r);
    ctx.restore();
  }

  ctx.restore();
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
  private pieces: PieceEntity[] = [];
  private nextUid = 1;

  private score = 0;
  private lives = 0;
  private maxLives = 0;
  private timeLeft: number | null = null;
  private elapsed = 0;
  private stats: GameStats = { cut: 0, maxCombo: 0, misses: 0, bombs: 0 };
  private scores: Record<ModeId, ScoreEntry[]> = loadScores();
  private career: CareerStats = loadCareer();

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
  private strokeGuards: StrokeGuard[] = [];
  private lastPointer = { x: 0, y: 0, has: false };
  private lastWhoosh = 0;
  private reducedMotion = false;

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
      for (const piece of this.pieces) {
        piece.x *= sx;
        piece.y *= sy;
        piece.vx *= sx;
        piece.vy *= sy;
        piece.r *= s;
        piece.boundR *= s;
        piece.gravity *= sy;
      }
    }

    this.background.resize(width, height, this.dpr);
    this.effects.setDpr(this.dpr);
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
    this.strokeGuards = [];
    this.lastPointer = { x: 0, y: 0, has: false };
    this.fruits = [];
    this.pieces = [];
    this.effects.reset();
    this.blade.reset();
    this.setPhase('ready');
    this.audio.playCountdown(false);
  }

  setReducedMotion(value: boolean): void {
    this.reducedMotion = value;
    this.background.setReducedMotion(value);
    this.effects.setReducedMotion(value);
  }

  pause(): void {
    if (this.phase !== 'playing' && this.phase !== 'ready') return;
    this.resumePhase = this.phase;
    this.blade.reset();
    this.strokeSlices = 0;
    this.strokeGuards = [];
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
    this.pieces = [];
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
    this.strokeGuards = [];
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

  /** 每个模式的最高分，供 HUD 和卡片使用。 */
  getBests(): Record<ModeId, number> {
    return {
      classic: this.scores.classic[0]?.score ?? 0,
      arcade: this.scores.arcade[0]?.score ?? 0,
      zen: this.scores.zen[0]?.score ?? 0,
    };
  }

  getScores(mode: ModeId): number[] {
    return this.scores[mode].map((entry) => entry.score);
  }

  getCareer(): CareerStats {
    return { ...this.career };
  }

  getHud(): HudSnapshot {
    const buffs: BuffSnapshot[] = [];
    if (this.freezeTimer > 0) buffs.push({ kind: 'freeze', left: this.freezeTimer, total: 5.5 });
    if (this.doubleTimer > 0) buffs.push({ kind: 'double', left: this.doubleTimer, total: 8 });
    if (this.frenzyTimer > 0) buffs.push({ kind: 'frenzy', left: this.frenzyTimer, total: 4.5 });

    return {
      mode: this.mode,
      score: this.score,
      best: Math.max(this.getBests()[this.mode], this.score),
      lives: this.lives,
      maxLives: this.maxLives,
      timeLeft: this.timeLeft == null ? null : Math.max(0, this.timeLeft),
      buffs,
    };
  }

  // ------------------------------------------------------------------ 输入

  pointerDown(x: number, y: number, pointerId: number, now: number): void {
    if (this.phase !== 'playing') return;
    this.strokeGuards = [];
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
    if (segment) {
      if (segment.speed > 130 && now - this.lastWhoosh > 110) {
        this.audio.playWhoosh(clamp(segment.speed / 1500, 0.2, 1));
        this.lastWhoosh = now;
      }
      this.trySlice(segment);
    }
    // 即使这一小段太慢没有切东西，也要更新守卫；否则刀尖离开范围后仍会被旧守卫挡住。
    this.updateStrokeGuards(x, y);
  }

  pointerUp(now: number): void {
    if (!this.blade.isActive) return;
    this.blade.end(now);
    this.finishStroke();
    this.strokeGuards = [];
  }

  pointerCancel(now: number): void {
    if (!this.blade.isActive) return;
    this.blade.end(now);
    this.strokeSlices = 0;
    this.strokeHadBomb = false;
    this.strokeGuards = [];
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

    for (const piece of this.pieces) {
      piece.age += dt;
      piece.x += piece.vx * dt;
      piece.y += piece.vy * dt;
      piece.vy += piece.gravity * dt;
      piece.rot += piece.vr * dt;
    }
    this.pieces = this.pieces.filter(
      (piece) =>
        piece.age < piece.life &&
        piece.y - piece.boundR < height + 120 &&
        piece.x > -width * 0.5 &&
        piece.x < width * 1.5,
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

    const fruitHits = this.fruits.filter((fruit) => {
      const radius = fruit.kind === 'bomb' ? fruit.r * 0.88 : fruit.r;
      return segmentCircleHit(segment.x1, segment.y1, segment.x2, segment.y2, fruit.x, fruit.y, radius);
    });
    // 同一刀内，刚切出的果块在“切前范围”里免疫；刀尖离开范围后守卫解除，可以继续切。
    const protectedPieces = new Set<PieceEntity>();
    for (const guard of this.strokeGuards) {
      for (const piece of guard.pieces) protectedPieces.add(piece);
    }
    const pieceHits = this.pieces.filter(
      (piece) =>
        !protectedPieces.has(piece) &&
        segmentCircleHit(segment.x1, segment.y1, segment.x2, segment.y2, piece.x, piece.y, piece.boundR * 0.96),
    );

    for (const fruit of fruitHits) {
      const index = this.fruits.indexOf(fruit);
      if (index === -1) continue;

      if (fruit.kind === 'bomb') {
        this.fruits.splice(index, 1);
        this.hitBomb(fruit);
        if (this.phase !== 'playing') return;
      } else if (fruit.kind === 'banana') {
        this.fruits.splice(index, 1);
        this.hitBanana(fruit);
      } else {
        // 先确认能切出两块，再移除整果；贴边划过时避免把水果“吃掉”却没有果块。
        const pieces = this.hitFruit(fruit, segment);
        if (!pieces) continue;
        this.fruits.splice(index, 1);
        this.addPieces(pieces);
        this.addStrokeGuard(fruit.x, fruit.y, fruit.r * 1.06, pieces);
      }
    }

    if (this.phase !== 'playing') return;

    // 已经切下来的果块可以继续切；新产生的小块不会在同一段刀锋里被重复处理。
    for (const piece of pieceHits) {
      if (!this.pieces.includes(piece)) continue;
      this.hitPiece(piece, segment);
    }
  }

  private hitFruit(fruit: FruitEntity, segment: SliceSegment): PieceEntity[] | null {
    if (!fruit.def) return null;
    const art = getFruitArt(fruit.def);
    const line = lineFromSegment(segment, fruit.x, fruit.y, fruit.rot, fruit.r);
    const baseArea = polygonStats(art.silhouette).area;
    const pieces = this.splitSource(
      {
        def: fruit.def,
        r: fruit.r,
        rot: fruit.rot,
        vx: fruit.vx,
        vy: fruit.vy,
        vr: fruit.vr,
        gravity: fruit.gravity,
        depth: fruit.depth,
        centroid: [0, 0],
        cuts: [],
        poly: art.silhouette,
        spriteX: fruit.x,
        spriteY: fruit.y,
      },
      line,
      baseArea,
      true,
    );
    if (!pieces) return null;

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
    this.effects.sliceBurst(fruit.x, fruit.y, fruit.r, fruit.def, segment.angle, clamp(fruit.r / 38, 0.7, 1.4));
    this.audio.playSlice(clamp(fruit.r / 48, 0.25, 1), FRUIT_PITCH[fruit.def.id]);
    if (critical) this.audio.playCritical();

    return pieces;
  }

  private hitPiece(piece: PieceEntity, segment: SliceSegment): void {
    if (piece.cuts.length >= MAX_PIECE_CUTS) return;
    const center = pieceSpriteCenter(piece);
    const line = lineFromSegment(segment, center.x, center.y, piece.rot, piece.r);
    const baseArea = polygonStats(getFruitArt(piece.def).silhouette).area;
    const nextPieces = this.splitSource(
      {
        def: piece.def,
        r: piece.r,
        rot: piece.rot,
        vx: piece.vx,
        vy: piece.vy,
        vr: piece.vr,
        gravity: piece.gravity,
        depth: piece.depth,
        centroid: piece.centroid,
        cuts: piece.cuts,
        poly: piece.poly,
        spriteX: center.x,
        spriteY: center.y,
      },
      line,
      baseArea,
      false,
    );
    if (!nextPieces) return;

    const index = this.pieces.indexOf(piece);
    if (index === -1) return;
    this.pieces.splice(index, 1);
    this.addPieces(nextPieces);
    this.addStrokeGuard(piece.x, piece.y, Math.max(12, piece.boundR * 1.04), nextPieces);

    // 小块不重复计分，只给切碎反馈，避免反复切同一块刷分。
    this.effects.sliceBurst(
      piece.x,
      piece.y,
      Math.max(10, piece.boundR),
      piece.def,
      segment.angle,
      0.42,
    );
    this.effects.addRing(
      piece.x,
      piece.y,
      piece.boundR * 0.25,
      piece.boundR * 1.45,
      withAlpha('#ffffff', 0.35),
      0.2,
      1.5,
    );
    this.audio.playSlice(0.18, 1.3);
  }

  private splitSource(
    source: SliceSource,
    line: LocalCut,
    baseArea: number,
    allowCenterFallback: boolean,
  ): PieceEntity[] | null {
    if (source.cuts.length >= MAX_PIECE_CUTS) return null;
    const minArea = baseArea * MIN_PIECE_AREA_RATIO;

    const attempt = (nx: number, ny: number, d: number): SplitAttempt | null => {
      const polyA = clipPolygon(source.poly, nx, ny, d);
      const polyB = clipPolygon(source.poly, -nx, -ny, -d);
      if (polyA.length < 3 || polyB.length < 3) return null;
      const a = polygonStats(polyA);
      const b = polygonStats(polyB);
      if (a.area < minArea || b.area < minArea) return null;
      return { nx, ny, d, polyA, polyB, a, b };
    };

    let result = attempt(line.nx, line.ny, line.d);
    if (!result && allowCenterFallback) {
      // 刀锋太贴边时退回穿过中心的平行刀线，保证整果一定能切开。
      result = attempt(line.nx, line.ny, 0);
    }
    if (!result) return null;

    return [
      this.makePiece(source, result.polyA, result.a, { nx: result.nx, ny: result.ny, d: result.d }, -1, line),
      this.makePiece(source, result.polyB, result.b, { nx: -result.nx, ny: -result.ny, d: -result.d }, 1, line),
    ];
  }

  private makePiece(
    source: SliceSource,
    poly: Array<[number, number]>,
    stats: PolygonStats,
    constraint: CutPlane,
    side: -1 | 1,
    cut: LocalCut,
  ): PieceEntity {
    const cos = Math.cos(source.rot);
    const sin = Math.sin(source.rot);
    const [cx, cy] = stats.centroid;
    const offsetX = cx * source.r;
    const offsetY = cy * source.r;
    // 重心在 sprite 中心之外；世界位置 = 原精灵中心 + R(rot) * (重心偏移)。
    const x = source.spriteX + (cos * offsetX - sin * offsetY);
    const y = source.spriteY + (sin * offsetX + cos * offsetY);

    // 绕旧重心旋转的线速度，在新重心处加上 ω × r，保证切开瞬间视觉连续。
    const dx = (cx - source.centroid[0]) * source.r;
    const dy = (cy - source.centroid[1]) * source.r;
    const leverX = cos * dx - sin * dy;
    const leverY = sin * dx + cos * dy;
    let vx = source.vx - source.vr * leverY;
    let vy = source.vy + source.vr * leverX;

    // 每块沿着切面的外侧方向分开；constraint 的外侧是 -n。
    const sepX = -constraint.nx;
    const sepY = -constraint.ny;
    const sepWorldX = cos * sepX - sin * sepY;
    const sepWorldY = sin * sepX + cos * sepY;
    const impulse = rand(45, 95) * clamp(source.r / 45, 0.65, 1.2);
    vx += sepWorldX * impulse + rand(-10, 10);
    vy += sepWorldY * impulse - rand(4, 18);

    // 两块都继承挥刀方向的推力：法线负责分开，切线负责顺着刀锋飞出去。
    const alongWorldX = cos * cut.tx - sin * cut.ty;
    const alongWorldY = sin * cut.tx + cos * cut.ty;
    const along = rand(70, 130) * clamp(source.r / 45, 0.75, 1.35) * clamp(cut.speed / 1000, 0.5, 2);
    vx += alongWorldX * along;
    vy += alongWorldY * along - rand(0, 5);

    const piece: PieceEntity = {
      def: source.def,
      x,
      y,
      vx,
      vy,
      gravity: source.gravity,
      r: source.r,
      rot: source.rot,
      vr: source.vr + side * rand(1.2, 3.4),
      depth: source.depth,
      age: 0,
      life: rand(6, 8),
      poly,
      centroid: [cx, cy],
      boundR: stats.boundR * source.r,
      cuts: [...source.cuts, constraint],
      art: document.createElement('canvas'),
      artSize: 0,
    };
    this.bakePieceArt(piece);
    return piece;
  }

  /** 果块形状不再变化；把裁切和切面一次性烘焙，避免每帧重复 clip / 渐变。 */
  private bakePieceArt(piece: PieceEntity): void {
    const logicalSize = Math.ceil(piece.r * (SPRITE_DRAW + 0.7));
    const scale = clamp(this.dpr, 1, 1.5);
    const [canvas, ctx] = createCanvas(logicalSize * scale, logicalSize * scale);
    ctx.setTransform(scale, 0, 0, scale, canvas.width / 2, canvas.height / 2);
    renderPieceArtTo(ctx, piece);
    piece.art = canvas;
    piece.artSize = logicalSize;
  }

  private addStrokeGuard(x: number, y: number, radius: number, pieces: PieceEntity[]): void {
    this.strokeGuards.push({ x, y, r: Math.max(8, radius), pieces });
  }

  private updateStrokeGuards(x: number, y: number): void {
    this.strokeGuards = this.strokeGuards.filter(
      (guard) => Math.hypot(x - guard.x, y - guard.y) <= guard.r,
    );
  }

  private addPieces(pieces: PieceEntity[]): void {
    for (const piece of pieces) this.pieces.push(piece);
    if (this.pieces.length > MAX_PIECES) {
      this.pieces.splice(0, this.pieces.length - MAX_PIECES);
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
    const previousBest = this.getBests()[this.mode];
    let rank = 0;
    if (this.score > 0) {
      const entry: ScoreEntry = { score: this.score, at: Date.now() };
      const list = [...this.scores[this.mode], entry]
        .sort((a, b) => b.score - a.score || a.at - b.at)
        .slice(0, TOP_COUNT);
      const index = list.indexOf(entry);
      rank = index >= 0 ? index + 1 : 0;
      this.scores[this.mode] = list;
    }
    const newBest = rank === 1 && this.score > 0;

    this.career.games += 1;
    this.career.cuts += this.stats.cut;
    this.career.bombs += this.stats.bombs;
    this.career.bestCombo = Math.max(this.career.bestCombo, this.stats.maxCombo);
    writeStorage(SCORES_KEY, this.scores);
    writeStorage(CAREER_KEY, this.career);

    this.phase = 'over';
    this.blade.reset();
    this.audio.playGameOver();
    this.events.onGameOver({
      mode: this.mode,
      score: this.score,
      best: Math.max(previousBest, this.score),
      newBest,
      reason,
      stats: { ...this.stats },
      rank,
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

    this.drawVignette(ctx, width, height);
    if (this.phase === 'ready') this.drawCountdown(ctx);
    if (this.goBanner > 0 && this.phase === 'playing') this.drawGoBanner(ctx);
    this.effects.drawFlash(ctx, width, height);
  }

  // 原 DOM .vignette 层烘焙进画布：DOM 层与 HUD 同静态段，段构建/变体切换要全屏重光栅化；
  // 烘焙后 HUD 自成小段（顶部窄条），每帧多两笔全屏渐变填充，在 GPU 画布上可忽略。
  private drawVignette(ctx: CanvasRenderingContext2D, width: number, height: number): void {
    const r = Math.hypot(width / 2, height / 2);
    const radial = ctx.createRadialGradient(width / 2, height * 0.46, r * 0.42, width / 2, height * 0.46, r);
    radial.addColorStop(0, 'rgba(2,3,6,0)');
    radial.addColorStop(0.42, 'rgba(2,3,6,0)');
    radial.addColorStop(0.78, 'rgba(2,3,6,.34)');
    radial.addColorStop(1, 'rgba(2,3,6,.72)');
    ctx.fillStyle = radial;
    ctx.fillRect(0, 0, width, height);
    const linear = ctx.createLinearGradient(0, 0, 0, height);
    linear.addColorStop(0, 'rgba(3,4,8,.22)');
    linear.addColorStop(0.2, 'rgba(3,4,8,0)');
    linear.addColorStop(0.82, 'rgba(3,4,8,0)');
    linear.addColorStop(1, 'rgba(3,4,8,.34)');
    ctx.fillStyle = linear;
    ctx.fillRect(0, 0, width, height);
  }

  private drawEntities(ctx: CanvasRenderingContext2D, now: number): void {
    const items: Array<{ depth: number; run: () => void }> = [];
    for (const fruit of this.fruits) {
      items.push({ depth: fruit.depth, run: () => this.drawFruitEntity(ctx, fruit, now) });
    }
    for (const piece of this.pieces) {
      items.push({ depth: piece.depth, run: () => this.drawPiece(ctx, piece) });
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

  private drawPiece(ctx: CanvasRenderingContext2D, piece: PieceEntity): void {
    const fade = piece.age > piece.life - 0.45 ? clamp((piece.life - piece.age) / 0.45, 0, 1) : 1;
    if (fade <= 0 || piece.artSize <= 0) return;

    // 裁切和切面已在烘焙时完成；运行时每个果块只画一次图。
    const half = piece.artSize / 2;
    ctx.save();
    ctx.globalAlpha = fade;
    ctx.translate(piece.x, piece.y);
    ctx.rotate(piece.rot);
    ctx.drawImage(piece.art, -half, -half, piece.artSize, piece.artSize);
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
      pieces: this.pieces.map((piece) => ({
        x: piece.x,
        y: piece.y,
        r: piece.boundR,
        cuts: piece.cuts.length,
        rot: piece.rot,
      })),
      guards: this.strokeGuards.length,
      stats: { ...this.stats },
      career: this.getCareer(),
      scores: {
        classic: this.getScores('classic'),
        arcade: this.getScores('arcade'),
        zen: this.getScores('zen'),
      },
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
    // 调试切片按新一刀处理，避免调试时还要模拟完整的 pointermove 轨迹。
    this.strokeGuards = [];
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

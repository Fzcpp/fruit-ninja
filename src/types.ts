export type ModeId = 'classic' | 'arcade' | 'zen';

export type Phase = 'menu' | 'ready' | 'playing' | 'paused' | 'ending' | 'over';

export type FruitId =
  | 'watermelon'
  | 'orange'
  | 'apple'
  | 'kiwi'
  | 'strawberry'
  | 'pineapple'
  | 'dragonfruit'
  | 'pear'
  | 'lemon';

export type SpecialId = 'freeze' | 'frenzy' | 'double';

export type EntityKind = 'fruit' | 'bomb' | 'banana';

export interface FruitColors {
  base: string;
  light: string;
  dark: string;
  outline: string;
  leaf: string;
  flesh: string;
  fleshAlt: string;
  juice: string;
  seed: string;
}

export interface FruitDef {
  id: FruitId;
  name: string;
  /** 相对基础半径的倍率。 */
  size: number;
  points: number;
  shape: 'melon' | 'citrus' | 'apple' | 'kiwi' | 'berry' | 'pine' | 'dragon' | 'pear' | 'lemon';
  colors: FruitColors;
}

export interface FruitEntity {
  uid: number;
  kind: EntityKind;
  def: FruitDef | null;
  special: SpecialId | null;
  x: number;
  y: number;
  vx: number;
  vy: number;
  gravity: number;
  r: number;
  rot: number;
  vr: number;
  depth: number;
  age: number;
  fuse: number;
}

/**
 * 果肉块的切割约束：sprite 局部坐标里保留 n·p <= d 的一侧。
 * 同一次切割产生两块，法线方向相反。
 */
export interface CutPlane {
  nx: number;
  ny: number;
  d: number;
}

export interface PieceEntity {
  def: FruitDef;
  /** 世界坐标里的重心，也是物理与碰撞中心。 */
  x: number;
  y: number;
  vx: number;
  vy: number;
  gravity: number;
  r: number;
  rot: number;
  vr: number;
  depth: number;
  age: number;
  life: number;
  /** sprite 局部坐标（以基础半径为 1）的多边形轮廓。 */
  poly: Array<[number, number]>;
  /** 重心在 sprite 局部坐标里的位置（以基础半径为 1）。 */
  centroid: [number, number];
  /** 以重心为圆心的碰撞半径（像素）。 */
  boundR: number;
  /** 所有切面，sprite 局部坐标。 */
  cuts: CutPlane[];
  /** 切出时烘焙的最终外观；运行时每帧只画这一张图。 */
  art: HTMLCanvasElement;
  /** art 的逻辑尺寸（绘制时用），像素尺寸 = artSize * 烘焙倍率。 */
  artSize: number;
}

export interface BuffSnapshot {
  kind: SpecialId;
  left: number;
  total: number;
}

export interface HudSnapshot {
  mode: ModeId;
  score: number;
  best: number;
  lives: number;
  maxLives: number;
  timeLeft: number | null;
  buffs: BuffSnapshot[];
}

export interface GameStats {
  cut: number;
  maxCombo: number;
  misses: number;
  bombs: number;
}

export interface GameResult {
  mode: ModeId;
  score: number;
  best: number;
  newBest: boolean;
  reason: 'lives' | 'bomb' | 'time' | 'quit';
  stats: GameStats;
  /** 本局在该模式前 5 里的名次，1–5；未上榜为 0。 */
  rank: number;
}

export interface CareerStats {
  games: number;
  cuts: number;
  bombs: number;
  bestCombo: number;
}

export interface PointerSample {
  x: number;
  y: number;
  t: number;
}

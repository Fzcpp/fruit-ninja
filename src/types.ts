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

export interface HalfEntity {
  def: FruitDef;
  x: number;
  y: number;
  vx: number;
  vy: number;
  gravity: number;
  r: number;
  rot: number;
  vr: number;
  cutAngle: number;
  side: 1 | -1;
  depth: number;
  age: number;
  life: number;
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
}

export interface PointerSample {
  x: number;
  y: number;
  t: number;
}

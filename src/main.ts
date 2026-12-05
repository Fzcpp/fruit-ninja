import { AudioEngine } from './audio';
import { Game } from './game';
import type { GameResult, ModeId, Phase } from './types';
import { formatScore, readStorage, writeStorage } from './util';

const $ = <T extends HTMLElement>(id: string): T => {
  const element = document.getElementById(id);
  if (!element) throw new Error(`missing #${id}`);
  return element as T;
};

const MODE_LABEL: Record<ModeId, string> = {
  classic: '经典',
  arcade: '街机',
  zen: '禅意',
};

const MODE_STORAGE = 'fruit-ninja:mode:v1';
const MUTE_STORAGE = 'fruit-ninja:muted:v1';

const canvas = $<HTMLCanvasElement>('stage');
const app = $<HTMLElement>('app');
const hud = $<HTMLElement>('hud');
const hudMode = $<HTMLElement>('hud-mode');
const scoreEl = $<HTMLElement>('score');
const hudBest = $<HTMLElement>('hud-best');
const livesEl = $<HTMLElement>('lives');
const timerWrap = $<HTMLElement>('timer-wrap');
const timerEl = $<HTMLElement>('timer');
const buffsEl = $<HTMLElement>('buffs');
const pauseBtn = $<HTMLButtonElement>('pause-btn');
const soundBtn = $<HTMLButtonElement>('sound-btn');

const comboBanner = $<HTMLElement>('combo-banner');
const comboText = $<HTMLElement>('combo-text');
const comboBonus = $<HTMLElement>('combo-bonus');
const toast = $<HTMLElement>('toast');

const screenStart = $<HTMLElement>('screen-start');
const screenPause = $<HTMLElement>('screen-pause');
const screenOver = $<HTMLElement>('screen-over');
const modeCards = [...document.querySelectorAll<HTMLButtonElement>('.mode-card')];
const startBtn = $<HTMLButtonElement>('start-btn');
const startSound = $<HTMLButtonElement>('start-sound');
const pauseSound = $<HTMLButtonElement>('pause-sound');
const resumeBtn = $<HTMLButtonElement>('resume-btn');
const restartBtn = $<HTMLButtonElement>('restart-btn');
const pauseMenuBtn = $<HTMLButtonElement>('pause-menu-btn');
const againBtn = $<HTMLButtonElement>('again-btn');
const overMenuBtn = $<HTMLButtonElement>('over-menu-btn');
const overTitle = $<HTMLElement>('over-title');
const overReason = $<HTMLElement>('over-reason');
const finalScore = $<HTMLElement>('final-score');
const finalBest = $<HTMLElement>('final-best');
const recordBadge = $<HTMLElement>('record-badge');
const statCut = $<HTMLElement>('stat-cut');
const statCombo = $<HTMLElement>('stat-combo');
const statMiss = $<HTMLElement>('stat-miss');
const careerLine = $<HTMLElement>('career-line');
const rankLine = $<HTMLElement>('rank-line');
const exitButtons = [
  $<HTMLButtonElement>('exit-btn'),
  $<HTMLButtonElement>('pause-exit'),
  $<HTMLButtonElement>('over-exit'),
];

const embedded = window.parent !== window;
const validModes: ModeId[] = ['classic', 'arcade', 'zen'];
const params = new URLSearchParams(location.search);
const storedMode = readStorage<string>(MODE_STORAGE, 'classic');
const queryMode = params.get('mode');
let selectedMode: ModeId = validModes.includes(queryMode as ModeId)
  ? (queryMode as ModeId)
  : validModes.includes(storedMode as ModeId)
    ? (storedMode as ModeId)
    : 'classic';
let muted = readStorage<boolean>(MUTE_STORAGE, false);

const audio = new AudioEngine(muted);
const game = new Game(canvas, audio, {
  onPhase,
  onGameOver,
  onCombo,
  onToast,
});

canvas.tabIndex = -1;

let comboTimer = 0;
let toastTimer = 0;
let scoreBumpTimer = 0;
let lastScore = 0;
let lastLost = -1;
let lastBuffKey = '';
let lastTimerValue = '';
let lastBest = -1;
let activePointer: number | null = null;
let resizeRaf = 0;
let allowMenuFocus = false;

function isTextTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return Boolean(target.closest('button, a, input, select, textarea'));
}

function setSelectedMode(mode: ModeId, silent = false): void {
  selectedMode = mode;
  writeStorage(MODE_STORAGE, mode);
  for (const card of modeCards) {
    card.setAttribute('aria-pressed', String(card.dataset.mode === mode));
  }
  if (!silent) audio.playUi();
}

function updateBestLabels(): void {
  const bests = game.getBests();
  document.querySelectorAll<HTMLElement>('[data-best]').forEach((element) => {
    const mode = element.dataset.best as ModeId;
    element.textContent = formatScore(bests[mode] ?? 0);
  });
}

function updateCareerLabels(): void {
  const career = game.getCareer();
  careerLine.textContent = `生涯 ${formatScore(career.cuts)} 斩 · ${formatScore(career.games)} 局 · 最高连斩 ${formatScore(career.bestCombo)}`;
}

function applyMuteUi(): void {
  soundBtn.classList.toggle('is-muted', muted);
  soundBtn.setAttribute('aria-pressed', String(!muted));
  soundBtn.title = muted ? '打开音效' : '关闭音效';
  soundBtn.setAttribute('aria-label', soundBtn.title);
  startSound.textContent = muted ? '音效：关' : '音效：开';
  pauseSound.textContent = muted ? '音效：关' : '音效：开';
  startSound.setAttribute('aria-pressed', String(!muted));
  pauseSound.setAttribute('aria-pressed', String(!muted));
}

function toggleMute(): void {
  muted = !muted;
  writeStorage(MUTE_STORAGE, muted);
  audio.setMuted(muted);
  if (!muted) {
    void audio.ensure();
    audio.playUi();
  }
  applyMuteUi();
}

function setScreens(screen: 'start' | 'pause' | 'over' | 'none'): void {
  screenStart.hidden = screen !== 'start';
  screenPause.hidden = screen !== 'pause';
  screenOver.hidden = screen !== 'over';
}

function clearCombo(): void {
  window.clearTimeout(comboTimer);
  comboBanner.hidden = true;
}

function clearToast(): void {
  window.clearTimeout(toastTimer);
  toast.hidden = true;
}

function releasePointer(): void {
  if (activePointer == null) return;
  try {
    if (canvas.hasPointerCapture(activePointer)) canvas.releasePointerCapture(activePointer);
  } catch {
    // 忽略指针已经被浏览器释放的情况。
  }
  activePointer = null;
  document.body.classList.remove('is-slicing');
}

function onPhase(phase: Phase): void {
  const showHud = phase !== 'menu' && phase !== 'over';
  hud.hidden = !showHud;
  pauseBtn.disabled = phase !== 'playing';
  document.body.classList.toggle('is-playing', phase === 'ready' || phase === 'playing' || phase === 'ending');
  if (phase !== 'playing') {
    clearCombo();
    releasePointer();
    document.body.classList.remove('is-slicing');
  }

  if (phase === 'menu') {
    setScreens('start');
    updateBestLabels();
    updateCareerLabels();
    if (allowMenuFocus && document.hasFocus()) {
      window.requestAnimationFrame(() => startBtn.focus({ preventScroll: true }));
    }
  } else if (phase === 'paused') {
    setScreens('pause');
    if (document.hasFocus()) {
      window.requestAnimationFrame(() => resumeBtn.focus({ preventScroll: true }));
    }
  } else if (phase === 'over') {
    setScreens('over');
    if (document.hasFocus()) {
      window.requestAnimationFrame(() => againBtn.focus({ preventScroll: true }));
    }
  } else {
    setScreens('none');
    if (phase === 'ready') {
      lastScore = 0;
      lastLost = -1;
      lastBuffKey = '__reset__';
      lastTimerValue = '';
      buffsEl.replaceChildren();
    }
    if (phase === 'playing' && document.hasFocus()) {
      window.requestAnimationFrame(() => canvas.focus({ preventScroll: true }));
    }
  }

  if (phase !== 'over') clearToast();
}

function onGameOver(result: GameResult): void {
  const titles: Record<GameResult['reason'], string> = {
    time: '时间到',
    lives: '机会用尽',
    bomb: '炸弹终结',
    quit: '斩击结束',
  };
  const reasons: Record<GameResult['reason'], string> = {
    time: 'TIME UP · 时间到',
    lives: 'NO LIVES · 三次失误',
    bomb: 'BOOM · 炸弹终结',
    quit: 'ROUND OVER',
  };

  overTitle.textContent = titles[result.reason];
  overReason.textContent = reasons[result.reason];
  finalScore.textContent = formatScore(result.score);
  finalBest.textContent = formatScore(result.best);
  recordBadge.hidden = !result.newBest;
  rankLine.hidden = result.rank <= 0;
  if (result.rank > 0) rankLine.textContent = `本局进入前 5 · 第 ${result.rank} 名`;
  statCut.textContent = formatScore(result.stats.cut);
  statCombo.textContent = formatScore(result.stats.maxCombo);
  statMiss.textContent = `${formatScore(result.stats.misses)} / ${formatScore(result.stats.bombs)}`;
  updateBestLabels();
  updateCareerLabels();
}

function onCombo(count: number, bonus: number): void {
  comboText.textContent = `${count} 连斩`;
  comboBonus.textContent = `+${formatScore(bonus)}`;
  comboBanner.hidden = true;
  // 重新触发布局后显示，重启动画。
  void comboBanner.offsetWidth;
  comboBanner.hidden = false;
  window.clearTimeout(comboTimer);
  comboTimer = window.setTimeout(() => {
    comboBanner.hidden = true;
  }, 1000);
}

function onToast(message: string, tone: 'bad' | 'good' | 'gold' | 'cool'): void {
  toast.textContent = message;
  toast.className = `toast is-${tone}`;
  toast.hidden = false;
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    toast.hidden = true;
  }, 2100);
}

function startGame(mode: ModeId = selectedMode): void {
  if (mode !== selectedMode) setSelectedMode(mode, true);
  void audio.ensure();
  audio.playUi();
  clearCombo();
  clearToast();
  lastScore = 0;
  lastLost = -1;
  lastBuffKey = '__reset__';
  lastTimerValue = '';
  buffsEl.replaceChildren();
  game.start(mode);
}

function togglePause(): void {
  const phase = game.getPhase();
  if (phase === 'playing') {
    game.pause();
    audio.playUi();
  } else if (phase === 'paused') {
    game.resume();
    audio.playUi();
  }
}

function exitToHub(): void {
  if (embedded) {
    window.parent.postMessage({ type: 'lowpoly:exit' }, '*');
  }
}

function bestBufferText(value: number): string {
  return formatScore(value);
}

function syncHud(): void {
  if (hud.hidden) return;
  const snapshot = game.getHud();
  const phase = game.getPhase();

  hudMode.textContent = MODE_LABEL[snapshot.mode];
  const scoreText = formatScore(snapshot.score);
  if (scoreEl.textContent !== scoreText) {
    scoreEl.textContent = scoreText;
    if (snapshot.score > lastScore) {
      scoreEl.classList.remove('bump');
      void scoreEl.offsetWidth;
      scoreEl.classList.add('bump');
      window.clearTimeout(scoreBumpTimer);
      scoreBumpTimer = window.setTimeout(() => scoreEl.classList.remove('bump'), 190);
    }
    lastScore = snapshot.score;
  }
  if (lastBest !== snapshot.best) {
    hudBest.textContent = bestBufferText(snapshot.best);
    lastBest = snapshot.best;
  }

  if (snapshot.maxLives > 0) {
    livesEl.hidden = false;
    if (livesEl.childElementCount !== snapshot.maxLives) {
      livesEl.replaceChildren(
        ...Array.from({ length: snapshot.maxLives }, () => document.createElement('span')),
      );
      lastLost = -1;
    }
    const lost = snapshot.maxLives - snapshot.lives;
    [...livesEl.children].forEach((element, index) => {
      const shouldLose = index >= snapshot.maxLives - lost;
      element.classList.toggle('lost', shouldLose);
    });
    if (lastLost >= 0 && lost > lastLost) {
      const node = livesEl.children[snapshot.maxLives - lost] as HTMLElement | undefined;
      if (node) {
        node.classList.add('just-lost');
        window.setTimeout(() => node.classList.remove('just-lost'), 460);
      }
    }
    lastLost = lost;
  } else {
    livesEl.hidden = true;
    livesEl.replaceChildren();
  }

  if (snapshot.timeLeft == null) {
    timerWrap.hidden = true;
  } else {
    timerWrap.hidden = false;
    const value = String(Math.ceil(snapshot.timeLeft));
    if (value !== lastTimerValue) {
      timerEl.textContent = value;
      lastTimerValue = value;
    }
    timerWrap.classList.toggle('is-low', snapshot.timeLeft <= 10 && phase === 'playing');
  }

  const buffKey = snapshot.buffs
    .map((buff) => `${buff.kind}:${Math.ceil(buff.left * 10)}`)
    .join('|');
  if (buffKey !== lastBuffKey) {
    lastBuffKey = buffKey;
    buffsEl.replaceChildren(...snapshot.buffs.map((buff) => {
      const chip = document.createElement('span');
      chip.className = `buff buff-${buff.kind}`;
      const icon = document.createElement('i');
      icon.textContent = buff.kind === 'freeze' ? '❄' : buff.kind === 'double' ? '×2' : '⚡';
      const label = document.createElement('span');
      label.textContent = `${Math.ceil(buff.left)}s`;
      chip.append(icon, label);
      return chip;
    }));
  }
}

function scheduleResize(): void {
  if (resizeRaf) return;
  resizeRaf = window.requestAnimationFrame(() => {
    resizeRaf = 0;
    const width = app.clientWidth || window.innerWidth;
    const height = app.clientHeight || window.innerHeight;
    game.resize(width, height, window.devicePixelRatio || 1);
  });
}

function pointFromEvent(event: PointerEvent): { x: number; y: number } {
  const rect = canvas.getBoundingClientRect();
  return { x: event.clientX - rect.left, y: event.clientY - rect.top };
}

// ------------------------------------------------------------------ 输入接线

canvas.addEventListener('pointerdown', (event) => {
  if (game.getPhase() !== 'playing') return;
  if (activePointer != null) return;
  void audio.ensure();
  activePointer = event.pointerId;
  try {
    canvas.setPointerCapture(event.pointerId);
  } catch {
    // 某些浏览器在合成事件下会拒绝 capture，不影响后续 move。
  }
  const point = pointFromEvent(event);
  game.pointerDown(point.x, point.y, event.pointerId, performance.now());
  document.body.classList.add('is-slicing');
  event.preventDefault();
});

canvas.addEventListener('pointermove', (event) => {
  if (activePointer !== event.pointerId) return;
  const point = pointFromEvent(event);
  game.pointerMove(point.x, point.y, event.pointerId, performance.now());
  event.preventDefault();
});

const endPointer = (event: PointerEvent): void => {
  if (activePointer !== event.pointerId) return;
  game.pointerUp(performance.now());
  releasePointer();
};
window.addEventListener('pointerup', endPointer);
window.addEventListener('pointercancel', (event) => {
  if (activePointer !== event.pointerId) return;
  game.pointerCancel(performance.now());
  releasePointer();
});

canvas.addEventListener('contextmenu', (event) => event.preventDefault());

// 首次手势后解锁 WebAudio；之后每次调用只是 resume。
window.addEventListener('pointerdown', () => void audio.ensure(), { capture: true });

startBtn.addEventListener('click', () => startGame());
modeCards.forEach((card) => {
  card.addEventListener('click', () => {
    const mode = card.dataset.mode as ModeId;
    if (validModes.includes(mode)) setSelectedMode(mode);
  });
});
resumeBtn.addEventListener('click', () => {
  void audio.ensure();
  game.resume();
  audio.playUi();
});
restartBtn.addEventListener('click', () => {
  void audio.ensure();
  game.restart();
  audio.playUi();
});
pauseMenuBtn.addEventListener('click', () => {
  game.toMenu();
  audio.playUi();
});
againBtn.addEventListener('click', () => {
  void audio.ensure();
  game.restart();
  audio.playUi();
});
overMenuBtn.addEventListener('click', () => {
  game.toMenu();
  audio.playUi();
});
pauseBtn.addEventListener('click', togglePause);
soundBtn.addEventListener('click', toggleMute);
startSound.addEventListener('click', toggleMute);
pauseSound.addEventListener('click', toggleMute);
exitButtons.forEach((button) => button.addEventListener('click', exitToHub));

document.addEventListener('keydown', (event) => {
  if (event.defaultPrevented) return;
  const key = event.key;
  const phase = game.getPhase();
  void audio.ensure();

  if (key === 'Escape') {
    if (phase === 'playing') {
      event.preventDefault();
      game.pause();
      audio.playUi();
    } else if (phase === 'paused') {
      event.preventDefault();
      game.resume();
      audio.playUi();
    } else if (phase === 'over') {
      event.preventDefault();
      game.toMenu();
    }
    return;
  }

  if (key === 'm' || key === 'M') {
    event.preventDefault();
    toggleMute();
    return;
  }

  if (phase === 'menu') {
    if (key === '1' || key === '2' || key === '3') {
      setSelectedMode(validModes[Number(key) - 1]);
      return;
    }
    if (key === 'Enter' && !isTextTarget(document.activeElement)) {
      event.preventDefault();
      startGame();
    }
    return;
  }

  if (phase === 'playing' && (key === 'p' || key === 'P')) {
    event.preventDefault();
    game.pause();
    audio.playUi();
    return;
  }

  if (phase === 'paused' && key === 'Enter' && !isTextTarget(document.activeElement)) {
    event.preventDefault();
    game.resume();
    return;
  }

  if (phase === 'over' && (key === 'r' || key === 'R')) {
    event.preventDefault();
    game.restart();
    return;
  }

  if (phase === 'over' && key === 'Enter' && !isTextTarget(document.activeElement)) {
    event.preventDefault();
    game.restart();
  }
});

function pauseForFocusLoss(): void {
  if (game.getPhase() === 'playing') game.pause();
}
window.addEventListener('blur', pauseForFocusLoss);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) pauseForFocusLoss();
});

// ------------------------------------------------------------------ 启动

exitButtons.forEach((button) => {
  button.hidden = !embedded;
});
const footDot = document.querySelector<HTMLElement>('.foot-dot');
if (footDot) footDot.hidden = !embedded;
applyMuteUi();
setSelectedMode(selectedMode, true);
updateBestLabels();
updateCareerLabels();
const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
game.setReducedMotion(motionQuery.matches);
motionQuery.addEventListener?.('change', (event) => game.setReducedMotion(event.matches));
scheduleResize();
game.toMenu();
allowMenuFocus = true;
audio.setMuted(muted);

let lastFrame = performance.now();
function frame(now: number): void {
  const dt = (now - lastFrame) / 1000;
  lastFrame = now;
  game.update(dt);
  game.render(now);
  syncHud();
  window.requestAnimationFrame(frame);
}
window.requestAnimationFrame(frame);

window.addEventListener('resize', scheduleResize);
new ResizeObserver(scheduleResize).observe(app);
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) lastFrame = performance.now();
});

if (params.get('autostart') === '1') {
  window.setTimeout(() => startGame(selectedMode), 260);
}

if (embedded) {
  window.parent.postMessage({ type: 'lowpoly:ready' }, '*');
}

// 调试 / 冒烟测试入口：window.__fruitNinja
(window as unknown as Record<string, unknown>).__fruitNinja = {
  game,
  audio,
  start: (mode: ModeId = selectedMode) => startGame(mode),
  state: () => game.debugSnapshot(),
  spawn: (
    kind: 'fruit' | 'bomb' | 'banana' = 'fruit',
    fruitId?: string,
    x?: number,
    y?: number,
    special?: 'freeze' | 'frenzy' | 'double',
  ) => game.debugSpawn(kind, fruitId, x, y, special),
  slice: (x1: number, y1: number, x2: number, y2: number) => game.debugSlice(x1, y1, x2, y2),
  loseLife: () => game.debugLoseLife(),
  expire: () => game.debugExpire(),
  finish: () => game.debugFinish(),
  bests: () => game.getBests(),
  scores: () => ({
    classic: game.getScores('classic'),
    arcade: game.getScores('arcade'),
    zen: game.getScores('zen'),
  }),
  career: () => game.getCareer(),
};

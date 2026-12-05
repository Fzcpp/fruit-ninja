import type { SpecialId } from './types';
import { clamp, rand } from './util';

type Bus = 'sfx' | 'music';

/**
 * 全程序化 WebAudio。首次用户手势后才创建 AudioContext，
 * 音效和氛围音乐都经过压缩器，避免连斩时爆音。
 */
export class AudioEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private sfxBus: GainNode | null = null;
  private musicBus: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private muted: boolean;
  private ambientStarted = false;
  private kotoTimer = 2.4;
  private sliceTimes: number[] = [];

  constructor(muted: boolean) {
    this.muted = muted;
  }

  get isMuted(): boolean {
    return this.muted;
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (!this.ctx || !this.master) return;
    const now = this.ctx.currentTime;
    this.master.gain.cancelScheduledValues(now);
    this.master.gain.setTargetAtTime(muted ? 0 : 0.8, now, 0.03);
  }

  async ensure(): Promise<void> {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') {
        try {
          await this.ctx.resume();
        } catch {
          // 浏览器可能拒绝，下一次手势再试。
        }
      }
      return;
    }

    const Ctor = window.AudioContext
      ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;

    const ctx = new Ctor();
    this.ctx = ctx;

    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -18;
    compressor.knee.value = 24;
    compressor.ratio.value = 8;
    compressor.attack.value = 0.004;
    compressor.release.value = 0.22;
    compressor.connect(ctx.destination);

    const master = ctx.createGain();
    master.gain.value = this.muted ? 0 : 0.8;
    master.connect(compressor);
    this.master = master;

    const sfx = ctx.createGain();
    sfx.gain.value = 0.9;
    sfx.connect(master);
    this.sfxBus = sfx;

    const music = ctx.createGain();
    music.gain.value = 0.32;
    music.connect(master);
    this.musicBus = music;

    this.noiseBuffer = this.makeNoise(ctx);

    if (ctx.state === 'suspended') {
      try {
        await ctx.resume();
      } catch {
        // 交给下一次手势。
      }
    }

    this.startAmbient();
  }

  update(dt: number): void {
    if (!this.ctx || !this.musicBus || this.muted) return;
    this.kotoTimer -= dt;
    if (this.kotoTimer <= 0) {
      this.playKoto();
      this.kotoTimer = rand(4.2, 8.5);
    }
  }

  playUi(): void {
    this.tone(420, 560, 0.06, 'triangle', 0.05);
  }

  playWhoosh(strength: number): void {
    if (!this.ctx || !this.sfxBus || !this.noiseBuffer) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const source = ctx.createBufferSource();
    source.buffer = this.noiseBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = 1.5;
    filter.frequency.setValueAtTime(500 + strength * 400, now);
    filter.frequency.exponentialRampToValueAtTime(1900 + strength * 900, now + 0.09);
    filter.frequency.exponentialRampToValueAtTime(420, now + 0.24);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.035 + strength * 0.03, now + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.25);
    source.connect(filter).connect(gain).connect(this.sfxBus);
    source.start(now);
    source.stop(now + 0.28);
  }

  playSlice(intensity = 0.5, pitch = 1): void {
    if (!this.ctx) return;
    // 连斩时最多 5 个切果声同时发声，避免糊成一团。
    const realNow = performance.now();
    this.sliceTimes = this.sliceTimes.filter((time) => realNow - time < 140);
    if (this.sliceTimes.length >= 5) return;
    this.sliceTimes.push(realNow);

    const now = this.ctx.currentTime;
    const base = (rand(180, 250) + intensity * 60) * pitch;
    this.tone(base, base * 0.42, 0.14, 'triangle', 0.13, now);
    this.noiseBurst(0.11, 0.12, 'highpass', 780, 2500, 0.8, now);
    this.tone(1450 * pitch + rand(0, 500), 620 * pitch, 0.08, 'sine', 0.055, now + 0.005);
  }

  playCritical(): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    this.tone(1320, 1760, 0.12, 'sine', 0.08, now);
    this.tone(1980, 2640, 0.16, 'triangle', 0.05, now + 0.04);
  }

  playCombo(count: number): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const scale = [392, 440, 523.25, 587.33, 659.25, 783.99, 880];
    const notes = clamp(count + 1, 2, 6);
    for (let i = 0; i < notes; i += 1) {
      const freq = scale[i % scale.length] * (i >= scale.length ? 2 : 1);
      this.tone(freq, freq, 0.22, 'triangle', 0.065, now + i * 0.055);
      this.tone(freq * 2, freq * 2, 0.12, 'sine', 0.022, now + i * 0.055);
    }
    this.taiko(0.045, now + 0.02);
  }

  playBomb(): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    this.tone(105, 28, 0.9, 'sine', 0.42, now);
    this.tone(72, 22, 1.1, 'triangle', 0.22, now + 0.02);
    this.noiseBurst(0.8, 0.38, 'lowpass', 1400, 120, 0.7, now);
    this.noiseBurst(0.28, 0.18, 'highpass', 2400, 900, 0.9, now + 0.01);
  }

  playMiss(): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    this.tone(150, 58, 0.22, 'sine', 0.14, now);
    this.noiseBurst(0.09, 0.07, 'lowpass', 700, 300, 0.9, now);
  }

  playSpecial(kind: SpecialId): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    if (kind === 'freeze') {
      this.tone(1760, 660, 0.9, 'sine', 0.075, now);
      this.tone(2640, 880, 0.7, 'sine', 0.035, now + 0.03);
      this.noiseBurst(0.75, 0.1, 'highpass', 2600, 800, 0.7, now);
      [0, 4, 7, 12].forEach((semi, index) => {
        const freq = 523.25 * 2 ** (semi / 12);
        this.tone(freq, freq, 0.5, 'triangle', 0.028, now + index * 0.07);
      });
    } else if (kind === 'double') {
      [1046.5, 1318.5, 1568].forEach((freq, index) => {
        this.tone(freq, freq, 0.35, 'triangle', 0.07, now + index * 0.08);
      });
      this.tone(523.25, 783.99, 0.5, 'sine', 0.05, now);
    } else {
      this.tone(130, 620, 0.55, 'sawtooth', 0.06, now);
      for (let i = 0; i < 5; i += 1) {
        this.taiko(0.06, now + i * 0.09);
      }
      this.noiseBurst(0.5, 0.1, 'bandpass', 300, 2600, 1.2, now);
    }
  }

  playCountdown(final: boolean): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    this.taiko(final ? 0.16 : 0.1, now);
    if (final) {
      this.tone(523.25, 523.25, 0.3, 'triangle', 0.08, now + 0.02);
      this.tone(783.99, 783.99, 0.35, 'triangle', 0.06, now + 0.1);
    }
  }

  playGameOver(): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    [392, 349.23, 293.66, 261.63].forEach((freq, index) => {
      this.tone(freq, freq * 0.98, 0.45, 'triangle', 0.08, now + index * 0.16);
    });
    this.taiko(0.09, now);
  }

  private startAmbient(): void {
    if (!this.ctx || !this.musicBus || this.ambientStarted) return;
    this.ambientStarted = true;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    const drone = ctx.createGain();
    drone.gain.value = 0.026;
    drone.connect(this.musicBus);

    for (const [freq, detune] of [[55, -4], [82.5, 5]] as const) {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = freq;
      osc.detune.value = detune;
      const gain = ctx.createGain();
      gain.gain.value = 0.55;
      osc.connect(gain).connect(drone);
      osc.start(now);
    }

    if (this.noiseBuffer) {
      const wind = ctx.createBufferSource();
      wind.buffer = this.noiseBuffer;
      wind.loop = true;
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 420;
      filter.Q.value = 0.4;
      const gain = ctx.createGain();
      gain.gain.value = 0.011;
      wind.connect(filter).connect(gain).connect(this.musicBus);
      wind.start(now);
    }

    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.05;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 0.012;
    lfo.connect(lfoGain).connect(drone.gain);
    lfo.start(now);
  }

  private makeNoise(ctx: AudioContext): AudioBuffer {
    const length = ctx.sampleRate * 2;
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i += 1) {
      data[i] = Math.random() * 2 - 1;
    }
    return buffer;
  }

  private tone(
    startFreq: number,
    endFreq: number,
    duration: number,
    type: OscillatorType,
    gainValue: number,
    when?: number,
    bus: Bus = 'sfx',
  ): void {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const target = bus === 'music' ? this.musicBus : this.sfxBus;
    if (!target) return;
    const start = when ?? ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(1, startFreq), start);
    osc.frequency.exponentialRampToValueAtTime(Math.max(1, endFreq), start + duration);
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, gainValue), start + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    osc.connect(gain).connect(target);
    osc.start(start);
    osc.stop(start + duration + 0.03);
  }

  private noiseBurst(
    duration: number,
    gainValue: number,
    filterType: BiquadFilterType,
    startFreq: number,
    endFreq: number,
    q: number,
    when?: number,
  ): void {
    if (!this.ctx || !this.sfxBus || !this.noiseBuffer) return;
    const ctx = this.ctx;
    const start = when ?? ctx.currentTime;
    const source = ctx.createBufferSource();
    source.buffer = this.noiseBuffer;
    source.playbackRate.value = rand(0.85, 1.15);
    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.Q.value = q;
    filter.frequency.setValueAtTime(Math.max(20, startFreq), start);
    filter.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), start + duration);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, gainValue), start + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    source.connect(filter).connect(gain).connect(this.sfxBus);
    source.start(start);
    source.stop(start + duration + 0.03);
  }

  private taiko(gainValue: number, when?: number): void {
    if (!this.ctx) return;
    const start = when ?? this.ctx.currentTime;
    this.tone(92, 48, 0.34, 'sine', gainValue, start);
    this.noiseBurst(0.12, gainValue * 0.5, 'lowpass', 420, 180, 0.8, start);
  }

  private playKoto(): void {
    if (!this.ctx || !this.musicBus) return;
    const now = this.ctx.currentTime;
    const scale = [293.66, 349.23, 392, 440, 523.25, 587.33];
    const note = scale[Math.floor(Math.random() * scale.length)];
    this.tone(note, note * 0.995, 1.8, 'triangle', 0.028, now, 'music');
    this.tone(note * 2, note * 2, 1.1, 'sine', 0.01, now + 0.015, 'music');
  }
}

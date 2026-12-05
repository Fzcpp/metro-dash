import { SOUND_KEY } from './config';

/** Tiny procedural SFX so the game ships without any audio assets. */
export class Sfx {
  private ctx: AudioContext | null = null;
  enabled = true;

  constructor() {
    try {
      this.enabled = localStorage.getItem(SOUND_KEY) !== 'off';
    } catch {
      this.enabled = true;
    }
  }

  ensure(): void {
    if (!this.ctx) {
      const Ctor = window.AudioContext || (window as any).webkitAudioContext;
      if (!Ctor) return;
      this.ctx = new Ctor();
    }
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
  }

  toggle(): boolean {
    this.enabled = !this.enabled;
    try {
      localStorage.setItem(SOUND_KEY, this.enabled ? 'on' : 'off');
    } catch {}
    return this.enabled;
  }

  start(): void {
    this.ensure();
    this.tone(220, 0.12, 'triangle', 0.045, 330);
    window.setTimeout(() => this.tone(440, 0.16, 'triangle', 0.04, 660), 90);
  }

  lane(): void {
    this.tone(180, 0.05, 'square', 0.018, 150);
  }

  jump(): void {
    this.tone(230, 0.16, 'sine', 0.05, 540);
  }

  climb(): void {
    this.tone(330, 0.1, 'triangle', 0.045, 520);
    window.setTimeout(() => this.tone(660, 0.13, 'triangle', 0.035, 880), 60);
  }

  wallRun(): void {
    this.tone(180, 0.18, 'sawtooth', 0.03, 420);
    this.noise(0.12, 0.022, 2600);
  }

  slide(): void {
    this.tone(130, 0.14, 'sawtooth', 0.025, 70);
  }

  coin(): void {
    this.tone(880, 0.07, 'triangle', 0.035, 1100);
    window.setTimeout(() => this.tone(1320, 0.06, 'triangle', 0.025, 1480), 45);
  }

  nearMiss(): void {
    this.tone(520, 0.1, 'sine', 0.03, 1180);
  }

  powerup(): void {
    this.tone(440, 0.1, 'triangle', 0.04, 660);
    window.setTimeout(() => this.tone(660, 0.1, 'triangle', 0.035, 880), 70);
    window.setTimeout(() => this.tone(990, 0.14, 'triangle', 0.03, 1320), 140);
  }

  shieldBreak(): void {
    this.tone(220, 0.18, 'square', 0.045, 880);
    this.tone(110, 0.25, 'sine', 0.035, 660);
    this.noise(0.12, 0.035, 1800);
  }

  crash(): void {
    this.tone(90, 0.35, 'sawtooth', 0.075, 38);
    this.noise(0.28, 0.09, 900);
  }

  private tone(freq: number, duration: number, type: OscillatorType, volume: number, endFreq?: number): void {
    if (!this.enabled) return;
    this.ensure();
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (endFreq !== undefined) osc.frequency.exponentialRampToValueAtTime(Math.max(1, endFreq), t + duration);
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(volume, t + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + duration);
    osc.connect(gain).connect(ctx.destination);
    osc.start(t);
    osc.stop(t + duration + 0.04);
  }

  private noise(duration: number, volume: number, cutoff: number): void {
    if (!this.enabled) return;
    this.ensure();
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime;
    const length = Math.floor(ctx.sampleRate * duration);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / length);
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(cutoff, t);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(volume, t);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + duration);
    src.connect(filter).connect(gain).connect(ctx.destination);
    src.start(t);
  }
}

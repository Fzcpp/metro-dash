import { SOUND_KEY } from './config';

/** Tiny procedural SFX so the game ships without any audio assets. */
export class Sfx {
  private ctx: AudioContext | null = null;
  private musicGain: GainNode | null = null;
  private musicTimer: number | null = null;
  private musicStep = 0;
  private nextNoteTime = 0;
  private intensity = 0;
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
    this.updateMusicGain();
    return this.enabled;
  }

  /** Original synthwave loop, scheduled from Web Audio; no audio assets. */
  startMusic(): void {
    this.ensure();
    const ctx = this.ctx;
    if (!ctx) return;
    if (!this.musicGain) {
      this.musicGain = ctx.createGain();
      this.musicGain.connect(ctx.destination);
    }
    if (this.musicTimer !== null) {
      this.updateMusicGain();
      return;
    }
    this.musicStep = 0;
    this.nextNoteTime = ctx.currentTime + 0.08;
    this.musicTimer = window.setInterval(() => this.scheduleMusic(), 80);
    this.updateMusicGain();
  }

  stopMusic(): void {
    if (this.musicTimer !== null) {
      window.clearInterval(this.musicTimer);
      this.musicTimer = null;
    }
    this.updateMusicGain();
  }

  setIntensity(value: number): void {
    this.intensity = Math.max(0, Math.min(1, value));
  }

  private updateMusicGain(): void {
    if (!this.ctx || !this.musicGain) return;
    const target = this.enabled && this.musicTimer !== null ? 0.15 : 0;
    this.musicGain.gain.setTargetAtTime(target, this.ctx.currentTime, 0.06);
  }

  private scheduleMusic(): void {
    const ctx = this.ctx;
    if (!ctx || !this.musicGain) return;
    const tempo = 106 + this.intensity * 18;
    const stepDuration = 60 / tempo / 4;
    while (this.nextNoteTime < ctx.currentTime + 0.25) {
      this.scheduleStep(this.musicStep, this.nextNoteTime, stepDuration);
      this.nextNoteTime += stepDuration;
      this.musicStep = (this.musicStep + 1) % 32;
    }
  }

  private scheduleStep(step: number, time: number, duration: number): void {
    const roots = [110, 87.31, 130.81, 98]; // Am - F - C - G
    const chords = [
      [220, 261.63, 329.63],
      [174.61, 220, 261.63],
      [261.63, 329.63, 392],
      [196, 246.94, 293.66],
    ];
    const chord = Math.floor(step / 8) % 4;
    const beat = step % 8;

    if (beat === 0) {
      this.musicNote(roots[chord], time, duration * 7, 'sawtooth', 0.2, 900);
      this.musicNote(roots[chord] * 0.5, time, duration * 6, 'triangle', 0.1, 500);
    }
    if (beat === 0 || beat === 4) this.kick(time);
    if (beat % 2 === 1) this.hat(time);

    const arp = chords[chord][step % 3];
    this.musicNote(arp * 2, time, duration * 1.7, 'triangle', 0.075, 3200 + this.intensity * 2400);
    if (step % 16 === 0) {
      for (const note of chords[chord]) {
        this.musicNote(note, time, duration * 14, 'sawtooth', 0.022, 1100);
      }
    }
  }

  private musicNote(
    freq: number, time: number, duration: number,
    type: OscillatorType, volume: number, filterFreq: number,
  ): void {
    const ctx = this.ctx;
    if (!ctx || !this.musicGain) return;
    const osc = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, time);
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(filterFreq, time);
    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.exponentialRampToValueAtTime(volume, time + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + duration);
    osc.connect(filter).connect(gain).connect(this.musicGain);
    osc.start(time);
    osc.stop(time + duration + 0.04);
  }

  private kick(time: number): void {
    const ctx = this.ctx;
    if (!ctx || !this.musicGain) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(130, time);
    osc.frequency.exponentialRampToValueAtTime(46, time + 0.11);
    gain.gain.setValueAtTime(0.24, time);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.13);
    osc.connect(gain).connect(this.musicGain);
    osc.start(time);
    osc.stop(time + 0.16);
  }

  private hat(time: number): void {
    const ctx = this.ctx;
    if (!ctx || !this.musicGain) return;
    const length = Math.floor(ctx.sampleRate * 0.035);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / length);
    const src = ctx.createBufferSource();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();
    src.buffer = buffer;
    filter.type = 'highpass';
    filter.frequency.value = 6000;
    gain.gain.setValueAtTime(0.035, time);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.035);
    src.connect(filter).connect(gain).connect(this.musicGain);
    src.start(time);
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

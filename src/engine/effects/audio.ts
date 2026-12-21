import type { Grid } from '../grid';
import { rand3 } from '../prng';
import { shiftRow } from './reveal';

/** Loudness envelope sampled at `rate` values per second, normalised to 0..1, plus glitch hit times. */
export interface AudioEnvelope {
  rate: number;
  values: Float32Array;
  hits: number[];
}

/** Minimum time between glitch hits: at most 3 per second (WCAG 2.3.1). */
export const MIN_HIT_GAP = 0.34;
const HIT_LENGTH = 0.12;

/** Normalise raw RMS values (to the 98th percentile) and find onsets with the flash-rate cap. */
export function buildEnvelope(rms: Float32Array, rate: number): AudioEnvelope {
  const sorted = Float32Array.from(rms).sort();
  const ref = sorted.length ? Math.max(1e-4, sorted[Math.floor((sorted.length - 1) * 0.98)]) : 1;
  const values = new Float32Array(rms.length);
  // Fast attack, slow release so pulses follow beats without flicker.
  let s = 0;
  for (let i = 0; i < rms.length; i++) {
    const v = Math.min(1, rms[i] / ref);
    s = v > s ? s + (v - s) * 0.6 : s + (v - s) * 0.12;
    values[i] = s;
  }
  const hits: number[] = [];
  const lag = Math.max(1, Math.round(rate * 0.1));
  let last = -Infinity;
  for (let i = lag; i < values.length; i++) {
    const t = i / rate;
    if (values[i] - values[i - lag] > 0.28 && values[i] > 0.5 && t - last >= MIN_HIT_GAP) {
      hits.push(t);
      last = t;
    }
  }
  return { rate, values, hits };
}

export function envelopeLevel(env: AudioEnvelope | null, t: number): number {
  if (!env || !env.values.length) return 0;
  const i = Math.max(0, Math.min(env.values.length - 1, Math.round(t * env.rate)));
  return env.values[i];
}

/** Glitch strength 0..1 if t falls inside a hit window. */
export function envelopeHit(env: AudioEnvelope | null, t: number): number {
  if (!env) return 0;
  for (const h of env.hits) {
    if (h > t) break;
    if (t - h < HIT_LENGTH) return 1 - (t - h) / HIT_LENGTH;
  }
  return 0;
}

/** Live onset detector for webcam/mic with the same flash-rate cap. */
export class LiveAudioGate {
  private prev = 0;
  private level = 0;
  private lastHit = -Infinity;
  private hitAt = -Infinity;

  update(raw: number, t: number): { level: number; hit: number } {
    const v = Math.min(1, raw);
    this.level = v > this.level ? this.level + (v - this.level) * 0.6 : this.level + (v - this.level) * 0.12;
    if (this.level - this.prev > 0.2 && this.level > 0.45 && t - this.lastHit >= MIN_HIT_GAP) {
      this.lastHit = t;
      this.hitAt = t;
    }
    this.prev = this.prev + (this.level - this.prev) * 0.3;
    const age = t - this.hitAt;
    return { level: this.level, hit: age >= 0 && age < HIT_LENGTH ? 1 - age / HIT_LENGTH : 0 };
  }
}

/** Brightness pulse with the loudness and short sideways glitches on hits. */
export function applyAudio(grid: Grid, level: number, hit: number, amount: number, t: number, glitchAllowed: boolean): void {
  const gain = 1 + Math.min(0.35, 0.5 * amount * level);
  if (gain > 1.001) {
    const fg = grid.fg;
    for (let o = 0; o < fg.length; o += 4) {
      fg[o] = Math.min(255, fg[o] * gain);
      fg[o + 1] = Math.min(255, fg[o + 1] * gain);
      fg[o + 2] = Math.min(255, fg[o + 2] * gain);
    }
  }
  if (!glitchAllowed || hit <= 0) return;
  const step = Math.floor(t * 30);
  const bands = 2 + Math.floor(rand3(step, 1, 3) * 3);
  for (let b = 0; b < bands; b++) {
    const y = Math.floor(rand3(step, b, 5) * grid.rows);
    const h = 1 + Math.floor(rand3(step, b, 6) * Math.max(1, grid.rows / 12));
    const dx = Math.round((rand3(step, b, 8) - 0.5) * grid.cols * 0.25 * hit * amount);
    for (let yy = y; yy < Math.min(grid.rows, y + h); yy++) shiftRow(grid, yy, dx);
  }
}

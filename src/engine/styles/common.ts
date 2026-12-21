import type { FrameData } from '../frame';
import type { Grid } from '../grid';
import { clamp01 } from '../prng';
import type { ThemeColors } from '../themes';
import type { Settings, StyleId } from '../types';

export interface StyleContext {
  frame: FrameData;
  settings: Settings;
  theme: ThemeColors;
  /** Effect time in seconds (media time for video, animation clock for stills). */
  time: number;
  /** Ramp code points, dark → light. */
  ramp: Uint16Array;
  /** Prepared text for the code style. */
  code: Uint16Array;
}

export interface StyleDef {
  id: StyleId;
  label: string;
  description: string;
  /** Needs computeEdges() before render. */
  needsEdges?: boolean;
  /** Output changes over time even for a still image. */
  animated?: boolean | ((s: Settings) => boolean);
  render(ctx: StyleContext, grid: Grid): void;
}

export function toCodepoints(text: string): Uint16Array {
  const out: number[] = [];
  for (const ch of text) {
    const cp = ch.codePointAt(0) ?? 32;
    if (cp <= 0xffff && cp >= 0x20) out.push(cp);
  }
  return Uint16Array.from(out.length ? out : [32]);
}

/** Collapse whitespace so the code style fills the frame densely. */
export function prepareCode(text: string): Uint16Array {
  const dense = text.replace(/\s+/g, ' ').trim();
  return toCodepoints(dense.length ? dense : 'terminal');
}

export function rampIndex(l: number, n: number): number {
  const i = Math.floor(l * n);
  return i < 0 ? 0 : i >= n ? n - 1 : i;
}

/** Write a glyph whose colour is the theme colour scaled by k, or the (saturated) source colour when tinting. */
export function shade(ctx: StyleContext, grid: Grid, i: number, cp: number, k: number, tint: boolean): void {
  const o = i * 4;
  grid.glyphs[i] = cp;
  if (tint) {
    const rgb = ctx.frame.rgb;
    const s = ctx.settings.saturation;
    const r = rgb[i * 3];
    const g = rgb[i * 3 + 1];
    const b = rgb[i * 3 + 2];
    const y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    // Tinted glyphs keep the source hue but at least 45 % brightness so they stay readable.
    const lift = 0.45 + 0.55 * k;
    const scale = y > 0.01 ? Math.min(3, lift / Math.max(y, 0.2)) : 0;
    grid.fg[o] = y > 0.01 ? clamp01((y + (r - y) * s) * scale) * 255 : ctx.theme.fg[0] * k;
    grid.fg[o + 1] = y > 0.01 ? clamp01((y + (g - y) * s) * scale) * 255 : ctx.theme.fg[1] * k;
    grid.fg[o + 2] = y > 0.01 ? clamp01((y + (b - y) * s) * scale) * 255 : ctx.theme.fg[2] * k;
  } else {
    const fg = ctx.theme.fg;
    grid.fg[o] = fg[0] * k;
    grid.fg[o + 1] = fg[1] * k;
    grid.fg[o + 2] = fg[2] * k;
  }
  grid.fg[o + 3] = 255;
}

export function saturate(rgb: Float32Array, o: number, s: number, out: Uint8Array, oo: number, gain = 1): void {
  const r = rgb[o];
  const g = rgb[o + 1];
  const b = rgb[o + 2];
  const y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  out[oo] = clamp01((y + (r - y) * s) * gain) * 255;
  out[oo + 1] = clamp01((y + (g - y) * s) * gain) * 255;
  out[oo + 2] = clamp01((y + (b - y) * s) * gain) * 255;
  out[oo + 3] = 255;
}

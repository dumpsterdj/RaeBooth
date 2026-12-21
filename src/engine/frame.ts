import { SUB_X, SUB_Y } from './layout';
import { clamp01 } from './prng';
import type { Box, Settings } from './types';

export interface LevelsState {
  lo: number;
  hi: number;
  ready: boolean;
}

export function createLevelsState(): LevelsState {
  return { lo: 0, hi: 1, ready: false };
}

export type ToneSettings = Pick<Settings, 'autoLevels' | 'brightness' | 'contrast' | 'gamma' | 'invert'>;

/** Everything the style mappers need about one sampled frame. */
export interface FrameData {
  cols: number;
  rows: number;
  /** Sub-pixel image size: cols*SUB_X × rows*SUB_Y (square sub-pixels). */
  sw: number;
  sh: number;
  /** Raw RGBA sample, sw × sh. */
  pixels: Uint8ClampedArray;
  /** Raw Rec.709 luma per sub-pixel, 0..255. */
  luma: Uint8Array;
  /** Adjusted luminance per sub-pixel, 0..1. */
  sub: Float32Array;
  /** Adjusted luminance per cell, 0..1. */
  lum: Float32Array;
  /** Adjusted colour per cell, 0..1, three values per cell. */
  rgb: Float32Array;
  /** Edge strength per cell, 0..1 (valid after computeEdges). */
  edgeMag: Float32Array;
  /** Edge orientation bucket per cell: 0 '-', 1 '\', 2 '|', 3 '/'. */
  edgeDir: Uint8Array;
  edgesReady: boolean;
  /** Person probability per cell, or null. */
  mask: Float32Array | null;
  invert: boolean;
  /** Levels actually applied (0..1 of raw luma). */
  lo: number;
  hi: number;
  /** Raw luma histogram (256 bins). */
  hist: Uint32Array;
}

export const EDGE_CHARS = ['-', '\\', '|', '/'] as const;

function allocFrame(cols: number, rows: number, prev?: FrameData | null): FrameData {
  const sw = cols * SUB_X;
  const sh = rows * SUB_Y;
  if (prev && prev.cols === cols && prev.rows === rows) {
    prev.edgesReady = false;
    prev.mask = null;
    return prev;
  }
  const n = cols * rows;
  return {
    cols,
    rows,
    sw,
    sh,
    pixels: new Uint8ClampedArray(sw * sh * 4),
    luma: new Uint8Array(sw * sh),
    sub: new Float32Array(sw * sh),
    lum: new Float32Array(n),
    rgb: new Float32Array(n * 3),
    edgeMag: new Float32Array(n),
    edgeDir: new Uint8Array(n),
    edgesReady: false,
    mask: null,
    invert: false,
    lo: 0,
    hi: 1,
    hist: new Uint32Array(256),
  };
}

export function percentile(hist: Uint32Array, total: number, q: number): number {
  const target = q * total;
  let acc = 0;
  for (let v = 0; v < 256; v++) {
    acc += hist[v];
    if (acc > target) return v;
  }
  return 255;
}

/** Tone curve as a 256-entry LUT from raw luma to adjusted luminance. */
export function buildToneLut(tone: ToneSettings, lo: number, hi: number, out = new Float32Array(256)): Float32Array {
  const span = Math.max(1e-3, hi - lo);
  const c = 1 + tone.contrast;
  const g = 1 / Math.max(0.05, tone.gamma);
  for (let v = 0; v < 256; v++) {
    let l = tone.autoLevels ? (v / 255 - lo) / span : v / 255;
    l = (l - 0.5) * c + 0.5 + tone.brightness;
    l = clamp01(l);
    l = Math.pow(l, g);
    out[v] = tone.invert ? 1 - l : l;
  }
  return out;
}

/** Recolour a raw colour (0..1) so that its luminance matches the adjusted luminance L. */
export function adjustColor(r: number, g: number, b: number, L: number, invert: boolean, out: Float32Array, o: number): void {
  if (invert) {
    r = 1 - r;
    g = 1 - g;
    b = 1 - b;
  }
  const y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  if (y < 0.004) {
    out[o] = L;
    out[o + 1] = L;
    out[o + 2] = L;
    return;
  }
  const k = L / y;
  out[o] = clamp01(r * k);
  out[o + 1] = clamp01(g * k);
  out[o + 2] = clamp01(b * k);
}

const lutScratch = new Float32Array(256);

/**
 * Turn a raw RGBA sample (cols*SUB_X × rows*SUB_Y) into per-cell data.
 * `temporal` smooths the auto-levels over time for video and webcam.
 */
export function buildFrame(
  pixels: Uint8ClampedArray,
  cols: number,
  rows: number,
  tone: ToneSettings,
  levels: LevelsState,
  temporal: boolean,
  prev?: FrameData | null,
): FrameData {
  const f = allocFrame(cols, rows, prev);
  const { sw, sh, luma, hist } = f;
  const n = sw * sh;
  if (f.pixels !== pixels) f.pixels.set(pixels.subarray(0, n * 4));
  const px = f.pixels;
  hist.fill(0);
  for (let i = 0, p = 0; i < n; i++, p += 4) {
    const y = (54 * px[p] + 183 * px[p + 1] + 19 * px[p + 2]) >> 8;
    luma[i] = y;
    hist[y]++;
  }

  let lo = 0;
  let hi = 1;
  if (tone.autoLevels) {
    lo = percentile(hist, n, 0.01) / 255;
    hi = percentile(hist, n, 0.99) / 255;
    const minSpan = 0.12;
    if (hi - lo < minSpan) {
      const mid = (hi + lo) / 2;
      lo = Math.max(0, mid - minSpan / 2);
      hi = Math.min(1, lo + minSpan);
    }
    if (temporal && levels.ready) {
      levels.lo += (lo - levels.lo) * 0.12;
      levels.hi += (hi - levels.hi) * 0.12;
    } else {
      levels.lo = lo;
      levels.hi = hi;
    }
    levels.ready = true;
    lo = levels.lo;
    hi = levels.hi;
  }
  f.lo = lo;
  f.hi = hi;
  f.invert = tone.invert;
  const lut = buildToneLut(tone, lo, hi, lutScratch);

  const { sub, lum, rgb } = f;
  for (let i = 0; i < n; i++) sub[i] = lut[luma[i]];

  const inv = 1 / (SUB_X * SUB_Y);
  for (let cy = 0; cy < rows; cy++) {
    for (let cx = 0; cx < cols; cx++) {
      let sl = 0;
      let sr = 0;
      let sg = 0;
      let sb = 0;
      const x0 = cx * SUB_X;
      const y0 = cy * SUB_Y;
      for (let dy = 0; dy < SUB_Y; dy++) {
        const row = (y0 + dy) * sw + x0;
        for (let dx = 0; dx < SUB_X; dx++) {
          const j = row + dx;
          sl += sub[j];
          const p = j * 4;
          sr += px[p];
          sg += px[p + 1];
          sb += px[p + 2];
        }
      }
      const c = cy * cols + cx;
      const L = sl * inv;
      lum[c] = L;
      adjustColor((sr * inv) / 255, (sg * inv) / 255, (sb * inv) / 255, L, tone.invert, rgb, c * 3);
    }
  }
  return f;
}

/** Average adjusted colour of a sub-pixel rectangle (used by the block styles). */
export function regionColor(f: FrameData, x0: number, y0: number, w: number, h: number, out: Float32Array, o: number): number {
  let sl = 0;
  let sr = 0;
  let sg = 0;
  let sb = 0;
  const { sw, sub, pixels } = f;
  for (let y = y0; y < y0 + h; y++) {
    for (let x = x0; x < x0 + w; x++) {
      const j = y * sw + x;
      sl += sub[j];
      const p = j * 4;
      sr += pixels[p];
      sg += pixels[p + 1];
      sb += pixels[p + 2];
    }
  }
  const inv = 1 / (w * h);
  const L = sl * inv;
  adjustColor((sr * inv) / 255, (sg * inv) / 255, (sb * inv) / 255, L, f.invert, out, o);
  return L;
}

let tensorScratch = new Float32Array(0);

/** Sobel gradients on the square sub-pixel grid, aggregated per cell with a structure tensor. */
export function computeEdges(f: FrameData): void {
  if (f.edgesReady) return;
  const { sw, sh, sub, cols, rows, edgeMag, edgeDir } = f;
  const n = cols * rows;
  if (tensorScratch.length < n * 3) tensorScratch = new Float32Array(n * 3);
  const t = tensorScratch;
  t.fill(0, 0, n * 3);
  for (let y = 0; y < sh; y++) {
    const ym = (y > 0 ? y - 1 : 0) * sw;
    const y0 = y * sw;
    const yp = (y < sh - 1 ? y + 1 : y) * sw;
    const cellRow = (y >> 2) * cols;
    for (let x = 0; x < sw; x++) {
      const xm = x > 0 ? x - 1 : 0;
      const xp = x < sw - 1 ? x + 1 : x;
      const a = sub[ym + xm];
      const b = sub[ym + x];
      const c = sub[ym + xp];
      const d = sub[y0 + xm];
      const e = sub[y0 + xp];
      const g = sub[yp + xm];
      const h = sub[yp + x];
      const i = sub[yp + xp];
      const gx = c + 2 * e + i - (a + 2 * d + g);
      const gy = g + 2 * h + i - (a + 2 * b + c);
      const k = (cellRow + (x >> 1)) * 3;
      t[k] += gx * gx;
      t[k + 1] += gy * gy;
      t[k + 2] += gx * gy;
    }
  }
  const norm = 1 / (SUB_X * SUB_Y);
  for (let c = 0; c < n; c++) {
    const jxx = t[c * 3];
    const jyy = t[c * 3 + 1];
    const jxy = t[c * 3 + 2];
    edgeMag[c] = clamp01(Math.sqrt((jxx + jyy) * norm) / 4);
    const theta = 0.5 * Math.atan2(2 * jxy, jxx - jyy);
    let phi = theta + Math.PI / 2;
    phi = ((phi % Math.PI) + Math.PI) % Math.PI;
    edgeDir[c] = Math.floor(((phi + Math.PI / 8) % Math.PI) / (Math.PI / 4)) & 3;
  }
  f.edgesReady = true;
}

/** Local contrast stretch inside boxes (cells), e.g. detected faces, so features stay readable. */
export function boostRegions(f: FrameData, boxes: Box[], amount = 0.65): void {
  const { cols, rows, sw, sub, lum, rgb } = f;
  for (const b of boxes) {
    const x0 = Math.max(0, Math.floor(b.x0));
    const y0 = Math.max(0, Math.floor(b.y0));
    const x1 = Math.min(cols, Math.ceil(b.x1));
    const y1 = Math.min(rows, Math.ceil(b.y1));
    if (x1 - x0 < 2 || y1 - y0 < 2) continue;
    let mn = 1;
    let mx = 0;
    for (let cy = y0; cy < y1; cy++) {
      for (let cx = x0; cx < x1; cx++) {
        const l = lum[cy * cols + cx];
        if (l < mn) mn = l;
        if (l > mx) mx = l;
      }
    }
    const span = mx - mn;
    if (span < 0.05) continue;
    const remap = (l: number) => l + ((l - mn) / span - l) * amount;
    for (let y = y0 * SUB_Y; y < y1 * SUB_Y; y++) {
      for (let x = x0 * SUB_X; x < x1 * SUB_X; x++) {
        const j = y * sw + x;
        sub[j] = clamp01(remap(sub[j]));
      }
    }
    for (let cy = y0; cy < y1; cy++) {
      for (let cx = x0; cx < x1; cx++) {
        const c = cy * cols + cx;
        const old = lum[c];
        const nl = clamp01(remap(old));
        lum[c] = nl;
        if (old > 0.004) {
          const k = nl / old;
          rgb[c * 3] = clamp01(rgb[c * 3] * k);
          rgb[c * 3 + 1] = clamp01(rgb[c * 3 + 1] * k);
          rgb[c * 3 + 2] = clamp01(rgb[c * 3 + 2] * k);
        }
      }
    }
  }
  f.edgesReady = false;
}

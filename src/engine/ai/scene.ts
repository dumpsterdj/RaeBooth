import type { FrameData } from '../frame';
import type { RGB, StyleId, VisionFrame } from '../types';
import { coverage } from './mapping';

export interface SceneStats {
  /** Mean raw luminance 0..1. */
  brightness: number;
  /** Luminance standard deviation 0..~0.5. */
  contrast: number;
  /** Hasler–Süsstrunk colourfulness scaled to roughly 0..1. */
  colorfulness: number;
  /** Mean chroma 0..1. */
  saturation: number;
  /** Mean local gradient 0..1. */
  detail: number;
  /** Mean absolute luminance change since the previous analysed frame 0..1 (video only). */
  motion: number;
  /** Mostly pure black/white pixels with little colour (drawings, text, logos). */
  lineArt: boolean;
  palette: RGB[];
  /** Fraction of the frame covered by people (0 when segmentation did not run). */
  person: number;
  faces: number;
  objects: { label: string; score: number }[];
}

export interface Recommendation {
  style: StyleId;
  reason: string;
}

/** Statistics on the raw (unadjusted) sample so tone settings do not change the analysis. */
export function analyzeScene(frame: FrameData, vision: VisionFrame | null, prevLuma: Uint8Array | null = null): SceneStats {
  const { hist, luma, pixels, sw, sh } = frame;
  let total = 0;
  let sum = 0;
  let sum2 = 0;
  let extremes = 0;
  for (let v = 0; v < 256; v++) {
    const n = hist[v];
    total += n;
    sum += n * v;
    sum2 += n * v * v;
    if (v < 48 || v > 207) extremes += n;
  }
  const mean = total ? sum / total : 0;
  const variance = total ? Math.max(0, sum2 / total - mean * mean) : 0;

  let n = 0;
  let mrg = 0;
  let myb = 0;
  let srg = 0;
  let syb = 0;
  let chroma = 0;
  const step = Math.max(1, Math.floor((sw * sh) / 20000));
  for (let i = 0; i < sw * sh; i += step) {
    const o = i * 4;
    const r = pixels[o];
    const g = pixels[o + 1];
    const b = pixels[o + 2];
    const rg = r - g;
    const yb = 0.5 * (r + g) - b;
    mrg += rg;
    myb += yb;
    srg += rg * rg;
    syb += yb * yb;
    chroma += (Math.max(r, g, b) - Math.min(r, g, b)) / 255;
    n++;
  }
  mrg /= n;
  myb /= n;
  const stdRg = Math.sqrt(Math.max(0, srg / n - mrg * mrg));
  const stdYb = Math.sqrt(Math.max(0, syb / n - myb * myb));
  const colorfulness = Math.min(1, (Math.hypot(stdRg, stdYb) + 0.3 * Math.hypot(mrg, myb)) / 110);
  const saturation = chroma / n;

  let grad = 0;
  let gn = 0;
  for (let y = 1; y < sh; y += 2) {
    for (let x = 1; x < sw; x += 2) {
      const i = y * sw + x;
      grad += Math.abs(luma[i] - luma[i - 1]) + Math.abs(luma[i] - luma[i - sw]);
      gn++;
    }
  }
  const detail = gn ? Math.min(1, grad / gn / 2 / 64) : 0;

  let motion = 0;
  if (prevLuma && prevLuma.length === luma.length) {
    let d = 0;
    for (let i = 0; i < luma.length; i += 3) d += Math.abs(luma[i] - prevLuma[i]);
    motion = d / Math.ceil(luma.length / 3) / 255;
  }

  return {
    brightness: mean / 255,
    contrast: Math.sqrt(variance) / 255,
    colorfulness,
    saturation,
    detail,
    motion,
    lineArt: total > 0 && extremes / total > 0.85 && saturation < 0.12,
    palette: dominantColors(pixels, sw * sh, 5),
    person: coverage(vision?.mask ?? null),
    faces: vision?.faces.length ?? 0,
    objects: (vision?.objects ?? []).map((o) => ({ label: o.label, score: o.score })),
  };
}

/** Dominant colours via a 4-bit-per-channel histogram, skipping near-duplicates. */
export function dominantColors(pixels: Uint8ClampedArray, count: number, k: number): RGB[] {
  const bins = new Map<number, { n: number; r: number; g: number; b: number }>();
  const step = Math.max(1, Math.floor(count / 30000));
  for (let i = 0; i < count; i += step) {
    const o = i * 4;
    const r = pixels[o];
    const g = pixels[o + 1];
    const b = pixels[o + 2];
    const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
    const e = bins.get(key);
    if (e) {
      e.n++;
      e.r += r;
      e.g += g;
      e.b += b;
    } else bins.set(key, { n: 1, r, g, b });
  }
  const sorted = [...bins.values()].sort((a, b) => b.n - a.n);
  const out: RGB[] = [];
  for (const e of sorted) {
    const c: RGB = [Math.round(e.r / e.n), Math.round(e.g / e.n), Math.round(e.b / e.n)];
    if (out.every((p) => Math.hypot(p[0] - c[0], p[1] - c[1], p[2] - c[2]) > 48)) out.push(c);
    if (out.length >= k) break;
  }
  return out;
}

/**
 * Whether a person is really in frame. The selfie segmenter reports small blobs on scenes without
 * anyone in them, so a small mask only counts when a face or a confident person detection backs it up.
 */
export function hasPerson(s: SceneStats): boolean {
  return s.faces > 0 || s.person >= 0.15 || s.objects.some((o) => o.label === 'person' && o.score >= 0.5);
}

/** Rule-based style choice, mirroring what looks best for each kind of content. */
export function recommendStyle(s: SceneStats): Recommendation {
  if (hasPerson(s)) {
    if (s.brightness < 0.28) return { style: 'matrix', reason: 'person in a dark scene, so the matrix rain will read best' };
    return { style: 'code', reason: 'person in frame, so the subject is drawn in flowing code like the reel' };
  }
  if (s.lineArt) return { style: 'edges', reason: 'line art or text detected, so edge tracing keeps the strokes crisp' };
  if (s.colorfulness > 0.42) {
    return s.detail > 0.22
      ? { style: 'color', reason: 'colourful and detailed, so coloured ASCII keeps both' }
      : { style: 'blocks', reason: 'large colourful areas, so coloured blocks fit' };
  }
  if (s.detail > 0.3 && s.saturation < 0.18) return { style: 'braille', reason: 'fine monochrome detail, so braille dots give the most resolution' };
  return { style: 'classic', reason: 'balanced scene, so the classic ASCII ramp suits it' };
}

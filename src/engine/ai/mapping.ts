import type { Box, Detection } from '../types';

/** Average a w×h float mask into cols×rows cells. */
export function maskToCells(mask: Float32Array, w: number, h: number, cols: number, rows: number, out?: Float32Array): Float32Array {
  const res = out && out.length === cols * rows ? out : new Float32Array(cols * rows);
  for (let r = 0; r < rows; r++) {
    const y0 = Math.min(h - 1, Math.floor((r * h) / rows));
    const y1 = Math.min(h, Math.max(y0 + 1, Math.floor(((r + 1) * h) / rows)));
    for (let c = 0; c < cols; c++) {
      const x0 = Math.min(w - 1, Math.floor((c * w) / cols));
      const x1 = Math.min(w, Math.max(x0 + 1, Math.floor(((c + 1) * w) / cols)));
      let s = 0;
      for (let y = y0; y < y1; y++) {
        const row = y * w;
        for (let x = x0; x < x1; x++) s += mask[row + x];
      }
      res[r * cols + c] = s / ((y1 - y0) * (x1 - x0));
    }
  }
  return res;
}

/** Which confidence mask holds the person and whether it must be inverted (background masks). */
export function personChannel(labels: string[], maskCount: number): { index: number; invert: boolean } {
  const bg = labels.findIndex((l) => /background/i.test(l));
  if (maskCount > 1) return { index: bg >= 0 ? bg : 0, invert: true };
  return { index: 0, invert: bg === 0 };
}

export interface PixelBox {
  originX: number;
  originY: number;
  width: number;
  height: number;
}

/** Convert a pixel box in a w×h inference image to grid cells (clamped, at least one cell). */
export function boxToCells(b: PixelBox, w: number, h: number, cols: number, rows: number): Box {
  const x0 = Math.max(0, Math.min(cols - 1, Math.floor((b.originX / w) * cols)));
  const y0 = Math.max(0, Math.min(rows - 1, Math.floor((b.originY / h) * rows)));
  const x1 = Math.max(x0 + 1, Math.min(cols, Math.ceil(((b.originX + b.width) / w) * cols)));
  const y1 = Math.max(y0 + 1, Math.min(rows, Math.ceil(((b.originY + b.height) / h) * rows)));
  return { x0, y0, x1, y1 };
}

/** Exponential smoothing of a mask in place; returns the smoothed buffer. */
export function smoothMask(prev: Float32Array | null, next: Float32Array, keep: number): Float32Array {
  if (!prev || prev.length !== next.length) return next.slice();
  for (let i = 0; i < next.length; i++) prev[i] = prev[i] * keep + next[i] * (1 - keep);
  return prev;
}

export function coverage(mask: Float32Array | null): number {
  if (!mask || mask.length === 0) return 0;
  let n = 0;
  for (let i = 0; i < mask.length; i++) if (mask[i] >= 0.5) n++;
  return n / mask.length;
}

/** Keep the best detection per overlapping region (simple IoU-based suppression). */
export function suppress(dets: Detection[], iou = 0.6): Detection[] {
  const sorted = [...dets].sort((a, b) => b.score - a.score);
  const out: Detection[] = [];
  for (const d of sorted) {
    if (out.every((o) => overlap(o, d) < iou)) out.push(d);
  }
  return out;
}

function overlap(a: Box, b: Box): number {
  const w = Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0));
  const h = Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0));
  const inter = w * h;
  const union = (a.x1 - a.x0) * (a.y1 - a.y0) + (b.x1 - b.x0) * (b.y1 - b.y0) - inter;
  return union > 0 ? inter / union : 0;
}

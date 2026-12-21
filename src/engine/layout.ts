import type { Aspect, Fit } from './types';

/** Width / height of one character cell. Sub-samples (2×4 per cell) are therefore square. */
export const CELL_ASPECT = 0.5;
export const SUB_X = 2;
export const SUB_Y = 4;

export function aspectRatio(aspect: Aspect, srcW: number, srcH: number): number {
  switch (aspect) {
    case '9:16':
      return 9 / 16;
    case '4:5':
      return 4 / 5;
    case '1:1':
      return 1;
    case '16:9':
      return 16 / 9;
    default:
      return srcW > 0 && srcH > 0 ? srcW / srcH : 16 / 9;
  }
}

export interface GridDims {
  cols: number;
  rows: number;
}

/** Rows follow from the frame aspect so that cells keep the CELL_ASPECT shape. */
export function gridDims(cols: number, frameAspect: number): GridDims {
  const c = Math.max(1, Math.round(cols));
  const rows = Math.max(1, Math.round((c / frameAspect) * CELL_ASPECT));
  return { cols: c, rows };
}

export interface Size {
  width: number;
  height: number;
}

/** Output frame size for exports: presets use fixed sizes, original keeps the source capped at `maxLong`. */
export function outputSize(aspect: Aspect, srcW: number, srcH: number, maxLong = 1920): Size {
  switch (aspect) {
    case '9:16':
      return { width: 1080, height: 1920 };
    case '4:5':
      return { width: 1080, height: 1350 };
    case '1:1':
      return { width: 1080, height: 1080 };
    case '16:9':
      return { width: 1920, height: 1080 };
    default: {
      const w = srcW > 0 ? srcW : 1920;
      const h = srcH > 0 ? srcH : 1080;
      const scale = Math.min(1, maxLong / Math.max(w, h));
      return { width: even(w * scale), height: even(h * scale) };
    }
  }
}

/** Video encoders want even dimensions. */
export function even(v: number): number {
  return Math.max(2, Math.round(v / 2) * 2);
}

/** Scale a size so its long side equals `longSide`, keeping even dimensions. */
export function scaleToLong(size: Size, longSide: number): Size {
  const s = longSide / Math.max(size.width, size.height);
  return { width: even(size.width * s), height: even(size.height * s) };
}

export interface FitRect {
  sx: number;
  sy: number;
  sw: number;
  sh: number;
  dx: number;
  dy: number;
  dw: number;
  dh: number;
}

/** Source crop and destination rectangle for drawing a source into a destination box. */
export function fitRect(srcW: number, srcH: number, dstW: number, dstH: number, fit: Fit): FitRect {
  if (srcW <= 0 || srcH <= 0) return { sx: 0, sy: 0, sw: 1, sh: 1, dx: 0, dy: 0, dw: dstW, dh: dstH };
  if (fit === 'cover') {
    const scale = Math.max(dstW / srcW, dstH / srcH);
    const sw = dstW / scale;
    const sh = dstH / scale;
    return { sx: (srcW - sw) / 2, sy: (srcH - sh) / 2, sw, sh, dx: 0, dy: 0, dw: dstW, dh: dstH };
  }
  const scale = Math.min(dstW / srcW, dstH / srcH);
  const dw = srcW * scale;
  const dh = srcH * scale;
  return { sx: 0, sy: 0, sw: srcW, sh: srcH, dx: (dstW - dw) / 2, dy: (dstH - dh) / 2, dw, dh };
}

/**
 * Affine map from output UV (0..1, top-left origin) to source UV, as [scaleX, scaleY, offsetX, offsetY].
 * Used by the renderer to show original pixels (reveal, compare).
 */
export function sourceTransform(
  srcW: number,
  srcH: number,
  outW: number,
  outH: number,
  fit: Fit,
  mirror: boolean,
): [number, number, number, number] {
  const r = fitRect(srcW, srcH, outW, outH, fit);
  // u_src = (sx + ((u*outW - dx) / dw) * sw) / srcW
  let ax = (outW / r.dw) * (r.sw / srcW);
  let bx = (r.sx - (r.dx / r.dw) * r.sw) / srcW;
  const ay = (outH / r.dh) * (r.sh / srcH);
  const by = (r.sy - (r.dy / r.dh) * r.sh) / srcH;
  if (mirror) {
    // The whole output is flipped horizontally: u -> 1 - u.
    bx = ax + bx;
    ax = -ax;
  }
  return [ax, ay, bx, by];
}

/** Fit a box of the given aspect inside a container (CSS pixels). */
export function containSize(aspect: number, maxW: number, maxH: number): Size {
  if (maxW <= 0 || maxH <= 0) return { width: 0, height: 0 };
  if (maxW / maxH > aspect) return { width: maxH * aspect, height: maxH };
  return { width: maxW, height: maxW / aspect };
}

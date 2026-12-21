import { computeEdges, EDGE_CHARS, regionColor } from '../frame';
import { SPACE } from '../grid';
import { SUB_X, SUB_Y } from '../layout';
import { clamp01 } from '../prng';
import { saturate, shade, type StyleDef } from './common';

const BAYER4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

/** Braille dot bit for sub-pixel (x 0..1, y 0..3) inside a cell. */
export const BRAILLE_BITS = [
  [0x01, 0x08],
  [0x02, 0x10],
  [0x04, 0x20],
  [0x40, 0x80],
];

let ditherScratch = new Float32Array(0);

/** Per sub-pixel on/off decisions written into a reusable buffer (1 = dot). */
export function ditherBits(sub: Float32Array, sw: number, sh: number, mode: 'none' | 'bayer' | 'floyd'): Float32Array {
  const n = sw * sh;
  if (ditherScratch.length < n) ditherScratch = new Float32Array(n);
  const out = ditherScratch;
  if (mode === 'floyd') {
    out.set(sub.subarray(0, n));
    for (let y = 0; y < sh; y++) {
      for (let x = 0; x < sw; x++) {
        const j = y * sw + x;
        const old = out[j];
        const v = old >= 0.5 ? 1 : 0;
        const err = old - v;
        out[j] = v;
        if (x + 1 < sw) out[j + 1] += (err * 7) / 16;
        if (y + 1 < sh) {
          if (x > 0) out[j + sw - 1] += (err * 3) / 16;
          out[j + sw] += (err * 5) / 16;
          if (x + 1 < sw) out[j + sw + 1] += err / 16;
        }
      }
    }
    return out;
  }
  for (let y = 0; y < sh; y++) {
    for (let x = 0; x < sw; x++) {
      const j = y * sw + x;
      const th = mode === 'bayer' ? (BAYER4[(y & 3) * 4 + (x & 3)] + 0.5) / 16 : 0.5;
      out[j] = sub[j] > th ? 1 : 0;
    }
  }
  return out;
}

export const braille: StyleDef = {
  id: 'braille',
  label: 'Braille HD',
  description: '2×4 dots per cell for the highest detail',
  render(ctx, grid) {
    const { cols, rows, sw, sh, sub, lum } = ctx.frame;
    const bits = ditherBits(sub, sw, sh, ctx.settings.dither);
    for (let cy = 0; cy < rows; cy++) {
      for (let cx = 0; cx < cols; cx++) {
        let b = 0;
        for (let dy = 0; dy < SUB_Y; dy++) {
          const row = (cy * SUB_Y + dy) * sw + cx * SUB_X;
          if (bits[row] > 0.5) b |= BRAILLE_BITS[dy][0];
          if (bits[row + 1] > 0.5) b |= BRAILLE_BITS[dy][1];
        }
        const i = cy * cols + cx;
        if (b === 0) {
          grid.glyphs[i] = SPACE;
          continue;
        }
        shade(ctx, grid, i, 0x2800 + b, 0.55 + 0.45 * lum[i], ctx.settings.tint);
      }
    }
  },
};

/** Quadrant glyphs indexed by bits TL=1, TR=2, BL=4, BR=8. */
export const QUADRANTS = [
  0x20, 0x2598, 0x259d, 0x2580, 0x2596, 0x258c, 0x259e, 0x259b, 0x2597, 0x259a, 0x2590, 0x259c, 0x2584, 0x2599,
  0x259f, 0x2588,
];

const quad = new Float32Array(12);
const bestPair = new Float32Array(6);

/** Best two-colour split of four quadrant colours: returns the glyph pattern (1..7 or 15); out = [fg rgb, bg rgb]. */
export function bestQuadrant(q: Float32Array, out: Float32Array): number {
  let best = 15;
  let mr = 0;
  let mg = 0;
  let mb = 0;
  for (let k = 0; k < 4; k++) {
    mr += q[k * 3];
    mg += q[k * 3 + 1];
    mb += q[k * 3 + 2];
  }
  mr /= 4;
  mg /= 4;
  mb /= 4;
  let uniformErr = 0;
  for (let k = 0; k < 4; k++) {
    uniformErr += (q[k * 3] - mr) ** 2 + (q[k * 3 + 1] - mg) ** 2 + (q[k * 3 + 2] - mb) ** 2;
  }
  out[0] = mr;
  out[1] = mg;
  out[2] = mb;
  out[3] = mr;
  out[4] = mg;
  out[5] = mb;
  if (uniformErr < 0.004) return 15;
  let bestErr = Infinity;
  for (let p = 1; p < 8; p++) {
    let ar = 0;
    let ag = 0;
    let ab = 0;
    let an = 0;
    let br = 0;
    let bg = 0;
    let bb = 0;
    let bn = 0;
    for (let k = 0; k < 4; k++) {
      if (p & (1 << k)) {
        ar += q[k * 3];
        ag += q[k * 3 + 1];
        ab += q[k * 3 + 2];
        an++;
      } else {
        br += q[k * 3];
        bg += q[k * 3 + 1];
        bb += q[k * 3 + 2];
        bn++;
      }
    }
    ar /= an;
    ag /= an;
    ab /= an;
    br /= bn;
    bg /= bn;
    bb /= bn;
    let err = 0;
    for (let k = 0; k < 4; k++) {
      const inA = (p & (1 << k)) !== 0;
      err +=
        (q[k * 3] - (inA ? ar : br)) ** 2 + (q[k * 3 + 1] - (inA ? ag : bg)) ** 2 + (q[k * 3 + 2] - (inA ? ab : bb)) ** 2;
    }
    if (err < bestErr) {
      bestErr = err;
      best = p;
      bestPair[0] = ar;
      bestPair[1] = ag;
      bestPair[2] = ab;
      bestPair[3] = br;
      bestPair[4] = bg;
      bestPair[5] = bb;
    }
  }
  out.set(bestPair);
  return best;
}

const pair = new Float32Array(6);

export const blocks: StyleDef = {
  id: 'blocks',
  label: 'Blocks',
  description: 'Half and quadrant blocks in full colour (pixel art)',
  render(ctx, grid) {
    const f = ctx.frame;
    const { cols, rows } = f;
    const s = ctx.settings.saturation;
    const half = ctx.settings.blockMode === 'half';
    for (let cy = 0; cy < rows; cy++) {
      for (let cx = 0; cx < cols; cx++) {
        const i = cy * cols + cx;
        const x0 = cx * SUB_X;
        const y0 = cy * SUB_Y;
        if (half) {
          regionColor(f, x0, y0, 2, 2, quad, 0);
          regionColor(f, x0, y0 + 2, 2, 2, quad, 3);
          grid.glyphs[i] = 0x2580;
          saturate(quad, 0, s, grid.fg, i * 4);
          saturate(quad, 3, s, grid.bg, i * 4);
          continue;
        }
        regionColor(f, x0, y0, 1, 2, quad, 0);
        regionColor(f, x0 + 1, y0, 1, 2, quad, 3);
        regionColor(f, x0, y0 + 2, 1, 2, quad, 6);
        regionColor(f, x0 + 1, y0 + 2, 1, 2, quad, 9);
        const p = bestQuadrant(quad, pair);
        grid.glyphs[i] = QUADRANTS[p];
        saturate(pair, 0, s, grid.fg, i * 4);
        saturate(pair, 3, s, grid.bg, i * 4);
      }
    }
  },
};

const FILL = Uint16Array.from(' .,:;'.split('').map((c) => c.charCodeAt(0)));
const EDGE_CP = EDGE_CHARS.map((c) => c.charCodeAt(0));

export const edges: StyleDef = {
  id: 'edges',
  label: 'Edges',
  description: 'Line art: / \\ | - along outlines',
  needsEdges: true,
  render(ctx, grid) {
    const f = ctx.frame;
    computeEdges(f);
    const { edgeMag, edgeDir, lum } = f;
    const th = ctx.settings.edgeThreshold;
    const fill = ctx.settings.edgeFill;
    const tint = ctx.settings.tint;
    for (let i = 0; i < lum.length; i++) {
      const m = edgeMag[i];
      if (m > th) {
        shade(ctx, grid, i, EDGE_CP[edgeDir[i]], 0.55 + 0.45 * clamp01(m * 2), tint);
      } else if (fill) {
        const l = lum[i];
        const cp = FILL[Math.min(FILL.length - 1, Math.floor(l * FILL.length))];
        if (cp === SPACE) grid.glyphs[i] = SPACE;
        else shade(ctx, grid, i, cp, 0.25 + 0.4 * l, tint);
      } else {
        grid.glyphs[i] = SPACE;
      }
    }
  },
};

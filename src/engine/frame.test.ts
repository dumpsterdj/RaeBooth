import { describe, expect, it } from 'vitest';
import { buildFrame, computeEdges, createLevelsState, EDGE_CHARS, percentile } from './frame';
import { makeFrame, makePixels, NEUTRAL_TONE } from './testUtils';

describe('frame analysis', () => {
  it('averages sub-pixels per cell', () => {
    const f = makeFrame(4, 2, (u) => (u < 0.5 ? [0, 0, 0] : [255, 255, 255]));
    expect(Array.from(f.lum)).toEqual([0, 0, 1, 1, 0, 0, 1, 1]);
    expect(f.rgb[3 * 3]).toBeCloseTo(1);
  });

  it('auto-levels stretch a low-contrast image to the full range', () => {
    const px = makePixels(8, 8, (x) => (x < 4 ? [100, 100, 100] : [140, 140, 140]));
    const f = buildFrame(px, 4, 2, { ...NEUTRAL_TONE, autoLevels: true }, createLevelsState(), false);
    expect(f.lum[0]).toBeLessThan(0.05);
    expect(f.lum[3]).toBeGreaterThan(0.95);
  });

  it('auto-levels smooth over time for video', () => {
    const levels = createLevelsState();
    const dark = makePixels(8, 8, (x) => (x < 4 ? [0, 0, 0] : [100, 100, 100]));
    const bright = makePixels(8, 8, (x) => (x < 4 ? [0, 0, 0] : [250, 250, 250]));
    buildFrame(dark, 4, 2, { ...NEUTRAL_TONE, autoLevels: true }, levels, true);
    const hiBefore = levels.hi;
    buildFrame(bright, 4, 2, { ...NEUTRAL_TONE, autoLevels: true }, levels, true);
    expect(levels.hi).toBeGreaterThan(hiBefore);
    expect(levels.hi).toBeLessThan(250 / 255);
  });

  it('inverts luminance and colours', () => {
    const f = makeFrame(2, 1, () => [255, 0, 0], { ...NEUTRAL_TONE, invert: true });
    expect(f.lum[0]).toBeCloseTo(1 - 54 / 255, 1);
    expect(f.rgb[0]).toBeLessThan(f.rgb[1]);
  });

  it('computes percentiles from the histogram', () => {
    const h = new Uint32Array(256);
    h[10] = 50;
    h[200] = 50;
    expect(percentile(h, 100, 0.01)).toBe(10);
    expect(percentile(h, 100, 0.99)).toBe(200);
  });

  const dirChar = (fn: (u: number, v: number) => boolean) => {
    const f = makeFrame(16, 8, (u, v) => (fn(u, v) ? [255, 255, 255] : [0, 0, 0]));
    computeEdges(f);
    let best = 0;
    for (let i = 1; i < f.edgeMag.length; i++) if (f.edgeMag[i] > f.edgeMag[best]) best = i;
    return { ch: EDGE_CHARS[f.edgeDir[best]], mag: f.edgeMag[best] };
  };

  it('buckets edge orientation into - \\ | /', () => {
    expect(dirChar((u) => u > 0.5).ch).toBe('|');
    expect(dirChar((_u, v) => v > 0.5).ch).toBe('-');
    // Visual "/" runs from bottom-left to top-right; sub-pixels are square so the diagonal is 45°.
    // 16 cols × 8 rows → 32 × 32 sub-pixels.
    expect(dirChar((u, v) => u + v > 1).ch).toBe('/');
    expect(dirChar((u, v) => u > v).ch).toBe('\\');
    expect(dirChar((u) => u > 0.5).mag).toBeGreaterThan(0.6);
  });
});

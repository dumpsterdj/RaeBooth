import { describe, expect, it } from 'vitest';
import { aspectRatio, fitRect, gridDims, outputSize, sourceTransform } from './layout';

describe('layout', () => {
  it('derives rows from the frame aspect with 1:2 cells', () => {
    expect(gridDims(160, 16 / 9)).toEqual({ cols: 160, rows: 45 });
    expect(gridDims(100, 9 / 16)).toEqual({ cols: 100, rows: 89 });
    expect(gridDims(0.2, 1).rows).toBeGreaterThanOrEqual(1);
  });

  it('uses preset or source aspect', () => {
    expect(aspectRatio('9:16', 1920, 1080)).toBeCloseTo(0.5625);
    expect(aspectRatio('original', 1000, 500)).toBe(2);
  });

  it('caps original output size and keeps it even', () => {
    expect(outputSize('original', 3840, 2160)).toEqual({ width: 1920, height: 1080 });
    const s = outputSize('original', 1001, 777);
    expect(s.width % 2).toBe(0);
    expect(s.height % 2).toBe(0);
  });

  it('crops for cover and letterboxes for contain', () => {
    const cover = fitRect(200, 100, 100, 100, 'cover');
    expect(cover).toMatchObject({ sx: 50, sy: 0, sw: 100, sh: 100, dw: 100, dh: 100 });
    const contain = fitRect(200, 100, 100, 100, 'contain');
    expect(contain).toMatchObject({ sx: 0, sw: 200, dx: 0, dy: 25, dw: 100, dh: 50 });
  });

  it('maps output uv to source uv, including mirroring', () => {
    const [ax, ay, bx, by] = sourceTransform(200, 100, 100, 100, 'cover', false);
    // Left edge of the output shows source x = 50 (u = 0.25), right edge x = 150 (u = 0.75).
    expect(bx).toBeCloseTo(0.25);
    expect(ax + bx).toBeCloseTo(0.75);
    expect(ay).toBeCloseTo(1);
    expect(by).toBeCloseTo(0);
    const m = sourceTransform(200, 100, 100, 100, 'cover', true);
    expect(m[2]).toBeCloseTo(0.75);
    expect(m[0] + m[2]).toBeCloseTo(0.25);
    const c = sourceTransform(200, 100, 100, 100, 'contain', false);
    // Output v = 0.25 is the top of the letterboxed image.
    expect(0.25 * c[1] + c[3]).toBeCloseTo(0);
    expect(0.75 * c[1] + c[3]).toBeCloseTo(1);
  });
});

import { describe, expect, it } from 'vitest';
import { makeFrame } from '../testUtils';
import type { Detection } from '../types';
import { boxToCells, coverage, maskToCells, personChannel, smoothMask, suppress } from './mapping';
import { analyzeScene, dominantColors, recommendStyle, type SceneStats } from './scene';

const det = (x0: number, y0: number, x1: number, y1: number, score: number, label = 'person'): Detection => ({ x0, y0, x1, y1, score, label });

function stats(patch: Partial<SceneStats> = {}): SceneStats {
  return {
    brightness: 0.5,
    contrast: 0.2,
    colorfulness: 0.1,
    saturation: 0.1,
    detail: 0.1,
    motion: 0,
    lineArt: false,
    palette: [],
    person: 0,
    faces: 0,
    objects: [],
    ...patch,
  };
}

describe('maskToCells', () => {
  it('averages each block of the mask into its cell', () => {
    // 4x2 mask: left half 1, right half 0, pooled into 2x1 cells.
    const mask = Float32Array.from([1, 1, 0, 0, 1, 1, 0, 0]);
    expect([...maskToCells(mask, 4, 2, 2, 1)]).toEqual([1, 0]);
  });

  it('handles grids larger than the mask without empty cells', () => {
    const mask = Float32Array.from([0.25, 0.75]);
    const cells = maskToCells(mask, 2, 1, 4, 2);
    expect([...cells]).toEqual([0.25, 0.25, 0.75, 0.75, 0.25, 0.25, 0.75, 0.75]);
  });

  it('reuses the output buffer when the size matches', () => {
    const out = new Float32Array(2);
    expect(maskToCells(Float32Array.from([1, 0]), 2, 1, 2, 1, out)).toBe(out);
  });
});

describe('personChannel', () => {
  it('inverts the background channel of multi-class models', () => {
    expect(personChannel(['background', 'hair', 'body-skin'], 3)).toEqual({ index: 0, invert: true });
    expect(personChannel(['person', 'background'], 2)).toEqual({ index: 1, invert: true });
  });

  it('uses a single person mask directly unless it is labelled background', () => {
    expect(personChannel([], 1)).toEqual({ index: 0, invert: false });
    expect(personChannel(['person'], 1)).toEqual({ index: 0, invert: false });
    expect(personChannel(['background'], 1)).toEqual({ index: 0, invert: true });
  });
});

describe('boxToCells', () => {
  it('maps pixel boxes to covering cells', () => {
    expect(boxToCells({ originX: 50, originY: 25, width: 100, height: 50 }, 200, 100, 20, 10)).toEqual({ x0: 5, y0: 2, x1: 15, y1: 8 });
  });

  it('clamps to the grid and keeps at least one cell', () => {
    expect(boxToCells({ originX: -40, originY: -10, width: 400, height: 300 }, 200, 100, 20, 10)).toEqual({ x0: 0, y0: 0, x1: 20, y1: 10 });
    expect(boxToCells({ originX: 199, originY: 99, width: 0, height: 0 }, 200, 100, 20, 10)).toEqual({ x0: 19, y0: 9, x1: 20, y1: 10 });
  });
});

describe('smoothMask and coverage', () => {
  it('blends towards the new mask and copies when sizes differ', () => {
    const prev = Float32Array.from([0, 1]);
    const out = smoothMask(prev, Float32Array.from([1, 1]), 0.75);
    expect(out).toBe(prev);
    expect([...out]).toEqual([0.25, 1]);
    const fresh = Float32Array.from([0.5]);
    const copied = smoothMask(prev, fresh, 0.75);
    expect(copied).not.toBe(fresh);
    expect([...copied]).toEqual([0.5]);
  });

  it('counts cells at or above one half', () => {
    expect(coverage(Float32Array.from([0.5, 0.49, 1, 0]))).toBe(0.5);
    expect(coverage(null)).toBe(0);
    expect(coverage(new Float32Array(0))).toBe(0);
  });
});

describe('suppress', () => {
  it('keeps the highest scoring box of an overlapping group', () => {
    const kept = suppress([det(0, 0, 10, 10, 0.6), det(1, 1, 11, 11, 0.9), det(20, 20, 30, 30, 0.5, 'dog')]);
    expect(kept.map((d) => d.score)).toEqual([0.9, 0.5]);
  });

  it('keeps boxes that overlap less than the threshold', () => {
    expect(suppress([det(0, 0, 10, 10, 0.9), det(5, 0, 15, 10, 0.8)])).toHaveLength(2);
  });
});

describe('recommendStyle', () => {
  it('draws people in code, or matrix rain when dark', () => {
    expect(recommendStyle(stats({ person: 0.3 })).style).toBe('code');
    expect(recommendStyle(stats({ faces: 1 })).style).toBe('code');
    expect(recommendStyle(stats({ person: 0.3, brightness: 0.1 })).style).toBe('matrix');
  });

  it('picks a style from the content when nobody is in frame', () => {
    expect(recommendStyle(stats({ lineArt: true })).style).toBe('edges');
    expect(recommendStyle(stats({ colorfulness: 0.6, detail: 0.4 })).style).toBe('color');
    expect(recommendStyle(stats({ colorfulness: 0.6, detail: 0.1 })).style).toBe('blocks');
    expect(recommendStyle(stats({ detail: 0.5, saturation: 0.05 })).style).toBe('braille');
    expect(recommendStyle(stats()).style).toBe('classic');
  });

  it('ignores a small person mask unless a detector confirms it', () => {
    expect(recommendStyle(stats({ person: 0.07 })).style).toBe('classic');
    expect(recommendStyle(stats({ person: 0.07, objects: [{ label: 'person', score: 0.3 }] })).style).toBe('classic');
    expect(recommendStyle(stats({ person: 0.07, objects: [{ label: 'person', score: 0.9 }] })).style).toBe('code');
  });
});

describe('analyzeScene', () => {
  it('detects black and white line art', () => {
    const frame = makeFrame(40, 20, (u) => (Math.floor(u * 10) % 2 ? [255, 255, 255] : [0, 0, 0]));
    const s = analyzeScene(frame, null);
    expect(s.lineArt).toBe(true);
    expect(s.saturation).toBeLessThan(0.01);
    expect(s.brightness).toBeCloseTo(0.5, 1);
    expect(recommendStyle(s).style).toBe('edges');
  });

  it('measures colour, person coverage and motion', () => {
    const frame = makeFrame(40, 20, (u, v) => (u < 0.5 ? (v < 0.5 ? [255, 0, 0] : [0, 0, 255]) : [0, 255, 0]));
    const mask = new Float32Array(40 * 20).fill(1);
    const s = analyzeScene(frame, { mask, faces: [det(0, 0, 4, 4, 0.9)], objects: [det(0, 0, 9, 9, 0.7, 'cat')] });
    expect(s.colorfulness).toBeGreaterThan(0.42);
    expect(s.saturation).toBeGreaterThan(0.9);
    expect(s.lineArt).toBe(false);
    expect(s.person).toBe(1);
    expect(s.faces).toBe(1);
    expect(s.objects).toEqual([{ label: 'cat', score: 0.7 }]);
    expect(s.motion).toBe(0);
    const darker = new Uint8Array(frame.luma.length);
    expect(analyzeScene(frame, null, darker).motion).toBeGreaterThan(0.1);
  });
});

describe('dominantColors', () => {
  it('returns the most common distinct colours first', () => {
    const px = new Uint8ClampedArray(10 * 4);
    for (let i = 0; i < 10; i++) px.set(i < 7 ? [250, 10, 10, 255] : [10, 10, 250, 255], i * 4);
    expect(dominantColors(px, 10, 5)).toEqual([
      [250, 10, 10],
      [10, 10, 250],
    ]);
  });
});

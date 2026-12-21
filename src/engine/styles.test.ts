import { describe, expect, it } from 'vitest';
import { createGrid, gridLines } from './grid';
import { SUB_X, SUB_Y } from './layout';
import { STYLES, prepareCode, toCodepoints, type StyleContext } from './styles';
import { bestQuadrant, BRAILLE_BITS, QUADRANTS } from './styles/dots';
import { rainAt } from './styles/matrix';
import { codeIndex } from './styles/text';
import { makeFrame, settings } from './testUtils';
import { themeColors } from './themes';
import type { Settings, StyleId } from './types';

function render(id: StyleId, cols: number, rows: number, fn: (u: number, v: number) => [number, number, number], patch: Partial<Settings> = {}, time = 0) {
  const frame = makeFrame(cols, rows, fn);
  const s = settings({ style: id, ...patch });
  const ctx: StyleContext = {
    frame,
    settings: s,
    theme: themeColors(s),
    time,
    ramp: toCodepoints(s.ramp),
    code: prepareCode('const x = 1;'),
  };
  const grid = createGrid(cols, rows);
  STYLES[id].render(ctx, grid);
  return grid;
}

describe('styles', () => {
  it('classic maps brightness onto the ramp', () => {
    const g = render('classic', 10, 1, (u) => [u * 255, u * 255, u * 255]);
    const line = gridLines(g)[0];
    expect(line[0]).toBe(' ');
    expect(line[9]).toBe('@');
  });

  it('colour keeps the source hue', () => {
    const g = render('color', 2, 1, () => [255, 40, 40]);
    expect(g.fg[0]).toBeGreaterThan(g.fg[1] * 2);
  });

  it('braille sets the documented dot bits', () => {
    expect(BRAILLE_BITS[0]).toEqual([0x01, 0x08]);
    expect(BRAILLE_BITS[3]).toEqual([0x40, 0x80]);
    // Left column lit only → dots 1,2,3,7.
    const g = render('braille', 1, 1, (u) => (u < 0.5 ? [255, 255, 255] : [0, 0, 0]), { dither: 'none' });
    expect(g.glyphs[0]).toBe(0x2800 + 0x01 + 0x02 + 0x04 + 0x40);
    const blank = render('braille', 1, 1, () => [0, 0, 0], { dither: 'none' });
    expect(blank.glyphs[0]).toBe(0x20);
  });

  it('blocks pick the best quadrant split', () => {
    const q = new Float32Array([1, 1, 1, 0, 0, 0, 1, 1, 1, 0, 0, 0]);
    const out = new Float32Array(6);
    const p = bestQuadrant(q, out);
    expect(QUADRANTS[p]).toBe(0x258c); // ▌ left half
    expect(out[0]).toBeCloseTo(1);
    expect(out[3]).toBeCloseTo(0);
    const flat = bestQuadrant(new Float32Array(12).fill(0.5), out);
    expect(flat).toBe(15);
  });

  it('half blocks carry top and bottom colours', () => {
    const g = render('blocks', 1, 1, (_u, v) => (v < 0.5 ? [255, 0, 0] : [0, 0, 255]), { blockMode: 'half', saturation: 1 });
    expect(g.glyphs[0]).toBe(0x2580);
    expect(g.fg[0]).toBeGreaterThan(200);
    expect(g.bg[2]).toBeGreaterThan(200);
  });

  it('edges draw directional characters', () => {
    const g = render('edges', 16, 8, (u) => (u > 0.5 ? [255, 255, 255] : [0, 0, 0]), { edgeFill: false });
    expect(gridLines(g)[4]).toContain('|');
  });

  it('code text wraps across rows and scrolls a row at a time', () => {
    expect(codeIndex(0, 10, 100, 0, 2)).toBe(0);
    expect(codeIndex(0, 10, 100, 0.5, 2)).toBe(10);
    expect(codeIndex(5, 10, 100, 0.49, 2)).toBe(5);
    expect(codeIndex(95, 10, 100, 0.5, 2)).toBe(5);
    expect(codeIndex(3, 10, 100, 10, 0)).toBe(3);
    const g = render('code', 12, 1, () => [255, 255, 255]);
    expect(gridLines(g)[0]).toBe('const x = 1;');
  });

  it('matrix rain is deterministic and moves over time', () => {
    const a = rainAt(3, 5, 40, 1.25, 1, 0.6);
    expect(rainAt(3, 5, 40, 1.25, 1, 0.6)).toEqual(a);
    const g1 = render('matrix', 20, 20, () => [200, 200, 200], {}, 1);
    const g2 = render('matrix', 20, 20, () => [200, 200, 200], {}, 1);
    const g3 = render('matrix', 20, 20, () => [200, 200, 200], {}, 2);
    expect(Array.from(g1.glyphs)).toEqual(Array.from(g2.glyphs));
    expect(Array.from(g1.fg)).not.toEqual(Array.from(g3.fg));
  });

  it('binary emits only 0 and 1', () => {
    const g = render('binary', 30, 4, () => [255, 255, 255]);
    expect(gridLines(g).join('')).toMatch(/^[01]+$/);
    const h = render('binary', 30, 4, () => [255, 255, 255], { binaryMode: 'hex' });
    expect(gridLines(h).join('')).toMatch(/^[0-9A-F]+$/);
  });

  it('sub-pixel grid is square', () => {
    expect(SUB_Y / SUB_X).toBe(2);
  });
});

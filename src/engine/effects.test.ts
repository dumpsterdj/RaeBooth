import { describe, expect, it } from 'vitest';
import { applyBackground } from './background';
import { buildEnvelope, envelopeHit, MIN_HIT_GAP } from './effects/audio';
import { bannerPixel, bannerWidth } from './effects/font5x7';
import { applyHud, applyOverlay, layoutOverlay, wrapWords } from './effects/overlay';
import { applyReveal, revealAmount } from './effects/reveal';
import { createGrid, FLAG_SOURCE, gridLines, setCell } from './grid';
import { themeColors } from './themes';
import { DEFAULT_SETTINGS, type RevealSettings } from './types';

const theme = themeColors(DEFAULT_SETTINGS);

function filled(cols: number, rows: number) {
  const g = createGrid(cols, rows);
  for (let i = 0; i < cols * rows; i++) setCell(g, i, 0x40, 255, 255, 255);
  return g;
}

describe('reveal', () => {
  const r: RevealSettings = { mode: 'dissolve', duration: 2, delay: 0, reverse: false };

  it('progresses from original to terminal, or back when reversed', () => {
    expect(revealAmount(r, 0)).toBe(0);
    expect(revealAmount(r, 1)).toBeCloseTo(0.5);
    expect(revealAmount(r, 3)).toBe(1);
    expect(revealAmount({ ...r, reverse: true }, 0)).toBe(1);
    expect(revealAmount({ ...r, mode: 'none' }, 0)).toBe(1);
  });

  it('flags original cells deterministically', () => {
    for (const mode of ['wipe', 'dissolve', 'decode', 'glitch'] as const) {
      const a = filled(40, 20);
      const b = filled(40, 20);
      applyReveal(a, { ...r, mode }, 0.9, theme);
      applyReveal(b, { ...r, mode }, 0.9, theme);
      expect(Array.from(a.flags)).toEqual(Array.from(b.flags));
      expect(Array.from(a.glyphs)).toEqual(Array.from(b.glyphs));
    }
    const start = filled(40, 20);
    applyReveal(start, { ...r, mode: 'wipe' }, 0, theme);
    expect(start.flags.every((f) => (f & FLAG_SOURCE) !== 0)).toBe(true);
    const countAt = (t: number) => {
      const g = filled(40, 20);
      applyReveal(g, r, t, theme);
      return g.flags.reduce((n, f) => n + (f & FLAG_SOURCE), 0);
    };
    expect(countAt(0.2)).toBeGreaterThan(countAt(1.5));
    expect(countAt(2.5)).toBe(0);
  });
});

describe('overlay', () => {
  it('wraps words to the width', () => {
    expect(wrapWords('PEAK ENGINEERING IS HERE', 10)).toEqual(['PEAK', 'ENGINEERIN', 'G IS HERE']);
    expect(wrapWords('A B C', 3)).toEqual(['A B', 'C']);
  });

  it('renders 5×7 banner pixels', () => {
    expect(bannerWidth('AB')).toBe(11);
    // Top row of "T" is a full bar, then the stem in the middle.
    expect([0, 1, 2, 3, 4].map((x) => bannerPixel('T', x, 0))).toEqual([true, true, true, true, true]);
    expect(bannerPixel('T', 2, 3)).toBe(true);
    expect(bannerPixel('T', 0, 3)).toBe(false);
    expect(bannerPixel('T', 5, 0)).toBe(false);
  });

  it('chooses a scale that fits and positions the box', () => {
    const lay = layoutOverlay('PEAK ENGINEERING', 160, 90, 'bottom')!;
    expect(lay.k).toBeGreaterThanOrEqual(1);
    expect(lay.x0 + lay.w).toBeLessThanOrEqual(160);
    expect(lay.y0 + lay.h).toBeLessThanOrEqual(90);
    expect(layoutOverlay('   ', 160, 90, 'top')).toBeNull();
  });

  it('types the text over time', () => {
    const early = createGrid(160, 90);
    applyOverlay(early, { text: 'PEAK ENGINEERING', position: 'center', speed: 10 }, 0.3, theme);
    const late = createGrid(160, 90);
    applyOverlay(late, { text: 'PEAK ENGINEERING', position: 'center', speed: 10 }, 5, theme);
    const ink = (g: ReturnType<typeof createGrid>) => g.glyphs.filter((c) => c >= 0x2580 && c <= 0x2588).length;
    expect(ink(late)).toBeGreaterThan(ink(early));
    expect(gridLines(late).join('\n')).toContain('┌');
  });

  it('draws HUD boxes with labels', () => {
    const g = createGrid(40, 20);
    applyHud(g, [{ x0: 2, y0: 2, x1: 30, y1: 12, label: 'person', score: 0.97 }], theme);
    const lines = gridLines(g);
    expect(lines[2]).toContain('PERSON 97%');
    expect(lines[2][2]).toBe('┌');
    expect(lines[11][29]).toBe('┘');
  });
});

describe('background treatment', () => {
  it('replaces background cells only', () => {
    const g = filled(4, 1);
    const alt = createGrid(4, 1);
    alt.glyphs.fill(0x31);
    const mask = new Float32Array([1, 0, 0.7, 0.2]);
    applyBackground(g, mask, 'style', alt);
    expect(gridLines(g)[0]).toBe('@1@1');
    const b = filled(4, 1);
    applyBackground(b, mask, 'blank', null);
    expect(gridLines(b)[0]).toBe('@ @ ');
  });
});

describe('audio envelope', () => {
  it('normalises loudness and caps hits at 3 per second', () => {
    const rate = 50;
    const rms = new Float32Array(rate * 4);
    // A loud click every 0.1 s.
    for (let i = 0; i < rms.length; i++) rms[i] = i % 5 === 0 ? 1 : 0.01;
    const env = buildEnvelope(rms, rate);
    expect(Math.max(...env.values)).toBeLessThanOrEqual(1);
    for (let k = 1; k < env.hits.length; k++) expect(env.hits[k] - env.hits[k - 1]).toBeGreaterThanOrEqual(MIN_HIT_GAP - 1e-9);
    expect(env.hits.length).toBeLessThanOrEqual(Math.ceil(4 / MIN_HIT_GAP));
    if (env.hits.length) expect(envelopeHit(env, env.hits[0] + 0.01)).toBeGreaterThan(0);
    expect(envelopeHit(env, -1)).toBe(0);
  });
});

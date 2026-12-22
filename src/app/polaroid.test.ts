import { describe, expect, it } from 'vitest';
import type { Any2D } from '../engine/sampler';
import { fitCaption, polaroidColors, polaroidImageBox, polaroidLayout } from './polaroid';

describe('polaroidLayout', () => {
  it('has instant film proportions with a square picture', () => {
    const L = polaroidLayout(1200);
    expect(L.height / L.width).toBeCloseTo(107 / 88, 2);
    expect(L.image.w).toBe(L.image.h);
    expect(L.image.x * 2 + L.image.w).toBe(L.width);
    // The bottom margin is the wide one, for writing on.
    expect(L.caption.h).toBeGreaterThan(L.image.y * 3);
  });

  it('puts the caption area between the picture and the bottom edge', () => {
    for (const width of [88, 1080, 1200]) {
      const L = polaroidLayout(width);
      expect(L.caption.y).toBe(L.image.y + L.image.h);
      expect(L.caption.y + L.caption.h).toBe(L.height);
    }
  });

  it('gives the picture position as CSS percentages of the card', () => {
    const L = polaroidLayout(1200);
    const box = polaroidImageBox(L);
    const px = (v: string, of: number) => (Number.parseFloat(v) / 100) * of;
    expect(px(box.left, L.width)).toBeCloseTo(L.image.x, 1);
    expect(px(box.top, L.height)).toBeCloseTo(L.image.y, 1);
    expect(px(box.width, L.width)).toBeCloseTo(L.image.w, 1);
    expect(px(box.height, L.height)).toBeCloseTo(L.image.h, 1);
  });
});

describe('fitCaption', () => {
  // A font whose every glyph is half as wide as it is tall.
  const ctx = () => {
    const g = { font: '', measureText: (t: string) => ({ width: t.length * 0.5 * Number.parseFloat(g.font.split(' ')[1]) }) };
    return g as unknown as Any2D;
  };

  it('writes short captions large, shrinks longer ones, and squeezes what still does not fit', () => {
    // The caption may use 90% of the 1078 px picture width: 970.2 px.
    expect(fitCaption(ctx(), 'Hi', 1200)).toEqual({ px: 90, squeeze: 1 });
    expect(fitCaption(ctx(), 'x'.repeat(30), 1200)).toEqual({ px: 64, squeeze: 1 });
    const long = fitCaption(ctx(), 'x'.repeat(40), 1200);
    expect(long.px).toBe(50);
    expect(long.squeeze).toBeCloseTo(970.2 / 1000);
  });
});

describe('polaroidColors', () => {
  const dark = 'rgb(27 31 42)';
  const light = 'rgb(246 244 238)';

  it('writes with a dark marker on light cards and a white pen on black ones', () => {
    expect(polaroidColors('white', [0, 0, 0]).ink).toBe(dark);
    expect(polaroidColors('cream', [0, 0, 0]).ink).toBe(dark);
    expect(polaroidColors('black', [255, 255, 255]).ink).toBe(light);
  });

  it('uses the theme colour for the theme card, with readable ink', () => {
    expect(polaroidColors('theme', [65, 255, 124])).toEqual({ paper: 'rgb(65 255 124)', ink: dark });
    expect(polaroidColors('theme', [40, 40, 160])).toEqual({ paper: 'rgb(40 40 160)', ink: light });
  });
});

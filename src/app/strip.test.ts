import { describe, expect, it } from 'vitest';
import { stripLayout, type Rect } from './strip';

const overlaps = (a: Rect, b: Rect) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

describe('stripLayout', () => {
  it('stacks landscape pictures into one column above the caption', () => {
    const L = stripLayout(1080, 608, 4);
    expect(L.columns).toBe(1);
    expect(L.cells.map((c) => c.x)).toEqual([L.pad, L.pad, L.pad, L.pad]);
    expect(L.width).toBe(1080 + 2 * L.pad);
    expect(L.footer.y + L.footer.h).toBe(L.height);
  });

  it('uses a 2x2 print for portrait pictures', () => {
    const L = stripLayout(608, 1080, 4);
    expect(L.columns).toBe(2);
    expect(new Set(L.cells.map((c) => c.y)).size).toBe(2);
    expect(L.height).toBeLessThan(L.width * 2.5);
  });

  it('keeps every picture inside the strip without overlaps', () => {
    for (const [w, h] of [
      [1080, 608],
      [608, 1080],
      [1080, 1080],
    ]) {
      const L = stripLayout(w, h, 4);
      L.cells.forEach((c, i) => {
        expect(c.x).toBeGreaterThan(0);
        expect(c.x + c.w).toBeLessThan(L.width);
        expect(c.y + c.h).toBeLessThanOrEqual(L.footer.y);
        L.cells.slice(i + 1).forEach((d) => expect(overlaps(c, d)).toBe(false));
      });
    }
  });
});

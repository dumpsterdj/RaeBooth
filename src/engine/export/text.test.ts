import { describe, expect, it } from 'vitest';
import { createGrid, FLAG_SOURCE, setBg, setCell, type Grid } from '../grid';
import type { ThemeColors } from '../themes';
import { gridToAnsi, gridToHtml, gridToText, rgbTo256 } from './text';

const THEME: ThemeColors = { fg: [0, 255, 0], bg: [0, 0, 0], accent: [255, 255, 255] };

/** One row per string; every non-space character is drawn in the theme colour. */
function gridOf(...rows: string[]): Grid {
  const cols = Math.max(...rows.map((r) => r.length));
  const grid = createGrid(cols, rows.length);
  rows.forEach((row, y) => {
    [...row].forEach((ch, x) => {
      if (ch !== ' ') setCell(grid, y * cols + x, ch.charCodeAt(0), ...THEME.fg);
    });
  });
  return grid;
}

describe('gridToText', () => {
  it('writes one trimmed line per row', () => {
    expect(gridToText(gridOf('ab  ', ' c  '))).toBe('ab\n c\n');
  });

  it('blanks cells that show the source or are transparent', () => {
    const grid = gridOf('abc');
    grid.flags[0] = FLAG_SOURCE;
    grid.fg[1 * 4 + 3] = 0;
    expect(gridToText(grid)).toBe('  c\n');
  });

  it('replaces the blank braille pattern with a space', () => {
    const grid = createGrid(2, 1);
    setCell(grid, 0, 0x2800, 255, 255, 255);
    setCell(grid, 1, 0x28ff, 255, 255, 255);
    expect(gridToText(grid)).toBe(' \u28ff\n');
  });
});

describe('gridToAnsi', () => {
  it('emits truecolor runs and resets at the end of each row', () => {
    const grid = gridOf('ab', 'c');
    setCell(grid, 1, 'b'.charCodeAt(0), 255, 0, 0);
    expect(gridToAnsi(grid, THEME)).toBe('\x1b[38;2;0;255;0ma\x1b[0m\x1b[38;2;255;0;0mb\x1b[0m\n\x1b[38;2;0;255;0mc\x1b[0m\n');
  });

  it('uses 256-colour codes and falls back to plain text in mono', () => {
    const grid = gridOf('x');
    expect(gridToAnsi(grid, THEME, '256')).toBe('\x1b[38;5;46mx\x1b[0m\n');
    expect(gridToAnsi(grid, THEME, 'mono')).toBe(gridToText(grid));
  });

  it('includes cell backgrounds and blends glyph alpha over them', () => {
    const grid = createGrid(1, 1);
    setCell(grid, 0, 'o'.charCodeAt(0), 255, 255, 255, 128);
    setBg(grid, 0, 0, 0, 255);
    expect(gridToAnsi(grid, THEME)).toBe('\x1b[38;2;128;128;255;48;2;0;0;255mo\x1b[0m\n');
  });
});

describe('gridToHtml', () => {
  it('escapes markup and only styles cells that differ from the theme', () => {
    const grid = gridOf('<&>a');
    setCell(grid, 3, 'a'.charCodeAt(0), 255, 0, 0);
    const html = gridToHtml(grid, THEME, 'x<y');
    expect(html).toContain('<title>x&lt;y</title>');
    expect(html).toContain('<pre>&lt;&amp;&gt;<span style="color:#ff0000">a</span></pre>');
  });

  it('merges neighbouring cells with the same colour into one span', () => {
    const grid = gridOf('abc');
    for (let i = 0; i < 3; i++) setCell(grid, i, grid.glyphs[i], 10, 20, 30);
    expect(gridToHtml(grid, THEME)).toContain('<pre><span style="color:#0a141e">abc</span></pre>');
  });
});

describe('rgbTo256', () => {
  it('maps primaries to the colour cube and greys to the grey ramp', () => {
    expect(rgbTo256([0, 0, 0])).toBe(16);
    expect(rgbTo256([255, 255, 255])).toBe(231);
    expect(rgbTo256([255, 0, 0])).toBe(196);
    expect(rgbTo256([0, 255, 0])).toBe(46);
    expect(rgbTo256([0, 0, 255])).toBe(21);
    expect(rgbTo256([128, 128, 128])).toBe(244);
  });
});

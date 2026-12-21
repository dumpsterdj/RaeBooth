export interface Grid {
  cols: number;
  rows: number;
  /** Unicode code point per cell (all glyphs used are in the BMP). */
  glyphs: Uint16Array;
  /** Foreground RGBA per cell. */
  fg: Uint8Array;
  /** Background RGBA per cell; alpha 0 shows the theme background. */
  bg: Uint8Array;
  /** Bit flags per cell, see FLAG_*. */
  flags: Uint8Array;
}

/** Show the original source pixels in this cell instead of the glyph. */
export const FLAG_SOURCE = 1;

export const SPACE = 0x20;

export function createGrid(cols: number, rows: number): Grid {
  const n = cols * rows;
  return {
    cols,
    rows,
    glyphs: new Uint16Array(n).fill(SPACE),
    fg: new Uint8Array(n * 4),
    bg: new Uint8Array(n * 4),
    flags: new Uint8Array(n),
  };
}

export function ensureGrid(grid: Grid | null, cols: number, rows: number): Grid {
  if (grid && grid.cols === cols && grid.rows === rows) return grid;
  return createGrid(cols, rows);
}

export function clearGrid(grid: Grid): void {
  grid.glyphs.fill(SPACE);
  grid.fg.fill(0);
  grid.bg.fill(0);
  grid.flags.fill(0);
}

export function setCell(grid: Grid, i: number, cp: number, r: number, g: number, b: number, a = 255): void {
  grid.glyphs[i] = cp;
  const o = i * 4;
  grid.fg[o] = r;
  grid.fg[o + 1] = g;
  grid.fg[o + 2] = b;
  grid.fg[o + 3] = a;
}

export function setBg(grid: Grid, i: number, r: number, g: number, b: number, a = 255): void {
  const o = i * 4;
  grid.bg[o] = r;
  grid.bg[o + 1] = g;
  grid.bg[o + 2] = b;
  grid.bg[o + 3] = a;
}

export function copyCell(from: Grid, to: Grid, i: number): void {
  to.glyphs[i] = from.glyphs[i];
  to.flags[i] = from.flags[i];
  const o = i * 4;
  for (let k = 0; k < 4; k++) {
    to.fg[o + k] = from.fg[o + k];
    to.bg[o + k] = from.bg[o + k];
  }
}

export function cloneGrid(grid: Grid): Grid {
  return {
    cols: grid.cols,
    rows: grid.rows,
    glyphs: grid.glyphs.slice(),
    fg: grid.fg.slice(),
    bg: grid.bg.slice(),
    flags: grid.flags.slice(),
  };
}

/** Plain text lines; cells showing original pixels become spaces. */
export function gridLines(grid: Grid): string[] {
  const lines: string[] = [];
  for (let y = 0; y < grid.rows; y++) {
    let line = '';
    for (let x = 0; x < grid.cols; x++) {
      const i = y * grid.cols + x;
      line += grid.flags[i] & FLAG_SOURCE ? ' ' : String.fromCharCode(visibleGlyph(grid.glyphs[i]));
    }
    lines.push(line);
  }
  return lines;
}

/** Blank braille (U+2800) renders as nothing, but most terminals show it as an odd gap; use a space. */
export function visibleGlyph(cp: number): number {
  return cp === 0x2800 ? SPACE : cp;
}

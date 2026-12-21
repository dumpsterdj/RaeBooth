import { FLAG_SOURCE, type Grid } from '../grid';
import { clamp01, rand2, rand3 } from '../prng';
import type { ThemeColors } from '../themes';
import type { RevealSettings } from '../types';

const SCRAMBLE = Uint16Array.from('!<>-_\\/[]{}=+*^?#$%&01'.split('').map((c) => c.charCodeAt(0)));

/** Fraction of the terminal version shown at effect time t (1 = fully terminal). */
export function revealAmount(r: RevealSettings, t: number): number {
  if (r.mode === 'none') return 1;
  const p = clamp01((t - r.delay) / Math.max(0.05, r.duration));
  return r.reverse ? 1 - p : p;
}

/** True while the reveal still changes over time. */
export function revealActive(r: RevealSettings, t: number): boolean {
  if (r.mode === 'none') return false;
  return t <= r.delay + r.duration + 0.05;
}

function scrambleCell(grid: Grid, i: number, c: number, r: number, t: number, theme: ThemeColors): void {
  grid.glyphs[i] = SCRAMBLE[Math.floor(rand3(c, r, Math.floor(t * 20)) * SCRAMBLE.length)];
  const o = i * 4;
  grid.fg[o] = theme.accent[0];
  grid.fg[o + 1] = theme.accent[1];
  grid.fg[o + 2] = theme.accent[2];
  grid.fg[o + 3] = 255;
  grid.flags[i] &= ~FLAG_SOURCE;
}

export function shiftRow(grid: Grid, row: number, dx: number): void {
  const { cols } = grid;
  if (dx === 0 || row < 0 || row >= grid.rows) return;
  const base = row * cols;
  const g = grid.glyphs.slice(base, base + cols);
  const fg = grid.fg.slice(base * 4, (base + cols) * 4);
  const bg = grid.bg.slice(base * 4, (base + cols) * 4);
  const fl = grid.flags.slice(base, base + cols);
  for (let x = 0; x < cols; x++) {
    const sx = (((x - dx) % cols) + cols) % cols;
    grid.glyphs[base + x] = g[sx];
    grid.flags[base + x] = fl[sx];
    for (let k = 0; k < 4; k++) {
      grid.fg[(base + x) * 4 + k] = fg[sx * 4 + k];
      grid.bg[(base + x) * 4 + k] = bg[sx * 4 + k];
    }
  }
}

/**
 * Stamp the reveal transition into the grid: cells flagged FLAG_SOURCE show original pixels.
 * `glitchAllowed` is false when the user prefers reduced motion (glitch falls back to dissolve).
 */
export function applyReveal(grid: Grid, r: RevealSettings, t: number, theme: ThemeColors, glitchAllowed = true): void {
  if (r.mode === 'none') return;
  const a = revealAmount(r, t);
  const { cols, rows } = grid;
  const mode = r.mode === 'glitch' && !glitchAllowed ? 'dissolve' : r.mode;
  if (a >= 1 && mode !== 'decode') return;

  if (mode === 'wipe') {
    // Diagonal sweep with a scrambled scan edge.
    const span = cols + rows * 0.5;
    const edge = a * (span + 6) - 3;
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        const i = y * cols + x;
        const d = x + y * 0.5 - edge;
        if (d > 1.5) grid.flags[i] |= FLAG_SOURCE;
        else if (d > -1.5) scrambleCell(grid, i, x, y, t, theme);
      }
    }
    return;
  }

  if (mode === 'dissolve') {
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        const i = y * cols + x;
        const h = rand2(x, y);
        if (h > a + 0.04) grid.flags[i] |= FLAG_SOURCE;
        else if (h > a - 0.04 && a < 1) scrambleCell(grid, i, x, y, t, theme);
      }
    }
    return;
  }

  if (mode === 'decode') {
    if (a >= 1) return;
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        const i = y * cols + x;
        const start = rand2(x, y) * 0.6;
        const local = (a - start) / 0.4;
        if (local <= 0) grid.flags[i] |= FLAG_SOURCE;
        else if (local < 1) scrambleCell(grid, i, x, y, t, theme);
      }
    }
    return;
  }

  // glitch: bands flip between original and terminal and jump sideways, settling as a → 1.
  const step = Math.floor(t * 12);
  let y = 0;
  let band = 0;
  while (y < rows) {
    const h = 1 + Math.floor(rand3(band, step, 7) * Math.max(2, rows / 8));
    const showSource = rand3(band, step, 11) > a;
    const jitter = (1 - a) * (rand3(band, step, 13) - 0.5) * cols * 0.3;
    for (let yy = y; yy < Math.min(rows, y + h); yy++) {
      if (showSource) for (let x = 0; x < cols; x++) grid.flags[yy * cols + x] |= FLAG_SOURCE;
      else if (Math.abs(jitter) >= 1) shiftRow(grid, yy, Math.round(jitter));
    }
    y += h;
    band++;
  }
}

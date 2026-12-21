import { SPACE } from '../grid';
import { rand2, rand3 } from '../prng';
import { shade, type StyleDef } from './common';

const KATAKANA: number[] = [];
for (let cp = 0xff66; cp <= 0xff9d; cp++) KATAKANA.push(cp);
export const MATRIX_GLYPHS = Uint16Array.from([...KATAKANA, ...'0123456789Z:."=*+-<>|'.split('').map((c) => c.charCodeAt(0))]);

/** Rain brightness (0..1) and whether the cell is a drop head, for column c, row r at time t. */
export function rainAt(c: number, r: number, rows: number, t: number, speed: number, density: number): { level: number; head: boolean } {
  const drops = 1 + Math.round(density * 2);
  const v = rows * (0.35 + 0.65 * rand2(c, 1)) * 0.6 * speed;
  const len = Math.max(4, rows * (0.25 + 0.5 * rand2(c, 2)));
  const period = rows + len + rows * 0.6 * rand2(c, 3);
  let level = 0;
  let head = false;
  for (let k = 0; k < drops; k++) {
    const pos = (t * v + rand2(c, 4 + k) * period + (k * period) / drops) % period;
    const d = pos - r;
    if (d >= 0 && d < len) {
      const l = 1 - d / len;
      if (l > level) level = l;
      if (d < 1) head = true;
    }
  }
  return { level, head };
}

export const matrix: StyleDef = {
  id: 'matrix',
  label: 'Matrix',
  description: 'Katakana rain; the subject glows through it',
  animated: true,
  render(ctx, grid) {
    const { lum, cols, rows } = ctx.frame;
    const { matrixSpeed, matrixDensity, tint } = ctx.settings;
    const t = ctx.time;
    const accent = ctx.theme.accent;
    const g = MATRIX_GLYPHS;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const i = r * cols + c;
        const rain = rainAt(c, r, rows, t, matrixSpeed, matrixDensity);
        const img = lum[i];
        const k = img * (0.55 + 0.45 * rain.level) + 0.22 * rain.level;
        if (k < 0.07) {
          grid.glyphs[i] = SPACE;
          continue;
        }
        const rate = rain.head ? 12 : 1 + 5 * rand2(c, r);
        const cp = g[Math.floor(rand3(c, r, Math.floor(t * rate + rand2(r, c) * 7)) * g.length)];
        if (rain.head && rain.level > 0) {
          grid.glyphs[i] = cp;
          const o = i * 4;
          grid.fg[o] = accent[0];
          grid.fg[o + 1] = accent[1];
          grid.fg[o + 2] = accent[2];
          grid.fg[o + 3] = 255;
        } else {
          shade(ctx, grid, i, cp, Math.min(1, k), tint);
        }
      }
    }
  },
};

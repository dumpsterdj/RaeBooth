import { copyCell, type Grid } from './grid';
import type { BgMode } from './types';

/**
 * Background treatment from the person mask: cells with person probability below 0.5 are background.
 * `alt` holds the alternative style already rendered for 'rain' | 'code' | 'style'.
 */
export function applyBackground(grid: Grid, mask: Float32Array, mode: BgMode, alt: Grid | null): void {
  if (mode === 'keep') return;
  const n = grid.cols * grid.rows;
  for (let i = 0; i < n; i++) {
    if (mask[i] >= 0.5) continue;
    if (mode === 'dim') {
      const o = i * 4;
      grid.fg[o] *= 0.28;
      grid.fg[o + 1] *= 0.28;
      grid.fg[o + 2] *= 0.28;
      grid.bg[o] *= 0.28;
      grid.bg[o + 1] *= 0.28;
      grid.bg[o + 2] *= 0.28;
    } else if (mode === 'blank') {
      grid.glyphs[i] = 0x20;
      grid.bg[i * 4 + 3] = 0;
    } else if (alt) {
      copyCell(alt, grid, i);
    }
  }
}

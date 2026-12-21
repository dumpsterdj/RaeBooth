import { FLAG_SOURCE, setBg, type Grid } from '../grid';
import type { ThemeColors } from '../themes';
import type { Detection, OverlayPosition, OverlaySettings } from '../types';
import { bannerPixel, bannerWidth, FONT_H, FONT_W } from './font5x7';

export interface OverlayLayout {
  lines: string[];
  /** Font pixel size: k columns wide and k half-rows tall (square, since a cell is 1:2). */
  k: number;
  x0: number;
  y0: number;
  w: number;
  h: number;
  textX: number;
  textY: number;
  textRows: number;
}

export function wrapWords(text: string, maxChars: number): string[] {
  const words = text.split(' ');
  const lines: string[] = [];
  let line = '';
  for (let w of words) {
    while (w.length > maxChars) {
      if (line) {
        lines.push(line);
        line = '';
      }
      lines.push(w.slice(0, maxChars));
      w = w.slice(maxChars);
    }
    if (!w) continue;
    if (!line) line = w;
    else if (line.length + 1 + w.length <= maxChars) line += ` ${w}`;
    else {
      lines.push(line);
      line = w;
    }
  }
  if (line) lines.push(line);
  return lines;
}

export function layoutOverlay(text: string, cols: number, rows: number, position: OverlayPosition): OverlayLayout | null {
  const clean = text.trim().replace(/\s+/g, ' ');
  if (!clean || cols < 12 || rows < 6) return null;
  const maxW = Math.floor(cols * 0.86) - 4;
  const maxH = Math.floor(rows * 0.3) - 2;
  for (let k = 8; k >= 1; k--) {
    const maxChars = Math.floor((maxW / k + 1) / (FONT_W + 1));
    if (maxChars < 1) continue;
    const lines = wrapWords(clean, maxChars);
    const halfRows = lines.length * FONT_H * k + (lines.length - 1) * 2 * k;
    const textRows = Math.ceil(halfRows / 2);
    const textW = Math.max(...lines.map((l) => bannerWidth(l))) * k;
    if (textRows > maxH && k > 1) continue;
    if (lines.length > 4 && k > 1) continue;
    const w = textW + 4;
    const h = textRows + 2;
    const x0 = Math.floor((cols - w) / 2);
    const margin = rows > cols ? Math.round(rows * 0.14) : Math.round(rows * 0.07);
    const y0 =
      position === 'top' ? margin : position === 'center' ? Math.floor((rows - h) / 2) : rows - h - margin;
    return { lines, k, x0, y0: Math.max(0, y0), w, h, textX: x0 + 2, textY: Math.max(0, y0) + 1, textRows };
  }
  return null;
}

const FULL = 0x2588;
const UPPER = 0x2580;
const LOWER = 0x2584;

/** Big typed banner inside a bordered box; typing speed in characters per second. */
export function applyOverlay(grid: Grid, ov: OverlaySettings, t: number, theme: ThemeColors): void {
  const lay = layoutOverlay(ov.text, grid.cols, grid.rows, ov.position);
  if (!lay) return;
  const total = lay.lines.reduce((n, l) => n + l.length, 0);
  const typed = ov.speed > 0 ? Math.floor(Math.max(0, t - 0.15) * ov.speed) : total;
  const doneAt = 0.15 + total / Math.max(ov.speed, 1e-3);
  const cursorOn = (ov.speed > 0 && t < doneAt + 2 ? Math.floor(t * 3.2) % 2 === 0 : false) && typed <= total;

  const visible: string[] = [];
  let left = typed;
  let cursorLine = -1;
  let cursorCol = 0;
  for (let li = 0; li < lay.lines.length; li++) {
    const line = lay.lines[li];
    const n = Math.max(0, Math.min(line.length, left));
    visible.push(line.slice(0, n));
    if (cursorLine < 0 && (n < line.length || li === lay.lines.length - 1)) {
      cursorLine = li;
      cursorCol = n;
    }
    left -= n;
  }

  drawFrame(grid, lay.x0, lay.y0, lay.w, lay.h, theme, true);
  const { k } = lay;
  const lineHalf = FONT_H * k + 2 * k;
  for (let cy = 0; cy < lay.textRows; cy++) {
    for (let cx = 0; cx < lay.w - 4; cx++) {
      const gx = lay.textX + cx;
      const gy = lay.textY + cy;
      if (gx < 0 || gy < 0 || gx >= grid.cols || gy >= grid.rows) continue;
      let top = false;
      let bottom = false;
      for (let half = 0; half < 2; half++) {
        const hy = cy * 2 + half;
        const li = Math.floor(hy / lineHalf);
        if (li >= lay.lines.length) continue;
        const fy = Math.floor((hy - li * lineHalf) / k);
        const fx = Math.floor(cx / k);
        let on = bannerPixel(visible[li], fx, fy);
        if (!on && cursorOn && li === cursorLine && fy < FONT_H) {
          const cx0 = cursorCol * (FONT_W + 1);
          on = fx >= cx0 && fx < cx0 + FONT_W;
        }
        if (half === 0) top = on;
        else bottom = on;
      }
      const i = gy * grid.cols + gx;
      if (top || bottom) {
        grid.glyphs[i] = top && bottom ? FULL : top ? UPPER : LOWER;
        const o = i * 4;
        grid.fg[o] = theme.accent[0];
        grid.fg[o + 1] = theme.accent[1];
        grid.fg[o + 2] = theme.accent[2];
        grid.fg[o + 3] = 255;
      }
    }
  }
}

/**
 * Draw a box-drawing frame. With `fill` the inside is cleared to the theme background so text stays readable.
 */
export function drawFrame(grid: Grid, x0: number, y0: number, w: number, h: number, theme: ThemeColors, fill: boolean, color = theme.fg): void {
  const { cols, rows } = grid;
  for (let y = y0; y < y0 + h; y++) {
    for (let x = x0; x < x0 + w; x++) {
      if (x < 0 || y < 0 || x >= cols || y >= rows) continue;
      const i = y * cols + x;
      const edgeX = x === x0 || x === x0 + w - 1;
      const edgeY = y === y0 || y === y0 + h - 1;
      if (!edgeX && !edgeY) {
        if (fill) {
          grid.glyphs[i] = 0x20;
          grid.flags[i] &= ~FLAG_SOURCE;
          setBg(grid, i, theme.bg[0], theme.bg[1], theme.bg[2], 235);
        }
        continue;
      }
      let cp: number;
      if (edgeX && edgeY) {
        cp = y === y0 ? (x === x0 ? 0x250c : 0x2510) : x === x0 ? 0x2514 : 0x2518;
      } else cp = edgeY ? 0x2500 : 0x2502;
      grid.glyphs[i] = cp;
      grid.flags[i] &= ~FLAG_SOURCE;
      const o = i * 4;
      grid.fg[o] = color[0];
      grid.fg[o + 1] = color[1];
      grid.fg[o + 2] = color[2];
      grid.fg[o + 3] = 255;
      if (fill) setBg(grid, i, theme.bg[0], theme.bg[1], theme.bg[2], 235);
    }
  }
}

/** Write text into the grid at (x, y), clipped; inverse draws dark text on a bright label. */
export function writeText(grid: Grid, x: number, y: number, text: string, theme: ThemeColors, inverse = false): void {
  if (y < 0 || y >= grid.rows) return;
  for (let k = 0; k < text.length; k++) {
    const gx = x + k;
    if (gx < 0 || gx >= grid.cols) continue;
    const i = y * grid.cols + gx;
    grid.glyphs[i] = text.charCodeAt(k);
    grid.flags[i] &= ~FLAG_SOURCE;
    const o = i * 4;
    const fg = inverse ? theme.bg : theme.accent;
    grid.fg[o] = fg[0];
    grid.fg[o + 1] = fg[1];
    grid.fg[o + 2] = fg[2];
    grid.fg[o + 3] = 255;
    if (inverse) setBg(grid, i, theme.fg[0], theme.fg[1], theme.fg[2], 255);
  }
}

/** HUD: a box around each detection with an inverse "LABEL 97%" tag on the top border. */
export function applyHud(grid: Grid, detections: Detection[], theme: ThemeColors): void {
  for (const d of detections) {
    const x0 = Math.max(0, Math.round(d.x0));
    const y0 = Math.max(0, Math.round(d.y0));
    const x1 = Math.min(grid.cols, Math.round(d.x1));
    const y1 = Math.min(grid.rows, Math.round(d.y1));
    const w = x1 - x0;
    const h = y1 - y0;
    if (w < 3 || h < 3) continue;
    drawFrame(grid, x0, y0, w, h, theme, false, theme.accent);
    const tag = ` ${d.label.toUpperCase()} ${Math.round(d.score * 100)}% `;
    writeText(grid, x0 + 1, y0, tag.slice(0, Math.max(0, w - 2)), theme, true);
  }
}

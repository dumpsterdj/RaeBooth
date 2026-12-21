import { FLAG_SOURCE, visibleGlyph, type Grid } from '../grid';
import type { ThemeColors } from '../themes';
import type { RGB } from '../types';

export type AnsiMode = 'truecolor' | '256' | 'mono';

/** Plain text, one line per row, trailing spaces trimmed. */
export function gridToText(grid: Grid): string {
  const lines: string[] = [];
  for (let y = 0; y < grid.rows; y++) {
    let line = '';
    for (let x = 0; x < grid.cols; x++) line += cellChar(grid, y * grid.cols + x);
    lines.push(line.trimEnd());
  }
  return `${lines.join('\n')}\n`;
}

function cellChar(grid: Grid, i: number): string {
  if (grid.flags[i] & FLAG_SOURCE || grid.fg[i * 4 + 3] === 0) return ' ';
  return String.fromCharCode(visibleGlyph(grid.glyphs[i]));
}

/** Background colour of a cell blended over the theme background. */
function cellBg(grid: Grid, i: number, theme: ThemeColors): RGB {
  const o = i * 4;
  const a = grid.bg[o + 3] / 255;
  const t = theme.bg;
  return [
    Math.round(t[0] + (grid.bg[o] - t[0]) * a),
    Math.round(t[1] + (grid.bg[o + 1] - t[1]) * a),
    Math.round(t[2] + (grid.bg[o + 2] - t[2]) * a),
  ];
}

/** Foreground colour with its alpha pre-blended over the cell background. */
function cellFg(grid: Grid, i: number, bg: RGB): RGB {
  const o = i * 4;
  const a = grid.fg[o + 3] / 255;
  return [
    Math.round(bg[0] + (grid.fg[o] - bg[0]) * a),
    Math.round(bg[1] + (grid.fg[o + 1] - bg[1]) * a),
    Math.round(bg[2] + (grid.fg[o + 2] - bg[2]) * a),
  ];
}

const hex = (c: RGB) => `#${c.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
const same = (a: RGB, b: RGB) => a[0] === b[0] && a[1] === b[1] && a[2] === b[2];

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/** Standalone HTML page with colour runs merged into spans. */
export function gridToHtml(grid: Grid, theme: ThemeColors, title = 'TerminalBasedMedia'): string {
  const rows: string[] = [];
  for (let y = 0; y < grid.rows; y++) {
    let html = '';
    let run = '';
    let runFg: RGB | null = null;
    let runBg: RGB | null = null;
    const flush = () => {
      if (!run) return;
      const styles: string[] = [];
      if (runFg && !same(runFg, theme.fg)) styles.push(`color:${hex(runFg)}`);
      if (runBg && !same(runBg, theme.bg)) styles.push(`background:${hex(runBg)}`);
      html += styles.length ? `<span style="${styles.join(';')}">${escapeHtml(run)}</span>` : escapeHtml(run);
      run = '';
    };
    for (let x = 0; x < grid.cols; x++) {
      const i = y * grid.cols + x;
      const ch = cellChar(grid, i);
      const bg = cellBg(grid, i, theme);
      const fg: RGB = ch === ' ' ? (runFg ?? theme.fg) : cellFg(grid, i, bg);
      if (!runFg || !runBg || !same(fg, runFg) || !same(bg, runBg)) {
        flush();
        runFg = fg;
        runBg = bg;
      }
      run += ch;
    }
    flush();
    rows.push(html);
  }
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<style>
  html, body { margin: 0; background: ${hex(theme.bg)}; }
  body { display: grid; place-items: center; min-height: 100vh; }
  pre {
    margin: 0;
    color: ${hex(theme.fg)};
    font: 10px/1.2 "JetBrains Mono", "Cascadia Mono", Consolas, "Courier New", monospace;
    font-size: min(10px, calc(100vw / ${grid.cols} / 0.6));
    white-space: pre;
  }
</style>
</head>
<body>
<pre>${rows.join('\n')}</pre>
</body>
</html>
`;
}

const CUBE = [0, 95, 135, 175, 215, 255];

/** Nearest xterm-256 colour index. */
export function rgbTo256([r, g, b]: RGB): number {
  const level = (v: number) => (v < 48 ? 0 : v < 115 ? 1 : Math.min(5, Math.floor((v - 35) / 40)));
  const ri = level(r);
  const gi = level(g);
  const bi = level(b);
  const cube: RGB = [CUBE[ri], CUBE[gi], CUBE[bi]];
  const gray = Math.min(23, Math.max(0, Math.round(((r + g + b) / 3 - 8) / 10)));
  const gv = 8 + gray * 10;
  const dCube = (cube[0] - r) ** 2 + (cube[1] - g) ** 2 + (cube[2] - b) ** 2;
  const dGray = (gv - r) ** 2 + (gv - g) ** 2 + (gv - b) ** 2;
  return dGray < dCube ? 232 + gray : 16 + 36 * ri + 6 * gi + bi;
}

function sgr(fg: RGB, bg: RGB | null, mode: AnsiMode): string {
  if (mode === 'mono') return '';
  if (mode === '256') return `\x1b[38;5;${rgbTo256(fg)}${bg ? `;48;5;${rgbTo256(bg)}` : ''}m`;
  return `\x1b[38;2;${fg[0]};${fg[1]};${fg[2]}${bg ? `;48;2;${bg[0]};${bg[1]};${bg[2]}` : ''}m`;
}

/** ANSI-coloured text for terminals (cat file.ans). Each row is reset at its end. */
export function gridToAnsi(grid: Grid, theme: ThemeColors, mode: AnsiMode = 'truecolor', withBackground = false): string {
  if (mode === 'mono') return gridToText(grid);
  const out: string[] = [];
  for (let y = 0; y < grid.rows; y++) {
    let line = '';
    let cur = '';
    for (let x = 0; x < grid.cols; x++) {
      const i = y * grid.cols + x;
      const ch = cellChar(grid, i);
      const bgc = cellBg(grid, i, theme);
      const hasBg = withBackground || grid.bg[i * 4 + 3] > 0;
      if (ch === ' ' && !hasBg) {
        if (cur) {
          line += '\x1b[0m';
          cur = '';
        }
        line += ' ';
        continue;
      }
      const code = sgr(cellFg(grid, i, bgc), hasBg ? bgc : null, mode);
      if (code !== cur) {
        line += (cur ? '\x1b[0m' : '') + code;
        cur = code;
      }
      line += ch;
    }
    out.push(cur ? `${line}\x1b[0m` : line.trimEnd());
  }
  return `${out.join('\n')}\n`;
}

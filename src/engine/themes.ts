import type { RGB, Settings, ThemeId } from './types';

export interface ThemeColors {
  /** Glyph colour, 0..255. */
  fg: RGB;
  /** Screen background colour, 0..255. */
  bg: RGB;
  /** Bright accent used for highlights such as rain heads and HUD labels. */
  accent: RGB;
}

const PRESETS: Record<Exclude<ThemeId, 'custom'>, ThemeColors> = {
  green: { fg: [65, 255, 124], bg: [3, 10, 5], accent: [214, 255, 226] },
  amber: { fg: [255, 176, 0], bg: [13, 8, 0], accent: [255, 236, 190] },
  white: { fg: [230, 237, 243], bg: [11, 13, 16], accent: [255, 255, 255] },
};

export function parseHexColor(hex: string, fallback: RGB = [124, 196, 255]): RGB {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return fallback;
  let h = m[1];
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  const n = Number.parseInt(h, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function toHex([r, g, b]: RGB): string {
  return `#${[r, g, b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;
}

export function themeColors(settings: Pick<Settings, 'theme' | 'customColor'>): ThemeColors {
  if (settings.theme !== 'custom') return PRESETS[settings.theme];
  const fg = parseHexColor(settings.customColor);
  return {
    fg,
    bg: [Math.round(fg[0] * 0.04 + 3), Math.round(fg[1] * 0.04 + 3), Math.round(fg[2] * 0.04 + 4)],
    accent: [
      Math.round(fg[0] + (255 - fg[0]) * 0.75),
      Math.round(fg[1] + (255 - fg[1]) * 0.75),
      Math.round(fg[2] + (255 - fg[2]) * 0.75),
    ],
  };
}

export function cssColor([r, g, b]: RGB, alpha = 1): string {
  return alpha >= 1 ? `rgb(${r} ${g} ${b})` : `rgb(${r} ${g} ${b} / ${alpha})`;
}

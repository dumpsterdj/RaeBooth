import type { Settings, StyleId } from '../types';
import type { StyleDef } from './common';
import { blocks, braille, edges } from './dots';
import { matrix, MATRIX_GLYPHS } from './matrix';
import { classic, color } from './ramp';
import { binary, code } from './text';

export type { StyleContext, StyleDef } from './common';
export { prepareCode, toCodepoints } from './common';

export const STYLES: Record<StyleId, StyleDef> = { classic, color, matrix, code, binary, braille, blocks, edges };

export function isAnimatedStyle(id: StyleId, s: Settings): boolean {
  const a = STYLES[id].animated;
  return typeof a === 'function' ? a(s) : Boolean(a);
}

function range(from: number, to: number): number[] {
  const out: number[] = [];
  for (let cp = from; cp <= to; cp++) out.push(cp);
  return out;
}

export const BOX_GLYPHS = '─│┌┐└┘├┤┬┴┼═║╔╗╚╝';

/** Every glyph a built-in style or effect can emit; the atlas pre-renders these. */
export const BASE_GLYPHS: number[] = [
  ...range(0x20, 0x7e),
  ...range(0x2580, 0x259f),
  ...range(0x2800, 0x28ff),
  ...Array.from(MATRIX_GLYPHS),
  ...BOX_GLYPHS.split('').map((c) => c.charCodeAt(0)),
  0xb7,
  0x2022,
  0x25cf,
];

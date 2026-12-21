import { SPACE } from '../grid';
import { rand2, rand3 } from '../prng';
import { shade, type StyleDef } from './common';

const HEX = Uint16Array.from('0123456789ABCDEF'.split('').map((c) => c.charCodeAt(0)));
const BIN = Uint16Array.from([0x30, 0x31]);

/** Index into the code text for a cell: the text wraps across rows and scrolls up `speed` rows per second. */
export function codeIndex(i: number, cols: number, len: number, t: number, speed: number): number {
  const offset = speed > 0 ? Math.floor(t * speed) * cols : 0;
  return (i + offset) % len;
}

export const code: StyleDef = {
  id: 'code',
  label: 'Code',
  description: 'The subject drawn with flowing source code',
  animated: (s) => s.codeSpeed > 0,
  render(ctx, grid) {
    const { lum, cols } = ctx.frame;
    const text = ctx.code;
    const { codeSpeed, tint } = ctx.settings;
    for (let i = 0; i < lum.length; i++) {
      const l = lum[i];
      const cp = l < 0.12 ? SPACE : text[codeIndex(i, cols, text.length, ctx.time, codeSpeed)];
      if (cp === SPACE) {
        grid.glyphs[i] = SPACE;
        continue;
      }
      shade(ctx, grid, i, cp, 0.2 + 0.8 * l, tint);
    }
  },
};

export const binary: StyleDef = {
  id: 'binary',
  label: 'Binary / hex',
  description: 'Flickering 0/1 or hex digits, brightness from the image',
  animated: true,
  render(ctx, grid) {
    const { lum, cols } = ctx.frame;
    const digits = ctx.settings.binaryMode === 'hex' ? HEX : BIN;
    const t = ctx.time;
    for (let i = 0; i < lum.length; i++) {
      const l = lum[i];
      if (l < 0.1) {
        grid.glyphs[i] = SPACE;
        continue;
      }
      const c = i % cols;
      const r = (i - c) / cols;
      const rate = 0.6 + 2 * rand2(c, r);
      const d = digits[Math.floor(rand3(c, r, Math.floor(t * rate + rand2(r, c) * 5)) * digits.length)];
      shade(ctx, grid, i, d, 0.2 + 0.8 * l, ctx.settings.tint);
    }
  },
};

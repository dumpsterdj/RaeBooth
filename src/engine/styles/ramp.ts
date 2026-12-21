import { SPACE } from '../grid';
import { rampIndex, saturate, shade, type StyleDef } from './common';

export const classic: StyleDef = {
  id: 'classic',
  label: 'Classic',
  description: 'Brightness ramp in the theme colour',
  render(ctx, grid) {
    const { lum } = ctx.frame;
    const ramp = ctx.ramp;
    const n = ramp.length;
    for (let i = 0; i < lum.length; i++) {
      const l = lum[i];
      const cp = ramp[rampIndex(l, n)];
      if (cp === SPACE) {
        grid.glyphs[i] = SPACE;
        continue;
      }
      shade(ctx, grid, i, cp, 0.35 + 0.65 * l, false);
    }
  },
};

export const color: StyleDef = {
  id: 'color',
  label: 'Colour',
  description: 'Brightness ramp tinted with the source colours',
  render(ctx, grid) {
    const { lum, rgb } = ctx.frame;
    const ramp = ctx.ramp;
    const n = ramp.length;
    const s = ctx.settings.saturation;
    for (let i = 0; i < lum.length; i++) {
      const cp = ramp[rampIndex(lum[i], n)];
      grid.glyphs[i] = cp;
      if (cp !== SPACE) saturate(rgb, i * 3, s, grid.fg, i * 4, 1.15);
    }
  },
};

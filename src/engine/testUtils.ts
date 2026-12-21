import type { Settings } from './types';
import { DEFAULT_SETTINGS } from './types';
import { buildFrame, createLevelsState, type FrameData, type ToneSettings } from './frame';
import { SUB_X, SUB_Y } from './layout';

export const NEUTRAL_TONE: ToneSettings = { autoLevels: false, brightness: 0, contrast: 0, gamma: 1, invert: false };

export function makePixels(sw: number, sh: number, fn: (x: number, y: number) => [number, number, number]): Uint8ClampedArray {
  const px = new Uint8ClampedArray(sw * sh * 4);
  for (let y = 0; y < sh; y++) {
    for (let x = 0; x < sw; x++) {
      const [r, g, b] = fn(x, y);
      const p = (y * sw + x) * 4;
      px[p] = r;
      px[p + 1] = g;
      px[p + 2] = b;
      px[p + 3] = 255;
    }
  }
  return px;
}

/** Frame from a function of normalised sub-pixel coordinates. */
export function makeFrame(
  cols: number,
  rows: number,
  fn: (u: number, v: number) => [number, number, number],
  tone: ToneSettings = NEUTRAL_TONE,
): FrameData {
  const sw = cols * SUB_X;
  const sh = rows * SUB_Y;
  const px = makePixels(sw, sh, (x, y) => fn((x + 0.5) / sw, (y + 0.5) / sh));
  return buildFrame(px, cols, rows, tone, createLevelsState(), false);
}

export function settings(patch: Partial<Settings> = {}): Settings {
  return { ...structuredClone(DEFAULT_SETTINGS), autoLevels: false, contrast: 0, ...patch };
}

import { createCanvas, get2d, type Any2D } from '../engine/sampler';
import { cssColor } from '../engine/themes';
import type { RGB } from '../engine/types';
import type { PolaroidFrame } from '../state/booth';
import { drawCover, toBlob, type Picture, type Rect } from './strip';

/** Width of a Polaroid print in pixels. */
export const POLAROID_WIDTH = 1200;

/** Marker-pen handwriting, from fonts the system already has. */
export const HAND_FONT = '"Segoe Print", "Marker Felt", "Noteworthy", "Bradley Hand", "Chalkboard SE", "Ink Free", "Comic Sans MS", cursive';

export interface PolaroidLayout {
  width: number;
  height: number;
  /** The square picture. */
  image: Rect;
  /** The wide bottom margin people write on. */
  caption: Rect;
}

/** Instant film proportions: an 88 x 107 mm card with a 79 mm square picture, 6 mm top and 22 mm bottom margin. */
export function polaroidLayout(width: number): PolaroidLayout {
  const side = Math.round((width * 4.5) / 88);
  const top = Math.round((width * 6) / 88);
  const bottom = Math.round((width * 22) / 88);
  const size = width - 2 * side;
  return {
    width,
    height: top + size + bottom,
    image: { x: side, y: top, w: size, h: size },
    caption: { x: side, y: top + size, w: size, h: bottom },
  };
}

/** Where the picture sits on the print, as CSS percentages of the card. */
export function polaroidImageBox(L: PolaroidLayout = polaroidLayout(POLAROID_WIDTH)): { left: string; top: string; width: string; height: string } {
  const pct = (v: number, of: number) => `${((v / of) * 100).toFixed(3)}%`;
  return { left: pct(L.image.x, L.width), top: pct(L.image.y, L.height), width: pct(L.image.w, L.width), height: pct(L.image.h, L.height) };
}

const PAPER: Record<Exclude<PolaroidFrame, 'theme'>, RGB> = {
  white: [246, 245, 240],
  cream: [238, 228, 205],
  black: [24, 24, 26],
};

function luminance(rgb: RGB): number {
  const [r, g, b] = rgb.map((c) => ((c /= 255) <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export interface PolaroidColors {
  /** CSS colour of the card. */
  paper: string;
  /** CSS colour of the handwriting: dark marker on light cards, white paint pen on dark ones. */
  ink: string;
}

/** `accent` is the colour of the effect theme, used by the "theme" card. */
export function polaroidColors(frame: PolaroidFrame, accent: RGB): PolaroidColors {
  const rgb = frame === 'theme' ? accent : PAPER[frame];
  return { paper: cssColor(rgb), ink: luminance(rgb) > 0.36 ? 'rgb(27 31 42)' : 'rgb(246 244 238)' };
}

/** What is written under a Polaroid that has no caption. */
export function captionDate(d = new Date()): string {
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

const handFont = (px: number) => `700 ${px}px ${HAND_FONT}`;

/** Middle of the handwriting, down the bottom margin. */
const CAPTION_Y = 0.47;
/** Handwriting is never quite level (radians). */
const CAPTION_TILT = -0.022;

/** Largest handwriting that writes the caption on one line under the picture, and the squeeze still needed at the smallest size. */
export function fitCaption(g: Any2D, text: string, width = POLAROID_WIDTH): { px: number; squeeze: number } {
  const maxW = polaroidLayout(width).image.w * 0.9;
  const min = Math.round(width * 0.042);
  let px = Math.round(width * 0.075);
  g.font = handFont(px);
  let w = g.measureText(text).width;
  while (px > min && w > maxW) {
    g.font = handFont((px -= 2));
    w = g.measureText(text).width;
  }
  return { px, squeeze: w > maxW ? maxW / w : 1 };
}

let measurer: Any2D | undefined;

/** How a print writes the caption, in fractions of the card width, for previews. */
export function captionLook(text: string): { size: number; squeeze: number; y: number; tilt: number } {
  measurer ??= get2d(createCanvas(1, 1));
  const L = polaroidLayout(POLAROID_WIDTH);
  const { px, squeeze } = fitCaption(measurer, text, L.width);
  return { size: px / L.width, squeeze, y: (L.caption.y + L.caption.h * CAPTION_Y) / L.width, tilt: CAPTION_TILT };
}

/** Puts the middle square of the picture on an instant film card with a handwritten caption, as a PNG. */
export function composePolaroid(picture: Picture, style: PolaroidColors & { caption: string }, width = POLAROID_WIDTH): Promise<Blob> {
  const L = polaroidLayout(width);
  const { x, y, w, h } = L.image;
  const c = createCanvas(L.width, L.height);
  const g = get2d(c);

  // Card with slightly rounded corners and a soft light falloff.
  g.beginPath();
  g.roundRect(0, 0, L.width, L.height, Math.round(L.width * 0.012));
  g.fillStyle = style.paper;
  g.fill();
  const light = g.createLinearGradient(0, 0, L.width * 0.35, L.height);
  light.addColorStop(0, 'rgb(255 255 255 / 0.08)');
  light.addColorStop(1, 'rgb(0 0 0 / 0.07)');
  g.fillStyle = light;
  g.fill();

  drawCover(g, picture, L.image);

  // Developed film: darker corners and a faint gloss.
  const vignette = g.createRadialGradient(x + w / 2, y + h / 2, w * 0.4, x + w / 2, y + h / 2, w * 0.74);
  vignette.addColorStop(0, 'rgb(0 0 0 / 0)');
  vignette.addColorStop(1, 'rgb(0 0 0 / 0.24)');
  g.fillStyle = vignette;
  g.fillRect(x, y, w, h);
  const gloss = g.createLinearGradient(x, y, x + w, y + h);
  gloss.addColorStop(0, 'rgb(255 255 255 / 0.1)');
  gloss.addColorStop(0.42, 'rgb(255 255 255 / 0.025)');
  gloss.addColorStop(0.5, 'rgb(255 255 255 / 0)');
  g.fillStyle = gloss;
  g.fillRect(x, y, w, h);

  // The picture sits slightly below the card surface.
  const lip = Math.max(2, Math.round(w * 0.01));
  const shade = g.createLinearGradient(0, y, 0, y + lip * 2);
  shade.addColorStop(0, 'rgb(0 0 0 / 0.32)');
  shade.addColorStop(1, 'rgb(0 0 0 / 0)');
  g.fillStyle = shade;
  g.fillRect(x, y, w, lip * 2);
  const line = Math.max(1, Math.round(w * 0.0015));
  g.lineWidth = line;
  g.strokeStyle = 'rgb(0 0 0 / 0.3)';
  g.strokeRect(x - line / 2, y - line / 2, w + line, h + line);

  const text = style.caption.trim();
  if (text) {
    const { px } = fitCaption(g, text, L.width);
    g.save();
    g.translate(L.width / 2, L.caption.y + L.caption.h * CAPTION_Y);
    g.rotate(CAPTION_TILT);
    g.font = handFont(px);
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = style.ink;
    // A little bleed, like felt-tip ink soaking into the card.
    g.shadowColor = style.ink;
    g.shadowBlur = px * 0.04;
    g.fillText(text, 0, 0, w * 0.9);
    g.restore();
  }
  return toBlob(c);
}

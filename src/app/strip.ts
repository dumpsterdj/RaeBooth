import { createCanvas, get2d, type AnyCanvas } from '../engine/sampler';

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface StripLayout {
  width: number;
  height: number;
  /** 1 for a classic vertical strip, 2 for a 2x2 print of portrait pictures. */
  columns: number;
  pad: number;
  cells: Rect[];
  footer: Rect;
}

/** Landscape pictures stack into a vertical film strip; portrait ones form a 2-column print so it does not get absurdly tall. */
export function stripLayout(frameW: number, frameH: number, count: number): StripLayout {
  const columns = frameW < frameH && count > 1 && count % 2 === 0 ? 2 : 1;
  const rows = Math.ceil(count / columns);
  const pad = Math.round(Math.max(frameW, frameH) * 0.045);
  const gap = Math.round(pad * 0.6);
  const footerH = Math.round(pad * 2.6);
  const cells: Rect[] = [];
  for (let i = 0; i < count; i++) {
    const c = i % columns;
    const r = Math.floor(i / columns);
    cells.push({ x: pad + c * (frameW + gap), y: pad + r * (frameH + gap), w: frameW, h: frameH });
  }
  const width = pad * 2 + columns * frameW + (columns - 1) * gap;
  const top = pad + rows * frameH + (rows - 1) * gap;
  return { width, height: top + footerH, columns, pad, cells, footer: { x: 0, y: top, w: width, h: footerH } };
}

export interface StripText {
  /** CSS colour of the title. */
  accent: string;
  title: string;
  subtitle: string;
}

export type Picture = CanvasImageSource & { width: number; height: number };

const FONT = '"JetBrains Mono", "Cascadia Mono", Consolas, ui-monospace, monospace';

/** Fills the rectangle with the middle of the picture (like CSS object-fit: cover). */
export function drawCover(g: ReturnType<typeof get2d>, img: Picture, r: Rect): void {
  const k = Math.max(r.w / img.width, r.h / img.height);
  const sw = r.w / k;
  const sh = r.h / k;
  g.drawImage(img, (img.width - sw) / 2, (img.height - sh) / 2, sw, sh, r.x, r.y, r.w, r.h);
}

export function toBlob(c: AnyCanvas): Promise<Blob> {
  if ('convertToBlob' in c) return c.convertToBlob({ type: 'image/png' });
  return new Promise((resolve, reject) => c.toBlob((b) => (b ? resolve(b) : reject(new Error('encoding failed'))), 'image/png'));
}

/** Lays the pictures out on a dark film strip with sprocket holes and a caption, as a PNG. */
export function composeStrip(frames: readonly Picture[], text: StripText): Promise<Blob> {
  const L = stripLayout(frames[0].width, frames[0].height, frames.length);
  const c = createCanvas(L.width, L.height);
  const g = get2d(c);
  const shade = g.createLinearGradient(0, 0, L.width, L.height);
  shade.addColorStop(0, '#111419');
  shade.addColorStop(1, '#08090b');
  g.fillStyle = shade;
  g.fillRect(0, 0, L.width, L.height);

  if (L.columns === 1) {
    const w = Math.max(2, Math.round(L.pad * 0.3));
    const h = Math.max(2, Math.round(L.pad * 0.46));
    g.fillStyle = '#1d2128';
    for (let y = L.pad; y + h <= L.footer.y - L.pad * 0.3; y += Math.round(L.pad * 0.95)) {
      for (const x of [(L.pad - w) / 2, L.width - (L.pad + w) / 2]) {
        g.beginPath();
        g.roundRect(x, y, w, h, w * 0.25);
        g.fill();
      }
    }
  }

  frames.forEach((f, i) => {
    const r = L.cells[i];
    drawCover(g, f, r);
    g.strokeStyle = 'rgb(255 255 255 / 0.1)';
    g.lineWidth = Math.max(1, Math.round(L.pad * 0.04));
    g.strokeRect(r.x + g.lineWidth / 2, r.y + g.lineWidth / 2, r.w - g.lineWidth, r.h - g.lineWidth);
  });

  const cx = L.width / 2;
  const cy = L.footer.y + L.footer.h * 0.46;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = `700 ${Math.round(L.pad * 0.62)}px ${FONT}`;
  g.fillStyle = text.accent;
  g.fillText(text.title, cx, cy - L.pad * 0.36, L.width - L.pad * 2);
  g.font = `400 ${Math.round(L.pad * 0.4)}px ${FONT}`;
  g.fillStyle = 'rgb(226 232 240 / 0.55)';
  g.fillText(text.subtitle, cx, cy + L.pad * 0.42, L.width - L.pad * 2);
  return toBlob(c);
}

import { createCanvas, get2d, type Any2D, type AnyCanvas } from '../sampler';

export const FONT_FAMILY = '"JetBrains Mono", "Cascadia Mono", Consolas, "Yu Gothic", "MS Gothic", monospace';
const MISSING = 0xffff;

export async function ensureFontLoaded(): Promise<void> {
  if (typeof document === 'undefined' || !document.fonts) return;
  try {
    await Promise.all([document.fonts.load('32px "JetBrains Mono"'), document.fonts.load('bold 32px "JetBrains Mono"')]);
  } catch {
    // Fall back to whatever monospace font is available.
  }
}

/**
 * White-on-transparent glyph atlas. Block, braille and box-drawing glyphs are drawn procedurally so they tile
 * seamlessly; everything else uses the monospace font. Slot 0 is always a space.
 */
export class GlyphAtlas {
  readonly cellW: number;
  readonly cellH: number;
  readonly perRow: number;
  rows: number;
  count = 0;
  canvas: AnyCanvas;
  /** Incremented whenever the canvas content changes. */
  version = 0;
  private ctx: Any2D;
  private readonly lut = new Uint16Array(65536).fill(MISSING);
  private readonly fontPx: number;
  private readonly maxRows: number;

  constructor(cellW: number, cellH: number, initial: Iterable<number>, maxTexture = 4096) {
    this.cellW = Math.max(2, Math.round(cellW));
    this.cellH = Math.max(4, Math.round(cellH));
    this.perRow = Math.max(8, Math.min(64, Math.floor(maxTexture / this.cellW)));
    this.maxRows = Math.max(1, Math.floor(maxTexture / this.cellH));
    const list = Array.from(initial);
    this.rows = Math.min(this.maxRows, Math.ceil((list.length + 1) / this.perRow) + 1);
    this.canvas = createCanvas(this.perRow * this.cellW, this.rows * this.cellH);
    this.ctx = get2d(this.canvas);
    this.fontPx = Math.max(4, Math.min(this.cellH * 0.86, this.cellW / 0.6));
    this.add(0x20);
    for (const cp of list) this.add(cp);
  }

  get width(): number {
    return this.canvas.width;
  }

  get height(): number {
    return this.canvas.height;
  }

  /** Atlas slot for a code point, rasterising it on first use. */
  indexOf(cp: number): number {
    const v = this.lut[cp];
    return v !== MISSING ? v : this.add(cp);
  }

  private add(cp: number): number {
    const existing = this.lut[cp];
    if (existing !== MISSING) return existing;
    if (this.count >= this.perRow * this.rows) {
      if (this.rows >= this.maxRows) {
        const q = this.lut[0x3f];
        this.lut[cp] = q !== MISSING ? q : 0;
        return this.lut[cp];
      }
      this.grow();
    }
    const slot = this.count++;
    this.lut[cp] = slot;
    this.draw(cp, slot);
    this.version++;
    return slot;
  }

  private grow(): void {
    const rows = Math.min(this.maxRows, this.rows * 2);
    const next = createCanvas(this.perRow * this.cellW, rows * this.cellH);
    const ctx = get2d(next);
    ctx.drawImage(this.canvas, 0, 0);
    this.canvas = next;
    this.ctx = ctx;
    this.rows = rows;
  }

  private draw(cp: number, slot: number): void {
    if (cp === 0x20 || cp === 0x2800) return;
    const { cellW: w, cellH: h, ctx } = this;
    const ox = (slot % this.perRow) * w;
    const oy = Math.floor(slot / this.perRow) * h;
    ctx.save();
    ctx.beginPath();
    ctx.rect(ox, oy, w, h);
    ctx.clip();
    ctx.translate(ox, oy);
    ctx.fillStyle = '#fff';
    if (!drawProcedural(ctx, cp, w, h)) {
      const ch = String.fromCharCode(cp);
      ctx.font = `${this.fontPx}px ${FONT_FAMILY}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'alphabetic';
      const mw = ctx.measureText(ch).width;
      if (mw > w * 1.05) {
        // Squeeze wide fallback glyphs (e.g. CJK) into the cell.
        ctx.translate(w / 2, 0);
        ctx.scale(w / mw, 1);
        ctx.translate(-w / 2, 0);
      }
      ctx.fillText(ch, w / 2, h / 2 + this.fontPx * 0.36);
    }
    ctx.restore();
  }
}

function rect(ctx: Any2D, x: number, y: number, w: number, h: number): void {
  const x0 = Math.round(x);
  const y0 = Math.round(y);
  ctx.fillRect(x0, y0, Math.round(x + w) - x0, Math.round(y + h) - y0);
}

const QUAD_BITS: Record<number, number> = {
  0x2596: 4,
  0x2597: 8,
  0x2598: 1,
  0x2599: 1 | 4 | 8,
  0x259a: 1 | 8,
  0x259b: 1 | 2 | 4,
  0x259c: 1 | 2 | 8,
  0x259d: 2,
  0x259e: 2 | 4,
  0x259f: 2 | 4 | 8,
};

// Box drawing arms: up, right, down, left.
const BOX: Record<number, [number, number, number, number]> = {
  0x2500: [0, 1, 0, 1],
  0x2502: [1, 0, 1, 0],
  0x250c: [0, 1, 1, 0],
  0x2510: [0, 0, 1, 1],
  0x2514: [1, 1, 0, 0],
  0x2518: [1, 0, 0, 1],
  0x251c: [1, 1, 1, 0],
  0x2524: [1, 0, 1, 1],
  0x252c: [0, 1, 1, 1],
  0x2534: [1, 1, 0, 1],
  0x253c: [1, 1, 1, 1],
};

const BRAILLE_DOTS: [number, number, number][] = [
  [0, 0, 0x01],
  [0, 1, 0x02],
  [0, 2, 0x04],
  [1, 0, 0x08],
  [1, 1, 0x10],
  [1, 2, 0x20],
  [0, 3, 0x40],
  [1, 3, 0x80],
];

/** Draws block, braille and box glyphs in a w×h cell at the origin; returns false for other code points. */
export function drawProcedural(ctx: Any2D, cp: number, w: number, h: number): boolean {
  if (cp >= 0x2800 && cp <= 0x28ff) {
    const bits = cp - 0x2800;
    const r = Math.max(0.6, Math.min(w / 2, h / 4) * 0.36);
    for (const [cx, cy, bit] of BRAILLE_DOTS) {
      if (!(bits & bit)) continue;
      ctx.beginPath();
      ctx.arc((cx + 0.5) * (w / 2), (cy + 0.5) * (h / 4), r, 0, Math.PI * 2);
      ctx.fill();
    }
    return true;
  }
  if (cp >= 0x2580 && cp <= 0x259f) {
    if (cp === 0x2580) rect(ctx, 0, 0, w, h / 2);
    else if (cp <= 0x2588) {
      const f = (cp - 0x2580) / 8;
      rect(ctx, 0, h * (1 - f), w, h * f);
    } else if (cp <= 0x258f) rect(ctx, 0, 0, (w * (0x2590 - cp)) / 8, h);
    else if (cp === 0x2590) rect(ctx, w / 2, 0, w / 2, h);
    else if (cp <= 0x2593) {
      ctx.globalAlpha = (cp - 0x2590) * 0.25;
      rect(ctx, 0, 0, w, h);
      ctx.globalAlpha = 1;
    } else if (cp === 0x2594) rect(ctx, 0, 0, w, h / 8);
    else if (cp === 0x2595) rect(ctx, (w * 7) / 8, 0, w / 8, h);
    else {
      const q = QUAD_BITS[cp] ?? 0;
      if (q & 1) rect(ctx, 0, 0, w / 2, h / 2);
      if (q & 2) rect(ctx, w / 2, 0, w / 2, h / 2);
      if (q & 4) rect(ctx, 0, h / 2, w / 2, h / 2);
      if (q & 8) rect(ctx, w / 2, h / 2, w / 2, h / 2);
    }
    return true;
  }
  const box = BOX[cp];
  if (box) {
    const t = Math.max(1, Math.round(w / 7));
    const cx = Math.floor(w / 2 - t / 2);
    const cy = Math.floor(h / 2 - t / 2);
    const [u, r, d, l] = box;
    if (u) ctx.fillRect(cx, 0, t, cy + t);
    if (d) ctx.fillRect(cx, cy, t, h - cy);
    if (l) ctx.fillRect(0, cy, cx + t, t);
    if (r) ctx.fillRect(cx, cy, w - cx, t);
    return true;
  }
  return false;
}

/** Atlas cell height for a given on-screen cell height, quantised so small resizes reuse the atlas. */
export function atlasCellHeight(screenCellH: number): number {
  const h = Math.min(96, Math.max(8, screenCellH));
  return Math.round(Math.pow(1.15, Math.round(Math.log(h) / Math.log(1.15))));
}

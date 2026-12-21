import { FLAG_SOURCE, type Grid } from '../grid';
import { createCanvas, get2d, type Any2D, type AnyCanvas } from '../sampler';
import { BASE_GLYPHS } from '../styles';
import { atlasCellHeight, GlyphAtlas } from './atlas';
import { crtUniforms, gridUsesSource, type GridRenderer, type RenderOptions, type SourceImage } from './types';

/** Draws a source image using the output→source UV transform (handles cover/contain and mirroring). */
export function drawSource(ctx: Any2D, s: SourceImage, W: number, H: number): void {
  const [ax, ay, bx, by] = s.xform;
  if (ax === 0 || ay === 0) return;
  const x0 = (-bx / ax) * W;
  const x1 = ((1 - bx) / ax) * W;
  const y0 = (-by / ay) * H;
  const y1 = ((1 - by) / ay) * H;
  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.translate(x0, y0);
  ctx.scale((x1 - x0) / s.width, (y1 - y0) / s.height);
  ctx.drawImage(s.image, 0, 0, s.width, s.height);
  ctx.restore();
}

/** Fallback renderer for browsers without WebGL2: glyph stamps tinted via compositing, approximate CRT. */
export class Canvas2DRenderer implements GridRenderer {
  readonly kind = 'canvas2d' as const;
  readonly canvas: HTMLCanvasElement | OffscreenCanvas;
  private readonly ctx: Any2D;
  private atlas: GlyphAtlas | null = null;
  private layer: AnyCanvas | null = null;
  private layerCtx: Any2D | null = null;
  private small: AnyCanvas | null = null;
  private smallCtx: Any2D | null = null;
  private smallImg: ImageData | null = null;
  private scan: AnyCanvas | null = null;

  constructor(canvas: HTMLCanvasElement | OffscreenCanvas) {
    this.canvas = canvas;
    this.ctx = get2d(canvas);
  }

  resize(width: number, height: number): void {
    const w = Math.max(1, Math.round(width));
    const h = Math.max(1, Math.round(height));
    if (this.canvas.width !== w) this.canvas.width = w;
    if (this.canvas.height !== h) this.canvas.height = h;
  }

  private smallImage(cols: number, rows: number): ImageData {
    if (!this.small || this.small.width !== cols || this.small.height !== rows || !this.smallImg) {
      this.small = createCanvas(cols, rows);
      this.smallCtx = get2d(this.small);
      this.smallImg = this.smallCtx.createImageData(cols, rows);
    }
    return this.smallImg;
  }

  render(grid: Grid, o: RenderOptions): void {
    const { cols, rows } = grid;
    const W = this.canvas.width;
    const H = this.canvas.height;
    const cw = W / cols;
    const chh = H / rows;
    const ctx = this.ctx;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';

    // Backgrounds: one pixel per cell, scaled up without smoothing.
    const img = this.smallImage(cols, rows);
    const d = img.data;
    const tb = o.theme.bg;
    const n = cols * rows;
    for (let i = 0; i < n; i++) {
      const p = i * 4;
      const a = grid.bg[p + 3] / 255;
      d[p] = tb[0] + (grid.bg[p] - tb[0]) * a;
      d[p + 1] = tb[1] + (grid.bg[p + 1] - tb[1]) * a;
      d[p + 2] = tb[2] + (grid.bg[p + 2] - tb[2]) * a;
      d[p + 3] = 255;
    }
    const small = this.small!;
    const sctx = this.smallCtx!;
    sctx.putImageData(img, 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(small, 0, 0, cols, rows, 0, 0, W, H);

    // Glyph coverage layer.
    const cellH = atlasCellHeight(chh);
    const cellW = Math.max(2, Math.round((cellH * cw) / chh));
    if (!this.atlas || this.atlas.cellH !== cellH || Math.abs(this.atlas.cellW - cellW) > 1) {
      this.atlas = new GlyphAtlas(cellW, cellH, BASE_GLYPHS);
    }
    const atlas = this.atlas;
    if (!this.layer || this.layer.width !== W || this.layer.height !== H) {
      this.layer = createCanvas(W, H);
      this.layerCtx = get2d(this.layer);
    }
    const lctx = this.layerCtx!;
    lctx.globalCompositeOperation = 'source-over';
    lctx.clearRect(0, 0, W, H);
    lctx.imageSmoothingEnabled = true;
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        const i = y * cols + x;
        const cp = grid.glyphs[i];
        if (cp === 0x20 || cp === 0x2800 || grid.fg[i * 4 + 3] === 0 || grid.flags[i] & FLAG_SOURCE) continue;
        const slot = atlas.indexOf(cp);
        lctx.drawImage(
          atlas.canvas,
          (slot % atlas.perRow) * atlas.cellW,
          Math.floor(slot / atlas.perRow) * atlas.cellH,
          atlas.cellW,
          atlas.cellH,
          x * cw,
          y * chh,
          cw,
          chh,
        );
      }
    }
    for (let i = 0; i < n; i++) {
      const p = i * 4;
      d[p] = grid.fg[p];
      d[p + 1] = grid.fg[p + 1];
      d[p + 2] = grid.fg[p + 2];
      d[p + 3] = grid.fg[p + 3];
    }
    sctx.putImageData(img, 0, 0);
    lctx.globalCompositeOperation = 'source-in';
    lctx.imageSmoothingEnabled = false;
    lctx.drawImage(small, 0, 0, cols, rows, 0, 0, W, H);
    lctx.globalCompositeOperation = 'source-over';
    ctx.drawImage(this.layer, 0, 0);

    const source = o.source ?? null;
    if (source && gridUsesSource(grid)) {
      ctx.save();
      ctx.beginPath();
      for (let y = 0; y < rows; y++) {
        let x = 0;
        while (x < cols) {
          if (!(grid.flags[y * cols + x] & FLAG_SOURCE)) {
            x++;
            continue;
          }
          const start = x;
          while (x < cols && grid.flags[y * cols + x] & FLAG_SOURCE) x++;
          ctx.rect(Math.floor(start * cw), Math.floor(y * chh), Math.ceil((x - start) * cw) + 1, Math.ceil(chh) + 1);
        }
      }
      ctx.clip();
      ctx.fillStyle = `rgb(${tb[0]} ${tb[1]} ${tb[2]})`;
      ctx.fillRect(0, 0, W, H);
      drawSource(ctx, source, W, H);
      ctx.restore();
    }

    const split = o.split ?? -1;
    if (source && split >= 0) {
      const sx = split * W;
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, sx, H);
      ctx.clip();
      ctx.fillStyle = `rgb(${tb[0]} ${tb[1]} ${tb[2]})`;
      ctx.fillRect(0, 0, W, H);
      drawSource(ctx, source, W, H);
      ctx.restore();
      const a = o.theme.accent;
      ctx.fillStyle = `rgb(${a[0]} ${a[1]} ${a[2]})`;
      ctx.fillRect(Math.round(sx) - 1, 0, 3, H);
    }

    const crt = crtUniforms(o.crt, o.reducedMotion);
    if (crt.on) this.crt(crt.scan, crt.vignette, W, H);
  }

  private crt(scan: number, vignette: number, W: number, H: number): void {
    const ctx = this.ctx;
    if (scan > 0) {
      const period = Math.max(2, Math.round(H / 380));
      if (!this.scan || this.scan.height !== period * 2) {
        this.scan = createCanvas(1, period * 2);
        const s = get2d(this.scan);
        s.fillStyle = '#000';
        s.fillRect(0, period, 1, period);
      }
      const pattern = ctx.createPattern(this.scan, 'repeat');
      if (pattern) {
        ctx.globalAlpha = 0.35 * scan;
        ctx.fillStyle = pattern;
        ctx.fillRect(0, 0, W, H);
        ctx.globalAlpha = 1;
      }
    }
    if (vignette > 0) {
      const g = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.35, W / 2, H / 2, Math.hypot(W, H) / 2);
      g.addColorStop(0, 'rgba(0,0,0,0)');
      g.addColorStop(1, `rgba(0,0,0,${0.75 * vignette})`);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
    }
  }

  dispose(): void {
    this.atlas = null;
    this.layer = null;
    this.small = null;
  }
}

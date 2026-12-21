import { fitRect, SUB_X, SUB_Y } from './layout';
import type { Fit } from './types';

export type AnyCanvas = HTMLCanvasElement | OffscreenCanvas;
export type Any2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

export function createCanvas(width: number, height: number): AnyCanvas {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(width, height);
  const c = document.createElement('canvas');
  c.width = width;
  c.height = height;
  return c;
}

export function get2d(canvas: AnyCanvas, readback = false): Any2D {
  const ctx = canvas.getContext('2d', readback ? { willReadFrequently: true } : undefined) as Any2D | null;
  if (!ctx) throw new Error('Canvas 2D is not available');
  return ctx;
}

/** Draw a source into a destination box with cover/contain and optional mirroring; letterbox stays black. */
export function drawFitted(
  ctx: Any2D,
  src: CanvasImageSource,
  srcW: number,
  srcH: number,
  dstW: number,
  dstH: number,
  fit: Fit,
  mirror: boolean,
): void {
  const r = fitRect(srcW, srcH, dstW, dstH, fit);
  ctx.save();
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, dstW, dstH);
  if (mirror) {
    ctx.translate(dstW, 0);
    ctx.scale(-1, 1);
  }
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(src, r.sx, r.sy, r.sw, r.sh, r.dx, r.dy, r.dw, r.dh);
  ctx.restore();
}

/** Downsamples a source to the sub-pixel grid used by the engine. */
export class Sampler {
  private canvas: AnyCanvas | null = null;
  private ctx: Any2D | null = null;
  private stage: AnyCanvas | null = null;
  private stageCtx: Any2D | null = null;

  sample(src: CanvasImageSource, srcW: number, srcH: number, cols: number, rows: number, fit: Fit, mirror: boolean): Uint8ClampedArray {
    const w = cols * SUB_X;
    const h = rows * SUB_Y;
    if (!this.canvas || this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas = createCanvas(w, h);
      this.ctx = get2d(this.canvas, true);
    }
    const ctx = this.ctx!;
    // Large reductions alias badly in one step; halve through an intermediate canvas first.
    const r = fitRect(srcW, srcH, w, h, fit);
    const reduction = Math.min(r.sw / Math.max(1, r.dw), r.sh / Math.max(1, r.dh));
    if (reduction > 4) {
      const iw = Math.max(1, Math.round(srcW / (reduction / 2)));
      const ih = Math.max(1, Math.round(srcH / (reduction / 2)));
      if (!this.stage || this.stage.width !== iw || this.stage.height !== ih) {
        this.stage = createCanvas(iw, ih);
        this.stageCtx = get2d(this.stage);
      }
      const sctx = this.stageCtx!;
      sctx.imageSmoothingEnabled = true;
      sctx.imageSmoothingQuality = 'high';
      sctx.drawImage(src, 0, 0, iw, ih);
      drawFitted(ctx, this.stage, iw, ih, w, h, fit, mirror);
    } else {
      drawFitted(ctx, src, srcW, srcH, w, h, fit, mirror);
    }
    return ctx.getImageData(0, 0, w, h).data;
  }
}

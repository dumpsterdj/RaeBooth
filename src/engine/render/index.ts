import { Canvas2DRenderer } from './canvas2d';
import type { GridRenderer } from './types';
import { WebGLRenderer } from './webgl';

export type { GridRenderer, RenderOptions, SourceImage } from './types';
export { ensureFontLoaded, FONT_FAMILY } from './atlas';
export { drawSource } from './canvas2d';

export interface CreateRendererOptions {
  /** Use an OffscreenCanvas (exports) instead of a DOM canvas (preview). */
  offscreen?: boolean;
  /** Keep the drawing buffer so the canvas can be read after compositing. */
  preserve?: boolean;
  prefer?: 'auto' | 'webgl2' | 'canvas2d';
}

function makeCanvas(offscreen: boolean): HTMLCanvasElement | OffscreenCanvas {
  if (offscreen && typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(1, 1);
  const c = document.createElement('canvas');
  c.width = 1;
  c.height = 1;
  return c;
}

export function createRenderer(opts: CreateRendererOptions = {}): GridRenderer {
  const offscreen = Boolean(opts.offscreen);
  if (opts.prefer !== 'canvas2d') {
    const r = WebGLRenderer.create(makeCanvas(offscreen), { preserve: opts.preserve });
    if (r) return r;
  }
  return new Canvas2DRenderer(makeCanvas(offscreen));
}

import type { Grid } from '../grid';
import type { ThemeColors } from '../themes';
import type { CrtSettings } from '../types';

export interface SourceImage {
  image: TexImageSource & CanvasImageSource;
  width: number;
  height: number;
  /** Output UV → source UV as [scaleX, scaleY, offsetX, offsetY]. */
  xform: [number, number, number, number];
  /** Same value means the pixels did not change (skip re-upload). Omit for live sources. */
  version?: number;
}

export interface RenderOptions {
  theme: ThemeColors;
  crt: CrtSettings | null;
  time: number;
  reducedMotion?: boolean;
  source?: SourceImage | null;
  /** Compare split 0..1 (left shows the original), or < 0 for off. */
  split?: number;
}

export interface GridRenderer {
  readonly kind: 'webgl2' | 'canvas2d';
  readonly canvas: HTMLCanvasElement | OffscreenCanvas;
  resize(width: number, height: number): void;
  render(grid: Grid, opts: RenderOptions): void;
  dispose(): void;
}

export function gridUsesSource(grid: Grid): boolean {
  const f = grid.flags;
  for (let i = 0; i < f.length; i++) if (f[i] & 1) return true;
  return false;
}

/** Effective CRT strengths; master intensity 0.5 means "as configured", 1 doubles them. */
export function crtUniforms(crt: CrtSettings | null, reducedMotion = false) {
  const k = crt && crt.enabled ? Math.min(2, crt.intensity * 2) : 0;
  const f = (v: number) => Math.min(1, Math.max(0, v * k));
  return {
    on: k > 0,
    scan: f(crt?.scanlines ?? 0),
    glow: f(crt?.glow ?? 0),
    curve: f(crt?.curvature ?? 0),
    aberr: f(crt?.aberration ?? 0),
    vignette: f(crt?.vignette ?? 0),
    noise: f(crt?.noise ?? 0),
    flicker: reducedMotion ? 0 : f(crt?.flicker ?? 0),
  };
}

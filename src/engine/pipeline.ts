import { applyBackground } from './background';
import { applyAudio } from './effects/audio';
import { applyHud, applyOverlay } from './effects/overlay';
import { applyReveal, revealActive } from './effects/reveal';
import { boostRegions, buildFrame, computeEdges, createLevelsState, type FrameData, type LevelsState } from './frame';
import { ensureGrid, type Grid } from './grid';
import { gridDims } from './layout';
import { Sampler } from './sampler';
import { isAnimatedStyle, prepareCode, STYLES, toCodepoints, type StyleContext } from './styles';
import { themeColors } from './themes';
import type { Detection, Fit, Settings, StyleId, VisionFrame } from './types';
import defaultCodeSource from './frame.ts?raw';

export interface VisionRequest {
  source: CanvasImageSource;
  srcW: number;
  srcH: number;
  fit: Fit;
  mirror: boolean;
  frameAspect: number;
  cols: number;
  rows: number;
  /** Monotonic clock for MediaPipe VIDEO mode. */
  timeMs: number;
  /** Video or webcam: results may be throttled and smoothed over time. */
  live: boolean;
  /** Identifies the source frame on live media (e.g. the video time); a repeated key is not analysed again. */
  frameKey?: number;
  needMask: boolean;
  needFaces: boolean;
  needObjects: boolean;
}

export interface VisionProvider {
  /** Latest result mapped to grid cells, or null when nothing is available yet. */
  analyze(req: VisionRequest): VisionFrame | null;
}

export interface AudioProvider {
  at(t: number): { level: number; hit: number };
}

export interface PipelineInput {
  source: CanvasImageSource;
  srcW: number;
  srcH: number;
  settings: Settings;
  /** Effect time in seconds. */
  time: number;
  /** Output frame aspect (width / height). */
  frameAspect: number;
  /** Video or webcam: smooth levels over time. */
  temporal: boolean;
  /** Still image: sampling and analysis are cached while nothing relevant changes. */
  still?: boolean;
  /** Changes whenever the still source or its vision results change (invalidates the still cache). */
  sourceVersion?: number;
  vision?: VisionProvider | null;
  visionClockMs?: number;
  /** See VisionRequest.frameKey. */
  visionKey?: number;
  audio?: AudioProvider | null;
  reducedMotion?: boolean;
}

export interface PipelineTimings {
  sample: number;
  vision: number;
  style: number;
  effects: number;
  total: number;
}

export const DEFAULT_CODE = defaultCodeSource;

export function needsVision(s: Settings): { mask: boolean; faces: boolean; objects: boolean } {
  if (!s.ai.enabled) return { mask: false, faces: false, objects: false };
  return { mask: s.ai.bg !== 'keep', faces: s.ai.faceBoost || s.ai.hud, objects: s.ai.hud };
}

/** Whether the output changes with time (drives the render loop for still images). */
export function isAnimated(s: Settings, t: number): boolean {
  if (isAnimatedStyle(s.style, s)) return true;
  if (s.ai.enabled && s.ai.bg !== 'keep' && (s.ai.bg === 'rain' || s.ai.bg === 'code' || (s.ai.bg === 'style' && isAnimatedStyle(s.ai.bgStyle, s)))) return true;
  if (revealActive(s.reveal, t)) return true;
  if (s.overlay.text.trim() && s.overlay.speed > 0) {
    const n = s.overlay.text.trim().length;
    if (t < 0.15 + n / s.overlay.speed + 2.5) return true;
  }
  return false;
}

export class Pipeline {
  private readonly sampler = new Sampler();
  private levels: LevelsState = createLevelsState();
  frame: FrameData | null = null;
  grid: Grid | null = null;
  private alt: Grid | null = null;
  private stillKey = '';
  private codeKey: string | null = null;
  private code: Uint16Array = prepareCode(defaultCodeSource);
  private rampKey = '';
  private ramp: Uint16Array = toCodepoints(' .:-=+*#%@');
  vision: VisionFrame | null = null;
  timings: PipelineTimings = { sample: 0, vision: 0, style: 0, effects: 0, total: 0 };

  /** Forget temporal state (new media). */
  reset(): void {
    this.levels = createLevelsState();
    this.stillKey = '';
    this.vision = null;
  }

  run(input: PipelineInput): Grid {
    const t0 = performance.now();
    const s = input.settings;
    const { cols, rows } = gridDims(s.cols, input.frameAspect);
    const theme = themeColors(s);
    const need = needsVision(s);

    const key = [cols, rows, s.fit, s.mirror, s.autoLevels, s.brightness, s.contrast, s.gamma, s.invert, s.ai.enabled, s.ai.faceBoost, s.ai.bg, s.ai.hud, input.sourceVersion ?? 0].join('|');
    const cached = input.still && key === this.stillKey && this.frame !== null;
    let tVision = 0;
    if (!cached) {
      const px = this.sampler.sample(input.source, input.srcW, input.srcH, cols, rows, s.fit, s.mirror);
      this.frame = buildFrame(px, cols, rows, s, this.levels, input.temporal, this.frame);
      const tv = performance.now();
      this.vision = null;
      if (input.vision && (need.mask || need.faces || need.objects)) {
        this.vision = input.vision.analyze({
          source: input.source,
          srcW: input.srcW,
          srcH: input.srcH,
          fit: s.fit,
          mirror: s.mirror,
          frameAspect: input.frameAspect,
          cols,
          rows,
          timeMs: input.visionClockMs ?? performance.now(),
          live: input.temporal,
          frameKey: input.visionKey,
          needMask: need.mask,
          needFaces: need.faces,
          needObjects: need.objects,
        });
      }
      const v = this.vision;
      if (v?.mask && v.mask.length === cols * rows) this.frame.mask = v.mask;
      if (s.ai.enabled && s.ai.faceBoost && v?.faces.length) boostRegions(this.frame, v.faces);
      tVision = performance.now() - tv;
      this.stillKey = input.still ? key : '';
    }
    const frame = this.frame!;
    const t1 = performance.now();

    if (this.rampKey !== s.ramp) {
      this.rampKey = s.ramp;
      this.ramp = toCodepoints(s.ramp.length >= 2 ? s.ramp : ' .:-=+*#%@');
    }
    if (this.codeKey !== s.codeText) {
      this.codeKey = s.codeText;
      this.code = prepareCode(s.codeText.trim() ? s.codeText : defaultCodeSource);
    }

    const grid = ensureGrid(this.grid, cols, rows);
    this.grid = grid;
    grid.bg.fill(0);
    grid.flags.fill(0);
    const ctx: StyleContext = { frame, settings: s, theme, time: input.time, ramp: this.ramp, code: this.code };
    this.renderStyle(s.style, ctx, grid);

    if (s.ai.enabled && frame.mask && s.ai.bg !== 'keep') {
      let alt: Grid | null = null;
      const altStyle: StyleId | null = s.ai.bg === 'rain' ? 'matrix' : s.ai.bg === 'code' ? 'code' : s.ai.bg === 'style' ? s.ai.bgStyle : null;
      if (altStyle) {
        alt = ensureGrid(this.alt, cols, rows);
        this.alt = alt;
        alt.bg.fill(0);
        alt.flags.fill(0);
        this.renderStyle(altStyle, ctx, alt);
      }
      applyBackground(grid, frame.mask, s.ai.bg, alt);
    }
    const t2 = performance.now();

    if (input.audio && s.audio.reactive) {
      const a = input.audio.at(input.time);
      applyAudio(grid, a.level, a.hit, s.audio.amount, input.time, !input.reducedMotion);
    }
    if (s.ai.enabled && s.ai.hud && this.vision) {
      const dets: Detection[] = [...this.vision.objects, ...this.vision.faces];
      applyHud(grid, dets, theme);
    }
    applyReveal(grid, s.reveal, input.time, theme, !input.reducedMotion);
    if (s.overlay.text.trim()) applyOverlay(grid, s.overlay, input.time, theme);
    const t3 = performance.now();

    this.timings = {
      sample: t1 - t0 - tVision,
      vision: tVision,
      style: t2 - t1,
      effects: t3 - t2,
      total: t3 - t0,
    };
    return grid;
  }

  private renderStyle(id: StyleId, ctx: StyleContext, grid: Grid): void {
    const style = STYLES[id];
    if (style.needsEdges) computeEdges(ctx.frame);
    style.render(ctx, grid);
  }
}

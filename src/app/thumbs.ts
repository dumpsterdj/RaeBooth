import { sourceTransform } from '../engine/layout';
import { Pipeline } from '../engine/pipeline';
import { ensureFontLoaded } from '../engine/render';
import { Canvas2DRenderer } from '../engine/render/canvas2d';
import { gridUsesSource } from '../engine/render/types';
import { createCanvas } from '../engine/sampler';
import { isAnimatedStyle } from '../engine/styles';
import { themeColors } from '../engine/themes';
import type { Settings, StyleId } from '../engine/types';
import { sampleImage } from '../sources/media';
import { useApp, useSettings } from '../state/store';
import { controller, type CurrentSource } from './controller';

/**
 * Live previews for the effect picker: every style renders the current picture (or the sample when nothing is open)
 * into its own small canvas. One slot is redrawn per tick, and only when something it depends on changed.
 */

const COLS = 40;
const TICK_MS = 70;

interface Slot {
  id: StyleId;
  canvas: HTMLCanvasElement;
  pipeline: Pipeline;
  key: string;
}

const slots: Slot[] = [];
const objectIds = new WeakMap<object, number>();
const reducedMotion = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;
let nextObjectId = 1;
let cursor = 0;
let timer = 0;
let fontReady = false;
let disabled = false;
let renderer: Canvas2DRenderer | null = null;
let sample: CurrentSource | null = null;
let settingsKey = '';
let settingsSeen: Settings | null = null;
/** Bumped whenever the previewed frame changes (new media, or a paused video seeks), so still caches resample. */
let frameVersion = 0;
let frameSeen = '';

function objectId(o: object): number {
  let id = objectIds.get(o);
  if (!id) objectIds.set(o, (id = nextObjectId++));
  return id;
}

function source(): CurrentSource {
  const src = controller.currentSource();
  if (src) return src;
  if (!sample) {
    const m = sampleImage(640, 360);
    sample = { source: m.image, srcW: m.width, srcH: m.height };
  }
  return sample;
}

function isLive(): boolean {
  const m = controller.media;
  if (m?.kind === 'webcam') return useApp.getState().playing;
  if (m?.kind === 'video') return !m.video.paused;
  return false;
}

/** The thumbnail ignores the chosen style and density, so changing those does not redraw every preview. */
function lookKey(s: Settings): string {
  if (s !== settingsSeen) {
    settingsSeen = s;
    settingsKey = JSON.stringify({ ...s, style: '', cols: 0, showStats: false });
  }
  return settingsKey;
}

function thumbSettings(s: Settings, id: StyleId): Settings {
  return {
    ...s,
    style: id,
    cols: COLS,
    fit: 'cover',
    showStats: false,
    ai: { ...s.ai, enabled: false },
    reveal: { ...s.reveal, mode: 'none' },
    overlay: { ...s.overlay, text: '' },
    audio: { ...s.audio, reactive: false },
    crt: { ...s.crt, enabled: false },
  };
}

function draw(slot: Slot, src: CurrentSource, base: Settings, still: boolean, version: number): void {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = Math.round(slot.canvas.clientWidth * dpr);
  const h = Math.round(slot.canvas.clientHeight * dpr);
  if (!w || !h) return;
  if (slot.canvas.width !== w) slot.canvas.width = w;
  if (slot.canvas.height !== h) slot.canvas.height = h;
  renderer ??= new Canvas2DRenderer(createCanvas(w, h));
  renderer.resize(w, h);
  const s = thumbSettings(base, slot.id);
  const grid = slot.pipeline.run({
    source: src.source,
    srcW: src.srcW,
    srcH: src.srcH,
    settings: s,
    time: controller.effectTime(),
    frameAspect: w / h,
    temporal: false,
    still,
    sourceVersion: version,
    reducedMotion: reducedMotion?.matches ?? false,
  });
  const image = gridUsesSource(grid)
    ? { image: src.source as TexImageSource & CanvasImageSource, width: src.srcW, height: src.srcH, xform: sourceTransform(src.srcW, src.srcH, w, h, 'cover', s.mirror) }
    : null;
  renderer.render(grid, { theme: themeColors(s), crt: null, time: performance.now() / 1000, source: image, split: -1 });
  slot.canvas.getContext('2d')?.drawImage(renderer.canvas, 0, 0);
}

function tick(): void {
  if (!slots.length || !fontReady || disabled || document.hidden || useApp.getState().job) return;
  const src = source();
  if (src.source instanceof HTMLVideoElement && src.source.readyState < 2) return;
  const s = useSettings.getState().settings;
  const live = isLive();
  const m = controller.media;
  const id = objectId(src.source as object);
  const frame = m?.kind === 'video' ? `${id}@${m.video.currentTime}` : String(id);
  if (frame !== frameSeen) {
    frameSeen = frame;
    frameVersion++;
  }
  const animate = !(reducedMotion?.matches ?? false);
  for (let n = 0; n < slots.length; n++) {
    const slot = slots[(cursor + n) % slots.length];
    const key = `${lookKey(s)}|${frame}|${slot.canvas.clientWidth}x${slot.canvas.clientHeight}`;
    const moving = animate && (live || isAnimatedStyle(slot.id, s));
    if (!moving && slot.key === key) continue;
    cursor = (cursor + n + 1) % slots.length;
    try {
      draw(slot, src, s, !live, frameVersion);
      slot.key = key;
    } catch (err) {
      disabled = true;
      console.warn('effect previews are unavailable', err);
    }
    return;
  }
}

/** Registers (or with null, removes) the preview canvas of a style. */
export function attachThumb(id: StyleId, canvas: HTMLCanvasElement | null): void {
  const i = slots.findIndex((s) => s.id === id);
  if (canvas) {
    if (i >= 0) Object.assign(slots[i], { canvas, key: '' });
    else slots.push({ id, canvas, pipeline: new Pipeline(), key: '' });
    if (!timer) {
      void ensureFontLoaded()
        .catch(() => undefined)
        .then(() => (fontReady = true));
      timer = window.setInterval(tick, TICK_MS);
    }
  } else if (i >= 0) {
    slots.splice(i, 1);
    if (!slots.length && timer) {
      clearInterval(timer);
      timer = 0;
    }
  }
}

import { MediaPipeVision } from '../engine/ai/vision';
import { envelopeHit, envelopeLevel } from '../engine/effects/audio';
import type { GifWorkerIn, GifWorkerOut } from '../engine/export/gif.worker';
import { buildPlayer } from '../engine/export/player';
import { gridToAnsi, gridToHtml, gridToText } from '../engine/export/text';
import type { Grid } from '../engine/grid';
import { gridDims, outputSize, scaleToLong, sourceTransform, type Size } from '../engine/layout';
import { isAnimated, needsVision, Pipeline, type AudioProvider } from '../engine/pipeline';
import { createRenderer, type GridRenderer, type SourceImage } from '../engine/render';
import { gridUsesSource } from '../engine/render/types';
import { createCanvas, get2d } from '../engine/sampler';
import { themeColors } from '../engine/themes';
import type { Settings } from '../engine/types';
import type { LoadedMedia, VideoMedia } from '../sources/media';
import { log, useApp, useExportOptions, useSettings, type ExportOptions, type LiveCapture } from '../state/store';
import { controller, fmtTime, type CurrentSource } from './controller';

export type ExportKind = 'png' | 'txt' | 'html' | 'ans' | 'video' | 'gif' | 'player';

export const EXPORT_KINDS: { id: ExportKind; label: string; hint: string }[] = [
  { id: 'png', label: 'PNG image', hint: 'current frame, high resolution' },
  { id: 'txt', label: 'Text', hint: 'plain characters (.txt)' },
  { id: 'html', label: 'HTML', hint: 'coloured characters you can open in a browser' },
  { id: 'ans', label: 'ANSI', hint: 'coloured text for terminals: cat file.ans' },
  { id: 'video', label: 'Video', hint: 'MP4/WebM; webcam records until you stop' },
  { id: 'gif', label: 'GIF', hint: 'small looping animation' },
  { id: 'player', label: 'Terminal player', hint: 'script that plays it in a real terminal' },
];

class Cancelled extends Error {
  constructor() {
    super('cancelled');
  }
}

interface JobControl {
  cancelled: boolean;
  onCancel: (() => void) | null;
}

/** Receives a finished export; `download` saves it, the photo booth keeps it in its gallery instead. */
export type FileSink = (blob: Blob, filename: string) => void;

export function fmtBytes(n: number): string {
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

export function download(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener';
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  log('ok', `saved ${filename} (${fmtBytes(blob.size)})`);
}

function baseName(): string {
  const m = controller.media;
  const style = useSettings.getState().settings.style;
  const raw = m?.kind === 'webcam' ? 'webcam' : (m?.name ?? 'terminal');
  const stem = raw.replace(/\.[^.]+$/, '').replace(/[^\w.-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 60) || 'terminal';
  return `${stem}-${style}`;
}

export function canvasToBlob(canvas: HTMLCanvasElement | OffscreenCanvas, type: string): Promise<Blob> {
  if ('convertToBlob' in canvas) return canvas.convertToBlob({ type });
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('encoding failed'))), type));
}

function sourceImage(src: CurrentSource, size: Size, s: Settings, still: boolean): SourceImage {
  return {
    image: src.source as TexImageSource & CanvasImageSource,
    width: src.srcW,
    height: src.srcH,
    xform: sourceTransform(src.srcW, src.srcH, size.width, size.height, s.fit, s.mirror),
    version: still ? 1 : undefined,
  };
}

/** Pipeline (+ optional renderer) independent from the live preview. */
class OfflineFrames {
  readonly pipeline = new Pipeline();
  readonly renderer: GridRenderer | null = null;
  private analysedStill = false;

  constructor(
    private readonly s: Settings,
    private readonly frameAspect: number,
    private readonly size: Size | null,
    private readonly vision: MediaPipeVision | null,
    private readonly audio: AudioProvider | null,
  ) {
    if (size) {
      this.renderer = createRenderer({ offscreen: true, preserve: true });
      this.renderer.resize(size.width, size.height);
    }
  }

  /** Analyse the frame with the vision models (once for a still), then render it. */
  async frame(src: CurrentSource, time: number, still: boolean): Promise<Grid> {
    const v = this.vision;
    if (v && !v.auto && !(still && this.analysedStill)) {
      const need = needsVision(this.s);
      const { cols, rows } = gridDims(this.s.cols, this.frameAspect);
      await v.infer({
        source: src.source,
        srcW: src.srcW,
        srcH: src.srcH,
        fit: this.s.fit,
        mirror: this.s.mirror,
        frameAspect: this.frameAspect,
        cols,
        rows,
        timeMs: time * 1000,
        live: !still,
        needMask: need.mask,
        needFaces: need.faces,
        needObjects: need.objects,
      });
      this.analysedStill = still;
    }
    return this.render(src, time, still);
  }

  /** Render without waiting for the models (live capture uses the latest results). */
  render(src: CurrentSource, time: number, still: boolean): Grid {
    const grid = this.pipeline.run({
      source: src.source,
      srcW: src.srcW,
      srcH: src.srcH,
      settings: this.s,
      time,
      frameAspect: this.frameAspect,
      temporal: !still,
      still,
      sourceVersion: 1,
      vision: this.vision,
      audio: this.audio,
    });
    if (this.renderer && this.size) {
      const source = gridUsesSource(grid) ? sourceImage(src, this.size, this.s, still) : null;
      this.renderer.render(grid, { theme: themeColors(this.s), crt: this.s.crt, time, source, split: -1 });
    }
    return grid;
  }

  dispose(): void {
    this.renderer?.dispose();
    this.vision?.dispose();
  }
}

/** A separate vision instance for an export; `live` captures (webcam) schedule inference themselves. */
async function exportVision(s: Settings, live = false): Promise<MediaPipeVision | null> {
  const need = needsVision(s);
  if (!need.mask && !need.faces && !need.objects) return null;
  const v = new MediaPipeVision({}, { auto: live });
  v.hd = s.ai.hd;
  await v.prepare(need);
  return v;
}

function envelopeAudio(s: Settings, offset: number): AudioProvider | null {
  const env = controller.audioEnvelope;
  if (!s.audio.reactive || !env) return null;
  return { at: (t) => ({ level: envelopeLevel(env, t + offset), hit: envelopeHit(env, t + offset) }) };
}

function frameSize(src: CurrentSource, s: Settings, long: number): Size {
  return scaleToLong(outputSize(s.aspect, src.srcW, src.srcH), long);
}

/** Whether a still image changes over a clip of the given length. */
function animatedOver(s: Settings, seconds: number): boolean {
  for (let t = 0; t <= seconds; t += 0.25) if (isAnimated(s, t)) return true;
  return s.crt.enabled && s.crt.intensity > 0 && (s.crt.noise > 0 || s.crt.flicker > 0);
}

// ───────────────────────── job handling ─────────────────────────

function setJob(label: string, progress: number, ctl: JobControl, live?: LiveCapture): void {
  useApp.getState().set({
    job: {
      label,
      progress,
      live,
      cancel: () => {
        ctl.cancelled = true;
        ctl.onCancel?.();
      },
    },
  });
}

async function runJob(label: string, fn: (ctl: JobControl) => Promise<void>): Promise<void> {
  if (useApp.getState().job) {
    log('warn', 'an export is already running; wait for it or cancel it first');
    return;
  }
  if (!controller.media) {
    log('warn', 'nothing to export; open a file, the sample or the webcam first');
    return;
  }
  const ctl: JobControl = { cancelled: false, onCancel: null };
  setJob(label, -1, ctl);
  const t0 = performance.now();
  try {
    await fn(ctl);
    if (ctl.cancelled) log('info', `${label} stopped`);
    else log('info', `${label} took ${((performance.now() - t0) / 1000).toFixed(1)} s`);
  } catch (err) {
    if (err instanceof Cancelled || ctl.cancelled) log('info', `${label} cancelled`);
    else {
      console.error(err);
      log('error', `${label} failed: ${String((err as Error)?.message ?? err)}`);
    }
  } finally {
    useApp.getState().set({ job: null });
  }
}

const tick = () => new Promise<void>((r) => setTimeout(r, 0));

// ───────────────────────── still exports ─────────────────────────

/**
 * Redraws the frame currently on screen at export quality (long side in pixels) and hands the canvas to `use`.
 * The frame is taken synchronously, so the result matches the moment of the call. Returns null when nothing is shown.
 */
export async function withFrame<T>(long: number, use: (canvas: HTMLCanvasElement | OffscreenCanvas) => T | Promise<T>): Promise<T | null> {
  const grid = controller.grid;
  const src = controller.currentSource();
  if (!grid || !src) return null;
  const s = useSettings.getState().settings;
  const size = frameSize(src, s, long);
  const r = createRenderer({ offscreen: true, preserve: true });
  try {
    r.resize(size.width, size.height);
    const still = controller.media?.kind === 'image';
    const source = gridUsesSource(grid) ? sourceImage(src, size, s, still) : null;
    r.render(grid, { theme: themeColors(s), crt: s.crt, time: controller.effectTime(), source, split: -1 });
    return await use(r.canvas);
  } finally {
    r.dispose();
  }
}

export async function exportPng(): Promise<void> {
  const blob = await withFrame(useExportOptions.getState().options.pngLong, (c) => canvasToBlob(c, 'image/png'));
  if (!blob) return void log('warn', 'nothing to export yet');
  download(blob, `${baseName()}.png`);
}

export function frameText(kind: 'txt' | 'html' | 'ans', grid: Grid | null = controller.grid): string | null {
  if (!grid) return null;
  const s = useSettings.getState().settings;
  const theme = themeColors(s);
  if (kind === 'txt') return gridToText(grid);
  if (kind === 'html') return gridToHtml(grid, theme, `${baseName()} | RaeBooth`);
  return gridToAnsi(grid, theme, useExportOptions.getState().options.ansi);
}

export function exportText(kind: 'txt' | 'html' | 'ans'): void {
  const text = frameText(kind);
  if (text === null) return void log('warn', 'nothing to export yet');
  const type = kind === 'html' ? 'text/html;charset=utf-8' : 'text/plain;charset=utf-8';
  download(new Blob([text], { type }), `${baseName()}.${kind}`);
}

export async function copyText(): Promise<void> {
  const text = frameText('txt');
  if (text === null) return void log('warn', 'nothing to copy yet');
  try {
    await navigator.clipboard.writeText(text);
    log('ok', `copied ${text.split('\n').length - 1} lines of text to the clipboard`);
  } catch {
    log('error', 'clipboard access was denied');
  }
}

// ───────────────────────── video ─────────────────────────

export function exportVideo(out: FileSink = download): Promise<void> {
  const m = controller.media;
  if (m?.kind === 'webcam') return runJob('webcam recording', (ctl) => recordWebcam(ctl, out));
  return runJob('video export', async (ctl) => {
    const release = controller.hold();
    controller.pause();
    try {
      if (m?.kind === 'video') await convertVideo(m, ctl, out);
      else await imageClip(ctl, out);
    } finally {
      release();
    }
  });
}

async function pickVideoCodec(format: ExportOptions['videoFormat'], size: Size) {
  const mb = await import('mediabunny');
  const list: import('mediabunny').VideoCodec[] = format === 'mp4' ? ['avc', 'hevc', 'vp9', 'av1'] : ['vp9', 'vp8', 'av1'];
  const codec = await mb.getFirstEncodableVideoCodec(list, { width: size.width, height: size.height });
  if (!codec) throw new Error(`this browser cannot encode ${format.toUpperCase()} video at ${size.width}x${size.height}; try the other format or a smaller size`);
  return codec;
}

async function convertVideo(m: VideoMedia, ctl: JobControl, out: FileSink): Promise<void> {
  const mb = await import('mediabunny');
  const s = useSettings.getState().settings;
  const o = useExportOptions.getState().options;
  const [a, b] = useApp.getState().trim;
  const src0 = controller.currentSource(m)!;
  const size = frameSize(src0, s, o.videoLong);
  const codec = await pickVideoCodec(o.videoFormat, size);
  const audioCodec = o.keepAudio
    ? await mb.getFirstEncodableAudioCodec(o.videoFormat === 'mp4' ? ['aac', 'opus'] : ['opus', 'vorbis'])
    : null;
  if (o.keepAudio && !audioCodec) log('warn', 'no audio encoder available; exporting without sound');
  setJob('loading models', -1, ctl);
  const vision = await exportVision(s);
  const frames = new OfflineFrames(s, controller.frameAspect(), size, vision, envelopeAudio(s, a));
  const input = new mb.Input({ formats: mb.ALL_FORMATS, source: new mb.BlobSource(m.file) });
  const output = new mb.Output({
    format: o.videoFormat === 'mp4' ? new mb.Mp4OutputFormat({ fastStart: 'in-memory' }) : new mb.WebMOutputFormat(),
    target: new mb.BufferTarget(),
  });
  try {
    const conversion = await mb.Conversion.init({
      input,
      output,
      trim: { start: a, end: b > a ? b : undefined },
      video: {
        codec,
        quality: mb.QUALITY_HIGH,
        forceTranscode: true,
        processedWidth: size.width,
        processedHeight: size.height,
        // Timestamps here are already relative to the trim start.
        process: async (sample) => {
          const img = sample.toCanvasImageSource();
          await frames.frame({ source: img, srcW: sample.displayWidth, srcH: sample.displayHeight }, Math.max(0, sample.timestamp), false);
          return frames.renderer!.canvas;
        },
      },
      audio: audioCodec ? { codec: audioCodec, quality: mb.QUALITY_HIGH } : { discard: true },
      showWarnings: false,
    });
    if (!conversion.isValid) {
      const reasons = conversion.discardedTracks.map((d) => `${d.track.type}: ${d.reason}`).join(', ');
      throw new Error(`the file cannot be converted (${reasons || 'unsupported'})`);
    }
    for (const d of conversion.discardedTracks) if (d.track.type === 'audio' && audioCodec) log('warn', `audio track dropped (${d.reason})`);
    ctl.onCancel = () => void conversion.cancel();
    conversion.onProgress = (p) => setJob(`rendering ${codec.toUpperCase()} ${size.width}x${size.height}`, p, ctl);
    await conversion.execute();
    if (ctl.cancelled) return;
    const buf = (output.target as InstanceType<typeof mb.BufferTarget>).buffer;
    if (!buf) throw new Error('no output was produced');
    out(new Blob([buf], { type: o.videoFormat === 'mp4' ? 'video/mp4' : 'video/webm' }), `${baseName()}.${o.videoFormat}`);
  } finally {
    input.dispose();
    frames.dispose();
  }
}

async function imageClip(ctl: JobControl, out: FileSink): Promise<void> {
  const mb = await import('mediabunny');
  const s = useSettings.getState().settings;
  const o = useExportOptions.getState().options;
  const src = controller.currentSource()!;
  const size = frameSize(src, s, o.videoLong);
  const codec = await pickVideoCodec(o.videoFormat, size);
  setJob('loading models', -1, ctl);
  const vision = await exportVision(s);
  const frames = new OfflineFrames(s, controller.frameAspect(), size, vision, null);
  const fps = 30;
  const n = Math.max(1, Math.round(o.clipSeconds * fps));
  const output = new mb.Output({
    format: o.videoFormat === 'mp4' ? new mb.Mp4OutputFormat({ fastStart: 'in-memory' }) : new mb.WebMOutputFormat(),
    target: new mb.BufferTarget(),
  });
  const video = new mb.CanvasSource(frames.renderer!.canvas, { codec, quality: mb.QUALITY_HIGH });
  output.addVideoTrack(video, { frameRate: fps });
  try {
    await output.start();
    for (let i = 0; i < n; i++) {
      if (ctl.cancelled) throw new Cancelled();
      const t = i / fps;
      await frames.frame(src, t, true);
      await video.add(t, 1 / fps);
      if (i % 5 === 0) setJob(`rendering ${o.clipSeconds}s clip ${size.width}x${size.height}`, i / n, ctl);
    }
    video.close();
    await output.finalize();
    const buf = (output.target as InstanceType<typeof mb.BufferTarget>).buffer;
    if (!buf) throw new Error('no output was produced');
    out(new Blob([buf], { type: o.videoFormat === 'mp4' ? 'video/mp4' : 'video/webm' }), `${baseName()}.${o.videoFormat}`);
  } catch (err) {
    if (output.state !== 'finalized' && output.state !== 'canceled') await output.cancel().catch(() => undefined);
    throw err;
  } finally {
    frames.dispose();
  }
}

const RECORDER_TYPES = ['video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'];

async function recordWebcam(ctl: JobControl, out: FileSink): Promise<void> {
  const canvas = controller.canvas;
  const media = controller.media;
  if (!(canvas instanceof HTMLCanvasElement) || typeof canvas.captureStream !== 'function' || typeof MediaRecorder === 'undefined') {
    throw new Error('this browser cannot record the preview');
  }
  useApp.getState().set({ compare: -1 });
  const stream = canvas.captureStream(30);
  controller.liveMic?.stream.getAudioTracks().forEach((t) => stream.addTrack(t));
  const mime = RECORDER_TYPES.find((t) => MediaRecorder.isTypeSupported(t)) ?? '';
  const rec = new MediaRecorder(stream, { mimeType: mime || undefined, videoBitsPerSecond: 8_000_000 });
  const chunks: Blob[] = [];
  rec.ondataavailable = (e) => {
    if (e.data.size) chunks.push(e.data);
  };
  const stopped = new Promise<void>((resolve) => (rec.onstop = () => resolve()));
  const stop = () => {
    if (rec.state !== 'inactive') rec.stop();
  };
  ctl.onCancel = stop;
  const MAX = 120;
  const t0 = performance.now();
  rec.start(1000);
  log('info', `recording the webcam (max ${MAX / 60} min); press Stop to save${controller.liveMic ? ', with microphone audio' : ''}`);
  setJob(`recording ${fmtTime(0)} (Stop saves)`, 0, ctl, { elapsed: 0, limit: MAX });
  const timer = setInterval(() => {
    const el = (performance.now() - t0) / 1000;
    setJob(`recording ${fmtTime(el)} (Stop saves)`, el / MAX, ctl, { elapsed: el, limit: MAX });
    if (el >= MAX || controller.media !== media) stop();
  }, 250);
  try {
    await stopped;
  } finally {
    clearInterval(timer);
    stream.getVideoTracks().forEach((t) => t.stop());
  }
  ctl.cancelled = false;
  const type = rec.mimeType || mime || 'video/webm';
  if (!chunks.length) throw new Error('nothing was recorded');
  out(new Blob(chunks, { type: type.split(';')[0] }), `${baseName()}.${type.includes('mp4') ? 'mp4' : 'webm'}`);
}

// ───────────────────────── frame sources for GIF / player ─────────────────────────

interface FrameCallback {
  (src: CurrentSource, t: number, index: number, total: number): void | Promise<void>;
}

/** Feeds decoded frames at a fixed rate from a video file (sync callback per frame). */
async function eachVideoFrame(m: VideoMedia, fps: number, maxSeconds: number, ctl: JobControl, cb: FrameCallback): Promise<void> {
  const mb = await import('mediabunny');
  const [a, b0] = useApp.getState().trim;
  const b = Math.min(b0 > a ? b0 : m.duration, a + maxSeconds);
  const times: number[] = [];
  for (let t = a; t < b - 1e-6; t += 1 / fps) times.push(t);
  if (!times.length) times.push(a);
  const input = new mb.Input({ formats: mb.ALL_FORMATS, source: new mb.BlobSource(m.file) });
  try {
    const track = await input.getPrimaryVideoTrack();
    if (!track || !(await track.canDecode())) throw new Error('this browser cannot decode the video track');
    const sink = new mb.VideoSampleSink(track);
    let i = 0;
    for await (const sample of sink.samplesAtTimestamps(times)) {
      if (ctl.cancelled) {
        sample?.close();
        throw new Cancelled();
      }
      if (sample) {
        try {
          await cb({ source: sample.toCanvasImageSource(), srcW: sample.displayWidth, srcH: sample.displayHeight }, times[i] - a, i, times.length);
        } finally {
          sample.close();
        }
      }
      i++;
    }
  } finally {
    input.dispose();
  }
}

/** Renders a still image over time (a single frame when nothing animates). */
async function eachImageFrame(seconds: number, fps: number, s: Settings, ctl: JobControl, cb: FrameCallback): Promise<void> {
  const src = controller.currentSource()!;
  const n = animatedOver(s, seconds) ? Math.max(1, Math.round(seconds * fps)) : 1;
  for (let i = 0; i < n; i++) {
    if (ctl.cancelled) throw new Cancelled();
    await cb(src, i / fps, i, n);
    if (i % 4 === 3) await tick();
  }
}

/** Captures live webcam frames at a fixed rate until stopped or the limit is reached. */
function eachLiveFrame(fps: number, maxSeconds: number, ctl: JobControl, label: string, cb: (info: { canvas: HTMLCanvasElement | OffscreenCanvas; src: CurrentSource; t: number }) => void): Promise<number> {
  return new Promise((resolve) => {
    const media = controller.media;
    let count = 0;
    let t0 = -1;
    let next = 0;
    const done = () => {
      off();
      resolve(count);
    };
    ctl.onCancel = done;
    setJob(`${label} ${fmtTime(0)} (Stop saves)`, 0, ctl, { elapsed: 0, limit: maxSeconds });
    const off = controller.onFrame(({ canvas, now }) => {
      if (t0 < 0) t0 = now;
      const el = (now - t0) / 1000;
      if (el >= maxSeconds || controller.media !== media) return done();
      if (el + 1e-3 < next) return;
      next += 1 / fps;
      const src = controller.currentSource();
      if (!src) return done();
      cb({ canvas, src, t: el });
      count++;
      setJob(`${label} ${fmtTime(el)} (Stop saves)`, el / maxSeconds, ctl, { elapsed: el, limit: maxSeconds });
    });
  });
}

// ───────────────────────── GIF ─────────────────────────

class GifWriter {
  private worker = new Worker(new URL('../engine/export/gif.worker.ts', import.meta.url), { type: 'module' });
  private inflight = 0;
  private waiters: (() => void)[] = [];
  private result: Promise<Uint8Array>;
  frames = 0;

  constructor() {
    this.result = new Promise((resolve, reject) => {
      this.worker.onmessage = (e: MessageEvent<GifWorkerOut>) => {
        const m = e.data;
        if (m.type === 'ack') {
          this.inflight--;
          this.waiters.shift()?.();
        } else if (m.type === 'done') resolve(m.bytes);
        else reject(new Error(m.message));
      };
      this.worker.onerror = (e) => reject(new Error(e.message || 'GIF worker failed'));
    });
    this.result.catch(() => undefined);
  }

  async add(data: Uint8ClampedArray, width: number, height: number, delay: number): Promise<void> {
    while (this.inflight >= 3) await new Promise<void>((r) => this.waiters.push(r));
    this.post(data, width, height, delay);
  }

  /** Non-blocking variant for live capture (drops nothing; the queue may grow briefly). */
  post(data: Uint8ClampedArray, width: number, height: number, delay: number): void {
    this.inflight++;
    this.frames++;
    const msg: GifWorkerIn = { type: 'frame', data, width, height, delay };
    this.worker.postMessage(msg, [data.buffer]);
  }

  finish(): Promise<Uint8Array> {
    this.worker.postMessage({ type: 'finish' } satisfies GifWorkerIn);
    return this.result;
  }

  terminate(): void {
    this.worker.terminate();
  }
}

export function exportGif(out: FileSink = download): Promise<void> {
  return runJob('GIF export', async (ctl) => {
    const m = controller.media as LoadedMedia;
    const s = useSettings.getState().settings;
    const o = useExportOptions.getState().options;
    const src0 = controller.currentSource()!;
    const size = frameSize(src0, s, o.gifLong);
    const delay = 1000 / o.gifFps;
    const readCanvas = createCanvas(size.width, size.height);
    const read = get2d(readCanvas, true);
    const grab = (canvas: CanvasImageSource) => {
      read.clearRect(0, 0, size.width, size.height);
      read.drawImage(canvas, 0, 0, size.width, size.height);
      return read.getImageData(0, 0, size.width, size.height).data;
    };
    const gif = new GifWriter();
    try {
      if (m.kind === 'webcam') {
        await eachLiveFrame(o.gifFps, o.gifSeconds, ctl, 'recording GIF', ({ canvas }) => gif.post(grab(canvas), size.width, size.height, delay));
        ctl.cancelled = false;
      } else {
        const release = controller.hold();
        controller.pause();
        setJob('loading models', -1, ctl);
        const vision = await exportVision(s);
        const frames = new OfflineFrames(s, controller.frameAspect(), size, vision, m.kind === 'video' ? envelopeAudio(s, useApp.getState().trim[0]) : null);
        try {
          const render: FrameCallback = async (src, t, i, n) => {
            await frames.frame(src, t, m.kind === 'image');
            await gif.add(grab(frames.renderer!.canvas), size.width, size.height, delay);
            setJob(`encoding GIF ${size.width}x${size.height}`, (i + 1) / n, ctl);
          };
          if (m.kind === 'video') await eachVideoFrame(m, o.gifFps, o.gifSeconds, ctl, render);
          else await eachImageFrame(o.gifSeconds, o.gifFps, s, ctl, render);
        } finally {
          frames.dispose();
          release();
        }
      }
      if (!gif.frames) throw new Error('no frames were captured');
      setJob('finishing GIF', -1, ctl);
      const bytes = await gif.finish();
      out(new Blob([bytes as Uint8Array<ArrayBuffer>], { type: 'image/gif' }), `${baseName()}.gif`);
    } finally {
      gif.terminate();
    }
  });
}

// ───────────────────────── terminal player ─────────────────────────

function playerFrame(grid: Grid, s: Settings, color: boolean): string {
  const text = color ? gridToAnsi(grid, themeColors(s), 'truecolor') : gridToText(grid);
  return text
    .replace(/\n$/, '')
    .split('\n')
    .map((l) => `${l}\x1b[K`)
    .join('\n');
}

export function exportPlayer(): Promise<void> {
  return runJob('terminal player export', async (ctl) => {
    const m = controller.media as LoadedMedia;
    const base = useSettings.getState().settings;
    const o = useExportOptions.getState().options;
    const s: Settings = { ...base, cols: o.playerCols };
    const maxSeconds = o.playerColor ? 30 : 60;
    const out: string[] = [];
    let dims = { cols: 0, rows: 0 };
    const keep = (grid: Grid) => {
      dims = { cols: grid.cols, rows: grid.rows };
      out.push(playerFrame(grid, s, o.playerColor));
    };
    setJob('loading models', -1, ctl);
    const vision = await exportVision(s, m.kind === 'webcam');
    const audio = m.kind === 'video' ? envelopeAudio(s, useApp.getState().trim[0]) : null;
    const frames = new OfflineFrames(s, controller.frameAspect(), null, vision, audio);
    try {
      if (m.kind === 'webcam') {
        await eachLiveFrame(o.playerFps, maxSeconds, ctl, 'recording frames', ({ src, t }) => keep(frames.render(src, t, false)));
        ctl.cancelled = false;
      } else {
        const release = controller.hold();
        controller.pause();
        try {
          const cb: FrameCallback = async (src, t, i, n) => {
            keep(await frames.frame(src, t, m.kind === 'image'));
            if (i % 5 === 0) setJob(`rendering ${o.playerCols}-column frames`, (i + 1) / n, ctl);
          };
          if (m.kind === 'video') await eachVideoFrame(m, o.playerFps, maxSeconds, ctl, cb);
          else await eachImageFrame(o.clipSeconds, o.playerFps, s, ctl, cb);
        } finally {
          release();
        }
      }
    } finally {
      frames.dispose();
    }
    if (!out.length) throw new Error('no frames were captured');
    setJob('compressing', -1, ctl);
    const script = await buildPlayer(
      { frames: out, fps: o.playerFps, cols: dims.cols, rows: dims.rows, loop: out.length > 1, title: baseName() },
      o.playerLang,
    );
    const ext = o.playerLang === 'node' ? 'mjs' : 'py';
    download(new Blob([script], { type: 'text/plain;charset=utf-8' }), `${baseName()}.play.${ext}`);
    log('info', `run it with: ${o.playerLang === 'node' ? 'node' : 'python'} ${baseName()}.play.${ext}  (terminal at least ${dims.cols}x${dims.rows})`);
  });
}

export function runExport(kind: ExportKind): Promise<void> {
  switch (kind) {
    case 'png':
      return exportPng();
    case 'txt':
    case 'html':
    case 'ans':
      exportText(kind);
      return Promise.resolve();
    case 'video':
      return exportVideo();
    case 'gif':
      return exportGif();
    case 'player':
      return exportPlayer();
  }
}

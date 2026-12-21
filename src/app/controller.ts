import { analyzeScene, recommendStyle, type SceneStats } from '../engine/ai/scene';
import { MediaPipeVision, type ModelStatus, type VisionModel } from '../engine/ai/vision';
import { envelopeHit, envelopeLevel, LiveAudioGate, type AudioEnvelope } from '../engine/effects/audio';
import type { Grid } from '../engine/grid';
import { aspectRatio, containSize, gridDims, sourceTransform } from '../engine/layout';
import { isAnimated, Pipeline, type AudioProvider } from '../engine/pipeline';
import { createRenderer, ensureFontLoaded, type GridRenderer, type SourceImage } from '../engine/render';
import { gridUsesSource } from '../engine/render/types';
import { createCanvas, get2d, type AnyCanvas } from '../engine/sampler';
import { themeColors, toHex } from '../engine/themes';
import type { Settings } from '../engine/types';
import {
  classifyFile,
  listCameras,
  loadImage,
  loadVideo,
  openMicrophone,
  openWebcam,
  releaseMedia,
  sampleImage,
  type LoadedMedia,
} from '../sources/media';
import { log, useApp, useSettings } from '../state/store';
import { analyzeAudio, LiveMic } from './audio';

/** Long side cap of the preview canvas in device pixels. */
const MAX_CANVAS_LONG = 2560;

export interface MountTargets {
  /** Flexible area the preview is fitted into (observed for size changes). */
  viewport: HTMLElement;
  /** Element sized to the output frame (holds the canvas and overlays). */
  stage: HTMLElement;
  /** Empty element the canvas is appended to. */
  canvasHost: HTMLElement;
}

export interface FrameInfo {
  grid: Grid;
  canvas: HTMLCanvasElement | OffscreenCanvas;
  /** Effect time in seconds. */
  time: number;
  /** rAF timestamp in milliseconds. */
  now: number;
}

export type FrameListener = (info: FrameInfo) => void;

export interface CurrentSource {
  source: CanvasImageSource;
  srcW: number;
  srcH: number;
}

const reducedMotionQuery = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const pct = (v: number) => `${Math.round(v * 100)}%`;

function fmtBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

export function fmtTime(t: number): string {
  if (!Number.isFinite(t) || t < 0) t = 0;
  const m = Math.floor(t / 60);
  const s = t - m * 60;
  return `${m}:${s.toFixed(1).padStart(4, '0')}`;
}

class Controller {
  readonly pipeline = new Pipeline();
  readonly vision = new MediaPipeVision({
    onStatus: (m, s, d) => this.onVisionStatus(m, s, d),
    onResult: () => {
      this.sourceVersion++;
      this.dirty = true;
    },
  });
  private renderer: GridRenderer | null = null;
  private ready: Promise<void> | null = null;
  private targets: MountTargets | null = null;
  private observer: ResizeObserver | null = null;
  private viewW = 0;
  private viewH = 0;
  private raf = 0;
  private dirty = true;
  private _media: LoadedMedia | null = null;
  /** Bumped whenever a still source or its vision results change. */
  private sourceVersion = 1;
  private clock0 = performance.now();
  private lastVideoTime = -1;
  private lastGrid: Grid | null = null;
  private lastRenderAt = 0;
  private frozen: AnyCanvas | null = null;
  private envelope: AudioEnvelope | null = null;
  private mic: LiveMic | null = null;
  private micPending = false;
  private gate = new LiveAudioGate();
  private mirrorBeforeWebcam: boolean | null = null;
  private analysisToken = 0;
  private listeners = new Set<FrameListener>();
  private holds = 0;
  private fpsFrames = 0;
  private fpsT0 = 0;
  private timeAt = 0;
  private lastError = '';
  private videoCleanup: (() => void) | null = null;

  get media(): LoadedMedia | null {
    return this._media;
  }

  get canvas(): HTMLCanvasElement | OffscreenCanvas | null {
    return this.renderer?.canvas ?? null;
  }

  get grid(): Grid | null {
    return this.lastGrid;
  }

  get rendererKind(): string {
    return this.renderer?.kind ?? '';
  }

  get audioEnvelope(): AudioEnvelope | null {
    return this.envelope;
  }

  get liveMic(): LiveMic | null {
    return this.mic;
  }

  /** Attach the preview; returns a cleanup function (safe with React StrictMode double effects). */
  mount(targets: MountTargets): () => void {
    this.targets = targets;
    this.observer = new ResizeObserver((entries) => {
      const r = entries[0]?.contentRect;
      if (!r) return;
      this.viewW = r.width;
      this.viewH = r.height;
      this.layout();
    });
    this.observer.observe(targets.viewport);
    void this.init().then(() => {
      if (this.targets !== targets || !this.renderer) return;
      const c = this.renderer.canvas as HTMLCanvasElement;
      c.className = 'screen';
      targets.canvasHost.appendChild(c);
      this.layout();
    });
    cancelAnimationFrame(this.raf);
    this.raf = requestAnimationFrame(this.loop);
    return () => {
      cancelAnimationFrame(this.raf);
      this.observer?.disconnect();
      this.observer = null;
      if (this.targets === targets) this.targets = null;
      const c = this.renderer?.canvas as HTMLCanvasElement | undefined;
      if (c?.parentElement === targets.canvasHost) c.remove();
    };
  }

  private init(): Promise<void> {
    this.ready ??= (async () => {
      await ensureFontLoaded();
      this.renderer = createRenderer();
      this.vision.hd = useSettings.getState().settings.ai.hd;
      useSettings.subscribe((state, prev) => this.onSettings(state.settings, prev.settings));
      useApp.subscribe((st, prev) => {
        const v = this._media?.kind === 'video' ? this._media.video : null;
        if (st.compare !== prev.compare) this.dirty = true;
        if (st.muted !== prev.muted && v) v.muted = st.muted;
        if (st.trim !== prev.trim && v) {
          const [a, b] = st.trim;
          if (v.currentTime < a || v.currentTime > b) v.currentTime = a;
          this.dirty = true;
        }
      });
      reducedMotionQuery?.addEventListener('change', () => (this.dirty = true));
      const kind = this.renderer.kind === 'webgl2' ? 'WebGL2 + CRT shader' : 'Canvas 2D (WebGL2 unavailable)';
      log('boot', 'TerminalBasedMedia v1.0 :: media -> terminal, rendered on your device');
      log('ok', `renderer ${kind}`);
      log('ok', 'font JetBrains Mono loaded');
      log('info', 'drop a photo or video, open the webcam, or type "help"');
    })();
    return this.ready;
  }

  private onSettings(s: Settings, p: Settings): void {
    if (s === p) return;
    this.dirty = true;
    if (s.aspect !== p.aspect) this.layout();
    if (s.ai.hd !== p.ai.hd) {
      this.vision.hd = s.ai.hd;
      this.sourceVersion++;
    }
    if (s.audio.reactive !== p.audio.reactive) {
      this.syncMic();
      if (!s.audio.reactive) this.gate = new LiveAudioGate();
    }
  }

  // ───────────────────────── layout & loop ─────────────────────────

  frameAspect(): number {
    const m = this._media;
    const s = useSettings.getState().settings;
    return aspectRatio(s.aspect, m?.width ?? 16, m?.height ?? 9);
  }

  private layout(): void {
    const t = this.targets;
    const r = this.renderer;
    if (!t || !r) return;
    const box = containSize(this.frameAspect(), this.viewW, this.viewH);
    t.stage.style.width = `${Math.floor(box.width)}px`;
    t.stage.style.height = `${Math.floor(box.height)}px`;
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    let w = box.width * dpr;
    let h = box.height * dpr;
    const k = Math.min(1, MAX_CANVAS_LONG / Math.max(w, h, 1));
    w = Math.max(1, Math.round(w * k));
    h = Math.max(1, Math.round(h * k));
    if (r.canvas.width !== w || r.canvas.height !== h) {
      r.resize(w, h);
      this.dirty = true;
    }
  }

  /** Request a re-render on the next frame. */
  invalidate(): void {
    this.dirty = true;
  }

  /** Pause the live preview while an offline export runs; returns the release function. */
  hold(): () => void {
    this.holds++;
    let released = false;
    return () => {
      if (released) return;
      released = true;
      this.holds--;
      this.dirty = true;
    };
  }

  onFrame(fn: FrameListener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  currentSource(m: LoadedMedia | null = this._media): CurrentSource | null {
    if (!m) return null;
    if (m.kind === 'image') return { source: m.image, srcW: m.width, srcH: m.height };
    if (this.frozen && m.kind === 'webcam') return { source: this.frozen, srcW: this.frozen.width, srcH: this.frozen.height };
    return { source: m.video, srcW: m.video.videoWidth || m.width, srcH: m.video.videoHeight || m.height };
  }

  /** Effect time for the current frame. */
  effectTime(now = performance.now()): number {
    const m = this._media;
    if (m?.kind === 'video') return Math.max(0, m.video.currentTime - useApp.getState().trim[0]);
    return (now - this.clock0) / 1000;
  }

  readonly audioProvider: AudioProvider = {
    at: (t) => {
      const m = this._media;
      if (m?.kind === 'video' && this.envelope) {
        const abs = t + useApp.getState().trim[0];
        return { level: envelopeLevel(this.envelope, abs), hit: envelopeHit(this.envelope, abs) };
      }
      if (m?.kind === 'webcam' && this.mic) return this.gate.update(this.mic.level(), t);
      return { level: 0, hit: 0 };
    },
  };

  private loop = (now: number): void => {
    this.raf = requestAnimationFrame(this.loop);
    if (this.holds > 0 || !this.renderer || !this._media) return;
    try {
      this.frame(now);
      this.lastError = '';
    } catch (err) {
      const msg = String((err as Error)?.message ?? err);
      if (msg !== this.lastError) {
        this.lastError = msg;
        console.error(err);
        log('error', `render failed: ${msg}`);
      }
    }
  };

  private frame(now: number): void {
    const m = this._media!;
    const r = this.renderer!;
    const s = useSettings.getState().settings;
    const app = useApp.getState();
    const reduced = reducedMotionQuery?.matches ?? false;
    const src = this.currentSource(m)!;
    let changed = this.dirty;
    let still = false;
    let version: number | undefined;
    let time: number;

    if (m.kind === 'image') {
      still = true;
      version = this.sourceVersion;
      time = (now - this.clock0) / 1000;
    } else if (m.kind === 'video') {
      const v = m.video;
      this.enforceTrim(v);
      time = Math.max(0, v.currentTime - app.trim[0]);
      if (v.currentTime !== this.lastVideoTime) {
        this.lastVideoTime = v.currentTime;
        changed = true;
      }
      if (v.readyState < 2) return;
      if (now - this.timeAt > 120) {
        this.timeAt = now;
        if (Math.abs(app.currentTime - v.currentTime) > 0.01) app.set({ currentTime: v.currentTime });
      }
    } else {
      time = (now - this.clock0) / 1000;
      if (this.frozen) {
        still = true;
        version = this.sourceVersion;
      } else {
        changed = true;
        if (m.video.readyState < 2) return;
      }
    }

    const audioLive = s.audio.reactive && (m.kind === 'webcam' || (m.kind === 'video' && !m.video.paused));
    const runPipeline = changed || isAnimated(s, time) || audioLive || !this.lastGrid;
    if (!runPipeline) {
      const crtLive = s.crt.enabled && !reduced && s.crt.intensity > 0 && (s.crt.noise > 0 || s.crt.flicker > 0);
      if (!crtLive || now - this.lastRenderAt < 33) return;
    }
    this.dirty = false;

    let grid = this.lastGrid!;
    if (runPipeline) {
      grid = this.pipeline.run({
        source: src.source,
        srcW: src.srcW,
        srcH: src.srcH,
        settings: s,
        time,
        frameAspect: this.frameAspect(),
        temporal: !still,
        still,
        sourceVersion: this.sourceVersion,
        vision: s.ai.enabled ? this.vision : null,
        visionKey: m.kind === 'video' ? m.video.currentTime : undefined,
        audio: s.audio.reactive ? this.audioProvider : null,
        reducedMotion: reduced,
      });
      this.lastGrid = grid;
    }

    const split = app.compare;
    let source: SourceImage | null = null;
    if (split >= 0 || gridUsesSource(grid)) {
      source = {
        image: src.source as TexImageSource & CanvasImageSource,
        width: src.srcW,
        height: src.srcH,
        xform: sourceTransform(src.srcW, src.srcH, r.canvas.width, r.canvas.height, s.fit, s.mirror),
        version,
      };
    }
    r.render(grid, { theme: themeColors(s), crt: s.crt, time: now / 1000, reducedMotion: reduced, source, split });
    this.lastRenderAt = now;
    for (const fn of this.listeners) fn({ grid, canvas: r.canvas, time, now });

    this.fpsFrames++;
    if (now - this.fpsT0 >= 500) {
      const fps = (this.fpsFrames * 1000) / (now - this.fpsT0);
      this.fpsT0 = now;
      this.fpsFrames = 0;
      app.set({
        stats: { fps, ms: this.pipeline.timings.total, cols: grid.cols, rows: grid.rows, renderer: r.kind },
      });
    }
  }

  private enforceTrim(v: HTMLVideoElement): void {
    const { trim, loop } = useApp.getState();
    const [a, b] = trim;
    if (v.paused || b <= a) return;
    if (v.currentTime >= b - 0.02 || v.ended) {
      if (loop) {
        v.currentTime = a;
        this.clock0 = performance.now();
      } else {
        v.pause();
        v.currentTime = b;
      }
    }
  }

  // ───────────────────────── media ─────────────────────────

  async openFiles(files: Iterable<File> | ArrayLike<File>): Promise<void> {
    const list = Array.from(files as ArrayLike<File>);
    const file = list.find((f) => classifyFile(f));
    if (!file) {
      if (list.length) log('error', `unsupported file "${list[0].name}" (${list[0].type || 'unknown type'}). Use an image or a video.`);
      return;
    }
    if (list.length > 1) log('warn', `${list.length} files dropped; opening "${file.name}"`);
    await this.openFile(file);
  }

  async openFile(file: File): Promise<void> {
    const kind = classifyFile(file);
    if (!kind) {
      log('error', `unsupported file "${file.name}" (${file.type || 'unknown type'}). Use an image or a video.`);
      return;
    }
    const app = useApp.getState();
    app.set({ loading: `decoding ${file.name}` });
    log('cmd', `load "${file.name}" (${fmtBytes(file.size)})`);
    try {
      const m = kind === 'image' ? await loadImage(file, file.name) : await loadVideo(file, file.name);
      this.setMedia(m);
    } catch (err) {
      log('error', String((err as Error)?.message ?? err));
    } finally {
      useApp.getState().set({ loading: null });
    }
  }

  openSample(): void {
    log('cmd', 'load sample');
    this.setMedia(sampleImage());
  }

  async openWebcam(deviceId?: string): Promise<void> {
    const app = useApp.getState();
    app.set({ loading: 'opening camera' });
    log('cmd', 'webcam');
    try {
      const m = await openWebcam(deviceId || app.cameraId || undefined);
      this.setMedia(m);
      const cameras = await listCameras().catch(() => []);
      useApp.getState().set({ cameras, cameraId: m.deviceId });
      log('ok', `camera "${m.name}" ${m.width}x${m.height}`);
    } catch (err) {
      log('error', String((err as Error)?.message ?? err));
    } finally {
      useApp.getState().set({ loading: null });
    }
  }

  closeMedia(): void {
    if (!this._media) return;
    this.analysisToken++;
    this.detachVideo();
    this.stopMic();
    releaseMedia(this._media);
    this._media = null;
    this.frozen = null;
    this.lastGrid = null;
    this.restoreMirror();
    useApp.getState().set({ media: null, playing: false, currentTime: 0, trim: [0, 0], analysis: null });
    log('info', 'media closed');
  }

  private restoreMirror(): void {
    if (this.mirrorBeforeWebcam === null) return;
    useSettings.getState().update({ mirror: this.mirrorBeforeWebcam });
    this.mirrorBeforeWebcam = null;
  }

  private setMedia(m: LoadedMedia): void {
    const prev = this._media;
    this.analysisToken++;
    this.detachVideo();
    this.stopMic();
    if (prev && prev !== m) releaseMedia(prev);
    this._media = m;
    this.frozen = null;
    this.envelope = null;
    this.sourceVersion++;
    this.pipeline.reset();
    this.vision.reset();
    this.clock0 = performance.now();
    this.lastVideoTime = -1;
    this.lastGrid = null;
    this.dirty = true;

    const settings = useSettings.getState();
    if (m.kind === 'webcam' && this.mirrorBeforeWebcam === null) {
      this.mirrorBeforeWebcam = settings.settings.mirror;
      settings.update({ mirror: true });
    } else if (m.kind !== 'webcam') this.restoreMirror();

    const duration = m.kind === 'video' ? m.duration : 0;
    useApp.getState().set({
      media: {
        kind: m.kind,
        name: m.name,
        width: m.width,
        height: m.height,
        duration,
        hasAudio: false,
        sample: m.kind === 'image' && m.sample,
      },
      trim: [0, duration],
      currentTime: 0,
      playing: m.kind !== 'image',
      analysis: null,
    });
    this.layout();

    if (m.kind === 'video') {
      this.attachVideo(m.video);
      void this.play();
      void this.loadAudio(m.file, m);
    }
    if (m.kind === 'webcam') this.syncMic();
    void this.analyze(true);
  }

  private attachVideo(v: HTMLVideoElement): void {
    v.loop = false;
    v.muted = useApp.getState().muted;
    const sync = () => useApp.getState().set({ playing: !v.paused, currentTime: v.currentTime });
    const ended = () => {
      if (useApp.getState().loop) {
        v.currentTime = useApp.getState().trim[0];
        void v.play().catch(() => undefined);
      } else sync();
    };
    const seeked = () => {
      this.dirty = true;
      useApp.getState().set({ currentTime: v.currentTime });
    };
    v.addEventListener('play', sync);
    v.addEventListener('pause', sync);
    v.addEventListener('ended', ended);
    v.addEventListener('seeked', seeked);
    this.videoCleanup = () => {
      v.removeEventListener('play', sync);
      v.removeEventListener('pause', sync);
      v.removeEventListener('ended', ended);
      v.removeEventListener('seeked', seeked);
    };
  }

  private detachVideo(): void {
    this.videoCleanup?.();
    this.videoCleanup = null;
  }

  private async loadAudio(file: Blob, m: LoadedMedia): Promise<void> {
    try {
      const info = await analyzeAudio(file);
      if (this._media !== m) return;
      this.envelope = info?.envelope ?? null;
      const media = useApp.getState().media;
      if (media) useApp.getState().set({ media: { ...media, hasAudio: Boolean(info) } });
      if (info) log('ok', `audio track ${info.codec ?? ''} analysed: ${info.envelope.hits.length} beats found`.replace('  ', ' '));
    } catch (err) {
      console.warn('audio analysis failed', err);
      if (this._media === m) log('warn', 'audio could not be analysed; audio-reactive effects are off for this file');
    }
  }

  // ───────────────────────── transport ─────────────────────────

  async play(): Promise<void> {
    const m = this._media;
    if (m?.kind === 'video') {
      const [a, b] = useApp.getState().trim;
      if (m.video.currentTime >= b - 0.05 || m.video.currentTime < a) m.video.currentTime = a;
      try {
        await m.video.play();
      } catch (err) {
        if ((err as DOMException)?.name === 'NotAllowedError' && !m.video.muted) {
          m.video.muted = true;
          useApp.getState().set({ muted: true });
          await m.video.play().catch(() => undefined);
          log('warn', 'autoplay with sound was blocked, so the video is muted');
        }
      }
    } else if (m?.kind === 'webcam' && this.frozen) {
      this.frozen = null;
      this.dirty = true;
      useApp.getState().set({ playing: true });
    }
  }

  pause(): void {
    const m = this._media;
    if (m?.kind === 'video') m.video.pause();
    else if (m?.kind === 'webcam' && !this.frozen) {
      const v = m.video;
      const c = createCanvas(v.videoWidth || m.width, v.videoHeight || m.height);
      get2d(c).drawImage(v, 0, 0, c.width, c.height);
      this.frozen = c;
      this.sourceVersion++;
      this.dirty = true;
      useApp.getState().set({ playing: false });
    }
  }

  togglePlay(): void {
    const m = this._media;
    if (!m) return;
    if (m.kind === 'image') return this.replay();
    if (useApp.getState().playing) this.pause();
    else void this.play();
  }

  seek(t: number): void {
    const m = this._media;
    if (m?.kind !== 'video') return;
    const [a, b] = useApp.getState().trim;
    m.video.currentTime = Math.min(Math.max(t, a), b > a ? b : m.duration);
    this.dirty = true;
  }

  step(frames: number): void {
    const m = this._media;
    if (m?.kind !== 'video') return;
    m.video.pause();
    this.seek(m.video.currentTime + frames / 30);
  }

  /** Restart time-based effects (reveal, typing overlay) and, for video, the clip. */
  replay(): void {
    this.clock0 = performance.now();
    this.dirty = true;
    const m = this._media;
    if (m?.kind === 'video') {
      m.video.currentTime = useApp.getState().trim[0];
      void this.play();
    }
  }

  // ───────────────────────── microphone ─────────────────────────

  private syncMic(): void {
    const want = useSettings.getState().settings.audio.reactive && this._media?.kind === 'webcam';
    if (!want) return this.stopMic();
    if (this.mic || this.micPending) return;
    this.micPending = true;
    const media = this._media;
    openMicrophone()
      .then((stream) => {
        this.micPending = false;
        const still = useSettings.getState().settings.audio.reactive && this._media === media;
        if (!still) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        this.mic = new LiveMic(stream);
        log('ok', 'microphone on: the picture now reacts to sound');
      })
      .catch((err) => {
        this.micPending = false;
        log('warn', `microphone unavailable (${(err as Error)?.message ?? err}); audio-reactive effects need it with the webcam`);
      });
  }

  private stopMic(): void {
    if (!this.mic) return;
    this.mic.close();
    this.mic = null;
    log('info', 'microphone off');
  }

  // ───────────────────────── AI understanding ─────────────────────────

  private onVisionStatus(model: VisionModel, status: ModelStatus, detail: string): void {
    const models = { ...useApp.getState().models, [model]: status };
    useApp.getState().set({ models });
    const name = model === 'segmenter' ? 'person segmenter' : model === 'faces' ? 'face detector' : 'object detector';
    if (status === 'loading') log('boot', `loading ${name} (${detail})...`);
    else if (status === 'ready') log('ok', `${name} ready: ${detail}`);
    else if (status === 'error') log('error', `${name} failed to load: ${detail}`);
    if (status === 'ready') {
      this.sourceVersion++;
      this.dirty = true;
    }
  }

  /** Understand the current media and recommend (or apply) a style. */
  async analyze(fromImport = false): Promise<SceneStats | null> {
    const m = this._media;
    if (!m) {
      log('warn', 'nothing to analyse; open a file first');
      return null;
    }
    const token = ++this.analysisToken;
    if (m.kind === 'webcam' && fromImport) await sleep(800);
    if (token !== this.analysisToken) return null;
    const s = useSettings.getState().settings;
    const frameAspect = this.frameAspect();
    const kind = m.kind === 'video' ? `video ${fmtTime(m.duration)}` : m.kind;
    log('boot', `[scan] ${m.name} :: ${kind} ${m.width}x${m.height}`);

    const first = this.currentSource(m)!;
    const probe = new Pipeline();
    probe.run({
      source: first.source,
      srcW: first.srcW,
      srcH: first.srcH,
      settings: { ...s, ai: { ...s.ai, enabled: false } },
      time: 0,
      frameAspect,
      temporal: false,
    });
    const frame = probe.frame!;
    let stats = analyzeScene(frame, null);
    log('ai', `luma ${pct(stats.brightness)}  contrast ${pct(Math.min(1, stats.contrast * 2))}  colour ${pct(stats.colorfulness)}  detail ${pct(stats.detail)}`);
    if (stats.palette.length) log('ai', `palette ${stats.palette.map(toHex).join(' ')}`);

    if (s.ai.enabled) {
      if (Object.values(useApp.getState().models).some((st) => st !== 'ready')) {
        log('boot', '[vision] waking on-device models (nothing leaves your machine)');
      }
      this.vision.hd = s.ai.hd;
      const cur = this.currentSource(m)!;
      const { cols, rows } = gridDims(s.cols, frameAspect);
      const v = await this.vision.infer({
        source: cur.source,
        srcW: cur.srcW,
        srcH: cur.srcH,
        fit: s.fit,
        mirror: s.mirror,
        frameAspect,
        cols,
        rows,
        timeMs: performance.now(),
        live: false,
        needMask: true,
        needFaces: true,
        needObjects: true,
      });
      if (token !== this.analysisToken || this._media !== m) return null;
      stats = analyzeScene(frame, v);
      const objs = stats.objects.length
        ? stats.objects
            .slice(0, 6)
            .map((o) => `${o.label} ${pct(o.score)}`)
            .join(', ')
        : 'none';
      log('ai', `person ${pct(stats.person)} of frame  faces ${stats.faces}  objects: ${objs}`);
    }

    const rec = recommendStyle(stats);
    useApp.getState().set({ analysis: { stats, rec } });
    log('ai', `suggested style: ${rec.style} (${rec.reason})`);
    if (fromImport && s.ai.autoStyle) {
      if (useSettings.getState().settings.style !== rec.style) useSettings.getState().update({ style: rec.style });
      log('ok', `style set to "${rec.style}". Change it with: style <name>`);
    }
    this.sourceVersion++;
    this.dirty = true;
    return stats;
  }
}

export const controller = new Controller();

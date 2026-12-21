import { scaleToLong } from '../layout';
import type { VisionProvider, VisionRequest } from '../pipeline';
import { drawFitted } from '../sampler';
import type { Detection, VisionFrame } from '../types';
import { boxToCells, maskToCells, smoothMask, suppress } from './mapping';
import type { ModelStatus, RawDetection, RawVision, VisionJob, VisionModel, VisionWorkerIn, VisionWorkerOut } from './vision.worker';

export type { ModelStatus, VisionModel } from './vision.worker';

export interface VisionCallbacks {
  /** Called whenever a model starts loading, becomes ready or fails. */
  onStatus?(model: VisionModel, status: ModelStatus, detail: string): void;
  /** Called when new results arrive, so a still or paused preview can redraw. */
  onResult?(): void;
}

export interface VisionOptions {
  /** analyze() schedules inference by itself (live preview). Exports turn this off and call infer() per frame. */
  auto?: boolean;
}

export interface VisionTimings {
  segment: number;
  faces: number;
  objects: number;
}

/** Long side of the image the models see. */
const INFER_LONG = 384;
/** Minimum time between detector runs on moving media (ms). */
const FACE_EVERY = 150;
const OBJECT_EVERY = 500;

type LaneId = 0 | 1;
/** Segmentation and faces share one worker; the slower object detector gets its own so it never delays the mask. */
const LANE: Record<VisionModel, LaneId> = { segmenter: 0, faces: 0, objects: 1 };
const MODELS: VisionModel[] = ['segmenter', 'faces', 'objects'];
const NO_JOB: VisionJob = { mask: false, faces: false, objects: false };

const jobFor = (m: VisionModel): VisionJob => ({ mask: m === 'segmenter', faces: m === 'faces', objects: m === 'objects' });

function modelsFor(mask: boolean, faces: boolean, objects: boolean): VisionModel[] {
  const out: VisionModel[] = [];
  if (mask) out.push('segmenter');
  if (faces) out.push('faces');
  if (objects) out.push('objects');
  return out;
}

interface RawMask {
  data: Float32Array;
  width: number;
  height: number;
}

interface RawDets {
  dets: RawDetection[];
  width: number;
  height: number;
}

function toCells(raw: RawDets, cols: number, rows: number): Detection[] {
  return suppress(raw.dets.map((d) => ({ ...boxToCells(d, raw.width, raw.height, cols, rows), label: d.label, score: d.score })));
}

/** One vision worker and its in-flight requests. */
class Lane {
  private readonly worker: Worker;
  private readonly pending = new Map<number, (r: RawVision | null) => void>();
  private nextId = 1;
  dead = false;

  constructor(onStatus: (m: Extract<VisionWorkerOut, { type: 'status' }>) => void, onDead: (reason: string) => void) {
    this.worker = new Worker(new URL('./vision.worker.ts', import.meta.url), { type: 'module', name: 'tbm-vision' });
    this.worker.onmessage = (e: MessageEvent<VisionWorkerOut>) => {
      const m = e.data;
      if (m.type === 'status') return onStatus(m);
      if (m.error) console.warn('vision worker:', m.error);
      const done = this.pending.get(m.id);
      this.pending.delete(m.id);
      done?.(m.result);
    };
    this.worker.onerror = (e) => {
      e.preventDefault();
      this.kill();
      onDead(e.message || 'the vision worker could not start');
    };
    const abs = (path: string) => new URL(`${import.meta.env.BASE_URL}${path}`, location.href).href;
    this.post({ type: 'init', wasmPath: abs('mediapipe/wasm'), modelBase: abs('models/') });
  }

  get busy(): boolean {
    return this.pending.size > 0;
  }

  load(job: VisionJob, hd: boolean): void {
    this.post({ type: 'load', job, hd });
  }

  run(image: ImageBitmap, ts: number, job: VisionJob): Promise<RawVision | null> {
    if (this.dead) {
      image.close();
      return Promise.resolve(null);
    }
    const id = this.nextId++;
    return new Promise((resolve) => {
      this.pending.set(id, resolve);
      this.post({ type: 'run', id, image, ts, job }, [image]);
    });
  }

  kill(): void {
    this.dead = true;
    this.worker.terminate();
    for (const done of this.pending.values()) done(null);
    this.pending.clear();
  }

  private post(m: VisionWorkerIn, transfer: Transferable[] = []): void {
    if (!this.dead) this.worker.postMessage(m, transfer);
  }
}

/**
 * On-device scene understanding with MediaPipe: person segmentation, face and object detection.
 * The models run in web workers; analyze() returns the latest results mapped to the grid without blocking.
 */
export class MediaPipeVision implements VisionProvider {
  private readonly lanes: [Lane | null, Lane | null] = [null, null];
  private readonly broken: [string | null, string | null] = [null, null];
  private readonly models: Record<VisionModel, ModelStatus> = { segmenter: 'off', faces: 'off', objects: 'off' };
  /** Variant requested per model (null: never requested). */
  private readonly asked: Record<VisionModel, boolean | null> = { segmenter: null, faces: null, objects: null };
  private segHd: boolean | null = null;
  private _hd = false;
  private waiters: { check: () => boolean; resolve: () => void }[] = [];
  private canvas: OffscreenCanvas | null = null;
  private ctx: OffscreenCanvasRenderingContext2D | null = null;
  private readonly sourceIds = new WeakMap<object, number>();
  private nextSourceId = 1;
  private epoch = 0;
  private raw: { mask: RawMask | null; faces: RawDets | null; objects: RawDets | null } = { mask: null, faces: null, objects: null };
  private fresh: VisionJob = { ...NO_JOB };
  private dims = '';
  private mask: Float32Array | null = null;
  private scratch: Float32Array | null = null;
  private faces: Detection[] = [];
  private objects: Detection[] = [];
  private faceAt = -Infinity;
  private objAt = -Infinity;
  private lastFrame: [number | undefined, number | undefined] = [undefined, undefined];
  private still = { key: '', ...NO_JOB };
  private disposed = false;
  readonly auto: boolean;
  timings: VisionTimings = { segment: 0, faces: 0, objects: 0 };

  constructor(
    private readonly cb: VisionCallbacks = {},
    opts: VisionOptions = {},
  ) {
    this.auto = opts.auto ?? true;
  }

  /** Use the larger multiclass segmentation model. */
  get hd(): boolean {
    return this._hd;
  }

  set hd(v: boolean) {
    if (v === this._hd) return;
    this._hd = v;
    if (this.asked.segmenter !== null) this.request('segmenter');
  }

  status(): Record<VisionModel, ModelStatus> {
    return { ...this.models };
  }

  /** Start loading what the given features need; resolves when those models are ready (or failed). */
  prepare(need: { mask: boolean; faces: boolean; objects: boolean }): Promise<void> {
    const models = modelsFor(need.mask, need.faces, need.objects);
    for (const m of models) this.request(m);
    const check = () => this.disposed || models.every((m) => this.ready(m) || this.models[m] === 'error');
    if (check()) return Promise.resolve();
    return new Promise((resolve) => this.waiters.push({ check, resolve }));
  }

  /** Latest results for the requested grid; on live media this also queues the next frame. */
  analyze(req: VisionRequest): VisionFrame | null {
    if (this.disposed) return null;
    if (this.auto) this.schedule(req);
    return this.view(req);
  }

  /** Analyse this exact frame and wait for the result (exports and the import scan). */
  async infer(req: VisionRequest): Promise<VisionFrame | null> {
    if (this.disposed) return null;
    await this.prepare({ mask: req.needMask, faces: req.needFaces, objects: req.needObjects });
    if (this.disposed) return null;
    const t = req.timeMs;
    const fast: VisionJob = {
      mask: req.needMask && this.ready('segmenter'),
      faces: req.needFaces && this.ready('faces') && (!req.live || t - this.faceAt >= FACE_EVERY),
      objects: false,
    };
    const objects = req.needObjects && this.ready('objects') && (!req.live || t - this.objAt >= OBJECT_EVERY);
    const runs: Promise<void>[] = [];
    if (fast.mask || fast.faces) {
      if (fast.faces) this.faceAt = t;
      runs.push(this.send(0, req, fast));
    }
    if (objects) {
      this.objAt = t;
      runs.push(this.send(1, req, { ...NO_JOB, objects: true }));
    }
    if (!req.live) {
      const key = this.stillKey(req);
      const prev = key === this.still.key ? this.still : NO_JOB;
      this.still = { key, mask: prev.mask || fast.mask, faces: prev.faces || fast.faces, objects: prev.objects || objects };
    }
    await Promise.all(runs);
    return this.disposed ? null : this.view(req);
  }

  /** Forget results and temporal state (new media). */
  reset(): void {
    this.epoch++;
    this.raw = { mask: null, faces: null, objects: null };
    this.fresh = { ...NO_JOB };
    this.dims = '';
    this.mask = null;
    this.faces = [];
    this.objects = [];
    this.faceAt = -Infinity;
    this.objAt = -Infinity;
    this.lastFrame = [undefined, undefined];
    this.still = { key: '', ...NO_JOB };
  }

  dispose(): void {
    this.disposed = true;
    for (const lane of this.lanes) lane?.kill();
    for (const w of this.waiters) w.resolve();
    this.waiters = [];
  }

  private ready(m: VisionModel): boolean {
    return this.models[m] === 'ready' && (m !== 'segmenter' || this.segHd === this._hd);
  }

  private request(m: VisionModel): void {
    const variant = m === 'segmenter' && this._hd;
    if (this.disposed || this.asked[m] === variant) return;
    this.asked[m] = variant;
    const lane = this.lane(LANE[m]);
    if (!lane) {
      if (this.models[m] !== 'error') this.onStatus(m, 'error', this.broken[LANE[m]] ?? 'vision is unavailable', variant);
      return;
    }
    this.models[m] = 'loading';
    if (m === 'segmenter') this.segHd = null;
    lane.load(jobFor(m), this._hd);
  }

  private lane(i: LaneId): Lane | null {
    const cur = this.lanes[i];
    if (cur) return cur.dead ? null : cur;
    if (this.disposed || this.broken[i]) return null;
    try {
      if (typeof Worker === 'undefined' || typeof OffscreenCanvas === 'undefined') {
        throw new Error('this browser cannot run the vision models (needs Web Workers and OffscreenCanvas)');
      }
      const lane = new Lane(
        (m) => this.onStatus(m.model, m.status, m.detail, m.hd),
        (reason) => this.laneDied(i, reason),
      );
      this.lanes[i] = lane;
      return lane;
    } catch (err) {
      this.laneDied(i, String((err as Error)?.message ?? err));
      return null;
    }
  }

  private laneDied(i: LaneId, reason: string): void {
    this.broken[i] = reason;
    for (const m of MODELS) if (LANE[m] === i && this.asked[m] !== null) this.onStatus(m, 'error', reason, false);
  }

  private onStatus(model: VisionModel, status: ModelStatus, detail: string, hd: boolean): void {
    if (this.disposed) return;
    this.models[model] = status;
    if (model === 'segmenter') this.segHd = status === 'ready' ? hd : null;
    this.cb.onStatus?.(model, status, detail);
    this.waiters = this.waiters.filter((w) => {
      if (!w.check()) return true;
      w.resolve();
      return false;
    });
  }

  private stillKey(req: VisionRequest): string {
    const src = req.source as object;
    let id = this.sourceIds.get(src);
    if (id === undefined) {
      id = this.nextSourceId++;
      this.sourceIds.set(src, id);
    }
    return [this.epoch, id, req.fit, req.mirror, req.frameAspect.toFixed(4), req.srcW, req.srcH, this._hd].join('|');
  }

  private schedule(req: VisionRequest): void {
    for (const m of modelsFor(req.needMask, req.needFaces, req.needObjects)) this.request(m);
    const mask = req.needMask && this.ready('segmenter');
    const faces = req.needFaces && this.ready('faces');
    const objects = req.needObjects && this.ready('objects');

    if (!req.live) {
      const key = this.stillKey(req);
      if (key !== this.still.key) this.still = { key, ...NO_JOB };
      const fast: VisionJob = { mask: mask && !this.still.mask, faces: faces && !this.still.faces, objects: false };
      const slow = objects && !this.still.objects;
      this.still.mask ||= fast.mask;
      this.still.faces ||= fast.faces;
      this.still.objects ||= slow;
      if (fast.mask || fast.faces) void this.send(0, req, fast);
      if (slow) void this.send(1, req, { ...NO_JOB, objects: true });
      return;
    }

    // Moving media: one request in flight per worker, skipping frames that were already sent.
    const t = req.timeMs;
    const newFrame = (i: LaneId) => req.frameKey === undefined || req.frameKey !== this.lastFrame[i];
    if ((mask || faces) && !this.lanes[0]?.busy && newFrame(0)) {
      const job: VisionJob = { mask, faces: faces && t - this.faceAt >= FACE_EVERY, objects: false };
      if (job.mask || job.faces) {
        if (job.faces) this.faceAt = t;
        this.lastFrame[0] = req.frameKey;
        void this.send(0, req, job);
      }
    }
    if (objects && !this.lanes[1]?.busy && newFrame(1) && t - this.objAt >= OBJECT_EVERY) {
      this.objAt = t;
      this.lastFrame[1] = req.frameKey;
      void this.send(1, req, { ...NO_JOB, objects: true });
    }
  }

  private send(i: LaneId, req: VisionRequest, job: VisionJob): Promise<void> {
    const lane = this.lane(i);
    const image = lane ? this.capture(req) : null;
    if (!lane || !image) return Promise.resolve();
    const epoch = this.epoch;
    return lane.run(image, req.timeMs, job).then((res) => this.accept(res, job, epoch));
  }

  /** The visible frame (fit and mirror applied) at inference size. */
  private capture(req: VisionRequest): ImageBitmap | null {
    const { width, height } = scaleToLong({ width: req.frameAspect, height: 1 }, INFER_LONG);
    try {
      if (!this.canvas || this.canvas.width !== width || this.canvas.height !== height) {
        this.canvas = new OffscreenCanvas(width, height);
        this.ctx = this.canvas.getContext('2d');
      }
      if (!this.ctx) return null;
      drawFitted(this.ctx, req.source, req.srcW, req.srcH, width, height, req.fit, req.mirror);
      return this.canvas.transferToImageBitmap();
    } catch (err) {
      console.warn('could not capture a frame for the vision models', err);
      return null;
    }
  }

  private accept(res: RawVision | null, job: VisionJob, epoch: number): void {
    if (!res || this.disposed || epoch !== this.epoch) return;
    if (job.mask && res.mask) {
      this.raw.mask = { data: res.mask, width: res.maskWidth, height: res.maskHeight };
      this.fresh.mask = true;
      this.timings.segment = res.ms.segment;
    }
    if (job.faces && res.faces) {
      this.raw.faces = { dets: res.faces, width: res.width, height: res.height };
      this.fresh.faces = true;
      this.timings.faces = res.ms.faces;
    }
    if (job.objects && res.objects) {
      this.raw.objects = { dets: res.objects, width: res.width, height: res.height };
      this.fresh.objects = true;
      this.timings.objects = res.ms.objects;
    }
    this.cb.onResult?.();
  }

  /** Map the latest raw results onto the grid (smoothing the mask over time on live media). */
  private view(req: VisionRequest): VisionFrame | null {
    const { cols, rows } = req;
    const dims = `${cols}x${rows}`;
    const all = dims !== this.dims;
    this.dims = dims;
    const raw = this.raw;
    if (!raw.mask) this.mask = null;
    else if (all || this.fresh.mask) {
      const cells = maskToCells(raw.mask.data, raw.mask.width, raw.mask.height, cols, rows, this.scratch ?? undefined);
      this.scratch = cells;
      this.mask = req.live && !all ? smoothMask(this.mask, cells, 0.4) : cells.slice();
    }
    if (!raw.faces) this.faces = [];
    else if (all || this.fresh.faces) this.faces = toCells(raw.faces, cols, rows);
    if (!raw.objects) this.objects = [];
    else if (all || this.fresh.objects) this.objects = toCells(raw.objects, cols, rows);
    this.fresh = { ...NO_JOB };

    const mask = req.needMask ? this.mask : null;
    const faces = req.needFaces ? this.faces : [];
    const objects = req.needObjects ? this.objects : [];
    return mask || faces.length || objects.length ? { mask, faces, objects } : null;
  }
}

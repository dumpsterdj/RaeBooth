// Runs the MediaPipe models off the main thread so model start-up and inference never stall the preview.
import { FaceDetector, ImageSegmenter, ObjectDetector, type WasmFileset } from '@mediapipe/tasks-vision';
import { personChannel, type PixelBox } from './mapping';

export type VisionModel = 'segmenter' | 'faces' | 'objects';
export type ModelStatus = 'off' | 'loading' | 'ready' | 'error';

export interface VisionJob {
  mask: boolean;
  faces: boolean;
  objects: boolean;
}

export interface RawDetection extends PixelBox {
  label: string;
  score: number;
}

/** Model output for one analysed image (detections are in its pixels). */
export interface RawVision {
  width: number;
  height: number;
  /** Person probability per mask pixel. */
  mask: Float32Array | null;
  maskWidth: number;
  maskHeight: number;
  faces: RawDetection[] | null;
  objects: RawDetection[] | null;
  ms: { segment: number; faces: number; objects: number };
}

export type VisionWorkerIn =
  | { type: 'init'; wasmPath: string; modelBase: string }
  | { type: 'load'; job: VisionJob; hd: boolean }
  | { type: 'run'; id: number; image: ImageBitmap; ts: number; job: VisionJob };

export type VisionWorkerOut =
  | { type: 'status'; model: VisionModel; status: ModelStatus; detail: string; hd: boolean }
  | { type: 'result'; id: number; result: RawVision | null; error?: string };

interface WorkerScope {
  onmessage: ((e: MessageEvent<VisionWorkerIn>) => void) | null;
  postMessage(message: VisionWorkerOut, transfer?: Transferable[]): void;
}

const scope = self as unknown as WorkerScope;

// The runtime reports routine TensorFlow Lite info through console.error; keep real errors only.
const consoleError = console.error.bind(console);
console.error = (...args: unknown[]) => {
  if (typeof args[0] === 'string' && args[0].startsWith('INFO:')) return;
  consoleError(...args);
};

const FILES = {
  segmenter: 'selfie_segmenter.tflite',
  segmenterHd: 'selfie_multiclass_256x256.tflite',
  faces: 'blaze_face_short_range.tflite',
  objects: 'efficientdet_lite0.tflite',
} as const;

interface Slot<T> {
  model: VisionModel;
  task: T | null;
  status: ModelStatus;
  loading: Promise<void> | null;
  /** Variant of the segmenter (always false for the detectors). */
  hd: boolean;
}

const slot = <T>(model: VisionModel): Slot<T> => ({ model, task: null, status: 'off', loading: null, hd: false });

const seg = slot<ImageSegmenter>('segmenter');
const face = slot<FaceDetector>('faces');
const obj = slot<ObjectDetector>('objects');
let segLabels: string[] = [];
let wantHd = false;
let wasmPath = '';
let modelBase = '';
let clock = 0;

interface Runtime {
  fileset: WasmFileset;
  factory: unknown;
}

const globals = globalThis as { ModuleFactory?: unknown };
let runtime: Promise<Runtime> | null = null;

function loadRuntime(): Promise<Runtime> {
  if (!runtime) {
    const p = (async () => {
      // The ES module build of the runtime is the one that loads inside a module worker. The version query
      // stops the service worker's cache-first copy from outliving an upgrade of the JavaScript side.
      const file = `${wasmPath}/vision_wasm_module_internal`;
      const v = `?v=${__MEDIAPIPE_VERSION__}`;
      const fileset: WasmFileset = { wasmLoaderPath: `${file}.js${v}`, wasmBinaryPath: `${file}.wasm${v}` };
      const mod = (await import(/* @vite-ignore */ fileset.wasmLoaderPath)) as { default?: unknown };
      const factory = mod.default ?? globals.ModuleFactory;
      if (typeof factory !== 'function') throw new Error('the MediaPipe runtime did not load');
      return { fileset, factory };
    })();
    runtime = p;
    p.catch(() => {
      if (runtime === p) runtime = null;
    });
  }
  return runtime;
}

let creating: Promise<unknown> = Promise.resolve();

/**
 * MediaPipe takes the runtime from a global that it clears after creating each task, and a cached ES module
 * does not set it again, so tasks are created one at a time with the factory handed over just before.
 */
function createTask<T>(make: (fs: WasmFileset) => Promise<T>): Promise<T> {
  const p = creating.then(async () => {
    const rt = await loadRuntime();
    globals.ModuleFactory = rt.factory;
    return make(rt.fileset);
  });
  creating = p.catch(() => undefined);
  return p;
}

function report(s: Slot<unknown>, status: ModelStatus, detail: string): void {
  s.status = status;
  scope.postMessage({ type: 'status', model: s.model, status, detail, hd: s.hd });
}

async function load<T extends { close(): void }>(s: Slot<T>, file: string, hd: boolean, create: (fs: WasmFileset, url: string) => Promise<T>): Promise<void> {
  if (s.loading) await s.loading;
  if (s.hd === hd && (s.task || s.status === 'error')) return;
  s.task?.close();
  s.task = null;
  s.hd = hd;
  report(s, 'loading', file);
  s.loading = (async () => {
    try {
      s.task = await createTask((fs) => create(fs, `${modelBase}${file}`));
      report(s, 'ready', `${file} on CPU`);
    } catch (err) {
      report(s, 'error', String((err as Error)?.message ?? err));
    } finally {
      s.loading = null;
    }
  })();
  await s.loading;
}

const loadSegmenter = (hd: boolean) =>
  load(seg, hd ? FILES.segmenterHd : FILES.segmenter, hd, async (fs, url) => {
    const task = await ImageSegmenter.createFromOptions(fs, {
      baseOptions: { modelAssetPath: url, delegate: 'CPU' },
      runningMode: 'VIDEO',
      outputConfidenceMasks: true,
      outputCategoryMask: false,
    });
    segLabels = task.getLabels();
    return task;
  });

const loadFaces = () =>
  load(face, FILES.faces, false, (fs, url) =>
    FaceDetector.createFromOptions(fs, {
      baseOptions: { modelAssetPath: url, delegate: 'CPU' },
      runningMode: 'VIDEO',
      minDetectionConfidence: 0.5,
    }),
  );

const loadObjects = () =>
  load(obj, FILES.objects, false, (fs, url) =>
    ObjectDetector.createFromOptions(fs, {
      baseOptions: { modelAssetPath: url, delegate: 'CPU' },
      runningMode: 'VIDEO',
      scoreThreshold: 0.4,
      maxResults: 8,
    }),
  );

function prepare(job: VisionJob): Promise<unknown> {
  const jobs: Promise<void>[] = [];
  if (job.mask) jobs.push(loadSegmenter(wantHd));
  if (job.faces) jobs.push(loadFaces());
  if (job.objects) jobs.push(loadObjects());
  return Promise.all(jobs);
}

const pixelBox = (b: PixelBox): PixelBox => ({ originX: b.originX, originY: b.originY, width: b.width, height: b.height });

function timed(label: string, fn: () => void): number {
  const t0 = performance.now();
  try {
    fn();
  } catch (err) {
    console.warn(`${label} failed`, err);
  }
  return performance.now() - t0;
}

async function run(m: Extract<VisionWorkerIn, { type: 'run' }>): Promise<void> {
  const { image, job } = m;
  try {
    await prepare(job);
    // VIDEO mode needs strictly increasing timestamps per task.
    clock = Math.max(clock + 1, Math.floor(m.ts));
    const ts = clock;
    const out: RawVision = {
      width: image.width,
      height: image.height,
      mask: null,
      maskWidth: 0,
      maskHeight: 0,
      faces: null,
      objects: null,
      ms: { segment: 0, faces: 0, objects: 0 },
    };
    const segTask = seg.task;
    if (job.mask && segTask) {
      out.ms.segment = timed('segmentation', () => {
        const res = segTask.segmentForVideo(image, ts);
        try {
          const masks = res.confidenceMasks ?? [];
          if (!masks.length) return;
          const ch = personChannel(segLabels, masks.length);
          const mk = masks[Math.min(ch.index, masks.length - 1)];
          const data = mk.getAsFloat32Array().slice();
          if (ch.invert) for (let i = 0; i < data.length; i++) data[i] = 1 - data[i];
          out.mask = data;
          out.maskWidth = mk.width;
          out.maskHeight = mk.height;
        } finally {
          res.close();
        }
      });
    }
    const faceTask = face.task;
    if (job.faces && faceTask) {
      out.ms.faces = timed('face detection', () => {
        out.faces = faceTask
          .detectForVideo(image, ts)
          .detections.filter((d) => d.boundingBox)
          .map((d) => ({ ...pixelBox(d.boundingBox!), label: 'face', score: d.categories[0]?.score ?? 0 }));
      });
    }
    const objTask = obj.task;
    if (job.objects && objTask) {
      out.ms.objects = timed('object detection', () => {
        out.objects = objTask
          .detectForVideo(image, ts)
          .detections.filter((d) => d.boundingBox && d.categories.length)
          .map((d) => ({
            ...pixelBox(d.boundingBox!),
            label: d.categories[0].categoryName || d.categories[0].displayName || 'object',
            score: d.categories[0].score,
          }));
      });
    }
    scope.postMessage({ type: 'result', id: m.id, result: out }, out.mask ? [out.mask.buffer] : []);
  } catch (err) {
    scope.postMessage({ type: 'result', id: m.id, result: null, error: String((err as Error)?.message ?? err) });
  } finally {
    image.close();
  }
}

async function handle(m: VisionWorkerIn): Promise<void> {
  if (m.type === 'load') {
    wantHd = m.hd;
    await prepare(m.job);
  } else if (m.type === 'run') await run(m);
}

// Messages are handled one at a time, in order.
let queue: Promise<void> = Promise.resolve();

scope.onmessage = (e) => {
  const m = e.data;
  if (m.type === 'init') {
    wasmPath = m.wasmPath;
    modelBase = m.modelBase;
    return;
  }
  queue = queue.then(() => handle(m)).catch((err: unknown) => console.warn('vision worker', err));
};

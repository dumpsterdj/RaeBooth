// Copies the MediaPipe wasm runtime and downloads the vision models into public/ so the app runs fully offline.
import { copyFile, mkdir, rm, stat, writeFile, rename } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const pub = join(root, 'public');
const wasmSrc = join(root, 'node_modules', '@mediapipe', 'tasks-vision', 'wasm');
const wasmDst = join(pub, 'mediapipe', 'wasm');
const modelDst = join(pub, 'models');

const MODEL_BASE = 'https://storage.googleapis.com/mediapipe-models';
const MODELS = {
  'selfie_segmenter.tflite': `${MODEL_BASE}/image_segmenter/selfie_segmenter/float16/latest/selfie_segmenter.tflite`,
  'selfie_multiclass_256x256.tflite': `${MODEL_BASE}/image_segmenter/selfie_multiclass_256x256/float32/latest/selfie_multiclass_256x256.tflite`,
  'blaze_face_short_range.tflite': `${MODEL_BASE}/face_detector/blaze_face_short_range/float16/latest/blaze_face_short_range.tflite`,
  'efficientdet_lite0.tflite': `${MODEL_BASE}/object_detector/efficientdet_lite0/float16/latest/efficientdet_lite0.tflite`,
};

async function exists(path) {
  try {
    const s = await stat(path);
    return s.size > 0;
  } catch {
    return false;
  }
}

async function copyWasm() {
  await mkdir(wasmDst, { recursive: true });
  // The vision models run in a module worker, which needs the ES module build of the runtime.
  for (const name of ['vision_wasm_module_internal.js', 'vision_wasm_module_internal.wasm']) {
    const from = join(wasmSrc, name);
    const to = join(wasmDst, name);
    const [a, b] = await Promise.all([stat(from), stat(to).catch(() => null)]);
    if (b && b.size === a.size) continue;
    await copyFile(from, to);
    console.log(`[assets] copied ${name}`);
  }
  for (const name of ['vision_wasm_internal.js', 'vision_wasm_internal.wasm']) await rm(join(wasmDst, name), { force: true });
}

async function download(name, url) {
  const to = join(modelDst, name);
  if (await exists(to)) return;
  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const buf = Buffer.from(await res.arrayBuffer());
    await writeFile(`${to}.part`, buf);
    await rename(`${to}.part`, to);
    console.log(`[assets] downloaded ${name} (${(buf.length / 1024 / 1024).toFixed(1)} MB)`);
  } catch (err) {
    console.warn(`[assets] could not download ${name}: ${err.message}. AI features that need it will be unavailable.`);
  }
}

await copyWasm();
await mkdir(modelDst, { recursive: true });
await Promise.all(Object.entries(MODELS).map(([name, url]) => download(name, url)));

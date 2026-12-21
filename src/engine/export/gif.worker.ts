import { applyPalette, GIFEncoder, quantize } from 'gifenc';

export type GifWorkerIn =
  | { type: 'frame'; data: Uint8ClampedArray; width: number; height: number; delay: number }
  | { type: 'finish' };

export type GifWorkerOut = { type: 'ack' } | { type: 'done'; bytes: Uint8Array } | { type: 'error'; message: string };

interface WorkerScope {
  onmessage: ((e: MessageEvent<GifWorkerIn>) => void) | null;
  postMessage(message: GifWorkerOut, transfer?: Transferable[]): void;
}

const scope = self as unknown as WorkerScope;
const encoder = GIFEncoder();

scope.onmessage = (e) => {
  try {
    const m = e.data;
    if (m.type === 'frame') {
      const palette = quantize(m.data, 256, { format: 'rgb444' });
      const index = applyPalette(m.data, palette, 'rgb444');
      encoder.writeFrame(index, m.width, m.height, { palette, delay: m.delay, repeat: 0 });
      scope.postMessage({ type: 'ack' });
    } else {
      encoder.finish();
      const bytes = encoder.bytes();
      scope.postMessage({ type: 'done', bytes }, [bytes.buffer]);
    }
  } catch (err) {
    scope.postMessage({ type: 'error', message: String((err as Error)?.message ?? err) });
  }
};

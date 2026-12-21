import { buildEnvelope, type AudioEnvelope } from '../engine/effects/audio';

export const ENVELOPE_RATE = 50;

export interface AudioInfo {
  envelope: AudioEnvelope;
  codec: string | null;
}

/** Decode a file's primary audio track and reduce it to a loudness envelope (streams, so long files stay cheap). */
export async function analyzeAudio(file: Blob, rate = ENVELOPE_RATE): Promise<AudioInfo | null> {
  const { ALL_FORMATS, AudioBufferSink, BlobSource, Input } = await import('mediabunny');
  const input = new Input({ formats: ALL_FORMATS, source: new BlobSource(file) });
  try {
    const track = await input.getPrimaryAudioTrack();
    if (!track || !(await track.canDecode())) return null;
    const duration = await input.computeDuration();
    const n = Math.max(1, Math.ceil(duration * rate) + 1);
    const sumSq = new Float64Array(n);
    const counts = new Uint32Array(n);
    const sink = new AudioBufferSink(track);
    for await (const { buffer, timestamp } of sink.buffers()) {
      const a = buffer.getChannelData(0);
      const b = buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : null;
      const sr = buffer.sampleRate;
      for (let i = 0; i < buffer.length; i += 4) {
        const v = b ? (a[i] + b[i]) * 0.5 : a[i];
        const bin = Math.floor((timestamp + i / sr) * rate);
        if (bin >= 0 && bin < n) {
          sumSq[bin] += v * v;
          counts[bin]++;
        }
      }
    }
    const rms = new Float32Array(n);
    for (let i = 0; i < n; i++) rms[i] = counts[i] ? Math.sqrt(sumSq[i] / counts[i]) : 0;
    return { envelope: buildEnvelope(rms, rate), codec: track.codec };
  } finally {
    input.dispose();
  }
}

/** Live microphone loudness for the webcam with an adaptive reference level. */
export class LiveMic {
  private ctx: AudioContext;
  private analyser: AnalyserNode;
  private data: Float32Array<ArrayBuffer>;
  private ref = 0.05;
  readonly stream: MediaStream;

  constructor(stream: MediaStream) {
    this.stream = stream;
    this.ctx = new AudioContext();
    const src = this.ctx.createMediaStreamSource(stream);
    this.analyser = this.ctx.createAnalyser();
    this.analyser.fftSize = 1024;
    src.connect(this.analyser);
    this.data = new Float32Array(this.analyser.fftSize);
  }

  /** Normalised loudness 0..1. */
  level(): number {
    this.analyser.getFloatTimeDomainData(this.data);
    let s = 0;
    for (let i = 0; i < this.data.length; i++) s += this.data[i] * this.data[i];
    const rms = Math.sqrt(s / this.data.length);
    this.ref = Math.max(0.02, rms > this.ref ? rms : this.ref * 0.999);
    return Math.min(1, rms / this.ref);
  }

  close(): void {
    this.stream.getTracks().forEach((t) => t.stop());
    void this.ctx.close();
  }
}

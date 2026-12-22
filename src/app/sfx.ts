/** Tiny synthesized booth sounds (no audio files to download). */

let ctx: AudioContext | null = null;

function audio(): AudioContext | null {
  if (typeof AudioContext === 'undefined') return null;
  try {
    ctx ??= new AudioContext();
    if (ctx.state === 'suspended') void ctx.resume().catch(() => undefined);
    return ctx;
  } catch {
    return null;
  }
}

/** Countdown tick; `go` is the higher tone for the last second or the start of a recording. */
export function playBeep(go = false): void {
  const a = audio();
  if (!a) return;
  const t = a.currentTime;
  const osc = a.createOscillator();
  const gain = a.createGain();
  osc.type = 'sine';
  osc.frequency.value = go ? 1320 : 880;
  gain.gain.setValueAtTime(0.0001, t);
  gain.gain.exponentialRampToValueAtTime(0.16, t + 0.01);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + (go ? 0.22 : 0.12));
  osc.connect(gain).connect(a.destination);
  osc.start(t);
  osc.stop(t + 0.25);
}

/** Mechanical shutter: two short bursts of filtered noise (curtain open and close). */
export function playShutter(): void {
  const a = audio();
  if (!a) return;
  const rate = a.sampleRate;
  const len = Math.floor(rate * 0.14);
  const buf = a.createBuffer(1, len, rate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) {
    const t = i / rate;
    const env = Math.exp(-t * 70) + (t > 0.07 ? 0.7 * Math.exp(-(t - 0.07) * 90) : 0);
    d[i] = (Math.random() * 2 - 1) * env;
  }
  const src = a.createBufferSource();
  src.buffer = buf;
  const band = a.createBiquadFilter();
  band.type = 'bandpass';
  band.frequency.value = 2600;
  band.Q.value = 0.7;
  const gain = a.createGain();
  gain.gain.value = 0.55;
  src.connect(band).connect(gain).connect(a.destination);
  src.start();
}

/** Instant camera motor pushing the print out: a short buzzing whirr. */
export function playEject(): void {
  const a = audio();
  if (!a) return;
  const t = a.currentTime;
  const end = t + 0.95;
  const motor = a.createOscillator();
  motor.type = 'sawtooth';
  motor.frequency.setValueAtTime(70, t);
  motor.frequency.linearRampToValueAtTime(118, t + 0.12);
  motor.frequency.linearRampToValueAtTime(104, end);
  const low = a.createBiquadFilter();
  low.type = 'lowpass';
  low.frequency.value = 1100;
  // Gear rattle: a fast wobble in loudness.
  const rattle = a.createGain();
  rattle.gain.value = 0.65;
  const wobble = a.createOscillator();
  wobble.frequency.value = 31;
  const depth = a.createGain();
  depth.gain.value = 0.35;
  wobble.connect(depth).connect(rattle.gain);
  const env = a.createGain();
  env.gain.setValueAtTime(0.0001, t);
  env.gain.exponentialRampToValueAtTime(0.12, t + 0.04);
  env.gain.setValueAtTime(0.12, end - 0.16);
  env.gain.exponentialRampToValueAtTime(0.0001, end);
  motor.connect(low).connect(rattle).connect(env).connect(a.destination);
  motor.start(t);
  wobble.start(t);
  motor.stop(end + 0.05);
  wobble.stop(end + 0.05);
}

import { createCanvas, get2d, type AnyCanvas } from '../engine/sampler';

export interface ImageMedia {
  kind: 'image';
  name: string;
  image: ImageBitmap | AnyCanvas;
  width: number;
  height: number;
  file: Blob | null;
  sample?: boolean;
}

export interface VideoMedia {
  kind: 'video';
  name: string;
  video: HTMLVideoElement;
  width: number;
  height: number;
  duration: number;
  file: Blob;
  url: string;
}

export interface WebcamMedia {
  kind: 'webcam';
  name: string;
  video: HTMLVideoElement;
  width: number;
  height: number;
  stream: MediaStream;
  deviceId: string;
}

export type LoadedMedia = ImageMedia | VideoMedia | WebcamMedia;

export function mediaElement(m: LoadedMedia): ImageBitmap | AnyCanvas | HTMLVideoElement {
  return m.kind === 'image' ? m.image : m.video;
}

const IMAGE_EXT = /\.(png|jpe?g|webp|gif|bmp|avif|svg|ico)$/i;
const VIDEO_EXT = /\.(mp4|m4v|webm|mov|mkv|ogv|ogg)$/i;

export function classifyFile(file: File): 'image' | 'video' | null {
  if (file.type.startsWith('image/')) return 'image';
  if (file.type.startsWith('video/')) return 'video';
  if (IMAGE_EXT.test(file.name)) return 'image';
  if (VIDEO_EXT.test(file.name)) return 'video';
  return null;
}

export async function loadImage(file: Blob, name: string): Promise<ImageMedia> {
  let image: ImageBitmap | AnyCanvas;
  try {
    image = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    // SVG and a few other formats only decode through <img>.
    const url = URL.createObjectURL(file);
    try {
      const img = new Image();
      img.decoding = 'async';
      img.src = url;
      await img.decode();
      const w = img.naturalWidth || 1024;
      const h = img.naturalHeight || 1024;
      const c = createCanvas(w, h);
      get2d(c).drawImage(img, 0, 0, w, h);
      image = c;
    } catch {
      throw new Error(`Could not decode "${name}". Supported images: PNG, JPEG, WebP, GIF, AVIF, BMP, SVG.`);
    } finally {
      URL.revokeObjectURL(url);
    }
  }
  return { kind: 'image', name, image, width: image.width, height: image.height, file };
}

function waitFor(el: HTMLMediaElement, event: string, timeoutMs = 15000): Promise<void> {
  return new Promise((resolve, reject) => {
    const done = () => {
      clearTimeout(timer);
      el.removeEventListener(event, done);
      el.removeEventListener('error', fail);
      resolve();
    };
    const fail = () => {
      clearTimeout(timer);
      el.removeEventListener(event, done);
      el.removeEventListener('error', fail);
      reject(new Error(el.error?.message || 'media error'));
    };
    const timer = setTimeout(() => {
      el.removeEventListener(event, done);
      el.removeEventListener('error', fail);
      reject(new Error(`timed out waiting for ${event}`));
    }, timeoutMs);
    el.addEventListener(event, done);
    el.addEventListener('error', fail);
  });
}

/** Recordings made with MediaRecorder often carry no duration; seeking past the end makes the browser work it out. */
async function resolveDuration(video: HTMLVideoElement): Promise<number> {
  if (Number.isFinite(video.duration)) return video.duration;
  try {
    video.currentTime = Number.MAX_SAFE_INTEGER;
    await waitFor(video, 'seeked', 10000);
  } catch {
    // Keep whatever duration the browser has worked out so far.
  }
  const duration = video.duration;
  video.currentTime = 0;
  await waitFor(video, 'seeked', 5000).catch(() => undefined);
  return Number.isFinite(duration) ? duration : 0;
}

export async function loadVideo(file: Blob, name: string): Promise<VideoMedia> {
  const url = URL.createObjectURL(file);
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  video.crossOrigin = 'anonymous';
  video.src = url;
  try {
    if (video.readyState < 2) await waitFor(video, 'loadeddata');
  } catch (err) {
    URL.revokeObjectURL(url);
    throw new Error(`Could not play "${name}" (${(err as Error).message}). This browser may not support its codec; try MP4 (H.264) or WebM.`);
  }
  if (!video.videoWidth || !video.videoHeight) {
    URL.revokeObjectURL(url);
    throw new Error(`"${name}" has no video track.`);
  }
  const duration = await resolveDuration(video);
  return {
    kind: 'video',
    name,
    video,
    width: video.videoWidth,
    height: video.videoHeight,
    duration,
    file,
    url,
  };
}

export async function listCameras(): Promise<{ id: string; label: string }[]> {
  if (!navigator.mediaDevices?.enumerateDevices) return [];
  const devices = await navigator.mediaDevices.enumerateDevices();
  return devices
    .filter((d) => d.kind === 'videoinput')
    .map((d, i) => ({ id: d.deviceId, label: d.label || `Camera ${i + 1}` }));
}

export async function openWebcam(deviceId?: string): Promise<WebcamMedia> {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error('Webcam access needs a secure context (https or localhost).');
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      video: {
        deviceId: deviceId ? { exact: deviceId } : undefined,
        width: { ideal: 1280 },
        height: { ideal: 720 },
        frameRate: { ideal: 30 },
      },
      audio: false,
    });
  } catch (err) {
    const e = err as DOMException;
    if (e.name === 'NotAllowedError') throw new Error('Camera permission was denied. Allow it in the browser address bar and try again.');
    if (e.name === 'NotFoundError' || e.name === 'OverconstrainedError') throw new Error('No camera found.');
    if (e.name === 'NotReadableError') throw new Error('The camera is in use by another application.');
    throw new Error(`Could not open the camera: ${e.message}`);
  }
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.srcObject = stream;
  await video.play().catch(() => undefined);
  if (video.readyState < 2) await waitFor(video, 'loadeddata', 10000);
  const track = stream.getVideoTracks()[0];
  return {
    kind: 'webcam',
    name: track?.label || 'webcam',
    video,
    width: video.videoWidth,
    height: video.videoHeight,
    stream,
    deviceId: track?.getSettings().deviceId ?? deviceId ?? '',
  };
}

export async function openMicrophone(): Promise<MediaStream> {
  return navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false }, video: false });
}

export function releaseMedia(m: LoadedMedia | null): void {
  if (!m) return;
  if (m.kind === 'video') {
    m.video.pause();
    m.video.removeAttribute('src');
    m.video.load();
    URL.revokeObjectURL(m.url);
  } else if (m.kind === 'webcam') {
    m.stream.getTracks().forEach((t) => t.stop());
    m.video.srcObject = null;
  } else if (m.image instanceof ImageBitmap) {
    m.image.close();
  }
}

/** Procedural demo picture (retro sunset with a title) that looks good in every style. */
export function sampleImage(width = 1280, height = 720): ImageMedia {
  const c = createCanvas(width, height);
  const g = get2d(c);
  const horizon = height * 0.62;
  const sky = g.createLinearGradient(0, 0, 0, horizon);
  sky.addColorStop(0, '#0b0221');
  sky.addColorStop(0.55, '#3b0f5c');
  sky.addColorStop(1, '#ff4f8b');
  g.fillStyle = sky;
  g.fillRect(0, 0, width, horizon);

  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  g.fillStyle = '#ffffff';
  for (let i = 0; i < 140; i++) {
    const r = rnd() * 1.6 + 0.4;
    g.globalAlpha = 0.4 + rnd() * 0.6;
    g.beginPath();
    g.arc(rnd() * width, rnd() * horizon * 0.8, r, 0, Math.PI * 2);
    g.fill();
  }
  g.globalAlpha = 1;

  const cx = width / 2;
  const sunR = height * 0.27;
  const sunY = horizon - sunR * 0.35;
  const sun = g.createLinearGradient(0, sunY - sunR, 0, sunY + sunR);
  sun.addColorStop(0, '#fff275');
  sun.addColorStop(0.5, '#ff9e3d');
  sun.addColorStop(1, '#ff2d75');
  g.save();
  g.beginPath();
  g.arc(cx, sunY, sunR, 0, Math.PI * 2);
  g.clip();
  g.fillStyle = sun;
  g.fillRect(cx - sunR, sunY - sunR, sunR * 2, sunR * 2);
  g.fillStyle = '#3b0f5c';
  for (let i = 0; i < 7; i++) {
    const y = sunY + sunR * (0.05 + i * 0.14);
    g.fillRect(cx - sunR, y, sunR * 2, 3 + i * 2.2);
  }
  g.restore();

  const ridge = (base: number, amp: number, color: string, phase: number) => {
    g.fillStyle = color;
    g.beginPath();
    g.moveTo(0, horizon);
    for (let x = 0; x <= width; x += 8) {
      const t = x / width;
      const y = base - amp * (0.55 * Math.abs(Math.sin(t * 5.1 + phase)) + 0.45 * Math.abs(Math.sin(t * 13.7 + phase * 2)));
      g.lineTo(x, y);
    }
    g.lineTo(width, horizon);
    g.closePath();
    g.fill();
  };
  ridge(horizon, height * 0.16, '#24093f', 0.6);
  ridge(horizon, height * 0.09, '#140426', 2.1);

  const floor = g.createLinearGradient(0, horizon, 0, height);
  floor.addColorStop(0, '#1a0633');
  floor.addColorStop(1, '#05010d');
  g.fillStyle = floor;
  g.fillRect(0, horizon, width, height - horizon);
  g.strokeStyle = '#ff3cac';
  g.lineWidth = 2;
  g.shadowColor = '#ff3cac';
  g.shadowBlur = 8;
  for (let i = 1; i < 14; i++) {
    const y = horizon + (height - horizon) * Math.pow(i / 13, 2.2);
    g.beginPath();
    g.moveTo(0, y);
    g.lineTo(width, y);
    g.stroke();
  }
  for (let i = -16; i <= 16; i++) {
    g.beginPath();
    g.moveTo(cx + i * 18, horizon);
    g.lineTo(cx + i * width * 0.16, height);
    g.stroke();
  }
  g.shadowBlur = 0;

  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = `bold ${Math.round(height * 0.13)}px "JetBrains Mono", Consolas, monospace`;
  g.lineWidth = Math.max(2, height * 0.006);
  g.strokeStyle = '#0b0221';
  g.fillStyle = '#e8fcff';
  g.shadowColor = '#00e5ff';
  g.shadowBlur = 18;
  g.strokeText('RAEBOOTH', cx, height * 0.2);
  g.fillText('RAEBOOTH', cx, height * 0.2);
  g.shadowBlur = 0;
  g.font = `${Math.round(height * 0.045)}px "JetBrains Mono", Consolas, monospace`;
  g.fillStyle = '#9ff7ff';
  g.fillText('terminal  photo  booth', cx, height * 0.31);
  return { kind: 'image', name: 'sample.png', image: c, width, height, file: null, sample: true };
}

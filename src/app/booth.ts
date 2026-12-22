import { STYLES } from '../engine/styles';
import { cssColor, themeColors } from '../engine/themes';
import { STRIP_SHOTS, TIMER_STEPS, useBooth, type CaptureMode, type Shot } from '../state/booth';
import { log, useApp, useExportOptions, useSettings } from '../state/store';
import { toast } from '../state/ui';
import { controller } from './controller';
import { canvasToBlob, download, exportGif, exportVideo, fmtBytes, withFrame, type FileSink } from './exporter';
import { captionDate, composePolaroid, POLAROID_WIDTH, polaroidColors, polaroidLayout } from './polaroid';
import { playBeep, playEject, playShutter } from './sfx';
import { composeStrip } from './strip';
import { zipFiles } from './zip';

export const MODE_LABEL: Record<CaptureMode, string> = { photo: 'Photo', polaroid: 'Polaroid', strip: 'Strip', gif: 'GIF', video: 'Video' };

/** Bumped to abandon the running capture sequence (countdown, strip). */
let token = 0;
/** Token of the capture whose shutter has fired for the last time: it can only finish, no longer be cancelled. */
let committed = -1;

class Aborted extends Error {
  constructor() {
    super('aborted');
  }
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const pad2 = (n: number) => String(n).padStart(2, '0');

function stamp(d = new Date()): string {
  return `${d.getFullYear()}${pad2(d.getMonth() + 1)}${pad2(d.getDate())}-${pad2(d.getHours())}${pad2(d.getMinutes())}${pad2(d.getSeconds())}`;
}

function isLive(): boolean {
  return controller.media?.kind === 'webcam' && useApp.getState().playing;
}

interface Run {
  token: number;
  media: typeof controller.media;
}

function check(run: Run): void {
  if (run.token !== token || controller.media !== run.media) throw new Aborted();
}

async function countdown(seconds: number, run: Run): Promise<void> {
  const booth = useBooth.getState();
  for (let n = seconds; n > 0; n--) {
    check(run);
    booth.set({ countdown: n });
    if (useBooth.getState().sound) playBeep(n === 1);
    await sleep(1000);
  }
  check(run);
  booth.set({ countdown: 0 });
}

function flash(): void {
  const b = useBooth.getState();
  b.set({ flash: b.flash + 1, countdown: 0 });
  if (b.sound) playShutter();
}

function uniqueName(stem: string, ext: string): string {
  const taken = new Set(useBooth.getState().shots.map((s) => s.name));
  let name = `${stem}.${ext}`;
  for (let i = 2; taken.has(name); i++) name = `${stem}-${i}.${ext}`;
  return name;
}

function keep(kind: CaptureMode, blob: Blob, ext: string): Shot {
  const style = useSettings.getState().settings.style;
  const name = uniqueName(`raebooth-${stamp()}-${style}${kind === 'strip' || kind === 'polaroid' ? `-${kind}` : ''}`, ext);
  const shot = useBooth.getState().addShot({ kind, blob, name, style });
  log('ok', `${MODE_LABEL[kind].toLowerCase()} captured: ${name} (${fmtBytes(blob.size)})`);
  // A Polaroid ejects over the booth instead, where a toast would cover its caption.
  if (kind !== 'polaroid') toast(`${MODE_LABEL[kind]} added to your gallery`);
  return shot;
}

async function shootPhoto(run: Run, timer: number): Promise<void> {
  await countdown(timer, run);
  committed = run.token;
  flash();
  const blob = await withFrame(useExportOptions.getState().options.pngLong, (c) => canvasToBlob(c, 'image/png'));
  if (!blob) throw new Error('nothing is on screen yet');
  keep('photo', blob, 'png');
}

async function shootPolaroid(run: Run, timer: number): Promise<void> {
  await countdown(timer, run);
  committed = run.token;
  flash();
  // Render big enough for the middle square to fill the print at full resolution.
  const side = polaroidLayout(POLAROID_WIDTH).image.w;
  const aspect = controller.frameAspect();
  const picture = await withFrame(Math.min(4096, Math.ceil(side * Math.max(aspect, 1 / aspect))), (c) => createImageBitmap(c));
  if (!picture) throw new Error('nothing is on screen yet');
  try {
    const b = useBooth.getState();
    const colors = polaroidColors(b.polaroidFrame, themeColors(useSettings.getState().settings).fg);
    const blob = await composePolaroid(picture, { ...colors, caption: b.polaroidCaption.trim() || captionDate() });
    const shot = keep('polaroid', blob, 'png');
    if (useBooth.getState().sound) playEject();
    useBooth.getState().set({ printing: shot.id });
  } finally {
    picture.close();
  }
}

async function loadStripFont(): Promise<void> {
  try {
    await Promise.race([document.fonts.load('700 48px "JetBrains Mono"'), sleep(1500)]);
  } catch {
    // The caption falls back to another monospace font.
  }
}

async function shootStrip(run: Run, timer: number): Promise<void> {
  const frames: ImageBitmap[] = [];
  const booth = useBooth.getState();
  try {
    for (let i = 0; i < STRIP_SHOTS; i++) {
      booth.set({ stripShot: i + 1 });
      if (i === 0) await countdown(timer, run);
      // Live cameras get a posing countdown between pictures; other sources just a short beat.
      else if (isLive()) await countdown(timer > 0 ? Math.min(timer, 3) : 2, run);
      else {
        await sleep(700);
        check(run);
      }
      flash();
      const bmp = await withFrame(1080, (c) => createImageBitmap(c));
      if (!bmp) throw new Error('nothing is on screen yet');
      frames.push(bmp);
      check(run);
    }
    committed = run.token;
    booth.set({ stripShot: 0 });
    const s = useSettings.getState().settings;
    const date = new Date().toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
    await loadStripFont();
    const blob = await composeStrip(frames, {
      accent: cssColor(themeColors(s).fg),
      title: 'RaeBooth',
      subtitle: `${STYLES[s.style].label} · ${date}`,
    });
    keep('strip', blob, 'png');
  } finally {
    for (const f of frames) f.close();
  }
}

async function shootClip(kind: 'gif' | 'video', run: Run, timer: number): Promise<void> {
  await countdown(timer, run);
  committed = run.token;
  if (useBooth.getState().sound) playBeep(true);
  const sink: FileSink = (blob, filename) => keep(kind, blob, filename.slice(filename.lastIndexOf('.') + 1) || kind);
  await (kind === 'gif' ? exportGif(sink) : exportVideo(sink));
}

/** Runs one capture in the given mode (self-timer included). */
export async function shoot(mode: CaptureMode = useBooth.getState().mode): Promise<void> {
  const booth = useBooth.getState();
  if (booth.busy || useApp.getState().job) return;
  if (!controller.media || !controller.grid) {
    toast('Start the camera or open a photo first', 'info');
    return;
  }
  const run: Run = { token: ++token, media: controller.media };
  booth.set({ busy: true, countdown: 0, stripShot: 0, printing: null });
  try {
    if (mode === 'photo') await shootPhoto(run, booth.timer);
    else if (mode === 'polaroid') await shootPolaroid(run, booth.timer);
    else if (mode === 'strip') await shootStrip(run, booth.timer);
    else await shootClip(mode, run, booth.timer);
  } catch (err) {
    if (!(err instanceof Aborted)) {
      console.error(err);
      log('error', `capture failed: ${String((err as Error)?.message ?? err)}`);
    }
  } finally {
    if (run.token === token) useBooth.getState().set({ busy: false, countdown: 0, stripShot: 0 });
  }
}

/** Abandons a running countdown or photo strip. Returns false when there was nothing to cancel. */
export function cancelCapture(): boolean {
  const b = useBooth.getState();
  if (!b.busy || committed === token || useApp.getState().job) return false;
  token++;
  b.set({ busy: false, countdown: 0, stripShot: 0 });
  toast('Capture cancelled', 'info');
  return true;
}

/** The big button: starts the camera, takes a picture, cancels a countdown or stops a recording. */
export function shutter(): void {
  const app = useApp.getState();
  const b = useBooth.getState();
  if (app.job) {
    if (app.job.live) app.job.cancel?.();
    return;
  }
  if (b.busy) {
    cancelCapture();
    return;
  }
  if (app.loading) return;
  if (!controller.media) {
    void controller.openWebcam();
    return;
  }
  void shoot(b.mode);
}

export function cycleTimer(): number {
  const b = useBooth.getState();
  const i = TIMER_STEPS.indexOf(b.timer as (typeof TIMER_STEPS)[number]);
  const timer = TIMER_STEPS[(i + 1) % TIMER_STEPS.length];
  b.set({ timer });
  return timer;
}

/** GIF length used by the booth, from the export options. */
export function setGifSeconds(seconds: number): void {
  useExportOptions.getState().setOptions({ gifSeconds: seconds });
}

// ───────────────────────── gallery ─────────────────────────

function find(id: number): Shot | undefined {
  return useBooth.getState().shots.find((s) => s.id === id);
}

export function saveShot(id: number): void {
  const s = find(id);
  if (!s) return;
  download(s.blob, s.name);
  useBooth.getState().markSaved([id]);
}

export async function saveAllShots(): Promise<void> {
  const shots = useBooth.getState().shots;
  if (!shots.length) return toast('Nothing to save yet', 'info');
  if (shots.length === 1) return saveShot(shots[0].id);
  const oldestFirst = [...shots].reverse();
  const entries = await Promise.all(
    oldestFirst.map(async (s) => ({ name: s.name, data: new Uint8Array(await s.blob.arrayBuffer()), date: new Date(s.createdAt) })),
  );
  download(zipFiles(entries), `raebooth-gallery-${stamp()}.zip`);
  useBooth.getState().markSaved(shots.map((s) => s.id));
}

export function deleteShot(id: number): void {
  const booth = useBooth.getState();
  const index = booth.shots.findIndex((s) => s.id === id);
  if (index < 0) return;
  const shot = booth.shots[index];
  booth.removeShot(id);
  toast(`${MODE_LABEL[shot.kind]} deleted`, 'info', { label: 'Undo', run: () => useBooth.getState().restoreShot(shot, index) });
}

export function clearShots(): void {
  useBooth.getState().clearShots();
  toast('Gallery cleared', 'info');
}

export function canShareFiles(): boolean {
  try {
    return typeof navigator.canShare === 'function' && navigator.canShare({ files: [new File([''], 'x.png', { type: 'image/png' })] });
  } catch {
    return false;
  }
}

export async function shareShot(id: number): Promise<void> {
  const s = find(id);
  if (!s) return;
  const file = new File([s.blob], s.name, { type: s.blob.type });
  if (!canShareFiles() || !navigator.canShare({ files: [file] })) return toast('This browser cannot share files; download it instead', 'info');
  try {
    await navigator.share({ files: [file], title: 'RaeBooth' });
    useBooth.getState().markSaved([id]);
  } catch (err) {
    if ((err as DOMException)?.name !== 'AbortError') toast('Sharing failed', 'error');
  }
}

export function canCopyImages(): boolean {
  return typeof ClipboardItem !== 'undefined' && typeof navigator.clipboard?.write === 'function';
}

export async function copyShot(id: number): Promise<void> {
  const s = find(id);
  if (!s) return;
  try {
    await navigator.clipboard.write([new ClipboardItem({ [s.blob.type]: s.blob })]);
    toast('Image copied to the clipboard');
  } catch {
    toast('The browser did not allow copying the image', 'error');
  }
}

import { useEffect, useState } from 'react';
import { cancelCapture, cycleTimer, shutter } from '../app/booth';
import { controller } from '../app/controller';
import { exportPng } from '../app/exporter';
import { commandHooks } from '../console/commands';
import { themeColors } from '../engine/themes';
import { COLS_MAX, COLS_MIN, STYLE_IDS } from '../engine/types';
import { unsavedShots, useBooth } from '../state/booth';
import { log, useApp, useExportOptions, useSettings } from '../state/store';
import { applyLinkedLook } from '../state/share';
import { openPanel, toast, useUi } from '../state/ui';
import { BoothBar, toggleFullscreen } from './BoothBar';
import { Console, focusCommandBar } from './Console';
import { ControlPanel } from './ControlPanel';
import { EffectStrip } from './EffectStrip';
import { Filmstrip } from './Filmstrip';
import { Header } from './Header';
import { HelpDialog } from './HelpDialog';
import { Lightbox } from './Lightbox';
import { Toasts } from './Toasts';
import { Transport } from './Transport';
import { Viewer } from './Viewer';

declare global {
  interface Window {
    /** Development builds only: handles for poking at the app from the browser console. */
    tbm?: {
      controller: typeof controller;
      useSettings: typeof useSettings;
      useApp: typeof useApp;
      useExportOptions: typeof useExportOptions;
      useBooth: typeof useBooth;
      useUi: typeof useUi;
    };
  }
}

function isTyping(t: EventTarget | null): boolean {
  const el = t as HTMLElement | null;
  if (!el) return false;
  return el.isContentEditable || el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT';
}

/** Enter and Space keep their native meaning on buttons, links and other controls. */
function isControl(t: EventTarget | null): boolean {
  return t instanceof Element && t.closest('button, a[href], summary, video, [role="button"], [role="switch"], [role="tab"], [role="slider"], [role="radio"]') !== null;
}

function hasFiles(e: DragEvent): boolean {
  return Array.from(e.dataTransfer?.types ?? []).includes('Files');
}

/** Keeps the UI accent colour in sync with the terminal theme. */
function useAccent() {
  const theme = useSettings((s) => s.settings.theme);
  const custom = useSettings((s) => s.settings.customColor);
  useEffect(() => {
    const [r, g, b] = themeColors({ theme, customColor: custom }).fg;
    const lin = (c: number) => ((c /= 255) <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
    const luminance = 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
    const root = document.documentElement.style;
    root.setProperty('--accent', `rgb(${r} ${g} ${b})`);
    root.setProperty('--accent-rgb', `${r} ${g} ${b}`);
    root.setProperty('--accent-soft', `rgb(${r} ${g} ${b} / 0.14)`);
    root.setProperty('--accent-glow', `rgb(${r} ${g} ${b} / 0.35)`);
    // Text drawn on top of the accent colour.
    root.setProperty('--accent-ink', luminance > 0.36 ? '#07090c' : '#ffffff');
  }, [theme, custom]);
}

/** Toasts float at the bottom of the picture: tells the CSS where that is. */
/** Toasts sit at the bottom of whatever is in front: the open capture, or the booth viewer. */
function useToastAnchor() {
  const viewing = useBooth((s) => s.viewing !== null);
  useEffect(() => {
    const root = document.documentElement.style;
    const target = document.querySelector<HTMLElement>(viewing ? '.lightbox-body' : '.viewer');
    if (!target) return;
    const update = () => {
      const r = target.getBoundingClientRect();
      root.setProperty('--toast-x', `${Math.round(r.left + r.width / 2)}px`);
      root.setProperty('--toast-bottom', `${Math.round(window.innerHeight - r.bottom)}px`);
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(target);
    window.addEventListener('resize', update);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', update);
    };
  }, [viewing]);
}

function onShortcut(e: KeyboardEvent): void {
  if (e.ctrlKey || e.metaKey || e.altKey || isTyping(e.target)) return;
  const app = useApp.getState();
  const booth = useBooth.getState();
  if (app.helpOpen || booth.viewing !== null) return;
  const ui = useUi.getState();
  const settings = useSettings.getState();
  const s = settings.settings;
  const k = e.key;
  let handled = true;
  if (k === 'Enter') {
    if (isControl(e.target)) return;
    shutter();
  } else if (k === 'Escape') {
    if (app.job?.live) app.job.cancel?.();
    else if (!cancelCapture()) {
      if (ui.terminal) ui.set({ terminal: false });
      else handled = false;
    }
  } else if (k === ' ') {
    if (isControl(e.target)) return;
    controller.togglePlay();
  } else if (k >= '1' && k <= '8') {
    const style = STYLE_IDS[Number(k) - 1];
    settings.update({ style });
    log('ok', `style ${style}`);
  } else if (k === '[' || k === ']') {
    const step = s.cols >= 160 ? 20 : 10;
    settings.update({ cols: Math.min(COLS_MAX, Math.max(COLS_MIN, s.cols + (k === ']' ? step : -step))) });
  } else if (k === ',') controller.step(-1);
  else if (k === '.') controller.step(1);
  else if (k === 'c' || k === 'C') app.set({ compare: app.compare >= 0 ? -1 : 0.5 });
  else if (k === 'r' || k === 'R') controller.replay();
  else if (k === 'o' || k === 'O') commandHooks.openFile();
  else if (k === 'w' || k === 'W') void controller.openWebcam();
  else if (k === 'e' || k === 'E') openPanel('export');
  else if (k === 'i' || k === 'I') ui.set({ inspector: !ui.inspector });
  else if (k === 't' || k === 'T') {
    if (booth.busy || app.job) return;
    const t = cycleTimer();
    toast(t ? `Self-timer: ${t} seconds` : 'Self-timer off', 'info');
  } else if (k === 'p' || k === 'P') void exportPng();
  else if (k === 'm' || k === 'M') app.set({ muted: !app.muted });
  else if (k === 'l' || k === 'L') app.set({ loop: !app.loop });
  else if (k === 'f' || k === 'F') toggleFullscreen();
  else if (k === '`') ui.set({ terminal: !ui.terminal });
  else if (k === '/') {
    ui.set({ terminal: true });
    focusCommandBar.current();
  } else if (k === '?') app.set({ helpOpen: true });
  else handled = false;
  if (handled) e.preventDefault();
}

export function App() {
  const [dragging, setDragging] = useState(false);
  const inspector = useUi((s) => s.inspector);
  useAccent();
  useToastAnchor();

  useEffect(() => {
    if (import.meta.env.DEV) window.tbm = { controller, useSettings, useApp, useExportOptions, useBooth, useUi };
    // On small screens the settings are a sheet over the booth: start with it closed.
    if (window.matchMedia?.('(max-width: 979px)').matches) useUi.getState().set({ inspector: false });
    applyLinkedLook();
    let depth = 0;
    const enter = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      depth++;
      setDragging(true);
    };
    const over = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
    };
    const leave = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      depth = Math.max(0, depth - 1);
      if (depth === 0) setDragging(false);
    };
    const drop = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      depth = 0;
      setDragging(false);
      const files = e.dataTransfer?.files;
      if (files?.length) void controller.openFiles(files);
    };
    const paste = (e: ClipboardEvent) => {
      if (isTyping(e.target)) return;
      const files = Array.from(e.clipboardData?.files ?? []);
      if (!files.length) return;
      e.preventDefault();
      void controller.openFiles(files);
    };
    // Captures only live in this tab until they are downloaded.
    const beforeUnload = (e: BeforeUnloadEvent) => {
      if (unsavedShots() === 0) return;
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('dragenter', enter);
    window.addEventListener('dragover', over);
    window.addEventListener('dragleave', leave);
    window.addEventListener('drop', drop);
    window.addEventListener('paste', paste);
    window.addEventListener('keydown', onShortcut);
    window.addEventListener('hashchange', applyLinkedLook);
    window.addEventListener('beforeunload', beforeUnload);
    return () => {
      window.removeEventListener('dragenter', enter);
      window.removeEventListener('dragover', over);
      window.removeEventListener('dragleave', leave);
      window.removeEventListener('drop', drop);
      window.removeEventListener('paste', paste);
      window.removeEventListener('keydown', onShortcut);
      window.removeEventListener('hashchange', applyLinkedLook);
      window.removeEventListener('beforeunload', beforeUnload);
    };
  }, []);

  return (
    <div className="app">
      <Header />
      <main className="workspace">
        <section className="booth" aria-label="Photo booth">
          <div className="booth-main">
            <Filmstrip />
            <Viewer dragging={dragging} />
          </div>
          <Transport />
          <div className="dock">
            <EffectStrip />
            <BoothBar />
          </div>
          <Console />
        </section>
        {inspector && <ControlPanel />}
      </main>
      <Lightbox />
      <HelpDialog />
      <Toasts />
    </div>
  );
}

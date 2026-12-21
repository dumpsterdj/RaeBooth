import { useEffect, useState } from 'react';
import { controller } from '../app/controller';
import { exportPng } from '../app/exporter';
import { commandHooks } from '../console/commands';
import { themeColors } from '../engine/themes';
import { COLS_MAX, COLS_MIN, STYLE_IDS } from '../engine/types';
import { log, useApp, useExportOptions, useSettings } from '../state/store';
import { applyLinkedLook } from '../state/share';
import { Console, focusCommandBar } from './Console';
import { ControlPanel } from './ControlPanel';
import { Header } from './Header';
import { HelpDialog } from './HelpDialog';
import { Transport } from './Transport';
import { Viewer } from './Viewer';

declare global {
  interface Window {
    /** Development builds only: handles for poking at the app from the browser console. */
    tbm?: { controller: typeof controller; useSettings: typeof useSettings; useApp: typeof useApp; useExportOptions: typeof useExportOptions };
  }
}

function isTyping(t: EventTarget | null): boolean {
  const el = t as HTMLElement | null;
  if (!el) return false;
  return el.isContentEditable || el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT';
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
    const root = document.documentElement.style;
    root.setProperty('--accent', `rgb(${r} ${g} ${b})`);
    root.setProperty('--accent-soft', `rgb(${r} ${g} ${b} / 0.14)`);
    root.setProperty('--accent-glow', `rgb(${r} ${g} ${b} / 0.35)`);
  }, [theme, custom]);
}

function onShortcut(e: KeyboardEvent): void {
  if (e.ctrlKey || e.metaKey || e.altKey || isTyping(e.target)) return;
  const app = useApp.getState();
  if (app.helpOpen) return;
  const settings = useSettings.getState();
  const s = settings.settings;
  const k = e.key;
  let handled = true;
  if (k === ' ') controller.togglePlay();
  else if (k >= '1' && k <= '8') {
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
  else if (k === 'e' || k === 'E') app.set({ panel: 'export' });
  else if (k === 'p' || k === 'P') void exportPng();
  else if (k === 'm' || k === 'M') app.set({ muted: !app.muted });
  else if (k === 'l' || k === 'L') app.set({ loop: !app.loop });
  else if (k === 'f' || k === 'F') {
    const stage = document.querySelector<HTMLElement>('.viewer');
    if (document.fullscreenElement) void document.exitFullscreen();
    else void stage?.requestFullscreen?.().catch(() => undefined);
  } else if (k === '/') focusCommandBar.current();
  else if (k === '?') app.set({ helpOpen: true });
  else handled = false;
  if (handled) e.preventDefault();
}

export function App() {
  const [dragging, setDragging] = useState(false);
  useAccent();

  useEffect(() => {
    if (import.meta.env.DEV) window.tbm = { controller, useSettings, useApp, useExportOptions };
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
    window.addEventListener('dragenter', enter);
    window.addEventListener('dragover', over);
    window.addEventListener('dragleave', leave);
    window.addEventListener('drop', drop);
    window.addEventListener('paste', paste);
    window.addEventListener('keydown', onShortcut);
    window.addEventListener('hashchange', applyLinkedLook);
    return () => {
      window.removeEventListener('dragenter', enter);
      window.removeEventListener('dragover', over);
      window.removeEventListener('dragleave', leave);
      window.removeEventListener('drop', drop);
      window.removeEventListener('paste', paste);
      window.removeEventListener('keydown', onShortcut);
      window.removeEventListener('hashchange', applyLinkedLook);
    };
  }, []);

  return (
    <div className="app">
      <Header />
      <main className="main">
        <div className="left">
          <Viewer dragging={dragging} />
          <Transport />
          <Console />
        </div>
        <ControlPanel />
      </main>
      <HelpDialog />
    </div>
  );
}

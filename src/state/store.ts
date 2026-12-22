import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import type { Recommendation, SceneStats } from '../engine/ai/scene';
import type { ModelStatus, VisionModel } from '../engine/ai/vision';
import {
  ASPECTS,
  BG_MODES,
  BINARY_MODES,
  BLOCK_MODES,
  COLS_MAX,
  COLS_MIN,
  DEFAULT_SETTINGS,
  DITHERS,
  FITS,
  OVERLAY_POSITIONS,
  RAMP_PRESETS,
  REVEAL_MODES,
  STYLE_IDS,
  THEME_IDS,
  type Settings,
} from '../engine/types';

export type DeepPartial<T> = { [K in keyof T]?: T[K] extends object ? Partial<T[K]> : T[K] };

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Allowed values for string settings, keyed by path, so stale or hand-edited data cannot select missing styles. */
const ENUMS: Record<string, readonly string[]> = {
  style: STYLE_IDS,
  theme: THEME_IDS,
  fit: FITS,
  aspect: ASPECTS,
  dither: DITHERS,
  blockMode: BLOCK_MODES,
  binaryMode: BINARY_MODES,
  'ai.bg': BG_MODES,
  'ai.bgStyle': STYLE_IDS,
  'reveal.mode': REVEAL_MODES,
  'overlay.position': OVERLAY_POSITIONS,
};

/** Numeric limits (the widest the panels or console allow), so links and stored data cannot push values out of range. */
const RANGES: Record<string, readonly [number, number]> = {
  brightness: [-0.5, 0.5],
  contrast: [-0.5, 1],
  gamma: [0.4, 2.5],
  saturation: [0, 2],
  codeSpeed: [0, 40],
  matrixSpeed: [0, 3],
  matrixDensity: [0, 1],
  edgeThreshold: [0.02, 0.6],
  'reveal.duration': [0.2, 20],
  'reveal.delay': [0, 5],
  'overlay.speed': [0, 60],
  'audio.amount': [0, 1],
};

/** Text checks, matching what the panels and console accept. */
const TEXT_RULES: Record<string, (v: string) => boolean> = {
  ramp: (v) => [...v].length >= 2,
  customColor: (v) => /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(v),
  'overlay.text': (v) => v.length <= 200,
  codeText: (v) => v.length <= 200_000,
};

function accepts(path: string, v: unknown, cur: unknown): boolean {
  if (v === undefined || typeof v !== typeof cur) return false;
  if (typeof v === 'number' && !Number.isFinite(v)) return false;
  if (typeof v === 'string' && TEXT_RULES[path] && !TEXT_RULES[path](v)) return false;
  const allowed = ENUMS[path];
  return !allowed || allowed.includes(v as string);
}

function clampTo(path: string, v: unknown): unknown {
  const range = RANGES[path] ?? (path.startsWith('crt.') ? ([0, 1] as const) : null);
  return typeof v === 'number' && range ? Math.min(range[1], Math.max(range[0], v)) : v;
}

/** Shallow merge per nested section (settings are at most two levels deep); unknown keys and invalid values are dropped. */
export function mergeSettings(base: Settings, patch: DeepPartial<Settings> | Obj | null | undefined): Settings {
  if (!patch) return base;
  const out: Obj = { ...base };
  for (const [k, v] of Object.entries(patch)) {
    if (!Object.hasOwn(base, k) || v === undefined) continue;
    const cur = (base as unknown as Obj)[k];
    if (isObj(cur)) {
      if (!isObj(v)) continue;
      const next: Obj = { ...cur };
      for (const [kk, vv] of Object.entries(v)) if (Object.hasOwn(cur, kk) && accepts(`${k}.${kk}`, vv, cur[kk])) next[kk] = clampTo(`${k}.${kk}`, vv);
      out[k] = next;
    } else if (accepts(k, v, cur)) out[k] = clampTo(k, v);
  }
  out.cols = Math.round(Math.min(COLS_MAX, Math.max(COLS_MIN, out.cols as number)));
  return out as unknown as Settings;
}

export const BUILTIN_PRESETS: Record<string, DeepPartial<Settings>> = {
  reel: { style: 'code', cols: 160, theme: 'green', tint: false, crt: { enabled: true, intensity: 0.4 }, ai: { bg: 'dim' } },
  matrix: { style: 'matrix', cols: 140, theme: 'green', matrixSpeed: 1, matrixDensity: 0.65, ai: { bg: 'rain' }, crt: { enabled: true, intensity: 0.5 } },
  retro: { style: 'classic', cols: 120, theme: 'amber', ramp: RAMP_PRESETS.standard, crt: { enabled: true, intensity: 0.7, curvature: 0.6 } },
  hd: { style: 'braille', cols: 240, theme: 'white', dither: 'floyd', crt: { enabled: false } },
  neon: { style: 'blocks', cols: 160, blockMode: 'quad', saturation: 1.6, crt: { enabled: true, intensity: 0.45 } },
  blueprint: { style: 'edges', cols: 180, theme: 'custom', customColor: '#7cc4ff', edgeFill: false, crt: { enabled: true, intensity: 0.3 } },
};

interface SettingsState {
  settings: Settings;
  presets: Record<string, Settings>;
  update(patch: DeepPartial<Settings>): void;
  reset(): void;
  savePreset(name: string): void;
  deletePreset(name: string): void;
  /** Applies a user or built-in preset; returns false when the name is unknown. */
  applyPreset(name: string): boolean;
}

export const useSettings = create<SettingsState>()(
  persist(
    (set, get) => ({
      settings: DEFAULT_SETTINGS,
      presets: {},
      update: (patch) => set({ settings: mergeSettings(get().settings, patch) }),
      reset: () => set({ settings: DEFAULT_SETTINGS }),
      savePreset: (name) => set({ presets: { ...get().presets, [name]: get().settings } }),
      deletePreset: (name) => {
        const presets = { ...get().presets };
        delete presets[name];
        set({ presets });
      },
      applyPreset: (name) => {
        const user = get().presets[name];
        if (user) {
          set({ settings: mergeSettings(DEFAULT_SETTINGS, user as unknown as Obj) });
          return true;
        }
        const builtin = BUILTIN_PRESETS[name];
        if (!builtin) return false;
        // Built-ins only change look-related fields; keep the user's framing and text.
        set({ settings: mergeSettings(get().settings, builtin) });
        return true;
      },
    }),
    {
      name: 'tbm-settings',
      version: 1,
      storage: createJSONStorage(() => localStorage),
      merge: (persisted, current) => {
        const p = (persisted ?? {}) as Partial<SettingsState>;
        const presets: Record<string, Settings> = {};
        for (const [k, v] of Object.entries(p.presets ?? {})) presets[k] = mergeSettings(DEFAULT_SETTINGS, v as unknown as Obj);
        return { ...current, settings: mergeSettings(DEFAULT_SETTINGS, (p.settings ?? {}) as unknown as Obj), presets };
      },
      partialize: (s) => ({ settings: s.settings, presets: s.presets }),
    },
  ),
);

export type MediaKind = 'image' | 'video' | 'webcam';

export interface MediaInfo {
  kind: MediaKind;
  name: string;
  width: number;
  height: number;
  /** Seconds; 0 for images and webcam. */
  duration: number;
  hasAudio: boolean;
  sample?: boolean;
}

export type LineKind = 'ok' | 'info' | 'warn' | 'error' | 'cmd' | 'out' | 'ai' | 'boot';

export interface ConsoleLine {
  id: number;
  kind: LineKind;
  text: string;
}

/** Progress of a recording from the live camera, which runs until stopped or the limit is reached. */
export interface LiveCapture {
  /** Seconds recorded so far. */
  elapsed: number;
  /** Maximum length in seconds. */
  limit: number;
}

export interface ExportJob {
  label: string;
  /** 0..1, or -1 when indeterminate. */
  progress: number;
  /** Set while recording the live camera (the preview stays usable). */
  live?: LiveCapture;
  cancel?: () => void;
}

export interface RenderStats {
  fps: number;
  /** Pipeline milliseconds per frame. */
  ms: number;
  cols: number;
  rows: number;
  renderer: string;
}

export type PanelTab = 'style' | 'tone' | 'look' | 'ai' | 'fx' | 'export';

export interface Analysis {
  stats: SceneStats;
  rec: Recommendation;
}

interface AppState {
  media: MediaInfo | null;
  loading: string | null;
  playing: boolean;
  currentTime: number;
  trim: [number, number];
  loop: boolean;
  muted: boolean;
  /** Compare slider position 0..1, or -1 when off. */
  compare: number;
  lines: ConsoleLine[];
  analysis: Analysis | null;
  models: Record<VisionModel, ModelStatus>;
  job: ExportJob | null;
  stats: RenderStats;
  panel: PanelTab;
  cameras: { id: string; label: string }[];
  cameraId: string;
  helpOpen: boolean;
  set(patch: Partial<Omit<AppState, 'set' | 'log' | 'clearLog'>>): void;
  log(kind: LineKind, text: string): void;
  clearLog(): void;
}

let lineId = 0;
const MAX_LINES = 400;

export const useApp = create<AppState>()((set, get) => ({
  media: null,
  loading: null,
  playing: false,
  currentTime: 0,
  trim: [0, 0],
  loop: true,
  muted: true,
  compare: -1,
  lines: [],
  analysis: null,
  models: { segmenter: 'off', faces: 'off', objects: 'off' },
  job: null,
  stats: { fps: 0, ms: 0, cols: 0, rows: 0, renderer: '' },
  panel: 'style',
  cameras: [],
  cameraId: '',
  helpOpen: false,
  set: (patch) => set(patch),
  log: (kind, text) => {
    const lines = get().lines;
    const next = lines.length >= MAX_LINES ? lines.slice(lines.length - MAX_LINES + 1) : lines.slice();
    for (const part of text.split('\n')) next.push({ id: ++lineId, kind, text: part });
    set({ lines: next });
  },
  clearLog: () => set({ lines: [] }),
}));

export const log = (kind: LineKind, text: string): void => useApp.getState().log(kind, text);

export type AnsiExportMode = 'truecolor' | '256' | 'mono';

export interface ExportOptions {
  /** Long side of PNG exports in pixels. */
  pngLong: number;
  ansi: AnsiExportMode;
  videoFormat: 'mp4' | 'webm';
  /** Long side of video exports in pixels. */
  videoLong: number;
  keepAudio: boolean;
  /** Length of clips rendered from still images, seconds. */
  clipSeconds: number;
  gifLong: number;
  gifFps: number;
  gifSeconds: number;
  playerLang: 'node' | 'python';
  playerCols: number;
  playerColor: boolean;
  playerFps: number;
}

export const DEFAULT_EXPORT: ExportOptions = {
  pngLong: 1920,
  ansi: 'truecolor',
  videoFormat: 'mp4',
  videoLong: 1080,
  keepAudio: true,
  clipSeconds: 6,
  gifLong: 480,
  gifFps: 12,
  gifSeconds: 10,
  playerLang: 'node',
  playerCols: 100,
  playerColor: true,
  playerFps: 15,
};

interface ExportState {
  options: ExportOptions;
  setOptions(patch: Partial<ExportOptions>): void;
}

export const useExportOptions = create<ExportState>()(
  persist(
    (set, get) => ({
      options: DEFAULT_EXPORT,
      setOptions: (patch) => set({ options: { ...get().options, ...patch } }),
    }),
    {
      name: 'tbm-export',
      version: 1,
      storage: createJSONStorage(() => localStorage),
      merge: (persisted, current) => {
        const p = ((persisted ?? {}) as Partial<ExportState>).options ?? {};
        const options = { ...DEFAULT_EXPORT };
        for (const [k, v] of Object.entries(p)) {
          const key = k as keyof ExportOptions;
          if (key in DEFAULT_EXPORT && typeof v === typeof DEFAULT_EXPORT[key]) (options as Record<string, unknown>)[key] = v;
        }
        return { ...current, options };
      },
      partialize: (s) => ({ options: s.options }),
    },
  ),
);

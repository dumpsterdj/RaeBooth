import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import type { StyleId } from '../engine/types';

export const CAPTURE_MODES = ['photo', 'polaroid', 'strip', 'gif', 'video'] as const;
export type CaptureMode = (typeof CAPTURE_MODES)[number];

/** Self-timer choices in seconds (0 = shoot immediately). */
export const TIMER_STEPS = [0, 3, 5, 10] as const;

/** Pictures in a photo strip. */
export const STRIP_SHOTS = 4;

/** Card colours of a Polaroid print ("theme" uses the colour theme of the effect). */
export const POLAROID_FRAMES = ['white', 'cream', 'black', 'theme'] as const;
export type PolaroidFrame = (typeof POLAROID_FRAMES)[number];

/** Longest handwritten caption that still fits under the picture. */
export const CAPTION_MAX = 40;

export interface Shot {
  id: number;
  kind: CaptureMode;
  blob: Blob;
  /** Object URL for previews; revoked when the shot is removed. */
  url: string;
  /** File name used for downloads. */
  name: string;
  style: StyleId;
  createdAt: number;
  /** Downloaded or shared at least once. */
  saved: boolean;
}

export type NewShot = Pick<Shot, 'kind' | 'blob' | 'name' | 'style'>;

interface BoothPrefs {
  mode: CaptureMode;
  timer: number;
  sound: boolean;
  polaroidFrame: PolaroidFrame;
  /** Written under Polaroid pictures; empty prints the date. */
  polaroidCaption: string;
}

interface BoothState extends BoothPrefs {
  /** Captures of this session, newest first. */
  shots: Shot[];
  /** Seconds left on the self-timer, 0 when no countdown is showing. */
  countdown: number;
  /** Increments on every shutter release (drives the flash animation). */
  flash: number;
  /** A capture sequence is running. */
  busy: boolean;
  /** Current picture of a running photo strip (1-based), 0 otherwise. */
  stripShot: number;
  /** Shot open in the viewer, or null. */
  viewing: number | null;
  /** Polaroid that is ejecting and developing over the booth, or null. */
  printing: number | null;
  set(patch: Partial<Omit<BoothState, 'set' | 'addShot' | 'restoreShot' | 'removeShot' | 'clearShots' | 'markSaved'>>): void;
  addShot(shot: NewShot): Shot;
  /** Puts a removed shot back at its old position (undo). */
  restoreShot(shot: Shot, index: number): void;
  removeShot(id: number): void;
  clearShots(): void;
  markSaved(ids: readonly number[]): void;
}

const DEFAULT_PREFS: BoothPrefs = { mode: 'photo', timer: 3, sound: true, polaroidFrame: 'white', polaroidCaption: '' };

let shotId = 0;

export const useBooth = create<BoothState>()(
  persist(
    (set, get) => ({
      ...DEFAULT_PREFS,
      shots: [],
      countdown: 0,
      flash: 0,
      busy: false,
      stripShot: 0,
      viewing: null,
      printing: null,
      set: (patch) => set(patch),
      addShot: (s) => {
        const shot: Shot = { ...s, id: ++shotId, url: URL.createObjectURL(s.blob), createdAt: Date.now(), saved: false };
        set({ shots: [shot, ...get().shots] });
        return shot;
      },
      restoreShot: (shot, index) => {
        const shots = get().shots;
        if (shots.some((s) => s.id === shot.id)) return;
        const next = [...shots];
        next.splice(Math.min(index, next.length), 0, { ...shot, url: URL.createObjectURL(shot.blob) });
        set({ shots: next });
      },
      removeShot: (id) => {
        const { shots, viewing, printing } = get();
        const i = shots.findIndex((s) => s.id === id);
        if (i < 0) return;
        URL.revokeObjectURL(shots[i].url);
        const next = shots.filter((s) => s.id !== id);
        // Keep the viewer open on a neighbour so deleting several in a row is quick.
        const neighbour = next[Math.min(i, next.length - 1)]?.id ?? null;
        set({ shots: next, viewing: viewing === id ? neighbour : viewing, printing: printing === id ? null : printing });
      },
      clearShots: () => {
        for (const s of get().shots) URL.revokeObjectURL(s.url);
        set({ shots: [], viewing: null, printing: null });
      },
      markSaved: (ids) => set({ shots: get().shots.map((s) => (ids.includes(s.id) ? { ...s, saved: true } : s)) }),
    }),
    {
      name: 'tbm-booth',
      version: 1,
      storage: createJSONStorage(() => localStorage),
      merge: (persisted, current) => {
        const p = (persisted ?? {}) as Partial<BoothPrefs>;
        return {
          ...current,
          mode: CAPTURE_MODES.includes(p.mode as CaptureMode) ? (p.mode as CaptureMode) : DEFAULT_PREFS.mode,
          timer: TIMER_STEPS.includes(p.timer as (typeof TIMER_STEPS)[number]) ? (p.timer as number) : DEFAULT_PREFS.timer,
          sound: typeof p.sound === 'boolean' ? p.sound : DEFAULT_PREFS.sound,
          polaroidFrame: POLAROID_FRAMES.includes(p.polaroidFrame as PolaroidFrame) ? (p.polaroidFrame as PolaroidFrame) : DEFAULT_PREFS.polaroidFrame,
          polaroidCaption: typeof p.polaroidCaption === 'string' ? p.polaroidCaption.slice(0, CAPTION_MAX) : DEFAULT_PREFS.polaroidCaption,
        };
      },
      partialize: (s): BoothPrefs => ({ mode: s.mode, timer: s.timer, sound: s.sound, polaroidFrame: s.polaroidFrame, polaroidCaption: s.polaroidCaption }),
    },
  ),
);

export const unsavedShots = (): number => useBooth.getState().shots.filter((s) => !s.saved).length;

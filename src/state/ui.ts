import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { useApp, type PanelTab } from './store';

export type ToastKind = 'ok' | 'info' | 'warn' | 'error';

export interface ToastAction {
  label: string;
  run(): void;
}

export interface Toast {
  id: number;
  kind: ToastKind;
  text: string;
  action?: ToastAction;
}

interface UiState {
  /** Settings sidebar visible. */
  inspector: boolean;
  /** Terminal drawer open. */
  terminal: boolean;
  /** Settings sections the user opened or closed, by key (others use their default). */
  sections: Record<string, boolean>;
  toasts: Toast[];
  set(patch: Partial<Pick<UiState, 'inspector' | 'terminal'>>): void;
  setSection(key: string, open: boolean): void;
  toast(text: string, kind?: ToastKind, action?: ToastAction): void;
  dismiss(id: number): void;
}

const MAX_TOASTS = 3;
const LIFETIME: Record<ToastKind, number> = { ok: 3200, info: 3200, warn: 5000, error: 7000 };
let toastId = 0;

export const useUi = create<UiState>()(
  persist(
    (set, get) => ({
      inspector: true,
      terminal: false,
      sections: {},
      toasts: [],
      set: (patch) => set(patch),
      setSection: (key, open) => set({ sections: { ...get().sections, [key]: open } }),
      toast: (text, kind = 'ok', action) => {
        const t: Toast = { id: ++toastId, kind, text, action };
        // The same message twice in a row only refreshes the existing toast.
        const rest = get().toasts.filter((x) => x.text !== text);
        set({ toasts: [...rest, t].slice(-MAX_TOASTS) });
        setTimeout(() => get().dismiss(t.id), action ? 6000 : LIFETIME[kind]);
      },
      dismiss: (id) => {
        if (get().toasts.some((t) => t.id === id)) set({ toasts: get().toasts.filter((t) => t.id !== id) });
      },
    }),
    {
      name: 'tbm-ui',
      version: 1,
      storage: createJSONStorage(() => localStorage),
      merge: (persisted, current) => {
        const p = (persisted ?? {}) as Partial<UiState>;
        const sections: Record<string, boolean> = {};
        if (p.sections && typeof p.sections === 'object') {
          for (const [k, v] of Object.entries(p.sections).slice(0, 60)) if (typeof v === 'boolean') sections[k] = v;
        }
        return {
          ...current,
          inspector: typeof p.inspector === 'boolean' ? p.inspector : current.inspector,
          sections,
        };
      },
      partialize: (s) => ({ inspector: s.inspector, sections: s.sections }),
    },
  ),
);

export const toast = (text: string, kind: ToastKind = 'ok', action?: ToastAction): void => useUi.getState().toast(text, kind, action);

/** Shows the settings sidebar on the given tab. */
export function openPanel(panel: PanelTab): void {
  useApp.getState().set({ panel });
  useUi.getState().set({ inspector: true });
}

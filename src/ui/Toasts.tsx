import { useEffect } from 'react';
import { STYLES } from '../engine/styles';
import { STYLE_IDS, type StyleId } from '../engine/types';
import { useApp, type ConsoleLine } from '../state/store';
import { useUi, type ToastKind } from '../state/ui';
import { Icon, type IconName } from './icons';

const ICON: Record<ToastKind, IconName> = { ok: 'ok', info: 'info', warn: 'warn', error: 'error' };

/** Success messages worth a toast; everything else stays in the terminal log. */
const OK_TOAST = /^(saved |copied |link to this look|preset |deleted preset|settings reset|applied the shared look|microphone on)/;

function toastText(line: ConsoleLine): string | null {
  if (line.kind === 'warn' || line.kind === 'error') return line.text;
  if (line.kind !== 'ok') return null;
  const auto = /^style set to "(\w+)"/.exec(line.text);
  if (auto && (STYLE_IDS as readonly string[]).includes(auto[1])) return `AI picked the ${STYLES[auto[1] as StyleId].label} effect for this picture`;
  return OK_TOAST.test(line.text) ? line.text : null;
}

const capitalise = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** While the terminal is closed, important log lines surface as toasts. */
function useLogToasts(): void {
  useEffect(() => {
    const initial = useApp.getState().lines;
    let seen = initial.length ? initial[initial.length - 1].id : 0;
    return useApp.subscribe((s, prev) => {
      if (s.lines === prev.lines || !s.lines.length) return;
      const fresh = s.lines.filter((l) => l.id > seen);
      if (!fresh.length) return;
      seen = fresh[fresh.length - 1].id;
      const ui = useUi.getState();
      if (ui.terminal) return;
      for (const line of fresh) {
        const text = toastText(line);
        if (text) ui.toast(capitalise(text), line.kind as ToastKind);
      }
    });
  }, []);
}

export function Toasts() {
  useLogToasts();
  const toasts = useUi((s) => s.toasts);
  const dismiss = useUi((s) => s.dismiss);
  return (
    <div className="toasts" role="status" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={`toast ${t.kind}`}>
          <Icon name={ICON[t.kind]} size={18} className="toast-icon" />
          <span className="toast-text">{t.text}</span>
          {t.action && (
            <button
              className="toast-action"
              onClick={() => {
                t.action?.run();
                dismiss(t.id);
              }}
            >
              {t.action.label}
            </button>
          )}
          <button className="toast-x" onClick={() => dismiss(t.id)} aria-label="Dismiss">
            <Icon name="close" size={14} />
          </button>
        </div>
      ))}
    </div>
  );
}

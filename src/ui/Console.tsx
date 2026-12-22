import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { complete, runCommand } from '../console/commands';
import { log, useApp, type ConsoleLine } from '../state/store';
import { useUi } from '../state/ui';
import { Icon } from './icons';

const HEX = /#[0-9a-f]{6}\b/gi;
const HISTORY_KEY = 'tbm-history';
const MIN_HEIGHT = 140;

function withSwatches(text: string): ReactNode {
  if (!text.includes('#')) return text;
  const out: ReactNode[] = [];
  let last = 0;
  for (const m of text.matchAll(HEX)) {
    const i = m.index ?? 0;
    out.push(text.slice(last, i));
    out.push(<span key={i} className="swatch" style={{ background: m[0] }} />);
    out.push(m[0]);
    last = i + m[0].length;
  }
  out.push(text.slice(last));
  return out;
}

function Line({ line }: { line: ConsoleLine }) {
  return <div className={`line ${line.kind}`}>{line.kind === 'ai' || line.kind === 'out' || line.kind === 'ok' ? withSwatches(line.text) : line.text}</div>;
}

function loadHistory(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(HISTORY_KEY) ?? '[]');
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').slice(-100) : [];
  } catch {
    return [];
  }
}

/** The terminal drawer: the full log and the command line. Stays mounted while closed so the log keeps filling. */
export function Console() {
  const lines = useApp((s) => s.lines);
  const clearLog = useApp((s) => s.clearLog);
  const open = useUi((s) => s.terminal);
  const setUi = useUi((s) => s.set);
  const logRef = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const [height, setHeight] = useState(260);

  useLayoutEffect(() => {
    const el = logRef.current;
    if (el && open && stick.current) el.scrollTop = el.scrollHeight;
  }, [lines, open]);

  useEffect(() => {
    if (!open) return;
    stick.current = true;
    const el = logRef.current;
    if (el) el.scrollTop = el.scrollHeight;
    focusCommandBar.current();
  }, [open]);

  return (
    <section className="terminal" hidden={!open} style={{ height }} aria-label="Terminal" data-testid="console">
      <div
        className="terminal-grip"
        role="separator"
        aria-orientation="horizontal"
        aria-label="Resize the terminal"
        onPointerDown={(e) => {
          const startY = e.clientY;
          const startH = height;
          const max = Math.max(MIN_HEIGHT, window.innerHeight * 0.6);
          const el = e.currentTarget;
          el.setPointerCapture(e.pointerId);
          const move = (ev: PointerEvent) => setHeight(Math.round(Math.min(max, Math.max(MIN_HEIGHT, startH + startY - ev.clientY))));
          const up = () => {
            el.removeEventListener('pointermove', move);
            el.removeEventListener('pointerup', up);
            el.removeEventListener('pointercancel', up);
          };
          el.addEventListener('pointermove', move);
          el.addEventListener('pointerup', up);
          el.addEventListener('pointercancel', up);
        }}
      />
      <div className="terminal-head">
        <span className="terminal-dots" aria-hidden="true">
          <i />
          <i />
          <i />
        </span>
        <span className="terminal-title">
          <Icon name="terminal" size={15} />
          Terminal
        </span>
        <span className="terminal-sub">
          type <code>help</code> for every command
        </span>
        <span className="spacer" />
        <button className="icon-btn small" onClick={clearLog} title="Clear the log (Ctrl+L)" aria-label="Clear the log">
          <Icon name="trash" size={15} />
        </button>
        <button className="icon-btn small" onClick={() => setUi({ terminal: false })} title="Close (`)" aria-label="Close the terminal">
          <Icon name="down" size={16} />
        </button>
      </div>
      <div
        className="console-log"
        ref={logRef}
        role="log"
        aria-label="Console output"
        onScroll={(e) => {
          const el = e.currentTarget;
          stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24;
        }}
      >
        {lines.map((l) => (
          <Line key={l.id} line={l} />
        ))}
      </div>
      <CommandBar />
    </section>
  );
}

export const focusCommandBar = { current: (): void => undefined };

function CommandBar() {
  const [value, setValue] = useState('');
  const history = useRef<string[]>(loadHistory());
  const cursor = useRef(-1);
  const draft = useRef('');
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    focusCommandBar.current = () => inputRef.current?.focus();
  }, []);

  const submit = () => {
    const line = value.trim();
    setValue('');
    cursor.current = -1;
    if (!line) return;
    const h = history.current;
    if (h[h.length - 1] !== line) h.push(line);
    if (h.length > 100) h.splice(0, h.length - 100);
    try {
      localStorage.setItem(HISTORY_KEY, JSON.stringify(h));
    } catch {
      // Storage can be unavailable (private mode); history then lasts for this session only.
    }
    void runCommand(line);
  };

  const recall = (dir: -1 | 1) => {
    const h = history.current;
    if (!h.length) return;
    if (cursor.current === -1) {
      if (dir === 1) return;
      draft.current = value;
      cursor.current = h.length - 1;
    } else {
      cursor.current += dir;
      if (cursor.current >= h.length) {
        cursor.current = -1;
        setValue(draft.current);
        return;
      }
      cursor.current = Math.max(0, cursor.current);
    }
    setValue(h[cursor.current]);
  };

  return (
    <form
      className="commandbar"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <label htmlFor="cmd" className="prompt">
        you@raebooth:~$
      </label>
      <input
        id="cmd"
        ref={inputRef}
        value={value}
        autoComplete="off"
        autoCapitalize="off"
        spellCheck={false}
        placeholder='Type a command, e.g. "style matrix", "shoot strip" or "help"'
        data-testid="command"
        onChange={(e) => {
          setValue(e.target.value);
          cursor.current = -1;
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowUp') {
            e.preventDefault();
            recall(-1);
          } else if (e.key === 'ArrowDown') {
            e.preventDefault();
            recall(1);
          } else if (e.key === 'Tab' && value.trim()) {
            e.preventDefault();
            const r = complete(value);
            setValue(r.line);
            if (r.candidates.length > 1) log('info', r.candidates.join('  '));
          } else if (e.key === 'Escape') {
            e.preventDefault();
            if (value) setValue('');
            else {
              e.currentTarget.blur();
              useUi.getState().set({ terminal: false });
            }
          } else if (e.key === 'l' && e.ctrlKey) {
            e.preventDefault();
            useApp.getState().clearLog();
          }
        }}
      />
      <span className="hint">Tab completes · ↑↓ history</span>
    </form>
  );
}

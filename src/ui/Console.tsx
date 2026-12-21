import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { complete, runCommand } from '../console/commands';
import { log, useApp, type ConsoleLine } from '../state/store';

const HEX = /#[0-9a-f]{6}\b/gi;
const HISTORY_KEY = 'tbm-history';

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

export function Console() {
  const lines = useApp((s) => s.lines);
  const logRef = useRef<HTMLDivElement>(null);
  const stick = useRef(true);

  useLayoutEffect(() => {
    const el = logRef.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [lines]);

  return (
    <div className="console" data-testid="console">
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
    </div>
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
        you@tbm:~$
      </label>
      <input
        id="cmd"
        ref={inputRef}
        value={value}
        autoComplete="off"
        autoCapitalize="off"
        spellCheck={false}
        placeholder='type a command, e.g. "style matrix" or "help"'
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
            setValue('');
            e.currentTarget.blur();
          } else if (e.key === 'l' && e.ctrlKey) {
            e.preventDefault();
            useApp.getState().clearLog();
          }
        }}
      />
      <span className="hint">Tab ↹ · ↑↓</span>
    </form>
  );
}

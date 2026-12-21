import { useEffect, useRef } from 'react';
import { COMMANDS } from '../console/commands';
import { useApp } from '../state/store';

export const SHORTCUTS: [string, string][] = [
  ['Space', 'play / pause (freeze the webcam)'],
  ['1 – 8', 'switch style'],
  ['[  ]', 'fewer / more columns'],
  [',  .', 'previous / next frame'],
  ['C', 'before / after compare slider'],
  ['R', 'replay reveal and caption'],
  ['O', 'open a file'],
  ['W', 'webcam'],
  ['E', 'export panel'],
  ['P', 'save PNG of this frame'],
  ['M / L', 'mute / loop video'],
  ['F', 'fullscreen preview'],
  ['/', 'focus the command line'],
  ['?', 'this help'],
];

export function HelpDialog() {
  const open = useApp((s) => s.helpOpen);
  const set = useApp((s) => s.set);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    ref.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') set({ helpOpen: false });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, set]);

  if (!open) return null;
  return (
    <div className="dialog-backdrop" onClick={() => set({ helpOpen: false })}>
      <div className="dialog" role="dialog" aria-modal="true" aria-labelledby="help-title" tabIndex={-1} ref={ref} onClick={(e) => e.stopPropagation()}>
        <div className="dialog-head">
          <div>
            <h2 id="help-title">TerminalBasedMedia</h2>
            <p>Turns photos, videos and your webcam into terminal-style art. Everything runs in your browser; nothing is uploaded.</p>
          </div>
          <button className="btn small icon" onClick={() => set({ helpOpen: false })} aria-label="Close help">
            ✕
          </button>
        </div>

        <h3>How it works</h3>
        <p>
          1. Drop, paste or open media (or start the webcam). 2. The app scans it: light, contrast, colour, detail, people, faces and objects. 3. It
          picks a fitting style and redraws every frame as characters. 4. Tweak it on the right, then export as PNG, text, HTML, ANSI, video, GIF or a
          script that plays in a real terminal.
        </p>

        <h3>Keyboard</h3>
        <table>
          <tbody>
            {SHORTCUTS.map(([k, d]) => (
              <tr key={k}>
                <td>
                  <kbd>{k}</kbd>
                </td>
                <td>{d}</td>
              </tr>
            ))}
          </tbody>
        </table>

        <h3>Console commands</h3>
        <table>
          <tbody>
            {COMMANDS.map((c) => (
              <tr key={c.name}>
                <td>
                  <code>
                    {c.name}
                    {c.usage ? ` ${c.usage}` : ''}
                  </code>
                </td>
                <td>{c.help}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

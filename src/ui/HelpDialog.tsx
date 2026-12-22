import { useEffect, useRef } from 'react';
import { COMMANDS } from '../console/commands';
import { useApp } from '../state/store';
import { Icon } from './icons';

export const SHORTCUTS: [string, string][] = [
  ['Enter', 'press the shutter'],
  ['T', 'self-timer: off, 3, 5 or 10 seconds'],
  ['Esc', 'cancel the countdown, stop a recording, close panels'],
  ['Space', 'freeze the camera / play and pause video'],
  ['1 – 8', 'switch effect'],
  ['[  ]', 'bigger / smaller characters'],
  ['C', 'before / after slider'],
  ['R', 'replay reveal and caption'],
  ['W', 'start the camera'],
  ['O', 'open a photo or video'],
  ['I', 'show or hide the settings'],
  ['E', 'export options'],
  ['P', 'save a PNG of this frame'],
  [',  .', 'previous / next video frame'],
  ['M / L', 'mute / loop video'],
  ['F', 'full screen'],
  ['`', 'open or close the terminal'],
  ['/', 'type a command'],
  ['?', 'this help'],
];

const STEPS: [string, string][] = [
  ['Pick a source', 'Start the camera, upload a photo or video, drop or paste a file, or try the sample.'],
  ['Choose an effect', 'Tap a live preview at the bottom. Fine-tune detail, light and colour in the settings on the right.'],
  ['Strike a pose', 'Choose Photo, Polaroid, Strip, GIF or Video, then press the shutter. The self-timer counts down first.'],
  ['Keep the best', 'Captures collect in the gallery on the left. Open one to download, share or copy it, or save them all as a .zip.'],
];

export function HelpDialog() {
  const open = useApp((s) => s.helpOpen);
  const set = useApp((s) => s.set);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const before = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    ref.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') set({ helpOpen: false });
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      before?.focus();
    };
  }, [open, set]);

  if (!open) return null;
  return (
    <div className="dialog-backdrop" onClick={() => set({ helpOpen: false })}>
      <div className="dialog" role="dialog" aria-modal="true" aria-labelledby="help-title" tabIndex={-1} ref={ref} onClick={(e) => e.stopPropagation()}>
        <div className="dialog-head">
          <div>
            <h2 id="help-title">How the booth works</h2>
            <p>RaeBooth redraws photos, videos and your camera as living terminal characters. Everything runs in your browser; nothing is uploaded.</p>
          </div>
          <button className="icon-btn" onClick={() => set({ helpOpen: false })} aria-label="Close help" title="Close (Esc)">
            <Icon name="close" />
          </button>
        </div>

        <ol className="steps">
          {STEPS.map(([title, text], i) => (
            <li key={title}>
              <span className="step-num">{i + 1}</span>
              <div>
                <b>{title}</b>
                <p>{text}</p>
              </div>
            </li>
          ))}
        </ol>

        <h3>Keyboard</h3>
        <div className="keys">
          {SHORTCUTS.map(([k, d]) => (
            <div key={k} className="key-row">
              <kbd>{k}</kbd>
              <span>{d}</span>
            </div>
          ))}
        </div>

        <details className="commands">
          <summary>
            <Icon name="terminal" size={16} />
            Terminal commands
            <span className="muted">open the terminal with ` and type them</span>
          </summary>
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
        </details>
      </div>
    </div>
  );
}

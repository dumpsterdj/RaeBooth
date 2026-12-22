import { useEffect, useRef } from 'react';
import { controller } from '../app/controller';
import { commandHooks } from '../console/commands';
import { useApp } from '../state/store';
import { openPanel, useUi } from '../state/ui';
import { Icon } from './icons';

export const ACCEPT = 'image/*,video/*,.mkv,.mov,.m4v,.webm,.avif,.heic';

function MediaChip() {
  const media = useApp((s) => s.media);
  const busy = useApp((s) => Boolean(s.loading || s.job));
  if (!media) return null;
  const label = media.kind === 'webcam' ? 'Live camera' : media.sample ? 'Sample picture' : media.name;
  return (
    <div className="media-chip" title={`${media.name} · ${media.width}×${media.height}`}>
      <span className={`media-dot ${media.kind}`} aria-hidden="true" />
      <span className="media-name">{label}</span>
      <span className="media-size">
        {media.width}×{media.height}
      </span>
      <button className="chip-x" disabled={busy} onClick={() => controller.closeMedia()} title="Close" aria-label="Close media">
        <Icon name="close" size={14} />
      </button>
    </div>
  );
}

export function Header() {
  const media = useApp((s) => s.media);
  const loading = useApp((s) => s.loading);
  const job = useApp((s) => s.job);
  const cameras = useApp((s) => s.cameras);
  const cameraId = useApp((s) => s.cameraId);
  const setApp = useApp((s) => s.set);
  const terminal = useUi((s) => s.terminal);
  const inspector = useUi((s) => s.inspector);
  const setUi = useUi((s) => s.set);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    commandHooks.openFile = () => fileRef.current?.click();
  }, []);

  const busy = Boolean(loading || job);
  const webcam = media?.kind === 'webcam';

  return (
    <header className="topbar">
      <div className="brand">
        <span className="brand-mark" aria-hidden="true">
          ▌▚
        </span>
        <span className="brand-name">RaeBooth</span>
        <span className="brand-tag">Terminal art</span>
      </div>

      <nav className="sources" aria-label="Picture source">
        <button className={`source${webcam ? ' active' : ''}`} disabled={busy} onClick={() => void controller.openWebcam()} title="Use your camera (W)" data-testid="webcam">
          <Icon name="camera" />
          <span>Camera</span>
        </button>
        <button className="source" disabled={busy} onClick={() => fileRef.current?.click()} title="Open a photo or video (O)" data-testid="open">
          <Icon name="upload" />
          <span>Upload</span>
        </button>
        <button className={`source${media?.sample ? ' active' : ''}`} disabled={busy} onClick={() => controller.openSample()} title="Load the built-in demo picture" data-testid="sample">
          <Icon name="sparkle" />
          <span>Sample</span>
        </button>
      </nav>

      {webcam && cameras.length > 1 && (
        <select className="camera-select" aria-label="Camera" value={cameraId} disabled={busy} onChange={(e) => void controller.openWebcam(e.target.value)}>
          {cameras.map((c) => (
            <option key={c.id} value={c.id}>
              {c.label}
            </option>
          ))}
        </select>
      )}
      <MediaChip />

      <div className="spacer" />

      <div className="topbar-actions">
        <button
          className={`icon-btn labelled${terminal ? ' active' : ''}`}
          aria-pressed={terminal}
          onClick={() => setUi({ terminal: !terminal })}
          title="Terminal: type commands and see the log (`)"
          data-testid="terminal-toggle"
        >
          <Icon name="terminal" />
          <span className="label">Terminal</span>
        </button>
        <button
          className={`icon-btn${inspector ? ' active' : ''}`}
          aria-pressed={inspector}
          onClick={() => setUi({ inspector: !inspector })}
          title="Settings panel (I)"
          aria-label="Settings panel"
          data-testid="inspector-toggle"
        >
          <Icon name="sidebar" />
        </button>
        <button className="icon-btn" onClick={() => setApp({ helpOpen: true })} title="Help and shortcuts (?)" aria-label="Help">
          <Icon name="help" />
        </button>
        <button className="btn primary" disabled={!media} onClick={() => openPanel('export')} title="Export (E)" data-testid="export-tab">
          <Icon name="export" size={16} />
          Export
        </button>
      </div>

      <input
        ref={fileRef}
        type="file"
        accept={ACCEPT}
        className="sr-only"
        tabIndex={-1}
        data-testid="file-input"
        onChange={(e) => {
          const files = e.target.files;
          if (files?.length) void controller.openFiles(files);
          e.target.value = '';
        }}
      />
    </header>
  );
}

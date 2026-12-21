import { useEffect, useRef } from 'react';
import { controller } from '../app/controller';
import { commandHooks } from '../console/commands';
import { useApp } from '../state/store';

export const ACCEPT = 'image/*,video/*,.mkv,.mov,.m4v,.webm,.avif,.heic';

export function Header() {
  const media = useApp((s) => s.media);
  const loading = useApp((s) => s.loading);
  const job = useApp((s) => s.job);
  const cameras = useApp((s) => s.cameras);
  const cameraId = useApp((s) => s.cameraId);
  const set = useApp((s) => s.set);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    commandHooks.openFile = () => fileRef.current?.click();
  }, []);

  const busy = Boolean(loading || job);

  return (
    <header className="header">
      <div className="brand">
        <span className="brand-mark" aria-hidden="true">
          ▌▚
        </span>
        <span>TerminalBasedMedia</span>
        <small>media → terminal</small>
      </div>

      <div className="header-actions">
        <button className="btn" disabled={busy} onClick={() => fileRef.current?.click()} title="Open an image or video (O)" data-testid="open">
          Open<span className="label-long"> file</span>
        </button>
        <button
          className={`btn${media?.kind === 'webcam' ? ' active' : ''}`}
          disabled={busy}
          onClick={() => void controller.openWebcam()}
          title="Use your camera (W)"
          data-testid="webcam"
        >
          Webcam
        </button>
        {media?.kind === 'webcam' && cameras.length > 1 && (
          <select
            aria-label="Camera"
            value={cameraId}
            disabled={busy}
            onChange={(e) => void controller.openWebcam(e.target.value)}
            style={{ maxWidth: 160 }}
          >
            {cameras.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </select>
        )}
        <button className="btn" disabled={busy} onClick={() => controller.openSample()} title="Load the built-in demo picture" data-testid="sample">
          Sample
        </button>
        {media && (
          <span className="media-chip" title={`${media.name} ${media.width}x${media.height}`}>
            <b>{media.kind === 'webcam' ? '● live' : media.name}</b> {media.width}x{media.height}
          </span>
        )}
        {media && (
          <button className="btn ghost small icon" disabled={busy} onClick={() => controller.closeMedia()} title="Close media" aria-label="Close media">
            ✕
          </button>
        )}
      </div>

      <div className="spacer" />

      <button className="btn primary" disabled={!media} onClick={() => set({ panel: 'export' })} title="Export (E)" data-testid="export-tab">
        Export
      </button>
      <button className="btn icon" onClick={() => set({ helpOpen: true })} title="Help and shortcuts (?)" aria-label="Help">
        ?
      </button>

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

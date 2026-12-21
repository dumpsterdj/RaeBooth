import { useEffect, useRef, type PointerEvent as ReactPointerEvent } from 'react';
import { controller } from '../app/controller';
import { commandHooks } from '../console/commands';
import { useApp, useSettings } from '../state/store';

const LOGO = String.raw`
 _____ ___ ___ __  __ ___ _  _   _   _
|_   _| __| _ \  \/  |_ _| \| | /_\ | |
  | | | _||   / |\/| || || .' |/ _ \| |__
  |_| |___|_|_\_|  |_|___|_|\_/_/ \_\____|
`.slice(1);

function EmptyState() {
  return (
    <div className="empty" data-testid="empty">
      <div className="empty-inner">
        <pre aria-hidden="true">{LOGO}</pre>
        <p style={{ color: 'var(--text)', fontSize: 15 }}>
          Turn any photo, video or your webcam into living terminal art<span className="cursor" aria-hidden="true" />
        </p>
        <p>The app studies each picture on your device (people, faces, objects, light and colour) and redraws it in characters.</p>
        <div className="actions">
          <button className="btn primary" onClick={() => commandHooks.openFile()}>
            Open a photo or video
          </button>
          <button className="btn" onClick={() => void controller.openWebcam()}>
            Use webcam
          </button>
          <button className="btn" onClick={() => controller.openSample()} data-testid="empty-sample">
            Try the sample
          </button>
        </div>
        <p>
          or drop / paste a file anywhere · type <code style={{ color: 'var(--accent)' }}>help</code> in the console
        </p>
        <p style={{ fontSize: 11, color: 'var(--faint)' }}>Nothing is uploaded: decoding, AI and exports all run in this browser tab.</p>
      </div>
    </div>
  );
}

function Stats() {
  const show = useSettings((s) => s.settings.showStats);
  const st = useApp((s) => s.stats);
  if (!show) return null;
  return (
    <div className="overlay-stats" data-testid="stats">
      {st.fps.toFixed(0)} fps · {st.ms.toFixed(1)} ms · {st.cols}x{st.rows} · {st.renderer}
    </div>
  );
}

function CompareHandle() {
  const compare = useApp((s) => s.compare);
  if (compare < 0) return null;
  return (
    <>
      <div className="compare-labels" aria-hidden="true">
        <span>original</span>
        <span>terminal</span>
      </div>
      <div className="compare-handle" style={{ left: `${compare * 100}%` }} data-testid="compare">
        <span>◀ ▶</span>
      </div>
    </>
  );
}

function JobOverlay() {
  const job = useApp((s) => s.job);
  if (!job) return null;
  const live = job.label.includes('Stop saves');
  const p = job.progress;
  return (
    <div className="busy" role="status" aria-live="polite" data-testid="job">
      <div className="busy-box">
        <div className="label">{job.label}</div>
        <div className={`bar${p < 0 ? ' indeterminate' : ''}`}>
          <div style={{ width: `${Math.max(0, Math.min(1, p)) * 100}%` }} />
        </div>
        <div className="row">
          <span>{p >= 0 ? `${Math.round(p * 100)}%` : 'working…'}</span>
          {job.cancel && (
            <button className={`btn small${live ? ' primary' : ''}`} onClick={() => job.cancel?.()} data-testid="job-cancel">
              {live ? 'Stop & save' : 'Cancel'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

export function Viewer({ dragging }: { dragging: boolean }) {
  const viewportRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const hostRef = useRef<HTMLDivElement>(null);
  const media = useApp((s) => s.media);
  const loading = useApp((s) => s.loading);
  const compare = useApp((s) => s.compare);
  const set = useApp((s) => s.set);
  const dragRef = useRef(false);

  useEffect(() => controller.mount({ viewport: viewportRef.current!, stage: stageRef.current!, canvasHost: hostRef.current! }), []);

  const moveSplit = (e: ReactPointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    set({ compare: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)) });
  };

  return (
    <div className={`viewer${dragging ? ' dragging' : ''}`} data-testid="viewer">
      <div className="viewport" ref={viewportRef}>
        <div
          className={`stage${media ? '' : ' hidden'}`}
          ref={stageRef}
          data-testid="stage"
          style={{ cursor: compare >= 0 ? 'ew-resize' : undefined }}
          onPointerDown={(e) => {
            if (compare < 0) return;
            dragRef.current = true;
            e.currentTarget.setPointerCapture(e.pointerId);
            moveSplit(e);
          }}
          onPointerMove={(e) => {
            if (dragRef.current) moveSplit(e);
          }}
          onPointerUp={() => (dragRef.current = false)}
          onPointerCancel={() => (dragRef.current = false)}
          onDoubleClick={() => controller.togglePlay()}
        >
          <div className="canvas-host" ref={hostRef} />
          <Stats />
          <CompareHandle />
        </div>
      </div>
      {!media && !loading && <EmptyState />}
      {loading && (
        <div className="loading-tag" role="status">
          {loading}…
        </div>
      )}
      <JobOverlay />
    </div>
  );
}

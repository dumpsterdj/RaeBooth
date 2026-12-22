import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { MODE_LABEL } from '../app/booth';
import { controller, fmtTime } from '../app/controller';
import { commandHooks } from '../console/commands';
import { STYLES } from '../engine/styles';
import { STRIP_SHOTS, useBooth, type Shot } from '../state/booth';
import { useApp, useSettings } from '../state/store';
import { Developing } from './Filmstrip';
import { Icon } from './icons';

function EmptyState() {
  return (
    <div className="hero" data-testid="empty">
      <div className="hero-inner">
        <div className="hero-mark" aria-hidden="true">
          <span>▌▚</span>
        </div>
        <h1>
          Strike a pose<span className="cursor" aria-hidden="true" />
        </h1>
        <p className="hero-lead">A photo booth that redraws you in living terminal characters. Pick an effect, smile, and take photos, Polaroids, strips, GIFs or videos.</p>
        <div className="hero-actions">
          <button className="btn primary large" onClick={() => void controller.openWebcam()}>
            <Icon name="camera" size={20} />
            Start camera
          </button>
          <button className="btn large" onClick={() => commandHooks.openFile()}>
            <Icon name="upload" size={20} />
            Upload photo or video
          </button>
          <button className="btn ghost large" onClick={() => controller.openSample()} data-testid="empty-sample">
            <Icon name="sparkle" size={20} />
            Try the sample
          </button>
        </div>
        <p className="hero-note">
          You can also drop or paste a file anywhere. Everything runs in this tab; nothing is uploaded.
        </p>
      </div>
    </div>
  );
}

function Stats() {
  const show = useSettings((s) => s.settings.showStats);
  const st = useApp((s) => s.stats);
  if (!show) return null;
  return (
    <div className="stage-stats" data-testid="stats">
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
        <span>Original</span>
        <span>Terminal</span>
      </div>
      <div className="compare-handle" style={{ left: `${compare * 100}%` }} data-testid="compare">
        <span>
          <Icon name="left" size={12} />
          <Icon name="right" size={12} />
        </span>
      </div>
    </>
  );
}

/** Live / frozen badge and the current effect, like a camera viewfinder. */
function StageBadges() {
  const media = useApp((s) => s.media);
  const playing = useApp((s) => s.playing);
  const live = useApp((s) => Boolean(s.job?.live));
  const style = useSettings((s) => s.settings.style);
  if (!media) return null;
  return (
    <>
      <div className="stage-badges">
        {media.kind === 'webcam' && !live && (
          <span className={`pill ${playing ? 'live' : 'frozen'}`}>
            {playing ? <span className="pulse-dot" aria-hidden="true" /> : <Icon name="freeze" size={13} />}
            {playing ? 'Live' : 'Frozen'}
          </span>
        )}
      </div>
      <div className="stage-effect">
        <span className="pill subtle">{STYLES[style].label}</span>
      </div>
    </>
  );
}

function Countdown() {
  const n = useBooth((s) => s.countdown);
  const stripShot = useBooth((s) => s.stripShot);
  if (n <= 0) return null;
  return (
    <div className="countdown" role="timer" aria-live="assertive" aria-label={`${n}`}>
      <div className="countdown-num" key={`${stripShot}-${n}`}>
        <svg viewBox="0 0 100 100" aria-hidden="true">
          <circle cx="50" cy="50" r="46" className="track" />
          <circle cx="50" cy="50" r="46" className="sweep" />
        </svg>
        <span>{n}</span>
      </div>
      <p className="countdown-hint">{stripShot > 0 ? `Picture ${stripShot} of ${STRIP_SHOTS}` : 'Get ready'} · Esc cancels</p>
    </div>
  );
}

function Flash() {
  const flash = useBooth((s) => s.flash);
  if (!flash) return null;
  return <div className="flash" key={flash} aria-hidden="true" />;
}

function StripProgress() {
  const shot = useBooth((s) => s.stripShot);
  if (!shot) return null;
  return (
    <div className="strip-progress" aria-live="polite">
      <span>Photo strip</span>
      <span className="strip-dots" aria-label={`picture ${shot} of ${STRIP_SHOTS}`}>
        {Array.from({ length: STRIP_SHOTS }, (_, i) => (
          <i key={i} className={i < shot - 1 ? 'done' : i === shot - 1 ? 'now' : ''} />
        ))}
      </span>
    </div>
  );
}

/** A live recording keeps the preview visible: a compact REC pill instead of a blocking dialog. */
function RecPill() {
  const job = useApp((s) => s.job);
  if (!job?.live) return null;
  const { elapsed, limit } = job.live;
  const gif = job.label.includes('GIF');
  return (
    <div className="rec-pill" role="status" data-testid="job">
      <span className="rec-dot" aria-hidden="true" />
      <span className="rec-label">{gif ? 'GIF' : 'REC'}</span>
      <span className="rec-time">
        {fmtTime(elapsed).replace(/\.\d$/, '')} / {fmtTime(limit).replace(/\.\d$/, '')}
      </span>
      <span className="rec-bar" aria-hidden="true">
        <i style={{ width: `${Math.min(1, elapsed / limit) * 100}%` }} />
      </span>
      <button className="btn small danger" onClick={() => job.cancel?.()} data-testid="job-cancel">
        <Icon name="stop" size={14} />
        Stop & save
      </button>
    </div>
  );
}

/** Total time a fresh Polaroid stays over the booth; it waits while the pointer is on it. */
const PRINT_MS = 7500;

/** A fresh Polaroid slides out of the booth and develops, then tucks itself away into the gallery. */
function Print({ shot }: { shot: Shot }) {
  const set = useBooth((s) => s.set);
  const [hover, setHover] = useState(false);
  const [leaving, setLeaving] = useState(false);
  useEffect(() => {
    if (hover || leaving) return;
    const t = setTimeout(() => setLeaving(true), Math.max(1500, shot.createdAt + PRINT_MS - Date.now()));
    return () => clearTimeout(t);
  }, [hover, leaving, shot.createdAt]);
  return (
    <button
      className={`print-out${leaving ? ' leaving' : ''}`}
      onClick={() => set({ viewing: shot.id, printing: null })}
      onPointerEnter={() => setHover(true)}
      onPointerLeave={() => setHover(false)}
      onAnimationEnd={(e) => {
        if (e.animationName.startsWith('print-away')) set({ printing: null });
      }}
      aria-label="Open your Polaroid"
      title="Open your Polaroid"
      data-testid="print-out"
    >
      <img src={shot.url} alt="" draggable={false} />
      <Developing createdAt={shot.createdAt} />
    </button>
  );
}

function PrintOut() {
  const shot = useBooth((s) => (s.printing === null ? undefined : s.shots.find((x) => x.id === s.printing)));
  return (
    <>
      {/* The print takes the place of the usual toast, so screen readers hear about it here. */}
      <span className="sr-only" role="status">
        {shot ? 'Polaroid added to your gallery' : ''}
      </span>
      {shot && <Print key={shot.id} shot={shot} />}
    </>
  );
}

function JobDialog() {
  const job = useApp((s) => s.job);
  const mode = useBooth((s) => (s.busy ? s.mode : null));
  if (!job || job.live) return null;
  const p = job.progress;
  return (
    <div className="job-scrim" role="status" aria-live="polite" data-testid="job">
      <div className="job-card">
        <div className="job-head">
          <span className="spinner" aria-hidden="true" />
          <div>
            <div className="job-title">{mode ? `Creating your ${MODE_LABEL[mode]}` : 'Exporting'}</div>
            <div className="job-label">{job.label}</div>
          </div>
        </div>
        <div className={`progress${p < 0 ? ' indeterminate' : ''}`}>
          <div style={{ width: `${Math.max(0, Math.min(1, p)) * 100}%` }} />
        </div>
        <div className="job-foot">
          <span>{p >= 0 ? `${Math.round(p * 100)}%` : 'Working…'}</span>
          {job.cancel && (
            <button className="btn small" onClick={() => job.cancel?.()} data-testid="job-cancel">
              Cancel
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
  const square = useBooth((s) => s.mode === 'polaroid');
  const dragRef = useRef(false);

  useEffect(() => controller.mount({ viewport: viewportRef.current!, stage: stageRef.current!, canvasHost: hostRef.current! }), []);

  const moveSplit = (e: ReactPointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    set({ compare: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)) });
  };

  return (
    <div className={`viewer${dragging ? ' dragging' : ''}${media ? '' : ' is-empty'}`} data-testid="viewer">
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
          {/* A Polaroid keeps the middle square of the picture. */}
          {square && <div className="square-guide" aria-hidden="true" />}
          <div className={`viewfinder${square ? ' square' : ''}`} aria-hidden="true">
            <i />
            <i />
            <i />
            <i />
          </div>
          <StageBadges />
          <Stats />
          <CompareHandle />
          <StripProgress />
          <RecPill />
          <Countdown />
          <Flash />
        </div>
      </div>
      {!media && !loading && <EmptyState />}
      {loading && (
        <div className="loading-tag" role="status">
          <span className="spinner" aria-hidden="true" />
          {loading}…
        </div>
      )}
      {dragging && (
        <div className="drop-hint" aria-hidden="true">
          <Icon name="upload" size={28} />
          Drop to open
        </div>
      )}
      <PrintOut />
      <JobDialog />
    </div>
  );
}

import { useRef, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { controller, fmtTime } from '../app/controller';
import { useApp } from '../state/store';
import { Icon } from './icons';

type Drag = 'seek' | 'start' | 'end' | null;

function Timeline() {
  const media = useApp((s) => s.media)!;
  const t = useApp((s) => s.currentTime);
  const trim = useApp((s) => s.trim);
  const set = useApp((s) => s.set);
  const drag = useRef<Drag>(null);
  const d = media.duration || 1;
  const [a, b] = trim[1] > trim[0] ? trim : [0, d];

  const timeAt = (e: ReactPointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return Math.min(d, Math.max(0, ((e.clientX - r.left) / r.width) * d));
  };

  const apply = (e: ReactPointerEvent<HTMLDivElement>) => {
    const x = timeAt(e);
    if (drag.current === 'seek') controller.seek(x);
    else if (drag.current === 'start') set({ trim: [Math.min(x, b - 0.1), b] });
    else if (drag.current === 'end') set({ trim: [a, Math.max(x, a + 0.1)] });
  };

  const nudge = (which: 'start' | 'end') => (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    e.stopPropagation();
    const k = e.key === 'ArrowLeft' ? -0.1 : 0.1;
    if (which === 'start') set({ trim: [Math.min(Math.max(0, a + k), b - 0.1), b] });
    else set({ trim: [a, Math.max(Math.min(d, b + k), a + 0.1)] });
  };

  return (
    <div
      className="timeline"
      data-testid="timeline"
      onPointerDown={(e) => {
        const handle = (e.target as HTMLElement).dataset.handle as Drag | undefined;
        drag.current = handle ?? 'seek';
        e.currentTarget.setPointerCapture(e.pointerId);
        apply(e);
      }}
      onPointerMove={(e) => drag.current && apply(e)}
      onPointerUp={() => (drag.current = null)}
      onPointerCancel={() => (drag.current = null)}
    >
      <div className="track" />
      <div className="trim-range" style={{ left: `${(a / d) * 100}%`, width: `${((b - a) / d) * 100}%` }} />
      <div className="played" style={{ left: `${(a / d) * 100}%`, width: `${(Math.max(0, Math.min(t, b) - a) / d) * 100}%` }} />
      <div className="playhead" style={{ left: `${(t / d) * 100}%` }} />
      <div
        className="trim-handle"
        data-handle="start"
        role="slider"
        aria-label="Trim start"
        aria-valuemin={0}
        aria-valuemax={d}
        aria-valuenow={a}
        tabIndex={0}
        style={{ left: `${(a / d) * 100}%` }}
        title={`Trim start ${fmtTime(a)}`}
        onKeyDown={nudge('start')}
      />
      <div
        className="trim-handle"
        data-handle="end"
        role="slider"
        aria-label="Trim end"
        aria-valuemin={0}
        aria-valuemax={d}
        aria-valuenow={b}
        tabIndex={0}
        style={{ left: `${(b / d) * 100}%` }}
        title={`Trim end ${fmtTime(b)}`}
        onKeyDown={nudge('end')}
      />
    </div>
  );
}

/** Playback controls for video files (cameras and pictures use the booth bar). */
export function Transport() {
  const media = useApp((s) => s.media);
  const playing = useApp((s) => s.playing);
  const t = useApp((s) => s.currentTime);
  const trim = useApp((s) => s.trim);
  const loop = useApp((s) => s.loop);
  const muted = useApp((s) => s.muted);
  const set = useApp((s) => s.set);
  if (media?.kind !== 'video') return null;

  const [a, b] = trim;
  const trimmed = a > 0.01 || b < media.duration - 0.01;
  return (
    <div className="transport" data-testid="transport">
      <div className="transport-buttons">
        <button className="tool icon-only" onClick={() => controller.step(-1)} title="Previous frame (,)" aria-label="Previous frame">
          <Icon name="prev" />
        </button>
        <button className="tool icon-only play" onClick={() => controller.togglePlay()} title="Play / pause (Space)" aria-label={playing ? 'Pause' : 'Play'} data-testid="play">
          <Icon name={playing ? 'pause' : 'play'} />
        </button>
        <button className="tool icon-only" onClick={() => controller.step(1)} title="Next frame (.)" aria-label="Next frame">
          <Icon name="next" />
        </button>
      </div>
      <span className="time" data-testid="time">
        {fmtTime(t)} / {fmtTime(media.duration)}
      </span>
      <Timeline />
      {trimmed && (
        <button className="tool on" onClick={() => set({ trim: [0, media.duration] })} title={`Trimmed to ${fmtTime(a)}-${fmtTime(b)}. Click to reset.`}>
          <Icon name="scissors" size={16} />
          <span>{(b - a).toFixed(1)}s</span>
        </button>
      )}
      <button className={`tool icon-only${loop ? ' on' : ''}`} onClick={() => set({ loop: !loop })} title="Loop (L)" aria-label="Loop" aria-pressed={loop}>
        <Icon name="loop" />
      </button>
      <button className={`tool icon-only${muted ? '' : ' on'}`} onClick={() => set({ muted: !muted })} title="Sound (M)" aria-label="Sound" aria-pressed={!muted}>
        <Icon name={muted ? 'mute' : 'sound'} />
      </button>
    </div>
  );
}

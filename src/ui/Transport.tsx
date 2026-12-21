import { useRef, type PointerEvent as ReactPointerEvent } from 'react';
import { controller, fmtTime } from '../app/controller';
import { useApp, useSettings } from '../state/store';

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
        title={`trim start ${fmtTime(a)}`}
        onKeyDown={(e) => {
          if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
            e.preventDefault();
            e.stopPropagation();
            const k = e.key === 'ArrowLeft' ? -0.1 : 0.1;
            set({ trim: [Math.min(Math.max(0, a + k), b - 0.1), b] });
          }
        }}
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
        title={`trim end ${fmtTime(b)}`}
        onKeyDown={(e) => {
          if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
            e.preventDefault();
            e.stopPropagation();
            const k = e.key === 'ArrowLeft' ? -0.1 : 0.1;
            set({ trim: [a, Math.max(Math.min(d, b + k), a + 0.1)] });
          }
        }}
      />
    </div>
  );
}

export function Transport() {
  const media = useApp((s) => s.media);
  const playing = useApp((s) => s.playing);
  const t = useApp((s) => s.currentTime);
  const trim = useApp((s) => s.trim);
  const loop = useApp((s) => s.loop);
  const muted = useApp((s) => s.muted);
  const compare = useApp((s) => s.compare);
  const set = useApp((s) => s.set);
  const animated = useSettings((s) => s.settings.reveal.mode !== 'none' || s.settings.overlay.text !== '');
  if (!media) return null;

  const compareBtn = (
    <button
      className={`btn small${compare >= 0 ? ' active' : ''}`}
      onClick={() => set({ compare: compare >= 0 ? -1 : 0.5 })}
      title="Before / after slider (C)"
      data-testid="compare-toggle"
    >
      ◧ compare
    </button>
  );

  if (media.kind === 'image') {
    return (
      <div className="transport" data-testid="transport">
        <button className="btn small" onClick={() => controller.replay()} title="Restart reveal and caption (R)" disabled={!animated}>
          ↺ replay effects
        </button>
        <span className="transport-note">
          {media.sample ? 'sample picture' : 'still image'} · {media.width}x{media.height}
        </span>
        {compareBtn}
      </div>
    );
  }

  if (media.kind === 'webcam') {
    return (
      <div className="transport" data-testid="transport">
        <button className={`btn small${playing ? '' : ' active'}`} onClick={() => controller.togglePlay()} title="Freeze the picture (Space)" data-testid="play">
          {playing ? '❚❚ freeze' : '▶ live'}
        </button>
        <span className="transport-note">{playing ? '● live camera' : 'frozen frame: export works on this still'}</span>
        <button className="btn small" onClick={() => controller.replay()} title="Restart effects (R)" disabled={!animated}>
          ↺ effects
        </button>
        {compareBtn}
      </div>
    );
  }

  const [a, b] = trim;
  const trimmed = a > 0.01 || b < media.duration - 0.01;
  return (
    <div className="transport" data-testid="transport">
      <button className="btn small icon" onClick={() => controller.step(-1)} title="Previous frame (,)" aria-label="Previous frame">
        ⏮
      </button>
      <button className="btn small icon" onClick={() => controller.togglePlay()} title="Play / pause (Space)" aria-label={playing ? 'Pause' : 'Play'} data-testid="play">
        {playing ? '❚❚' : '▶'}
      </button>
      <button className="btn small icon" onClick={() => controller.step(1)} title="Next frame (.)" aria-label="Next frame">
        ⏭
      </button>
      <span className="time" data-testid="time">
        {fmtTime(t)} / {fmtTime(media.duration)}
      </span>
      <Timeline />
      {trimmed && (
        <button className="btn small" onClick={() => set({ trim: [0, media.duration] })} title={`Trimmed to ${fmtTime(a)}-${fmtTime(b)}. Click to reset.`}>
          ✂ {(b - a).toFixed(1)}s
        </button>
      )}
      <button className={`btn small${loop ? ' active' : ''}`} onClick={() => set({ loop: !loop })} title="Loop (L)" aria-pressed={loop}>
        ⟳
      </button>
      <button className={`btn small${muted ? '' : ' active'}`} onClick={() => set({ muted: !muted })} title="Sound (M)" aria-pressed={!muted}>
        {muted ? '🔇' : '🔊'}
      </button>
      {compareBtn}
    </div>
  );
}

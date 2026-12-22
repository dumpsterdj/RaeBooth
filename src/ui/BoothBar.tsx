import { useEffect, useId, useRef, useState, type CSSProperties } from 'react';
import { cycleTimer, MODE_LABEL, setGifSeconds, shutter } from '../app/booth';
import { controller } from '../app/controller';
import { captionDate, captionLook, polaroidColors, polaroidImageBox } from '../app/polaroid';
import { themeColors } from '../engine/themes';
import { CAPTION_MAX, CAPTURE_MODES, POLAROID_FRAMES, useBooth, type CaptureMode, type PolaroidFrame } from '../state/booth';
import { useApp, useExportOptions, useSettings } from '../state/store';
import { Icon, type IconName } from './icons';

const MODE_ICON: Record<CaptureMode, IconName> = { photo: 'photo', polaroid: 'polaroid', strip: 'strip', gif: 'gif', video: 'video' };
const SHUTTER_LABEL: Record<CaptureMode, string> = { photo: 'Take a photo', polaroid: 'Take a Polaroid', strip: 'Take a photo strip', gif: 'Take a GIF', video: 'Take a video' };
const FRAME_LABEL: Record<PolaroidFrame, string> = { white: 'White', cream: 'Cream', black: 'Black', theme: 'Theme' };
const PICTURE_BOX = polaroidImageBox();
const GIF_LENGTHS = [3, 5, 10];

/** Full-screen "kiosk" mode: the whole app, with the top bar hidden by CSS so overlays stay visible. */
export function toggleFullscreen(): void {
  const app = document.querySelector<HTMLElement>('.app');
  if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
  else void app?.requestFullscreen?.().catch(() => undefined);
}

function Shutter() {
  const mode = useBooth((s) => s.mode);
  const busy = useBooth((s) => s.busy);
  const counting = useBooth((s) => s.countdown > 0 || s.stripShot > 0);
  const countdown = useBooth((s) => s.countdown);
  const media = useApp((s) => s.media);
  const loading = useApp((s) => s.loading);
  const job = useApp((s) => s.job);

  let state: string = mode;
  let label = SHUTTER_LABEL[mode];
  if (!media) {
    state = 'start';
    label = 'Start the camera';
  } else if (job?.live) {
    state = 'recording';
    label = 'Stop and save';
  } else if (job || (busy && !counting)) {
    state = 'working';
    label = 'Working…';
  } else if (counting) {
    state = 'counting';
    label = 'Cancel';
  }
  const disabled = Boolean(loading) || state === 'working';

  return (
    <button
      className={`shutter is-${state}`}
      onClick={shutter}
      disabled={disabled}
      aria-label={label}
      title={state === 'counting' || state === 'recording' ? `${label} (Esc)` : `${label} (Enter)`}
      data-testid="shutter"
    >
      <span className="shutter-core">
        {state === 'start' && <Icon name="camera" size={26} />}
        {state === 'recording' && <span className="shutter-stop" />}
        {state === 'counting' && <span className="shutter-count">{countdown || <Icon name="close" size={22} />}</span>}
        {state === 'working' && <span className="spinner" />}
        {state === 'strip' && <Icon name="strip" size={22} />}
        {state === 'polaroid' && <Icon name="polaroid" size={22} />}
        {state === 'gif' && <span className="shutter-text">GIF</span>}
      </span>
    </button>
  );
}

/** The caption written the way the print will write it (sizes are fractions of the card width). */
function CaptionPreview({ text }: { text: string }) {
  const look = captionLook(text);
  const cqw = (f: number) => `${(f * 100).toFixed(3)}cqw`;
  return (
    <span className="pp-caption" style={{ top: cqw(look.y), fontSize: cqw(look.size), rotate: `${look.tilt}rad`, scale: `${look.squeeze} 1` }}>
      {text}
    </span>
  );
}

/** Card colour and handwritten caption of Polaroid prints, in a small popover above the dock. */
function PolaroidTool({ locked }: { locked: boolean }) {
  const frame = useBooth((s) => s.polaroidFrame);
  const caption = useBooth((s) => s.polaroidCaption);
  const setBooth = useBooth((s) => s.set);
  const theme = useSettings((s) => s.settings.theme);
  const customColor = useSettings((s) => s.settings.customColor);
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const id = useId();
  // A capture closes the popover for good, so it doesn't pop back up afterwards.
  if (open && locked) setOpen(false);

  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener('pointerdown', away);
    return () => window.removeEventListener('pointerdown', away);
  }, [open]);

  const accent = themeColors({ theme, customColor }).fg;
  const paper = (f: PolaroidFrame) => ({ '--paper': polaroidColors(f, accent).paper }) as CSSProperties;
  const { paper: card, ink } = polaroidColors(frame, accent);
  const written = caption.trim();
  const close = () => {
    setOpen(false);
    buttonRef.current?.focus();
  };

  return (
    <div
      className="polaroid-tool"
      ref={rootRef}
      onKeyDown={(e) => {
        if (e.key !== 'Escape' || !open) return;
        e.stopPropagation();
        close();
      }}
      onBlur={(e) => {
        // Tabbing away closes it; clicks on the popover itself or leaving the window don't.
        const next = e.relatedTarget as Node | null;
        if (next && !e.currentTarget.contains(next)) setOpen(false);
      }}
    >
      <button
        ref={buttonRef}
        type="button"
        className={`tool polaroid-btn${open ? ' on' : ''}`}
        onClick={() => setOpen(!open)}
        disabled={locked}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label={`Polaroid frame and caption: ${FRAME_LABEL[frame].toLowerCase()} card, ${written ? `“${written}”` : "today's date"}`}
        title="Polaroid frame and caption"
        data-testid="polaroid-tool"
      >
        <span className="mini-print" style={paper(frame)} aria-hidden="true" />
        <span className="polaroid-btn-label">Caption</span>
      </button>
      {open && (
        <div className="popover polaroid-pop" role="dialog" aria-label="Polaroid frame and caption" tabIndex={-1} data-testid="polaroid-pop">
          <div className="pp-card" style={{ '--paper': card, '--ink': ink } as CSSProperties} aria-hidden="true">
            <span className="pp-picture" style={PICTURE_BOX} />
            <CaptionPreview text={written || captionDate()} />
          </div>
          <div className="pp-fields">
            <label className="pp-label" htmlFor={`${id}-caption`}>
              Caption
            </label>
            <input
              id={`${id}-caption`}
              type="text"
              value={caption}
              maxLength={CAPTION_MAX}
              placeholder={captionDate()}
              autoComplete="off"
              spellCheck={false}
              autoFocus
              onChange={(e) => setBooth({ polaroidCaption: e.target.value })}
              onKeyDown={(e) => {
                if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
                // Otherwise the key goes on to press the button that focus returns to, reopening the popover.
                e.preventDefault();
                close();
              }}
              data-testid="polaroid-caption"
            />
            <p className="pp-hint">Leave it empty to write today's date.</p>
            <span className="pp-label" id={`${id}-frame`}>
              Frame
            </span>
            <div className="swatches pp-frames" role="group" aria-labelledby={`${id}-frame`}>
              {POLAROID_FRAMES.map((f) => (
                <button
                  key={f}
                  type="button"
                  className="swatch-btn"
                  aria-pressed={frame === f}
                  onClick={() => setBooth({ polaroidFrame: f })}
                  title={f === 'theme' ? 'The colour of the effect theme' : `${FRAME_LABEL[f]} card`}
                  data-frame={f}
                >
                  <span className="mini-print" style={paper(f)} aria-hidden="true" />
                  {FRAME_LABEL[f]}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export function BoothBar() {
  const mode = useBooth((s) => s.mode);
  const timer = useBooth((s) => s.timer);
  const sound = useBooth((s) => s.sound);
  const busy = useBooth((s) => s.busy);
  const setBooth = useBooth((s) => s.set);
  const media = useApp((s) => s.media);
  const job = useApp((s) => s.job);
  const playing = useApp((s) => s.playing);
  const compare = useApp((s) => s.compare);
  const setApp = useApp((s) => s.set);
  const gifSeconds = useExportOptions((s) => s.options.gifSeconds);
  const animated = useSettings((s) => s.settings.reveal.mode !== 'none' || s.settings.overlay.text !== '');
  const locked = busy || Boolean(job);

  const nextGif = GIF_LENGTHS.find((v) => v > gifSeconds) ?? GIF_LENGTHS[0];

  return (
    <div className="boothbar">
      <div className="boothbar-side left">
        <div className="modes" role="radiogroup" aria-label="Capture mode">
          {CAPTURE_MODES.map((m) => (
            <button
              key={m}
              role="radio"
              aria-checked={mode === m}
              aria-label={MODE_LABEL[m]}
              className="mode"
              disabled={locked}
              onClick={() => setBooth({ mode: m })}
              data-mode={m}
              title={MODE_HINT[m]}
            >
              <Icon name={MODE_ICON[m]} size={16} />
              <span>{MODE_LABEL[m]}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="boothbar-center">
        <Shutter />
      </div>

      <div className="boothbar-side right">
        <div className="tool-group capture-tools" role="group" aria-label="Capture options">
          <button className={`tool counter${timer ? ' on' : ''}`} onClick={cycleTimer} disabled={locked} title="Self-timer (T)" aria-label={`Self-timer: ${timer ? `${timer} seconds` : 'off'}`} data-testid="timer">
            <Icon name="timer" />
            <span>{timer ? `${timer}s` : 'Off'}</span>
          </button>
          {mode === 'gif' && (
            <button className="tool counter on" onClick={() => setGifSeconds(nextGif)} disabled={locked} title="GIF length (click to change)" aria-label={`GIF length: ${gifSeconds} seconds`}>
              <Icon name="gif" />
              <span>{gifSeconds}s</span>
            </button>
          )}
          {mode === 'polaroid' && <PolaroidTool locked={locked} />}
          <button className={`tool icon-only${sound ? ' on' : ''}`} aria-pressed={sound} onClick={() => setBooth({ sound: !sound })} title={sound ? 'Shutter sound on' : 'Shutter sound off'} aria-label="Shutter sound">
            <Icon name={sound ? 'sound' : 'mute'} />
          </button>
        </div>
        <span className="tool-sep" aria-hidden="true" />
        <div className="tool-group view-tools" role="group" aria-label="View">
          {media?.kind === 'webcam' && (
            <button
              className={`tool${playing ? '' : ' on'}`}
              onClick={() => controller.togglePlay()}
              disabled={Boolean(job?.live)}
              title={playing ? 'Freeze the picture (Space)' : 'Back to the live picture (Space)'}
              aria-label={playing ? 'Freeze' : 'Go live'}
              data-testid="play"
            >
              <Icon name={playing ? 'freeze' : 'play'} />
              <span>{playing ? 'Freeze' : 'Live'}</span>
            </button>
          )}
          {media && media.kind !== 'video' && (
            <button className="tool icon-only replay-tool" onClick={() => controller.replay()} disabled={!animated} title="Replay reveal and caption (R)" aria-label="Replay effects">
              <Icon name="replay" />
            </button>
          )}
          <button
            className={`tool icon-only${compare >= 0 ? ' on' : ''}`}
            aria-pressed={compare >= 0}
            disabled={!media}
            onClick={() => setApp({ compare: compare >= 0 ? -1 : 0.5 })}
            title="Before / after slider (C)"
            aria-label="Before and after"
            data-testid="compare-toggle"
          >
            <Icon name="compare" />
          </button>
          <button className="tool icon-only" onClick={toggleFullscreen} title="Full screen booth (F)" aria-label="Full screen">
            <Icon name="fullscreen" />
          </button>
        </div>
      </div>
    </div>
  );
}

const MODE_HINT: Record<CaptureMode, string> = {
  photo: 'One high-resolution picture',
  polaroid: 'A square instant print with a handwritten caption',
  strip: 'Four pictures in a classic photo strip',
  gif: 'A short looping animation',
  video: 'A video clip (the camera records until you stop)',
};

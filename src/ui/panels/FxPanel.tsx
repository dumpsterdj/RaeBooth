import { useState } from 'react';
import { controller } from '../../app/controller';
import { DEFAULT_SETTINGS as D, OVERLAY_POSITIONS, REVEAL_MODES } from '../../engine/types';
import { useApp } from '../../state/store';
import { Hint, Section, Segmented, Slider, Toggle, pct } from '../controls';
import { Icon } from '../icons';
import { useSettingsState } from './useSettingsState';

function CaptionInput({ text, onChange }: { text: string; onChange: (t: string) => void }) {
  const [draft, setDraft] = useState(text);
  const [seen, setSeen] = useState(text);
  if (text !== seen) {
    setSeen(text);
    setDraft(text);
  }
  return (
    <div className="field">
      <label htmlFor="caption" className="label">
        Typed caption
      </label>
      <div className="input-wrap">
        <input
          id="caption"
          type="text"
          value={draft}
          maxLength={200}
          placeholder="e.g. hello world_"
          data-testid="caption"
          onChange={(e) => {
            setDraft(e.target.value);
            onChange(e.target.value);
          }}
        />
        {draft && (
          <button className="input-clear" onClick={() => onChange('')} aria-label="Clear caption" title="Clear">
            <Icon name="close" size={14} />
          </button>
        )}
      </div>
    </div>
  );
}

export function FxPanel() {
  const [s, update] = useSettingsState();
  const media = useApp((st) => st.media);
  const noReveal = s.reveal.mode === 'none';
  const audioHint =
    media?.kind === 'webcam'
      ? 'Uses your microphone: loud sounds pulse the picture and trigger glitches.'
      : media?.kind === 'video'
        ? media.hasAudio
          ? "Follows the video's soundtrack: beats pulse the picture and trigger glitches."
          : 'This video has no usable audio track.'
        : 'Works with videos (their soundtrack) and the camera (your microphone).';

  return (
    <>
      <Section
        title="Reveal transition"
        id="reveal"
        aside={
          <button className="btn small ghost" disabled={!media || noReveal} onClick={() => controller.replay()} title="Play the transition again (R)">
            <Icon name="replay" size={14} />
            Replay
          </button>
        }
      >
        <Segmented
          label="Effect"
          value={s.reveal.mode}
          options={REVEAL_MODES}
          labels={{ none: 'None', wipe: 'Wipe', dissolve: 'Dissolve', decode: 'Decode', glitch: 'Glitch' }}
          onChange={(v) => update({ reveal: { mode: v } })}
          testId="reveal"
        />
        <Slider label="Duration" value={s.reveal.duration} min={0.2} max={10} step={0.1} disabled={noReveal} def={D.reveal.duration} onChange={(v) => update({ reveal: { duration: v } })} format={(v) => `${v.toFixed(1)}s`} />
        <Slider label="Delay" value={s.reveal.delay} min={0} max={5} step={0.1} disabled={noReveal} def={D.reveal.delay} onChange={(v) => update({ reveal: { delay: v } })} format={(v) => `${v.toFixed(1)}s`} />
        <Toggle label="Reverse" description="Go from the terminal version back to the original" checked={s.reveal.reverse} disabled={noReveal} onChange={(v) => update({ reveal: { reverse: v } })} />
        <Hint>Morphs between the original and the terminal version. GIFs, videos and exports include it.</Hint>
      </Section>

      <Section title="Caption" id="caption">
        <CaptionInput text={s.overlay.text} onChange={(text) => update({ overlay: { text } })} />
        <Segmented
          label="Position"
          value={s.overlay.position}
          options={OVERLAY_POSITIONS}
          labels={{ top: 'Top', center: 'Centre', bottom: 'Bottom' }}
          onChange={(v) => update({ overlay: { position: v } })}
        />
        <Slider
          label="Typing speed"
          value={s.overlay.speed}
          min={0}
          max={60}
          step={1}
          def={D.overlay.speed}
          onChange={(v) => update({ overlay: { speed: v } })}
          format={(v) => (v === 0 ? 'instant' : `${v} c/s`)}
        />
      </Section>

      <Section title="Sound reactive" id="audio">
        <Toggle label="React to sound" description={audioHint} checked={s.audio.reactive} onChange={(v) => update({ audio: { reactive: v } })} testId="audio" />
        <Slider label="Amount" value={s.audio.amount} min={0} max={1} disabled={!s.audio.reactive} def={D.audio.amount} onChange={(v) => update({ audio: { amount: v } })} format={pct} />
      </Section>
    </>
  );
}

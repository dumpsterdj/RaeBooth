import { useState } from 'react';
import { controller } from '../../app/controller';
import { OVERLAY_POSITIONS, REVEAL_MODES } from '../../engine/types';
import { useApp } from '../../state/store';
import { Hint, Section, Segmented, Slider, Toggle, pct } from '../controls';
import { useSettingsState } from './useSettingsState';

function CaptionInput({ text, onChange }: { text: string; onChange: (t: string) => void }) {
  const [draft, setDraft] = useState(text);
  const [seen, setSeen] = useState(text);
  if (text !== seen) {
    setSeen(text);
    setDraft(text);
  }
  return (
    <div className="field wide">
      <label htmlFor="caption">Typed caption</label>
      <div className="inline">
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
          <button className="btn small ghost icon" onClick={() => onChange('')} aria-label="Clear caption">
            ✕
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
        : 'Works with videos (their soundtrack) and the webcam (your microphone).';

  return (
    <>
      <Section title="Reveal transition">
        <Segmented label="Effect" value={s.reveal.mode} options={REVEAL_MODES} onChange={(v) => update({ reveal: { mode: v } })} testId="reveal" />
        <Slider label="Duration" value={s.reveal.duration} min={0.2} max={10} step={0.1} disabled={noReveal} onChange={(v) => update({ reveal: { duration: v } })} format={(v) => `${v.toFixed(1)}s`} />
        <Slider label="Delay" value={s.reveal.delay} min={0} max={5} step={0.1} disabled={noReveal} onChange={(v) => update({ reveal: { delay: v } })} format={(v) => `${v.toFixed(1)}s`} />
        <Toggle label="Reverse (terminal → original)" checked={s.reveal.reverse} disabled={noReveal} onChange={(v) => update({ reveal: { reverse: v } })} />
        <Hint>Morphs between the original and the terminal version, like the reel. Exports include it.</Hint>
        <button className="btn small" disabled={!media || noReveal} onClick={() => controller.replay()}>
          ↺ Replay
        </button>
      </Section>

      <Section title="Caption">
        <CaptionInput text={s.overlay.text} onChange={(text) => update({ overlay: { text } })} />
        <Segmented label="Position" value={s.overlay.position} options={OVERLAY_POSITIONS} onChange={(v) => update({ overlay: { position: v } })} />
        <Slider
          label="Typing speed"
          value={s.overlay.speed}
          min={0}
          max={60}
          step={1}
          onChange={(v) => update({ overlay: { speed: v } })}
          format={(v) => (v === 0 ? 'instant' : `${v} c/s`)}
        />
      </Section>

      <Section title="Audio reactive">
        <Toggle label="React to sound" checked={s.audio.reactive} onChange={(v) => update({ audio: { reactive: v } })} testId="audio" />
        <Slider label="Amount" value={s.audio.amount} min={0} max={1} disabled={!s.audio.reactive} onChange={(v) => update({ audio: { amount: v } })} format={pct} />
        <Hint>{audioHint}</Hint>
      </Section>
    </>
  );
}

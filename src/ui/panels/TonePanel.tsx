import { ASPECTS, DEFAULT_SETTINGS, FITS } from '../../engine/types';
import { Hint, Section, Segmented, Slider, Toggle, fixed, signed } from '../controls';
import { useSettingsState } from './useSettingsState';

export function TonePanel() {
  const [s, update] = useSettingsState();
  return (
    <>
      <Section title="Tone">
        <Toggle label="Auto levels" checked={s.autoLevels} onChange={(v) => update({ autoLevels: v })} />
        <Hint>Stretches dark or washed-out media to the full range before drawing.</Hint>
        <Slider label="Brightness" value={s.brightness} min={-0.5} max={0.5} onChange={(v) => update({ brightness: v })} format={signed} testId="brightness" />
        <Slider label="Contrast" value={s.contrast} min={-0.5} max={1} onChange={(v) => update({ contrast: v })} format={signed} />
        <Slider label="Gamma" value={s.gamma} min={0.4} max={2.5} onChange={(v) => update({ gamma: v })} format={fixed(2)} />
        <Slider label="Saturation" value={s.saturation} min={0} max={2} onChange={(v) => update({ saturation: v })} format={fixed(2)} />
        <Toggle label="Invert" checked={s.invert} onChange={(v) => update({ invert: v })} />
        <button
          className="btn small ghost"
          style={{ marginTop: 6 }}
          onClick={() => {
            const d = DEFAULT_SETTINGS;
            update({ autoLevels: d.autoLevels, brightness: d.brightness, contrast: d.contrast, gamma: d.gamma, saturation: d.saturation, invert: d.invert });
          }}
        >
          Reset tone
        </button>
      </Section>

      <Section title="Frame">
        <Segmented label="Shape" value={s.aspect} options={ASPECTS} onChange={(v) => update({ aspect: v })} testId="aspect" />
        <Hint>9:16 fits Reels, Shorts and TikTok; 1:1 and 4:5 fit feed posts.</Hint>
        <Segmented label="Fit" value={s.fit} options={FITS} labels={{ cover: 'fill (crop)', contain: 'show all' }} onChange={(v) => update({ fit: v })} />
        <Toggle label="Mirror" checked={s.mirror} onChange={(v) => update({ mirror: v })} />
      </Section>
    </>
  );
}

import type { ReactNode } from 'react';
import { ASPECTS, DEFAULT_SETTINGS as D, FITS, type Aspect } from '../../engine/types';
import { Hint, Section, Segmented, Slider, Toggle, fixed, signed } from '../controls';
import { Icon } from '../icons';
import { useSettingsState } from './useSettingsState';

/** Small rectangle in the shape of each aspect ratio (longest side 16px). */
const SHAPE: Record<Exclude<Aspect, 'original'>, [number, number]> = { '9:16': [9, 16], '4:5': [13, 16], '1:1': [14, 14], '16:9': [16, 9] };

const ASPECT_LABEL = Object.fromEntries(
  ASPECTS.map((a) => [
    a,
    a === 'original' ? (
      'Original'
    ) : (
      <>
        <i className="shape" style={{ width: SHAPE[a][0], height: SHAPE[a][1] }} aria-hidden="true" />
        {a}
      </>
    ),
  ]),
) as Record<Aspect, ReactNode>;

export function TonePanel() {
  const [s, update] = useSettingsState();
  const toneChanged =
    s.autoLevels !== D.autoLevels || s.brightness !== D.brightness || s.contrast !== D.contrast || s.gamma !== D.gamma || s.saturation !== D.saturation || s.invert !== D.invert;
  return (
    <>
      <Section
        title="Light"
        id="light"
        aside={
          toneChanged && (
            <button
              className="btn small ghost"
              onClick={() => update({ autoLevels: D.autoLevels, brightness: D.brightness, contrast: D.contrast, gamma: D.gamma, saturation: D.saturation, invert: D.invert })}
              title="Restore the light settings"
            >
              <Icon name="replay" size={14} />
              Reset
            </button>
          )
        }
      >
        <Toggle label="Auto levels" description="Stretch dark or washed-out pictures to the full range" checked={s.autoLevels} onChange={(v) => update({ autoLevels: v })} />
        <Slider label="Brightness" value={s.brightness} min={-0.5} max={0.5} def={D.brightness} onChange={(v) => update({ brightness: v })} format={signed} testId="brightness" />
        <Slider label="Contrast" value={s.contrast} min={-0.5} max={1} def={D.contrast} onChange={(v) => update({ contrast: v })} format={signed} />
        <Slider label="Gamma" value={s.gamma} min={0.4} max={2.5} def={D.gamma} onChange={(v) => update({ gamma: v })} format={fixed(2)} />
        <Slider label="Saturation" value={s.saturation} min={0} max={2} def={D.saturation} onChange={(v) => update({ saturation: v })} format={fixed(2)} />
        <Toggle label="Invert" description="Swap dark and light" checked={s.invert} onChange={(v) => update({ invert: v })} />
      </Section>

      <Section title="Frame" id="frame">
        <Segmented label="Shape" value={s.aspect} options={ASPECTS} labels={ASPECT_LABEL} onChange={(v) => update({ aspect: v })} testId="aspect" />
        <Hint>9:16 fits Reels, Shorts and TikTok; 1:1 and 4:5 fit feed posts.</Hint>
        <Segmented label="Fit" value={s.fit} options={FITS} labels={{ cover: 'Fill (crop)', contain: 'Show all' }} onChange={(v) => update({ fit: v })} />
        <Toggle label="Mirror" description="Flip left and right, like a mirror" checked={s.mirror} onChange={(v) => update({ mirror: v })} />
      </Section>
    </>
  );
}

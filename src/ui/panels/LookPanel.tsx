import { DEFAULT_SETTINGS, THEME_IDS, type CrtSettings } from '../../engine/types';
import { Section, Segmented, Slider, Toggle, pct } from '../controls';
import { useSettingsState } from './useSettingsState';

const CRT_PARTS: { key: Exclude<keyof CrtSettings, 'enabled' | 'intensity'>; label: string }[] = [
  { key: 'scanlines', label: 'Scanlines' },
  { key: 'glow', label: 'Glow' },
  { key: 'curvature', label: 'Curvature' },
  { key: 'aberration', label: 'Colour fringe' },
  { key: 'vignette', label: 'Vignette' },
  { key: 'noise', label: 'Noise' },
  { key: 'flicker', label: 'Flicker' },
];

export function LookPanel() {
  const [s, update] = useSettingsState();
  const off = !s.crt.enabled;
  return (
    <>
      <Section title="Phosphor">
        <Segmented label="Theme" value={s.theme} options={THEME_IDS} onChange={(v) => update({ theme: v })} testId="theme" />
        <div className="field" style={{ gridTemplateColumns: '96px auto minmax(0, 1fr)' }}>
          <label htmlFor="custom-color">Custom</label>
          <input
            id="custom-color"
            type="color"
            value={/^#[0-9a-f]{6}$/i.test(s.customColor) ? s.customColor : '#7cc4ff'}
            onChange={(e) => update({ theme: 'custom', customColor: e.target.value })}
          />
          <span className="value" style={{ textAlign: 'left' }}>
            {s.customColor}
          </span>
        </div>
      </Section>

      <Section title="CRT monitor">
        <Toggle label="CRT effect" checked={s.crt.enabled} onChange={(v) => update({ crt: { enabled: v } })} testId="crt" />
        <Slider label="Strength" value={s.crt.intensity} min={0} max={1} disabled={off} onChange={(v) => update({ crt: { intensity: v } })} format={pct} />
        {CRT_PARTS.map((p) => (
          <Slider key={p.key} label={p.label} value={s.crt[p.key]} min={0} max={1} disabled={off} onChange={(v) => update({ crt: { [p.key]: v } })} format={pct} />
        ))}
        <button className="btn small ghost" style={{ marginTop: 6 }} onClick={() => update({ crt: DEFAULT_SETTINGS.crt })}>
          Reset CRT
        </button>
      </Section>

      <Section title="Display">
        <Toggle label="Show fps and timings" checked={s.showStats} onChange={(v) => update({ showStats: v })} />
      </Section>
    </>
  );
}

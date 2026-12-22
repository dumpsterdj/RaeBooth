import { cssColor, themeColors } from '../../engine/themes';
import { DEFAULT_SETTINGS as D, THEME_IDS, type CrtSettings, type ThemeId } from '../../engine/types';
import { Section, Slider, Toggle, pct } from '../controls';
import { Icon } from '../icons';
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

const THEME_LABEL: Record<ThemeId, string> = { green: 'Green', amber: 'Amber', white: 'White', custom: 'Custom' };

export function LookPanel() {
  const [s, update] = useSettingsState();
  const off = !s.crt.enabled;
  const custom = /^#[0-9a-f]{6}$/i.test(s.customColor) ? s.customColor : '#7cc4ff';
  const crtChanged = JSON.stringify(s.crt) !== JSON.stringify(D.crt);
  return (
    <>
      <Section title="Colour" id="colour">
        <div className="swatches" role="group" aria-label="Colour theme" data-testid="theme">
          {THEME_IDS.map((t) => (
            <button key={t} type="button" className="swatch-btn" aria-pressed={s.theme === t} onClick={() => update({ theme: t })} title={`${THEME_LABEL[t]} characters`}>
              <span className="swatch-dot" style={{ background: cssColor(themeColors({ theme: t, customColor: custom }).fg) }} />
              {THEME_LABEL[t]}
            </button>
          ))}
        </div>
        <div className="field color-field">
          <label htmlFor="custom-color" className="label">
            Custom colour
          </label>
          <div className="inline">
            <input id="custom-color" type="color" value={custom} onChange={(e) => update({ theme: 'custom', customColor: e.target.value })} />
            <span className="value mono">{s.customColor}</span>
          </div>
        </div>
      </Section>

      <Section
        title="CRT screen"
        id="crt"
        aside={
          crtChanged && (
            <button className="btn small ghost" onClick={() => update({ crt: D.crt })} title="Restore the CRT settings">
              <Icon name="replay" size={14} />
              Reset
            </button>
          )
        }
      >
        <Toggle label="CRT effect" description="Scanlines, glow and curved glass like an old monitor" checked={s.crt.enabled} onChange={(v) => update({ crt: { enabled: v } })} testId="crt" />
        <Slider label="Strength" value={s.crt.intensity} min={0} max={1} disabled={off} def={D.crt.intensity} onChange={(v) => update({ crt: { intensity: v } })} format={pct} />
      </Section>

      <Section title="CRT fine-tuning" id="crt-detail" defaultOpen={false}>
        {CRT_PARTS.map((p) => (
          <Slider key={p.key} label={p.label} value={s.crt[p.key]} min={0} max={1} disabled={off} def={D.crt[p.key]} onChange={(v) => update({ crt: { [p.key]: v } })} format={pct} />
        ))}
      </Section>

      <Section title="Display" id="display" defaultOpen={false}>
        <Toggle label="Performance overlay" description="Show frame rate, timings and grid size on the preview" checked={s.showStats} onChange={(v) => update({ showStats: v })} />
      </Section>
    </>
  );
}

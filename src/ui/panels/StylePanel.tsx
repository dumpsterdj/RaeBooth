import { useState } from 'react';
import { STYLE_INFO } from '../../console/commands';
import { STYLES } from '../../engine/styles';
import { BINARY_MODES, BLOCK_MODES, COLS_MAX, COLS_MIN, DITHERS, RAMP_PRESETS, STYLE_IDS, type StyleId } from '../../engine/types';
import { BUILTIN_PRESETS, log, useApp, useSettings } from '../../state/store';
import { copyShareLink } from '../../state/share';
import { Hint, Section, Segmented, Select, Slider, Toggle, fixed, pct } from '../controls';
import { useSettingsState } from './useSettingsState';

const GLYPHS: Record<StyleId, string> = {
  classic: ' .:-=+*#%@',
  color: '@%#*+=-:.',
  matrix: 'ｱｶｻﾀﾅﾊﾏ01',
  code: '{fn}=>();',
  binary: '01101001',
  braille: '⣿⣷⣯⡿⢿⠿⠛⠉',
  blocks: '█▓▒░▀▄▌▐',
  edges: '/|\\-_|/\\',
};

const TINTABLE: readonly StyleId[] = ['matrix', 'code', 'binary', 'braille', 'edges'];
const CUSTOM = 'custom';

function rampName(ramp: string): string {
  return Object.entries(RAMP_PRESETS).find(([, v]) => v === ramp)?.[0] ?? CUSTOM;
}

function RampInput({ ramp, onChange }: { ramp: string; onChange: (ramp: string) => void }) {
  const [draft, setDraft] = useState(ramp);
  const [seen, setSeen] = useState(ramp);
  if (ramp !== seen) {
    setSeen(ramp);
    setDraft(ramp);
  }
  return (
    <div className="field" style={{ gridTemplateColumns: '96px minmax(0, 1fr)' }}>
      <label htmlFor="ramp">Dark → light</label>
      <input
        id="ramp"
        type="text"
        value={draft}
        spellCheck={false}
        title="Characters from darkest to brightest (at least 2)"
        onChange={(e) => {
          setDraft(e.target.value);
          if ([...e.target.value].length >= 2) onChange(e.target.value);
        }}
      />
    </div>
  );
}

function Presets() {
  const presets = useSettings((s) => s.presets);
  const [name, setName] = useState('');
  const st = useSettings.getState;
  const apply = (n: string) => {
    if (st().applyPreset(n)) log('ok', `preset "${n}" applied`);
  };
  const save = () => {
    const n = name.trim().slice(0, 40);
    if (!n) return;
    st().savePreset(n);
    log('ok', `saved preset "${n}"`);
    setName('');
  };
  const user = Object.keys(presets);
  return (
    <Section title="Presets">
      <div className="preset-row" data-testid="presets">
        {Object.keys(BUILTIN_PRESETS).map((n) => (
          <button key={n} className="chip" onClick={() => apply(n)}>
            {n}
          </button>
        ))}
      </div>
      {user.length > 0 && (
        <div className="preset-row" style={{ marginTop: 6 }}>
          {user.map((n) => (
            <span key={n} className="chip" role="button" tabIndex={0} onClick={() => apply(n)} onKeyDown={(e) => e.key === 'Enter' && apply(n)}>
              ★ {n}
              <span
                className="x"
                role="button"
                aria-label={`Delete preset ${n}`}
                onClick={(e) => {
                  e.stopPropagation();
                  st().deletePreset(n);
                  log('info', `deleted preset "${n}"`);
                }}
              >
                ✕
              </span>
            </span>
          ))}
        </div>
      )}
      <form
        className="inline"
        style={{ marginTop: 8 }}
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <input type="text" value={name} placeholder="name this look" maxLength={40} onChange={(e) => setName(e.target.value)} aria-label="Preset name" />
        <button className="btn small" type="submit" disabled={!name.trim()}>
          Save
        </button>
        <button
          className="btn small ghost"
          type="button"
          title="Restore default settings"
          onClick={() => {
            st().reset();
            log('ok', 'settings reset to defaults');
          }}
        >
          Reset
        </button>
        <button className="btn small ghost" type="button" title="Copy a link that opens the app with this look" onClick={() => void copyShareLink()} data-testid="share-link">
          Copy link
        </button>
      </form>
    </Section>
  );
}

export function StylePanel() {
  const [s, update] = useSettingsState();
  const rec = useApp((st) => st.analysis?.rec.style);
  const media = useApp((st) => st.media);
  const preset = rampName(s.ramp);
  const usesRamp = s.style === 'classic' || s.style === 'color';
  const usesSaturation = s.style === 'color' || s.style === 'blocks' || (s.tint && TINTABLE.includes(s.style));

  return (
    <>
      <Section title="Style">
        <div className="style-grid" data-testid="styles">
          {STYLE_IDS.map((id) => (
            <button key={id} className="style-card" aria-pressed={s.style === id} onClick={() => update({ style: id })} data-style={id}>
              <span className="name">
                {STYLES[id].label}
                {rec === id && <span className="badge" title="Suggested by the scene analysis">AI pick</span>}
              </span>
              <span className="glyphs" aria-hidden="true">
                {GLYPHS[id]}
              </span>
              <span className="desc">{STYLE_INFO[id]}</span>
            </button>
          ))}
        </div>
      </Section>

      <Section title="Detail">
        <Slider label="Columns" value={s.cols} min={COLS_MIN} max={COLS_MAX} step={1} onChange={(v) => update({ cols: v })} testId="cols" />
        <Hint>
          {s.cols > 240 && media?.kind !== 'image'
            ? 'Very fine grids can drop frames on live video.'
            : 'More columns means smaller characters and more detail.'}
        </Hint>
      </Section>

      <Section title={`${STYLES[s.style].label} options`}>
        {usesRamp && (
          <>
            <Select
              label="Characters"
              value={preset}
              options={[...Object.keys(RAMP_PRESETS), CUSTOM]}
              onChange={(v) => v !== CUSTOM && update({ ramp: RAMP_PRESETS[v] })}
            />
            <RampInput ramp={s.ramp} onChange={(ramp) => update({ ramp })} />
          </>
        )}
        {s.style === 'matrix' && (
          <>
            <Slider label="Rain speed" value={s.matrixSpeed} min={0} max={3} onChange={(v) => update({ matrixSpeed: v })} format={fixed(2)} />
            <Slider label="Density" value={s.matrixDensity} min={0} max={1} onChange={(v) => update({ matrixDensity: v })} format={pct} />
          </>
        )}
        {s.style === 'code' && (
          <>
            <Slider label="Flow speed" value={s.codeSpeed} min={0} max={40} step={0.5} onChange={(v) => update({ codeSpeed: v })} format={(v) => `${v} c/s`} />
            <div className="field wide">
              <label htmlFor="code-text">Source text</label>
              <textarea
                id="code-text"
                rows={5}
                value={s.codeText}
                spellCheck={false}
                placeholder="Paste your own code or lyrics. Empty uses this app's own source code."
                onChange={(e) => update({ codeText: e.target.value.slice(0, 200_000) })}
              />
            </div>
          </>
        )}
        {s.style === 'binary' && <Segmented label="Digits" value={s.binaryMode} options={BINARY_MODES} labels={{ binary: '0 / 1', hex: 'hex' }} onChange={(v) => update({ binaryMode: v })} />}
        {s.style === 'braille' && <Segmented label="Dither" value={s.dither} options={DITHERS} labels={{ none: 'none', bayer: 'ordered', floyd: 'diffusion' }} onChange={(v) => update({ dither: v })} />}
        {s.style === 'blocks' && <Segmented label="Blocks" value={s.blockMode} options={BLOCK_MODES} labels={{ half: '▀ half', quad: '▚ quadrant' }} onChange={(v) => update({ blockMode: v })} />}
        {s.style === 'edges' && (
          <>
            <Slider label="Sensitivity" value={0.62 - s.edgeThreshold} min={0.02} max={0.6} onChange={(v) => update({ edgeThreshold: Number((0.62 - v).toFixed(3)) })} format={fixed(2)} />
            <Toggle label="Fill shading" checked={s.edgeFill} onChange={(v) => update({ edgeFill: v })} />
          </>
        )}
        {usesSaturation && <Slider label="Saturation" value={s.saturation} min={0} max={2} onChange={(v) => update({ saturation: v })} format={fixed(2)} />}
        {TINTABLE.includes(s.style) && <Toggle label="Use source colours" checked={s.tint} onChange={(v) => update({ tint: v })} />}
      </Section>

      <Presets />
    </>
  );
}

import { useState } from 'react';
import { STYLE_INFO } from '../../console/commands';
import { STYLES } from '../../engine/styles';
import { cssColor, themeColors } from '../../engine/themes';
import { BINARY_MODES, BLOCK_MODES, COLS_MAX, COLS_MIN, DEFAULT_SETTINGS as D, DITHERS, RAMP_PRESETS, type StyleId } from '../../engine/types';
import { BUILTIN_PRESETS, log, useApp, useSettings } from '../../state/store';
import { copyShareLink } from '../../state/share';
import { toast } from '../../state/ui';
import { Hint, Section, Segmented, Select, Slider, Toggle, fixed, pct } from '../controls';
import { Icon } from '../icons';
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

const LOOK_LABEL: Record<string, string> = { reel: 'Reel', matrix: 'Matrix', retro: 'Retro', hd: 'HD', neon: 'Neon', blueprint: 'Blueprint' };
const COLOURFUL: readonly StyleId[] = ['color', 'blocks'];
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
    <div className="field">
      <label htmlFor="ramp" className="label">
        Characters, dark → light
      </label>
      <input
        id="ramp"
        type="text"
        className="mono"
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

/** What is on screen now, with the share and reset actions. */
function CurrentLook() {
  const s = useSettings((st) => st.settings);
  const colourful = COLOURFUL.includes(s.style);
  return (
    <div className="look-card">
      <div className={`look-card-glyphs${colourful ? ' colourful' : ''}`} style={colourful ? undefined : { color: cssColor(themeColors(s).fg) }} aria-hidden="true">
        {GLYPHS[s.style]}
      </div>
      <div className="look-card-title">{STYLES[s.style].label}</div>
      <p className="look-card-desc">{STYLE_INFO[s.style]}</p>
      <div className="look-card-actions">
        <button className="btn small" onClick={() => void copyShareLink()} title="Copy a link that opens the app with this look" data-testid="share-link">
          <Icon name="link" size={15} />
          Copy link
        </button>
        <button
          className="btn small ghost"
          title="Restore every setting to its default"
          onClick={() => {
            const before = useSettings.getState().settings;
            useSettings.getState().reset();
            log('ok', 'settings reset to defaults');
            toast('Settings reset to defaults', 'ok', { label: 'Undo', run: () => useSettings.setState({ settings: before }) });
          }}
        >
          <Icon name="replay" size={15} />
          Reset all
        </button>
      </div>
    </div>
  );
}

function Looks() {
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
    <Section title="Looks" id="looks">
      <div className="look-grid" data-testid="presets">
        {Object.entries(BUILTIN_PRESETS).map(([n, p]) => {
          const style = p.style ?? D.style;
          const colourful = COLOURFUL.includes(style);
          const fg = themeColors({ theme: p.theme ?? D.theme, customColor: p.customColor ?? D.customColor }).fg;
          return (
            <button key={n} className="look" onClick={() => apply(n)} title={`Apply the ${LOOK_LABEL[n] ?? n} look (${STYLES[style].label})`}>
              <span className={`look-glyphs${colourful ? ' colourful' : ''}`} style={colourful ? undefined : { color: cssColor(fg) }} aria-hidden="true">
                {GLYPHS[style]}
              </span>
              <span className="look-name">{LOOK_LABEL[n] ?? n}</span>
              <span className="look-style">{STYLES[style].label}</span>
            </button>
          );
        })}
      </div>
      {user.length > 0 && (
        <div className="user-looks" aria-label="Your looks">
          {user.map((n) => (
            <span key={n} className="chip-group">
              <button className="chip" onClick={() => apply(n)} title={`Apply "${n}"`}>
                <Icon name="star" size={13} />
                {n}
              </button>
              <button
                className="chip-x"
                aria-label={`Delete look ${n}`}
                title="Delete"
                onClick={() => {
                  st().deletePreset(n);
                  log('info', `deleted preset "${n}"`);
                }}
              >
                <Icon name="close" size={12} />
              </button>
            </span>
          ))}
        </div>
      )}
      <form
        className="inline save-look"
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <input type="text" value={name} placeholder="Name this look to save it" maxLength={40} onChange={(e) => setName(e.target.value)} aria-label="Look name" />
        <button className="btn small" type="submit" disabled={!name.trim()}>
          <Icon name="plus" size={14} />
          Save
        </button>
      </form>
    </Section>
  );
}

export function StylePanel() {
  const [s, update] = useSettingsState();
  const media = useApp((st) => st.media);
  const preset = rampName(s.ramp);
  const usesRamp = s.style === 'classic' || s.style === 'color';
  const usesSaturation = COLOURFUL.includes(s.style) || (s.tint && TINTABLE.includes(s.style));

  return (
    <>
      <CurrentLook />

      <Section title="Detail" id="detail">
        <Slider label="Columns" value={s.cols} min={COLS_MIN} max={COLS_MAX} step={1} def={D.cols} onChange={(v) => update({ cols: v })} testId="cols" />
        <Hint>
          {s.cols > 240 && media?.kind !== 'image'
            ? 'Very fine grids can drop frames on live video.'
            : 'More columns means smaller characters and more detail. Shortcut: [ and ].'}
        </Hint>
      </Section>

      <Section title={`${STYLES[s.style].label} options`} id="effect-options">
        {usesRamp && (
          <>
            <Select
              label="Character set"
              value={preset}
              options={[...Object.keys(RAMP_PRESETS), CUSTOM]}
              onChange={(v) => v !== CUSTOM && update({ ramp: RAMP_PRESETS[v] })}
            />
            <RampInput ramp={s.ramp} onChange={(ramp) => update({ ramp })} />
          </>
        )}
        {s.style === 'matrix' && (
          <>
            <Slider label="Rain speed" value={s.matrixSpeed} min={0} max={3} def={D.matrixSpeed} onChange={(v) => update({ matrixSpeed: v })} format={fixed(2)} />
            <Slider label="Density" value={s.matrixDensity} min={0} max={1} def={D.matrixDensity} onChange={(v) => update({ matrixDensity: v })} format={pct} />
          </>
        )}
        {s.style === 'code' && (
          <>
            <Slider label="Flow speed" value={s.codeSpeed} min={0} max={40} step={0.5} def={D.codeSpeed} onChange={(v) => update({ codeSpeed: v })} format={(v) => `${v} c/s`} />
            <div className="field">
              <label htmlFor="code-text" className="label">
                Source text
              </label>
              <textarea
                id="code-text"
                rows={4}
                className="mono"
                value={s.codeText}
                spellCheck={false}
                placeholder="Paste your own code or lyrics. Empty uses this app's own source code."
                onChange={(e) => update({ codeText: e.target.value.slice(0, 200_000) })}
              />
            </div>
          </>
        )}
        {s.style === 'binary' && <Segmented label="Digits" value={s.binaryMode} options={BINARY_MODES} labels={{ binary: '0 / 1', hex: 'Hex' }} onChange={(v) => update({ binaryMode: v })} />}
        {s.style === 'braille' && (
          <Segmented label="Dither" value={s.dither} options={DITHERS} labels={{ none: 'None', bayer: 'Ordered', floyd: 'Diffusion' }} onChange={(v) => update({ dither: v })} />
        )}
        {s.style === 'blocks' && <Segmented label="Blocks" value={s.blockMode} options={BLOCK_MODES} labels={{ half: '▀ Half', quad: '▚ Quadrant' }} onChange={(v) => update({ blockMode: v })} />}
        {s.style === 'edges' && (
          <>
            <Slider
              label="Sensitivity"
              value={0.62 - s.edgeThreshold}
              min={0.02}
              max={0.6}
              def={0.62 - D.edgeThreshold}
              onChange={(v) => update({ edgeThreshold: Number((0.62 - v).toFixed(3)) })}
              format={fixed(2)}
            />
            <Toggle label="Fill shading" description="Shade flat areas between the outlines" checked={s.edgeFill} onChange={(v) => update({ edgeFill: v })} />
          </>
        )}
        {usesSaturation && <Slider label="Saturation" value={s.saturation} min={0} max={2} def={D.saturation} onChange={(v) => update({ saturation: v })} format={fixed(2)} />}
        {TINTABLE.includes(s.style) && (
          <Toggle label="Use source colours" description="Tint the characters with the picture's own colours" checked={s.tint} onChange={(v) => update({ tint: v })} />
        )}
      </Section>

      <Looks />
    </>
  );
}

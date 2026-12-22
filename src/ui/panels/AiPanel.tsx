import { controller } from '../../app/controller';
import type { ModelStatus, VisionModel } from '../../engine/ai/vision';
import { STYLES } from '../../engine/styles';
import { toHex } from '../../engine/themes';
import { BG_MODES, STYLE_IDS, type BgMode } from '../../engine/types';
import { log, useApp, useSettings } from '../../state/store';
import { Hint, Section, Segmented, Select, Toggle, pct } from '../controls';
import { Icon } from '../icons';
import { useSettingsState } from './useSettingsState';

const MODEL_LABEL: Record<VisionModel, string> = {
  segmenter: 'Person segmentation',
  faces: 'Face detection',
  objects: 'Object detection',
};

const STATUS_LABEL: Record<ModelStatus, string> = {
  off: 'Idle',
  loading: 'Loading…',
  ready: 'Ready',
  error: 'Failed',
};

const BG_LABEL: Record<BgMode, string> = {
  keep: 'Keep',
  dim: 'Dim',
  blank: 'Remove',
  rain: 'Rain',
  code: 'Code',
  style: 'Other effect',
};

function Meter({ label, value }: { label: string; value: number }) {
  const v = Math.max(0, Math.min(1, value));
  return (
    <div className="meter">
      <span>{label}</span>
      <div className="m">
        <div style={{ width: `${v * 100}%` }} />
      </div>
      <b>{pct(v)}</b>
    </div>
  );
}

function AnalysisCard() {
  const analysis = useApp((s) => s.analysis);
  const media = useApp((s) => s.media);
  const style = useSettings((s) => s.settings.style);
  if (!media) return <Hint>Start the camera or open a picture to see what the app finds in it.</Hint>;
  if (!analysis) return <Hint>Analysing…</Hint>;
  const { stats, rec } = analysis;
  return (
    <div className="analysis" data-testid="analysis">
      <Meter label="Brightness" value={stats.brightness} />
      <Meter label="Contrast" value={Math.min(1, stats.contrast * 2)} />
      <Meter label="Colour" value={stats.colorfulness} />
      <Meter label="Detail" value={stats.detail} />
      <Meter label="Person" value={stats.person} />
      {stats.palette.length > 0 && (
        <div className="palette" title="Dominant colours">
          {stats.palette.map((c, i) => (
            <span key={i} style={{ background: toHex(c) }} title={toHex(c)} />
          ))}
        </div>
      )}
      <dl className="facts">
        <dt>Faces</dt>
        <dd>
          {stats.faces}
          {stats.lineArt && ' · line art'}
        </dd>
        <dt>Objects</dt>
        <dd>
          {stats.objects.length
            ? stats.objects
                .slice(0, 6)
                .map((o) => `${o.label} ${pct(o.score)}`)
                .join(', ')
            : 'none found'}
        </dd>
      </dl>
      <div className="rec">
        <div className="rec-head">
          <Icon name="sparkle" size={15} />
          Suggested effect: <b>{STYLES[rec.style].label}</b>
        </div>
        <p>{rec.reason}</p>
        <button
          className="btn small"
          disabled={style === rec.style}
          onClick={() => {
            useSettings.getState().update({ style: rec.style });
            log('ok', `style ${rec.style}`);
          }}
        >
          {style === rec.style ? (
            <>
              <Icon name="check" size={14} />
              In use
            </>
          ) : (
            `Use ${STYLES[rec.style].label}`
          )}
        </button>
      </div>
    </div>
  );
}

export function AiPanel() {
  const [s, update] = useSettingsState();
  const models = useApp((st) => st.models);
  const media = useApp((st) => st.media);
  const off = !s.ai.enabled;
  return (
    <>
      <Section title="On-device vision" id="vision">
        <Toggle
          label="Understand the picture"
          description="MediaPipe models run in this tab. Your photos and videos are never uploaded."
          checked={s.ai.enabled}
          onChange={(v) => update({ ai: { enabled: v } })}
          testId="ai-toggle"
        />
        <ul className="model-list">
          {(Object.keys(MODEL_LABEL) as VisionModel[]).map((m) => (
            <li key={m} className="model">
              <span>{MODEL_LABEL[m]}</span>
              <span className={`model-state state-${models[m]}`}>{STATUS_LABEL[models[m]]}</span>
            </li>
          ))}
        </ul>
        <Toggle label="Pick an effect automatically" description="Choose the best effect when you open something new" checked={s.ai.autoStyle} onChange={(v) => update({ ai: { autoStyle: v } })} />
        <Toggle label="HD segmentation" description="Sharper cut-outs, but slower" checked={s.ai.hd} disabled={off} onChange={(v) => update({ ai: { hd: v } })} />
      </Section>

      <Section title="Subject and background" id="background">
        <Segmented label="Background" value={s.ai.bg} options={BG_MODES} labels={BG_LABEL} disabled={off} onChange={(v) => update({ ai: { bg: v } })} testId="bg" />
        {s.ai.bg === 'style' && (
          <Select label="Background effect" value={s.ai.bgStyle} options={STYLE_IDS} labels={(v) => STYLES[v].label} disabled={off} onChange={(v) => update({ ai: { bgStyle: v } })} />
        )}
        <Hint>Cuts people out of the background, then dims it, removes it, or fills it with rain, code or another effect.</Hint>
        <Toggle label="Sharpen faces" description="Extra detail where faces are found" checked={s.ai.faceBoost} disabled={off} onChange={(v) => update({ ai: { faceBoost: v } })} />
        <Toggle label="Object labels" description="Draw a HUD around the things it recognises" checked={s.ai.hud} disabled={off} onChange={(v) => update({ ai: { hud: v } })} testId="hud" />
      </Section>

      <Section
        title="Scene analysis"
        id="analysis"
        aside={
          media ? (
            <button className="btn small ghost" onClick={() => void controller.analyze(false)} data-testid="reanalyze" title="Analyse the current frame again">
              <Icon name="replay" size={14} />
              Re-scan
            </button>
          ) : null
        }
      >
        <AnalysisCard />
      </Section>
    </>
  );
}

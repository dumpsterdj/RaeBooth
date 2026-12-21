import { controller } from '../../app/controller';
import type { ModelStatus, VisionModel } from '../../engine/ai/vision';
import { toHex } from '../../engine/themes';
import { BG_MODES, STYLE_IDS, type BgMode } from '../../engine/types';
import { log, useApp, useSettings } from '../../state/store';
import { Hint, Section, Segmented, Select, Toggle, pct } from '../controls';
import { useSettingsState } from './useSettingsState';

const MODEL_LABEL: Record<VisionModel, string> = {
  segmenter: 'Person segmentation',
  faces: 'Face detection',
  objects: 'Object detection',
};

const STATUS_LABEL: Record<ModelStatus, string> = {
  off: 'idle',
  loading: 'loading…',
  ready: 'ready',
  error: 'failed',
};

const BG_LABEL: Record<BgMode, string> = {
  keep: 'keep',
  dim: 'dim',
  blank: 'remove',
  rain: 'rain',
  code: 'code',
  style: 'other style',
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
  if (!media) return <Hint>Open something to see what the app finds in it.</Hint>;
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
      <div style={{ color: 'var(--dim)' }}>
        faces: <span style={{ color: 'var(--text)' }}>{stats.faces}</span>
        {stats.lineArt && <> · line art</>}
      </div>
      <div style={{ color: 'var(--dim)' }}>
        objects:{' '}
        <span style={{ color: 'var(--text)' }}>
          {stats.objects.length
            ? stats.objects
                .slice(0, 6)
                .map((o) => `${o.label} ${pct(o.score)}`)
                .join(', ')
            : 'none found'}
        </span>
      </div>
      <div className="rec">
        Suggested: <b>{rec.style}</b>
        <div style={{ color: 'var(--dim)', margin: '2px 0 6px' }}>{rec.reason}</div>
        <button
          className="btn small"
          disabled={style === rec.style}
          onClick={() => {
            useSettings.getState().update({ style: rec.style });
            log('ok', `style ${rec.style}`);
          }}
        >
          {style === rec.style ? 'In use' : `Use ${rec.style}`}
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
      <Section title="On-device vision">
        <Toggle label="Understand the media (AI)" checked={s.ai.enabled} onChange={(v) => update({ ai: { enabled: v } })} testId="ai-toggle" />
        <Hint>MediaPipe models run in this tab with WebGL/WASM. Your photos and videos are never uploaded.</Hint>
        <div className="model-list">
          {(Object.keys(MODEL_LABEL) as VisionModel[]).map((m) => (
            <div key={m} className="model">
              <span>{MODEL_LABEL[m]}</span>
              <span className={`state-${models[m]}`}>{STATUS_LABEL[models[m]]}</span>
            </div>
          ))}
        </div>
        <Toggle label="Pick a style automatically" checked={s.ai.autoStyle} onChange={(v) => update({ ai: { autoStyle: v } })} />
        <Toggle label="HD segmentation (slower)" checked={s.ai.hd} disabled={off} onChange={(v) => update({ ai: { hd: v } })} />
      </Section>

      <Section title="Subject and background">
        <Segmented label="Background" value={s.ai.bg} options={BG_MODES} labels={BG_LABEL} disabled={off} onChange={(v) => update({ ai: { bg: v } })} testId="bg" />
        {s.ai.bg === 'style' && (
          <Select label="Background style" value={s.ai.bgStyle} options={STYLE_IDS} disabled={off} onChange={(v) => update({ ai: { bgStyle: v } })} />
        )}
        <Hint>Cuts people out of the background, then dims it, removes it, or fills it with rain, code or another style.</Hint>
        <Toggle label="Sharpen faces" checked={s.ai.faceBoost} disabled={off} onChange={(v) => update({ ai: { faceBoost: v } })} />
        <Toggle label="Object labels (HUD)" checked={s.ai.hud} disabled={off} onChange={(v) => update({ ai: { hud: v } })} testId="hud" />
      </Section>

      <Section
        title="Scene analysis"
        aside={
          media ? (
            <button className="btn small ghost" style={{ float: 'right', marginTop: -5 }} onClick={() => void controller.analyze(false)} data-testid="reanalyze">
              ↻ re-scan
            </button>
          ) : null
        }
      >
        <AnalysisCard />
      </Section>
    </>
  );
}

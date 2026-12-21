import { useApp, type PanelTab } from '../state/store';
import { AiPanel } from './panels/AiPanel';
import { ExportPanel } from './panels/ExportPanel';
import { FxPanel } from './panels/FxPanel';
import { LookPanel } from './panels/LookPanel';
import { StylePanel } from './panels/StylePanel';
import { TonePanel } from './panels/TonePanel';

const TABS: { id: PanelTab; label: string }[] = [
  { id: 'style', label: 'Style' },
  { id: 'tone', label: 'Tone' },
  { id: 'look', label: 'Look' },
  { id: 'ai', label: 'AI' },
  { id: 'fx', label: 'FX' },
  { id: 'export', label: 'Export' },
];

export function ControlPanel() {
  const panel = useApp((s) => s.panel);
  const set = useApp((s) => s.set);
  return (
    <aside className="panel" aria-label="Settings">
      <div className="tabs" role="tablist">
        {TABS.map((t) => (
          <button
            key={t.id}
            role="tab"
            id={`tab-${t.id}`}
            aria-selected={panel === t.id}
            aria-controls="panel-body"
            className={`tab${panel === t.id ? ' active' : ''}`}
            onClick={() => set({ panel: t.id })}
            data-testid={`tab-${t.id}`}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div className="panel-body" id="panel-body" role="tabpanel" aria-labelledby={`tab-${panel}`}>
        {panel === 'style' && <StylePanel />}
        {panel === 'tone' && <TonePanel />}
        {panel === 'look' && <LookPanel />}
        {panel === 'ai' && <AiPanel />}
        {panel === 'fx' && <FxPanel />}
        {panel === 'export' && <ExportPanel />}
      </div>
    </aside>
  );
}

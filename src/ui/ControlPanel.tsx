import type { KeyboardEvent as ReactKeyboardEvent } from 'react';
import { useApp, type PanelTab } from '../state/store';
import { useUi } from '../state/ui';
import { Icon, type IconName } from './icons';
import { AiPanel } from './panels/AiPanel';
import { ExportPanel } from './panels/ExportPanel';
import { FxPanel } from './panels/FxPanel';
import { LookPanel } from './panels/LookPanel';
import { StylePanel } from './panels/StylePanel';
import { TonePanel } from './panels/TonePanel';

const TABS: { id: PanelTab; label: string; icon: IconName; hint: string }[] = [
  { id: 'style', label: 'Effect', icon: 'wand', hint: 'Looks, detail and options for the current effect' },
  { id: 'tone', label: 'Adjust', icon: 'sliders', hint: 'Light, contrast and framing' },
  { id: 'look', label: 'Colour', icon: 'palette', hint: 'Colour theme and the retro CRT screen' },
  { id: 'fx', label: 'Motion', icon: 'sparkle', hint: 'Reveal transition, typed caption and sound' },
  { id: 'ai', label: 'AI', icon: 'layers', hint: 'Background effects and scene analysis, on your device' },
  { id: 'export', label: 'Export', icon: 'export', hint: 'Save this frame or a clip as image, text, video or GIF' },
];

export function ControlPanel() {
  const panel = useApp((s) => s.panel);
  const set = useApp((s) => s.set);
  const setUi = useUi((s) => s.set);
  const tab = TABS.find((t) => t.id === panel) ?? TABS[0];

  const onTabKey = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight' && e.key !== 'Home' && e.key !== 'End') return;
    e.preventDefault();
    e.stopPropagation();
    const i = TABS.findIndex((t) => t.id === panel);
    const next =
      e.key === 'Home' ? 0 : e.key === 'End' ? TABS.length - 1 : (i + (e.key === 'ArrowRight' ? 1 : TABS.length - 1)) % TABS.length;
    set({ panel: TABS[next].id });
    document.getElementById(`tab-${TABS[next].id}`)?.focus();
  };

  return (
    <aside className="inspector" aria-label="Settings">
      <div className="inspector-tabs" role="tablist" aria-label="Settings" onKeyDown={onTabKey}>
        {TABS.map((t) => (
          <button
            key={t.id}
            role="tab"
            id={`tab-${t.id}`}
            aria-selected={panel === t.id}
            aria-controls="panel-body"
            tabIndex={panel === t.id ? 0 : -1}
            className="itab"
            onClick={() => set({ panel: t.id })}
            title={t.hint}
            data-testid={`tab-${t.id}`}
          >
            <Icon name={t.icon} size={18} />
            <span>{t.label}</span>
          </button>
        ))}
      </div>
      <div className="inspector-head">
        <div>
          <h2>{tab.label}</h2>
          <p>{tab.hint}</p>
        </div>
        <button className="icon-btn small" onClick={() => setUi({ inspector: false })} aria-label="Hide settings" title="Hide settings (I)">
          <Icon name="close" size={16} />
        </button>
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

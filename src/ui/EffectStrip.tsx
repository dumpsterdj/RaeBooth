import { useEffect, useRef } from 'react';
import { attachThumb } from '../app/thumbs';
import { STYLE_INFO } from '../console/commands';
import { STYLES } from '../engine/styles';
import { STYLE_IDS, type StyleId } from '../engine/types';
import { log, useApp, useSettings } from '../state/store';
import { Icon } from './icons';

function Thumb({ id }: { id: StyleId }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    attachThumb(id, ref.current);
    return () => attachThumb(id, null);
  }, [id]);
  return <canvas ref={ref} className="effect-thumb" aria-hidden="true" />;
}

/** The effect picker: every style as a live preview of the current picture. */
export function EffectStrip() {
  const style = useSettings((s) => s.settings.style);
  const update = useSettings((s) => s.update);
  const rec = useApp((s) => s.analysis?.rec.style);
  return (
    <div className="effects" role="group" aria-label="Effects" data-testid="styles">
      {STYLE_IDS.map((id, i) => (
        <button
          key={id}
          className="effect"
          aria-pressed={style === id}
          data-style={id}
          title={`${STYLES[id].label}: ${STYLE_INFO[id]} (${i + 1})`}
          onClick={() => {
            if (style === id) return;
            update({ style: id });
            log('ok', `style ${id}`);
          }}
        >
          <span className="effect-frame">
            <Thumb id={id} />
            {rec === id && (
              <span className="ai-badge" title="Suggested by the scene analysis">
                <Icon name="sparkle" size={11} />
                AI pick
              </span>
            )}
            <kbd className="effect-key" aria-hidden="true">
              {i + 1}
            </kbd>
          </span>
          <span className="effect-name">{STYLES[id].label}</span>
        </button>
      ))}
    </div>
  );
}

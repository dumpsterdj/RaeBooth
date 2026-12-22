import { useEffect, useState } from 'react';
import { clearShots, MODE_LABEL, saveAllShots, saveShot } from '../app/booth';
import { polaroidImageBox } from '../app/polaroid';
import { STYLES } from '../engine/styles';
import { useBooth, type CaptureMode, type Shot } from '../state/booth';
import { Icon, type IconName } from './icons';

export const KIND_ICON: Record<CaptureMode, IconName> = { photo: 'photo', polaroid: 'polaroid', strip: 'strip', gif: 'gif', video: 'video' };

/** How long a fresh Polaroid takes to develop on screen (matches the CSS animation). */
const DEVELOP_MS = 4500;
const IMAGE_BOX = polaroidImageBox();

/** The chemistry over a fresh Polaroid's picture, clearing as it develops. Picks up where it is when shown late. */
export function Developing({ createdAt }: { createdAt: number }) {
  const [age] = useState(() => Date.now() - createdAt);
  if (age >= DEVELOP_MS) return null;
  return <span className="developing" style={{ ...IMAGE_BOX, animationDelay: `${-age}ms` }} aria-hidden="true" />;
}

function ShotThumb({ shot }: { shot: Shot }) {
  if (shot.kind === 'video') return <video src={shot.url} muted preload="metadata" playsInline tabIndex={-1} />;
  return (
    <>
      <img src={shot.url} alt="" decoding="async" draggable={false} />
      {shot.kind === 'polaroid' && <Developing createdAt={shot.createdAt} />}
    </>
  );
}

function ClearButton({ count }: { count: number }) {
  const [confirm, setConfirm] = useState(false);
  useEffect(() => {
    if (!confirm) return;
    const t = setTimeout(() => setConfirm(false), 4000);
    return () => clearTimeout(t);
  }, [confirm]);
  if (!confirm) {
    return (
      <button className="btn ghost small block" onClick={() => setConfirm(true)} title="Remove every capture from this session">
        <Icon name="trash" size={15} />
        Clear
      </button>
    );
  }
  return (
    <button
      className="btn danger small block"
      onClick={() => {
        setConfirm(false);
        clearShots();
      }}
      onBlur={() => setConfirm(false)}
      autoFocus
    >
      Delete {count}?
    </button>
  );
}

/** The session gallery: every capture, newest first. */
export function Filmstrip() {
  const shots = useBooth((s) => s.shots);
  const set = useBooth((s) => s.set);
  if (!shots.length) return null;
  const unsaved = shots.filter((s) => !s.saved).length;
  return (
    <aside className="filmstrip" aria-label="Gallery" data-testid="gallery">
      <div className="filmstrip-head">
        <Icon name="gallery" size={15} />
        <span>Gallery</span>
        <span className="count" title={unsaved ? `${unsaved} not downloaded yet` : 'All downloaded'}>
          {shots.length}
        </span>
      </div>
      <ul className="filmstrip-list">
        {shots.map((s, i) => (
          <li key={s.id} className={`shot kind-${s.kind}${i === 0 ? ' newest' : ''}`} data-testid="shot">
            <button className="shot-open" onClick={() => set({ viewing: s.id })} aria-label={`View ${MODE_LABEL[s.kind]} ${shots.length - i} (${STYLES[s.style].label})`} title={`${MODE_LABEL[s.kind]} · ${STYLES[s.style].label}`}>
              <ShotThumb shot={s} />
              {s.kind !== 'photo' && s.kind !== 'polaroid' && (
                <span className="shot-kind">
                  <Icon name={KIND_ICON[s.kind]} size={11} />
                  {MODE_LABEL[s.kind]}
                </span>
              )}
              {!s.saved && <span className="shot-new" aria-hidden="true" />}
            </button>
            <button className="shot-quick" onClick={() => saveShot(s.id)} title="Download" aria-label={`Download ${s.name}`}>
              <Icon name="download" size={14} />
            </button>
          </li>
        ))}
      </ul>
      <div className="filmstrip-foot">
        <button className="btn primary small block" onClick={() => void saveAllShots()} title={shots.length > 1 ? 'Download everything as one .zip file' : 'Download'} data-testid="save-all">
          <Icon name="download" size={15} />
          {shots.length > 1 ? 'Save all' : 'Save'}
        </button>
        <ClearButton count={shots.length} />
      </div>
    </aside>
  );
}

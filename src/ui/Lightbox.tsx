import { useEffect, useRef } from 'react';
import { canCopyImages, canShareFiles, copyShot, deleteShot, MODE_LABEL, saveShot, shareShot } from '../app/booth';
import { STYLES } from '../engine/styles';
import { useBooth } from '../state/booth';
import { KIND_ICON } from './Filmstrip';
import { Icon } from './icons';

const FOCUSABLE = 'button:not([disabled]), [href], video[controls], [tabindex]:not([tabindex="-1"])';

/** Full-size view of one capture with download, share, copy and delete. */
export function Lightbox() {
  const viewing = useBooth((s) => s.viewing);
  const shots = useBooth((s) => s.shots);
  const set = useBooth((s) => s.set);
  const dialogRef = useRef<HTMLDivElement>(null);
  const index = viewing === null ? -1 : shots.findIndex((s) => s.id === viewing);
  const shot = index >= 0 ? shots[index] : null;
  const open = shot !== null;

  useEffect(() => {
    if (viewing !== null && index < 0) set({ viewing: null });
  }, [viewing, index, set]);

  useEffect(() => {
    if (!open) return;
    const before = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    dialogRef.current?.focus();
    return () => before?.focus();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      const b = useBooth.getState();
      const i = b.shots.findIndex((s) => s.id === b.viewing);
      if (i < 0) return;
      if (e.key === 'Escape') b.set({ viewing: null });
      // Newest first: left goes back in time.
      else if (e.key === 'ArrowLeft' && b.shots[i + 1]) b.set({ viewing: b.shots[i + 1].id });
      else if (e.key === 'ArrowRight' && b.shots[i - 1]) b.set({ viewing: b.shots[i - 1].id });
      else if (e.key === 'Delete') deleteShot(b.shots[i].id);
      else if (e.key === 'Tab') {
        const items = [...(dialogRef.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? [])];
        if (!items.length) return;
        const first = items[0];
        const last = items[items.length - 1];
        const active = document.activeElement;
        if (e.shiftKey && (active === first || active === dialogRef.current)) {
          last.focus();
          e.preventDefault();
        } else if (!e.shiftKey && active === last) {
          first.focus();
          e.preventDefault();
        }
        return;
      } else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  if (!shot) return null;
  const close = () => set({ viewing: null });
  const older = shots[index + 1];
  const newer = shots[index - 1];
  const when = new Date(shot.createdAt).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
  const isImage = shot.blob.type === 'image/png';

  return (
    <div className="lightbox" onClick={(e) => e.target === e.currentTarget && close()}>
      <div className="lightbox-dialog" role="dialog" aria-modal="true" aria-label={`${MODE_LABEL[shot.kind]} ${shots.length - index} of ${shots.length}`} tabIndex={-1} ref={dialogRef}>
        <header className="lightbox-head">
          <span className="lightbox-kind">
            <Icon name={KIND_ICON[shot.kind]} size={16} />
            {MODE_LABEL[shot.kind]}
          </span>
          <span className="lightbox-meta">
            {STYLES[shot.style].label} · {when}
            {shot.saved && (
              <span className="saved-tag">
                <Icon name="check" size={13} />
                Saved
              </span>
            )}
          </span>
          <span className="lightbox-count">
            {shots.length - index} / {shots.length}
          </span>
          <button className="icon-btn" onClick={close} aria-label="Close" title="Close (Esc)">
            <Icon name="close" />
          </button>
        </header>

        <div className="lightbox-body">
          <button className="nav-btn prev" disabled={!older} onClick={() => older && set({ viewing: older.id })} aria-label="Previous capture" title="Previous (←)">
            <Icon name="left" size={22} />
          </button>
          <div className={`lightbox-media kind-${shot.kind}`} key={shot.id}>
            {shot.kind === 'video' ? <video src={shot.url} controls autoPlay loop playsInline /> : <img src={shot.url} alt={`${MODE_LABEL[shot.kind]} with the ${STYLES[shot.style].label} effect`} />}
          </div>
          <button className="nav-btn next" disabled={!newer} onClick={() => newer && set({ viewing: newer.id })} aria-label="Next capture" title="Next (→)">
            <Icon name="right" size={22} />
          </button>
        </div>

        <footer className="lightbox-actions">
          <span className="lightbox-file" title={shot.name}>
            {shot.name}
          </span>
          <button className="btn primary" onClick={() => saveShot(shot.id)} data-testid="shot-save">
            <Icon name="download" size={16} />
            Download
          </button>
          {canShareFiles() && (
            <button className="btn" onClick={() => void shareShot(shot.id)}>
              <Icon name="share" size={16} />
              Share
            </button>
          )}
          {isImage && canCopyImages() && (
            <button className="btn" onClick={() => void copyShot(shot.id)}>
              <Icon name="copy" size={16} />
              Copy
            </button>
          )}
          <button className="btn ghost danger-text" onClick={() => deleteShot(shot.id)} title="Delete (Del)">
            <Icon name="trash" size={16} />
            Delete
          </button>
        </footer>
      </div>
    </div>
  );
}

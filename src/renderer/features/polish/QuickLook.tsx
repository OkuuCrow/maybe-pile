/**
 * §3.3 Quick look: Space on a focused library row/card opens a lightweight, non-blocking
 * peek. While it is open: Left/Up and Right/Down move to the adjacent item, Esc closes
 * (focus returns to the row), Enter opens full details. It never reacts while typing in a
 * field. Spoiler Shield hides a spoiler "Next step"; adult artwork stays blurred per settings.
 * Focus stays on the library row (the "current" item); changes are announced politely.
 */
import { useEffect, useRef } from 'react';
import { formatMinutes } from '../../../domain/progress';
import { ratingLabel } from '../../../domain/rating';
import type { ItemSummary } from '../../../shared/types';
import { call, getApi, useAsync } from '../../app/api';
import { useApp } from '../../app/context';
import { isTypingTarget } from '../../app/shortcuts';
import { Cover, ProgressBar, StatusBadge, TypeBadge } from '../../components/Bits';

export function QuickLook({
  item,
  position,
  total,
  onMove,
  onOpen,
  onClose,
}: {
  item: ItemSummary;
  position: number;
  total: number;
  onMove: (delta: -1 | 1) => void;
  onOpen: () => void;
  onClose: () => void;
}) {
  const app = useApp();
  const detail = useAsync(() => call(getApi().items.get({ id: item.id })), [item.id]);
  const est = useAsync(() => call(getApi().pileTime.item({ itemId: item.id })).catch(() => null), [item.id]);
  const cb = useRef({ onMove, onOpen, onClose });
  cb.current = { onMove, onOpen, onClose };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isTypingTarget(e.target) && (e.target as HTMLElement).tagName !== 'A') return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const k = e.key;
      if (k === 'ArrowLeft' || k === 'ArrowUp') cb.current.onMove(-1);
      else if (k === 'ArrowRight' || k === 'ArrowDown') cb.current.onMove(1);
      else if (k === 'Escape' || k === ' ') cb.current.onClose();
      else if (k === 'Enter') cb.current.onOpen();
      else return;
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);

  const d = detail.data;
  const adult = !!d?.meta.isAdult;
  const blur = adult && (app.settings?.anime.blurAdultArt ?? true);
  const remaining = est.data?.remainingMinutes ?? null;
  return (
    <aside className="quick-look" aria-label="Quick look">
      <p className="visually-hidden" aria-live="polite">
        Quick look: {item.title}, {position} of {total}. Arrow keys move, Enter opens, Escape closes.
      </p>
      <div className={`quick-look-cover ${blur ? 'artwork-blurred' : ''}`}>
        <Cover url={d?.artwork?.fullUrl ?? item.thumbUrl} title={item.title} type={item.type} size="medium" />
      </div>
      <div className="quick-look-body">
        <h2 className="quick-look-title">{item.title}</h2>
        <p className="item-meta">
          <TypeBadge type={item.type} />
          {item.year !== null && <span>{item.year}</span>}
          <StatusBadge status={item.status} />
          {item.favorite && <span className="badge">Favorite</span>}
        </p>
        <p>{ratingLabel(item.rating)}</p>
        <ProgressBar percent={item.progressPercent} label={item.progressLabel} />
        {item.nextStep &&
          (item.nextStepSpoiler ? (
            <p className="muted">Next step hidden (Spoiler Shield).</p>
          ) : (
            <p>Next: {item.nextStep}</p>
          ))}
        {remaining !== null && remaining > 0 && (
          <p className="muted">About {formatMinutes(remaining)} left.</p>
        )}
        {item.newContent && <p className="badge badge-new">New content: {item.newContent}</p>}
        <p className="quick-look-keys muted">
          <kbd>←</kbd>/<kbd>→</kbd> previous / next · <kbd>Enter</kbd> open · <kbd>Esc</kbd> close ·{' '}
          {position} of {total}
        </p>
        <div className="button-row">
          <button type="button" className="button button-small" onClick={onOpen}>
            Open details
          </button>
          <button type="button" className="button button-small" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </aside>
  );
}

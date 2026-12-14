/**
 * 2.4 §5 — "Review gaps": steps through every item that has open gaps, one at a time.
 * Screen keys (shown in the ? overlay): J / K next / previous item, W / S / D mark the
 * first gap watched / skipped / dismiss it. They are single keys, so they never fire in a
 * text field or while a dialog is open, and are off when single-key shortcuts are off.
 */
import { useEffect, useRef, useState } from 'react';
import type { ItemSummary } from '../../../shared/types';
import type { GapView, ItemGapsView } from '../../../shared/views-24';
import { call, errorOf, getApi, useAsync } from '../../app/api';
import { useApp } from '../../app/context';
import { isTypingTarget } from '../../app/shortcuts';
import { useToast } from '../../app/toast';
import { Cover, EmptyState, ErrorBox, Loading, TypeBadge } from '../../components/Bits';

export function GapsReviewPage() {
  const app = useApp();
  const toast = useToast();
  const list = useAsync(() => call(getApi().gaps.review()), []);
  const [index, setIndex] = useState(0);
  const [gaps, setGaps] = useState<ItemGapsView | null>(null);
  const [busy, setBusy] = useState(false);
  const items: ItemSummary[] = list.data ?? [];
  const current = items[Math.min(index, Math.max(0, items.length - 1))];
  const headingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (!current) return;
    setGaps(null);
    let live = true;
    void call(getApi().gaps.forItem({ itemId: current.id }))
      .then((g) => live && setGaps(g))
      .catch((e: unknown) => live && toast.error(errorOf(e)));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current?.id, app.dataVersion]);

  const go = (d: number) => {
    setIndex((i) => Math.max(0, Math.min(items.length - 1, i + d)));
    headingRef.current?.focus();
  };

  const act = async (g: GapView, action: 'watched' | 'skipped' | 'dismiss') => {
    if (!current || busy) return;
    setBusy(true);
    try {
      const next =
        action === 'dismiss'
          ? await call(getApi().gaps.dismiss({ itemId: current.id, key: g.key, dismissed: true }))
          : await call(getApi().gaps.resolve({ itemId: current.id, key: g.key, action }));
      setGaps(next);
      const verb =
        action === 'dismiss' ? 'Dismissed' : action === 'watched' ? 'Marked watched' : 'Marked skipped';
      toast.success(`${verb}: ${g.label}.${next.gaps.length === 0 ? ' This item is caught up.' : ''}`);
    } catch (e) {
      toast.error(errorOf(e));
    } finally {
      setBusy(false);
    }
  };

  const singleKeys = app.settings?.shortcuts.singleKeys ?? true;
  const keyState = useRef({ go, act, gaps });
  keyState.current = { go, act, gaps };
  useEffect(() => {
    if (!singleKeys) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      if (isTypingTarget(e.target) || document.querySelector('[aria-modal="true"]')) return;
      const k = e.key.toLowerCase();
      const s = keyState.current;
      const first = s.gaps?.gaps[0];
      if (k === 'j') s.go(1);
      else if (k === 'k') s.go(-1);
      else if (first && k === 'w' && first.episodeIds.length > 0) void s.act(first, 'watched');
      else if (first && k === 's' && first.episodeIds.length > 0) void s.act(first, 'skipped');
      else if (first && k === 'd') void s.act(first, 'dismiss');
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [singleKeys]);

  if (list.error) return <ErrorBox error={list.error} onRetry={list.reload} />;
  if (!list.data) return <Loading />;

  return (
    <div className="page gaps-review">
      <h1>Review gaps</h1>
      {items.length === 0 ? (
        <EmptyState art="caughtUp" title="No gaps to review">
          Every show, anime and series you track is caught up. Enjoy the quiet.
        </EmptyState>
      ) : (
        <>
          <p className="muted">
            {singleKeys
              ? 'Keys: J / K next and previous item, W / S / D mark the first gap watched, skipped, or dismiss it.'
              : 'Single-key shortcuts are off, so use the buttons.'}
          </p>
          <nav className="row" aria-label="Review position">
            <button type="button" className="button" onClick={() => go(-1)} disabled={index === 0}>
              ← Previous
            </button>
            <span role="status">
              Item {Math.min(index, items.length - 1) + 1} of {items.length}
            </span>
            <button
              type="button"
              className="button"
              onClick={() => go(1)}
              disabled={index >= items.length - 1}
            >
              Next →
            </button>
          </nav>
          {current && (
            <section className="card gaps-review-item" aria-labelledby="gaps-review-title">
              <div className="row">
                <Cover url={current.thumbUrl} title={current.title} type={current.type} size="small" />
                <div>
                  <h2 id="gaps-review-title" ref={headingRef} tabIndex={-1}>
                    <a href={`#/item/${current.id}`}>{current.title}</a>
                  </h2>
                  <TypeBadge type={current.type} /> <span className="muted">{current.progressLabel}</span>
                </div>
              </div>
              {!gaps ? (
                <Loading />
              ) : gaps.gaps.length === 0 ? (
                <p>
                  <span aria-hidden="true">✓ </span>No gaps left here.
                </p>
              ) : (
                <ul className="gap-list">
                  {gaps.gaps.map((g, i) => (
                    <li key={g.key} className="gap">
                      <span className="gap-label">
                        <span aria-hidden="true">◌ </span>
                        {g.label}
                        {i === 0 && <span className="visually-hidden"> (W, S and D act on this gap)</span>}
                      </span>
                      <span className="row wrap">
                        {g.episodeIds.length > 0 && (
                          <>
                            <button
                              type="button"
                              className="button button-small"
                              disabled={busy}
                              onClick={() => void act(g, 'watched')}
                            >
                              Mark watched
                            </button>
                            <button
                              type="button"
                              className="button button-small"
                              disabled={busy}
                              onClick={() => void act(g, 'skipped')}
                            >
                              Mark skipped
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          className="button button-small"
                          disabled={busy}
                          onClick={() => void act(g, 'dismiss')}
                        >
                          Dismiss
                        </button>
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}
        </>
      )}
    </div>
  );
}

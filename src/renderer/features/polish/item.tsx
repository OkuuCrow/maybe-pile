/**
 * 2.3 item-level UI: favorite star (§3.2), finish-by estimate (§3.8), "waiting for more"
 * (§3.7) and drop reasons (§3.6). Everything is optional and never changes status on its own.
 */
import { useEffect, useId, useState } from 'react';
import { WAITING_KINDS, type WaitingKind } from '../../../domain/polish';
import type { Status } from '../../../shared/enums';
import type { FinishByResult } from '../../../domain/finish-by';
import type { ItemDropView, WaitingView } from '../../../shared/ipc-contract-23';
import { call, errorOf, getApi, useAsync } from '../../app/api';
import { useApp } from '../../app/context';
import { useToast } from '../../app/toast';
import { IconStar } from '../../components/Icons';
import { DropReasonForm } from './shell';

/* ------------------------------------------------------------------ §3.2 favorites */

export async function toggleFavorites(
  ids: string[],
  favorite: boolean,
  toast: ReturnType<typeof useToast>,
  after: () => void,
): Promise<void> {
  try {
    await call(getApi().favorites.set({ ids, favorite }));
    after();
    const what = ids.length === 1 ? 'Item' : `${ids.length} items`;
    toast.success(favorite ? `${what} added to Favorites.` : `${what} removed from Favorites.`, {
      label: 'Undo',
      run: () => void call(getApi().favorites.set({ ids, favorite: !favorite })).then(after),
    });
  } catch (e) {
    toast.error(errorOf(e));
  }
}

/** Star toggle: aria-pressed plus a visible text state (never color alone). */
export function FavoriteToggle({
  itemId,
  title,
  favorite,
  onChange,
  compact = false,
}: {
  itemId: string;
  title: string;
  favorite: boolean;
  onChange: () => void;
  compact?: boolean;
}) {
  const toast = useToast();
  return (
    <button
      type="button"
      className={`button ${compact ? 'button-tiny' : 'button-small'} fav-toggle`}
      aria-pressed={favorite}
      aria-label={
        compact ? `${favorite ? 'Remove' : 'Add'} ${title} ${favorite ? 'from' : 'to'} Favorites` : undefined
      }
      title={favorite ? 'Favorite (press F to toggle)' : 'Add to Favorites (F)'}
      onClick={() => void toggleFavorites([itemId], !favorite, toast, onChange)}
    >
      <IconStar size={14} filled={favorite} />
      {!compact && <span>{favorite ? 'Favorite' : 'Add to Favorites'}</span>}
    </button>
  );
}

/* ------------------------------------------------------------------ §3.8 finish-by */

const UNIT: Record<string, string> = { episodes: 'episodes', pages: 'pages', hours: 'hours', percent: '%' };

export function finishByText(r: FinishByResult & { unitLabel: string | null }): string | null {
  if (r.kind === 'done') return null;
  if (r.kind === 'not-enough-data') return 'Finish-by: not enough data yet';
  const fmt = (d: string) =>
    new Date(`${d}T12:00:00`).toLocaleDateString(undefined, {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
  const pace =
    r.unit === 'percent' ? `${r.pacePerDay}% a day` : `${r.pacePerDay} ${UNIT[r.unit] ?? r.unit} a day`;
  return `Likely done around ${fmt(r.likely)} (between ${fmt(r.earliest)} and ${fmt(r.latest)}; ${r.confidence} confidence, ${pace})`;
}

export function FinishByLine({ itemId }: { itemId: string }) {
  const app = useApp();
  const q = useAsync(() => call(getApi().insights.finishBy({ itemId })), [itemId, app.dataVersion]);
  if (app.level !== 'full' || !q.data) return null;
  const text = finishByText(q.data);
  return text ? <p className="finish-by muted">{text}</p> : null;
}

/* ------------------------------------------------------------------ §3.7 waiting for more */

const KIND_LABELS: Record<WaitingKind, string> = {
  season: 'Next season',
  sequel: 'Sequel',
  next_book: 'Next book',
  dlc: 'DLC / expansion',
  other: 'Something else',
};

export function WaitingPanel({ itemId, status }: { itemId: string; status: Status }) {
  const app = useApp();
  const toast = useToast();
  const gid = useId();
  const [w, setW] = useState<WaitingView | null | undefined>(undefined);
  const [kind, setKind] = useState<WaitingKind>('season');
  const [date, setDate] = useState('');
  useEffect(() => {
    void call(getApi().waiting.get({ itemId }))
      .then(setW)
      .catch(() => setW(null));
  }, [itemId, app.dataVersion]);
  if (app.level !== 'full' || w === undefined) return null;
  if (!w && status !== 'completed' && status !== 'on_hold') return null;
  const run = async (fn: () => Promise<unknown>, ok: string) => {
    try {
      await fn();
      toast.success(ok);
      app.bumpData();
    } catch (e) {
      toast.error(errorOf(e));
    }
  };
  if (!w)
    return (
      <section className="card waiting-panel" aria-labelledby={`${gid}-h`}>
        <h2 id={`${gid}-h`}>Waiting for more?</h2>
        <p className="muted">
          Flag it and Maybe Pile will tell you when a refresh finds new content. The status stays as it is.
        </p>
        <div className="row wrap">
          <label htmlFor={`${gid}-k`} className="visually-hidden">
            Waiting for
          </label>
          <select
            id={`${gid}-k`}
            className="input input-inline"
            value={kind}
            onChange={(e) => setKind(e.target.value as WaitingKind)}
          >
            {WAITING_KINDS.map((k) => (
              <option key={k} value={k}>
                {KIND_LABELS[k]}
              </option>
            ))}
          </select>
          <label htmlFor={`${gid}-d`}>Expected (optional)</label>
          <input
            id={`${gid}-d`}
            className="input input-inline"
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
          />
          <button
            type="button"
            className="button button-small"
            onClick={() =>
              void run(
                () =>
                  call(
                    getApi().waiting.set({
                      itemId,
                      kind,
                      expectedDate: /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : null,
                    }),
                  ),
                'Marked as waiting for more.',
              )
            }
          >
            Mark as waiting
          </button>
        </div>
      </section>
    );
  return (
    <section className="card waiting-panel" aria-labelledby={`${gid}-h`}>
      <h2 id={`${gid}-h`}>
        Waiting for: {KIND_LABELS[w.kind]}
        {w.expectedDate && <span className="muted"> · expected {w.expectedDate}</span>}
      </h2>
      {w.newContentAt ? (
        <div className="notice notice-success" role="status">
          <div className="notice-content">
            <p>
              <span className="badge badge-new">New content available</span> {w.newContentSummary}
            </p>
            <div className="button-row">
              <button
                type="button"
                className="button button-small"
                onClick={() =>
                  void run(
                    () => call(getApi().items.setUpNext({ id: itemId, queued: true })),
                    'Added to Up Next.',
                  )
                }
              >
                Add to Up Next
              </button>
              <button
                type="button"
                className="button button-small"
                onClick={() =>
                  void run(async () => {
                    await call(
                      getApi().items.setStatus({
                        id: itemId,
                        status: 'in_progress',
                        startNewPass: false,
                        clearDateCompleted: false,
                        fillRemaining: false,
                      }),
                    );
                    await call(getApi().waiting.acknowledge({ itemId }));
                  }, 'Moved back to In Progress.')
                }
              >
                Move back to In Progress
              </button>
              <button
                type="button"
                className="button button-small"
                onClick={() =>
                  void run(
                    () => call(getApi().waiting.acknowledge({ itemId })),
                    'Noted. Still waiting for more.',
                  )
                }
              >
                Keep waiting
              </button>
              <button
                type="button"
                className="button button-small"
                onClick={() => void run(() => call(getApi().waiting.clear({ itemId })), 'Flag cleared.')}
              >
                Clear flag
              </button>
            </div>
          </div>
        </div>
      ) : (
        <p className="muted">
          New content is detected when you refresh this item’s details or update Release Radar.{' '}
          <button
            type="button"
            className="button button-small"
            onClick={() => void run(() => call(getApi().waiting.clear({ itemId })), 'Flag cleared.')}
          >
            Clear flag
          </button>
        </p>
      )}
    </section>
  );
}

/* ------------------------------------------------------------------ §3.6 drop reasons on the item */

export function DropReasonsLine({
  itemId,
  title,
  status,
}: {
  itemId: string;
  title: string;
  status: Status;
}) {
  const app = useApp();
  const [d, setD] = useState<ItemDropView | null>(null);
  const [editing, setEditing] = useState(false);
  useEffect(() => {
    void call(getApi().drops.forItem({ itemId }))
      .then(setD)
      .catch(() => setD(null));
  }, [itemId, app.dataVersion]);
  if (app.level !== 'full' || !d || (status !== 'dropped' && d.reasons.length === 0)) return null;
  if (editing)
    return (
      <DropReasonForm
        ids={[itemId]}
        title={title}
        initial={{ reasonIds: d.reasons.filter((r) => !r.archived).map((r) => r.id), note: d.note }}
        onDone={() => setEditing(false)}
      />
    );
  return (
    <p className="drop-reasons-line">
      <span className="muted">Dropped because: </span>
      {d.reasons.length === 0 ? (
        <span className="muted">no reason given</span>
      ) : (
        d.reasons.map((r) => (
          <span key={r.id} className="badge">
            {r.label}
            {r.archived && <span className="visually-hidden"> (no longer in your reason list)</span>}
          </span>
        ))
      )}
      {d.note && <span> — “{d.note}”</span>}{' '}
      <button type="button" className="button button-tiny" onClick={() => setEditing(true)}>
        {d.reasons.length ? 'Edit' : 'Add a reason'}
      </button>
    </p>
  );
}

/** 2.3 Home (dashboard) widgets: Favorites, Waiting for more, On this day, in-progress limits. */
import { call, getApi, useAsync } from '../../app/api';
import { useApp } from '../../app/context';
import { typeLabelPlural } from '../../app/strings';
import { Cover, TypeBadge } from '../../components/Bits';
import { finishByText } from './item';

function setLibraryHint(h: Record<string, unknown>): void {
  try {
    sessionStorage.setItem('mp-library-hint', JSON.stringify(h));
  } catch {
    /* ignore */
  }
}

export function FavoritesWidget() {
  const app = useApp();
  const q = useAsync(() => call(getApi().favorites.list()), [app.dataVersion]);
  const items = q.data ?? [];
  return (
    <>
      <h2 id="dash-favorites">Favorites</h2>
      {items.length === 0 ? (
        <p className="muted">Star something (or press F on a library row) to keep it here.</p>
      ) : (
        <ul className="mini-list">
          {items.slice(0, 8).map((i) => (
            <li key={i.id}>
              <a href={`#/item/${i.id}`}>
                <Cover url={i.thumbUrl} title={i.title} type={i.type} size="thumb" />
                <span className="mini-title">{i.title}</span>
              </a>
              <TypeBadge type={i.type} />
            </li>
          ))}
        </ul>
      )}
      {items.length > 0 && (
        <a href="#/library" onClick={() => setLibraryHint({ favoritesOnly: true })}>
          All favorites
        </a>
      )}
    </>
  );
}

export function WaitingWidget() {
  const app = useApp();
  const q = useAsync(() => call(getApi().waiting.list()), [app.dataVersion]);
  const items = q.data ?? [];
  return (
    <>
      <h2 id="dash-waiting">Waiting for more</h2>
      {items.length === 0 ? (
        <p className="muted">Mark a finished show, game or series as “waiting for more” from its page.</p>
      ) : (
        <ul className="mini-list">
          {items.slice(0, 8).map((i) => (
            <li key={i.id}>
              <a href={`#/item/${i.id}`}>
                <span className="mini-title">{i.title}</span>
              </a>
              {i.newContent ? (
                <span className="badge badge-new">New content</span>
              ) : (
                <span className="muted">waiting</span>
              )}
            </li>
          ))}
        </ul>
      )}
      <p className="muted small">
        New content shows up after you refresh an item’s details or update Release Radar.
      </p>
    </>
  );
}

export function OnThisDayWidget() {
  const app = useApp();
  const on = app.settings?.polish.onThisDay ?? true;
  const q = useAsync(
    () => (on ? call(getApi().insights.onThisDay()) : Promise.resolve([])),
    [app.dataVersion, on],
  );
  const blur = app.settings?.anime.blurAdultArt ?? true;
  if (!on) return null;
  const groups = q.data ?? [];
  return (
    <>
      <h2 id="dash-onthisday">On this day</h2>
      {groups.length === 0 ? (
        <p className="muted">No history for this date yet.</p>
      ) : (
        <ul className="plain-list">
          {groups.slice(0, 5).map((g) => (
            <li key={g.year}>
              <strong>
                {g.year}{' '}
                <span className="muted">({g.yearsAgo === 1 ? 'a year ago' : `${g.yearsAgo} years ago`})</span>
              </strong>
              <ul className="mini-list">
                {g.entries.slice(0, 5).map((e) => (
                  <li key={`${e.itemId}-${e.kind}-${e.runNumber}`}>
                    <a href={`#/item/${e.itemId}`}>
                      {!(e.adult && blur) && (
                        <Cover url={e.thumbUrl} title={e.title} type={e.type as 'movie'} size="thumb" />
                      )}
                      <span className="mini-title">{e.adult && blur ? 'An adult title' : e.title}</span>
                    </a>
                    <span className="muted">{e.kind === 'finished' ? 'finished' : 'started'}</span>
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

/** "3 of 3 games in progress" — only for types with a soft limit. */
export function LimitsLine() {
  const app = useApp();
  const q = useAsync(() => call(getApi().limits.status()), [app.dataVersion]);
  if (!q.data || q.data.length === 0) return null;
  return (
    <p className="limits-line">
      {q.data.map((l, i) => (
        <span key={l.type} className={l.inProgress > l.limit ? 'warning-text' : ''}>
          {i > 0 && ' · '}
          {l.inProgress} of {l.limit} {typeLabelPlural(l.type).toLowerCase()} in progress
        </span>
      ))}
    </p>
  );
}

/** Finish-by estimate for a Continue row (Full mode). */
export function FinishByInline({ itemId }: { itemId: string }) {
  const app = useApp();
  const q = useAsync(() => call(getApi().insights.finishBy({ itemId })), [itemId, app.dataVersion]);
  if (app.level !== 'full' || !q.data || q.data.kind !== 'estimate') return null;
  return <span className="muted small finish-by">{finishByText(q.data)}</span>;
}

/** §3.6 Stats: why things were dropped (table, so it reads well with a screen reader). */
export function DropStatsCard() {
  const app = useApp();
  const q = useAsync(() => call(getApi().drops.stats()), [app.dataVersion]);
  if (!q.data || q.data.length === 0) return null;
  return (
    <section className="card" aria-labelledby="stats-drops">
      <h2 id="stats-drops">Why things were dropped</h2>
      <table className="table">
        <caption className="visually-hidden">Dropped items per reason</caption>
        <thead>
          <tr>
            <th scope="col">Reason</th>
            <th scope="col">Items</th>
          </tr>
        </thead>
        <tbody>
          {q.data.map((r) => (
            <tr key={r.label}>
              <td>{r.label}</td>
              <td>{r.count}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

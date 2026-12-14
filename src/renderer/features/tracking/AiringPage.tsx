/**
 * 2.4 §6 — Airing this week. A 7-day grid (role="grid": arrow keys move between days,
 * Home/End jump, Enter moves into the day's entries) and an agenda table alternative.
 * Data comes from the local cache; "Refresh" asks main to fetch from the enabled sources.
 * Times are shown in the computer's time zone and announced in full ("Tuesday 8:30 PM").
 */
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import type { AiringEntryView, AiringWeekView } from '../../../shared/views-24';
import {
  episodeLabel,
  hasAired,
  localDateOf,
  relativeLabel,
  shiftWeek,
  sourceName,
  spokenWhen,
  timeLabel,
  weekDates,
} from '../../../domain/airing';
import { call, errorOf, getApi } from '../../app/api';
import { useApp } from '../../app/context';
import { fmtDateTime, todayLocal } from '../../app/strings';
import { useToast } from '../../app/toast';
import { Cover, ErrorBox, Loading, Notice } from '../../components/Bits';
import { ExternalLink } from '../item/LinksPanel';

const TZ = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';

const dayName = (d: string, style: 'short' | 'long') =>
  new Intl.DateTimeFormat(undefined, { weekday: style, timeZone: 'UTC' }).format(new Date(`${d}T12:00:00Z`));
const dayNum = (d: string) =>
  new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' }).format(
    new Date(`${d}T12:00:00Z`),
  );

export function AiringPage() {
  const app = useApp();
  const toast = useToast();
  const st = app.settings?.tracking.airing;
  const weekStart = st?.weekStart ?? 1;
  const [dates, setDates] = useState(() => weekDates(todayLocal(), weekStart));
  useEffect(() => setDates(weekDates(todayLocal(), weekStart)), [weekStart]);
  const [types, setTypes] = useState<('tv' | 'anime')[]>([]);
  const [inProgressOnly, setInProgressOnly] = useState(false);
  const [data, setData] = useState<AiringWeekView | null>(null);
  const [error, setError] = useState<ReturnType<typeof errorOf> | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [online, setOnline] = useState(() => navigator.onLine);
  const view = st?.view ?? 'grid';
  const from = dates[0] ?? todayLocal();
  const to = dates[6] ?? todayLocal();

  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => (window.removeEventListener('online', on), window.removeEventListener('offline', off));
  }, []);

  const load = () =>
    void call(getApi().airing.week({ from, to, timeZone: TZ, types, inProgressOnly }))
      .then((d) => (setData(d), setError(null)))
      .catch((e: unknown) => setError(errorOf(e)));
  useEffect(load, [from, to, types, inProgressOnly, app.dataVersion]);

  const refresh = async () => {
    setRefreshing(true);
    try {
      const r = await call(getApi().airing.refresh());
      load();
      if (r.failures.length > 0)
        toast.show({
          kind: 'info',
          message: `Updated ${r.items} show${r.items === 1 ? '' : 's'}; ${r.failures.length} could not be updated.`,
          detail: r.failures
            .slice(0, 3)
            .map((f) => `${f.title} (${sourceName(f.source)}): ${f.message}`)
            .join(' '),
        });
      else toast.success(`Schedule updated for ${r.items} show${r.items === 1 ? '' : 's'}.`);
    } catch (e) {
      toast.error(errorOf(e));
    } finally {
      setRefreshing(false);
    }
  };

  const markWatched = async (e: AiringEntryView) => {
    try {
      await call(getApi().airing.markWatched({ itemId: e.itemId, season: e.season, episode: e.episode }));
      app.bumpData();
      toast.success(`Marked ${e.title} ${episodeLabel(e.season, e.episode)} watched.`);
    } catch (err) {
      toast.error(errorOf(err));
    }
  };

  const exportIcs = async () => {
    try {
      const r = await call(getApi().airing.exportIcs({ from, to, timeZone: TZ }));
      if (r) toast.success(`Saved “${r.fileLabel}” with ${r.count} episode${r.count === 1 ? '' : 's'}.`);
    } catch (e) {
      toast.error(errorOf(e));
    }
  };

  const byDay = useMemo(() => {
    const m = new Map<string, AiringEntryView[]>(dates.map((d) => [d, []]));
    for (const e of data?.entries ?? []) m.get(localDateOf(e, TZ))?.push(e);
    return m;
  }, [data, dates]);

  const today = todayLocal();
  const setView = (v: 'grid' | 'agenda') => {
    const tracking = app.settings?.tracking;
    if (tracking && st) void app.updateSettings({ tracking: { ...tracking, airing: { ...st, view: v } } });
  };

  return (
    <div className="page airing-page">
      <h1>Airing this week</h1>
      <div className="toolbar row wrap">
        <div className="row" role="group" aria-label="Week">
          <button type="button" className="button" onClick={() => setDates((d) => shiftWeek(d, -1))}>
            ← Previous week
          </button>
          <button
            type="button"
            className="button"
            onClick={() => setDates(weekDates(todayLocal(), weekStart))}
          >
            Today
          </button>
          <button type="button" className="button" onClick={() => setDates((d) => shiftWeek(d, 1))}>
            Next week →
          </button>
        </div>
        <div className="row" role="group" aria-label="View">
          <button
            type="button"
            className="button"
            aria-pressed={view === 'grid'}
            onClick={() => setView('grid')}
          >
            Week grid
          </button>
          <button
            type="button"
            className="button"
            aria-pressed={view === 'agenda'}
            onClick={() => setView('agenda')}
          >
            Agenda list
          </button>
        </div>
        <fieldset className="check-group">
          <legend className="visually-hidden">Filters</legend>
          <div className="row wrap">
            {(['tv', 'anime'] as const).map((t) => (
              <label key={t} className="check-inline">
                <input
                  type="checkbox"
                  checked={types.includes(t)}
                  onChange={(e) =>
                    setTypes((xs) => (e.target.checked ? [...xs, t] : xs.filter((x) => x !== t)))
                  }
                />{' '}
                {t === 'tv' ? 'TV only' : 'Anime only'}
              </label>
            ))}
            <label className="check-inline">
              <input
                type="checkbox"
                checked={inProgressOnly}
                onChange={(e) => setInProgressOnly(e.target.checked)}
              />{' '}
              In Progress only
            </label>
          </div>
        </fieldset>
        <button
          type="button"
          className="button"
          onClick={() => void refresh()}
          disabled={refreshing || !online}
        >
          {refreshing ? 'Updating…' : 'Refresh schedule'}
        </button>
        <button
          type="button"
          className="button"
          onClick={() => void exportIcs()}
          disabled={!data || data.entries.length === 0}
        >
          Export week (.ics)…
        </button>
      </div>
      <p className="muted" role="status">
        {!online && (
          <>
            <span aria-hidden="true">⚠ </span>Offline — showing the saved schedule.{' '}
          </>
        )}
        {data?.lastUpdated ? `Last updated ${fmtDateTime(data.lastUpdated)}.` : 'Not updated yet.'}{' '}
        {data && `Following ${data.followed} show${data.followed === 1 ? '' : 's'}. `}
        Times are shown in your time zone ({TZ}) as reported by the source and may vary by region or service.
      </p>
      {error && <ErrorBox error={error} onRetry={load} />}
      {!data && !error && <Loading />}
      {data && data.followed === 0 && (
        <Notice kind="info">
          No followed shows yet. Shows and anime that are In Progress (and, depending on Settings, Planned or
          waiting for more) with a TVmaze, AniList or TMDB id appear here.
        </Notice>
      )}
      {data &&
        (view === 'grid' ? (
          <WeekGrid dates={dates} byDay={byDay} today={today} onMark={markWatched} />
        ) : (
          <Agenda dates={dates} byDay={byDay} today={today} onMark={markWatched} />
        ))}
      {data && (
        <section aria-labelledby="airing-sources" className="airing-sources">
          <h2 id="airing-sources">Sources</h2>
          <ul className="plain-list">
            {data.sources.map((s) => (
              <li key={s.id}>
                <strong>{s.name}</strong>: {s.usable ? 'on' : `off — ${s.reason ?? ''}`}.{' '}
                <ExternalLink link={{ kind: s.id, label: s.attribution, url: s.url }} />
              </li>
            ))}
          </ul>
          <p className="muted">
            Change sources and their order in Settings → Features. AniList is off by default because its terms
            restrict use in tracking apps.
          </p>
        </section>
      )}
    </div>
  );
}

function EntryStatus({ e }: { e: AiringEntryView }) {
  if (e.watched)
    return (
      <span className="airing-status">
        <span aria-hidden="true">✓ </span>Watched
      </span>
    );
  return (
    <span className="airing-status">
      <span aria-hidden="true">{hasAired(e, new Date(), TZ) ? '● ' : '○ '}</span>
      {relativeLabel(e, new Date(), TZ)}
    </span>
  );
}

function EntryCard({ e, onMark }: { e: AiringEntryView; onMark: (e: AiringEntryView) => void }) {
  const aired = hasAired(e, new Date(), TZ);
  return (
    <div className="airing-entry">
      <Cover url={e.thumbUrl} title={e.title} type={e.type} size="thumb" />
      <div className="airing-entry-text">
        <a
          href={`#/item/${e.itemId}`}
          aria-label={`${e.title}, ${episodeLabel(e.season, e.episode)}, ${spokenWhen(e, TZ)}`}
        >
          {e.title}
        </a>
        <span>
          {episodeLabel(e.season, e.episode)}
          {e.titleHidden ? (
            <span className="muted"> · title hidden (Spoiler Shield)</span>
          ) : e.episodeTitle ? (
            ` · ${e.episodeTitle}`
          ) : (
            ''
          )}
        </span>
        <span className="muted">
          {timeLabel(e, TZ)} · <span className="badge">{sourceName(e.source)}</span>
          {e.alternatives.length > 0 && (
            <> (other sources differ: {e.alternatives.map(sourceName).join(', ')})</>
          )}
        </span>
        <EntryStatus e={e} />
        {aired && !e.watched && (
          <button type="button" className="button button-small" onClick={() => onMark(e)}>
            Mark watched
          </button>
        )}
      </div>
    </div>
  );
}

function WeekGrid({
  dates,
  byDay,
  today,
  onMark,
}: {
  dates: string[];
  byDay: Map<string, AiringEntryView[]>;
  today: string;
  onMark: (e: AiringEntryView) => void;
}) {
  const [active, setActive] = useState(() => Math.max(0, dates.indexOf(today)));
  const cells = useRef<(HTMLDivElement | null)[]>([]);
  useEffect(() => setActive(Math.max(0, dates.indexOf(today))), [dates, today]);
  const move = (i: number) => {
    const n = Math.max(0, Math.min(6, i));
    setActive(n);
    cells.current[n]?.focus();
  };
  const onKey = (e: KeyboardEvent<HTMLDivElement>, i: number) => {
    if (e.target !== e.currentTarget) return; // keys inside an entry behave normally
    const target = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: 6 }[e.key];
    if (target !== undefined) {
      e.preventDefault();
      move(target);
    } else if (e.key === 'Enter') {
      const first = e.currentTarget.querySelector<HTMLElement>('a, button');
      if (first) {
        e.preventDefault();
        first.focus();
      }
    }
  };
  return (
    <div role="grid" aria-label="Airing this week" className="airing-grid" aria-readonly="true">
      <div role="row" className="airing-grid-row">
        {dates.map((d, i) => (
          <div
            role="gridcell"
            key={d}
            ref={(el) => {
              cells.current[i] = el;
            }}
            tabIndex={i === active ? 0 : -1}
            aria-current={d === today ? 'date' : undefined}
            aria-label={`${dayName(d, 'long')} ${dayNum(d)}${d === today ? ', today' : ''}: ${byDay.get(d)?.length ?? 0} episode(s)`}
            className={`airing-day ${d === today ? 'airing-today' : ''}`}
            onKeyDown={(e) => onKey(e, i)}
            onFocus={() => setActive(i)}
          >
            <div className="airing-day-head" aria-hidden="true">
              <strong>{dayName(d, 'short')}</strong> {dayNum(d)}
              {d === today && <span className="badge">Today</span>}
            </div>
            {(byDay.get(d) ?? []).length === 0 ? (
              <p className="muted">Nothing</p>
            ) : (
              (byDay.get(d) ?? []).map((e) => (
                <EntryCard key={`${e.itemId}-${e.season}-${e.episode}`} e={e} onMark={onMark} />
              ))
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

function Agenda({
  dates,
  byDay,
  today,
  onMark,
}: {
  dates: string[];
  byDay: Map<string, AiringEntryView[]>;
  today: string;
  onMark: (e: AiringEntryView) => void;
}) {
  const rows = dates.flatMap((d) => (byDay.get(d) ?? []).map((e) => ({ d, e })));
  if (rows.length === 0) return <p className="muted">Nothing airs this week.</p>;
  return (
    <table className="table airing-agenda">
      <caption className="visually-hidden">Episodes airing this week</caption>
      <thead>
        <tr>
          <th scope="col">Day</th>
          <th scope="col">Time</th>
          <th scope="col">Show</th>
          <th scope="col">Episode</th>
          <th scope="col">Status</th>
          <th scope="col">Source</th>
          <th scope="col">
            <span className="visually-hidden">Actions</span>
          </th>
        </tr>
      </thead>
      <tbody>
        {rows.map(({ d, e }) => (
          <tr key={`${e.itemId}-${e.season}-${e.episode}`}>
            <td>
              {dayName(d, 'long')} {dayNum(d)}
              {d === today && ' (today)'}
            </td>
            <td>{timeLabel(e, TZ)}</td>
            <td>
              <a href={`#/item/${e.itemId}`}>{e.title}</a>
            </td>
            <td>
              {episodeLabel(e.season, e.episode)}
              {e.titleHidden ? ' · title hidden' : e.episodeTitle ? ` · ${e.episodeTitle}` : ''}
            </td>
            <td>
              <EntryStatus e={e} />
            </td>
            <td>{sourceName(e.source)}</td>
            <td>
              {hasAired(e, new Date(), TZ) && !e.watched && (
                <button type="button" className="button button-small" onClick={() => onMark(e)}>
                  Mark watched
                </button>
              )}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

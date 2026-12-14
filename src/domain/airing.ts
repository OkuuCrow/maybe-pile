/**
 * §6 Airing this week — pure schedule helpers: week windows in the user's time zone,
 * merging provider rows with a source order, labels and the .ics document.
 *
 * Times are stored in UTC (ISO 8601 with "Z") with a precision: 'datetime' or 'date'
 * (date-only rows have no known time and are shown as "time TBD"). Display uses the
 * user's time zone through Intl, so DST and travel are handled by the platform's tz data.
 */
import { buildEventIcs, type IcsEventFull } from './ics';

export type AiringSourceId = 'tvmaze' | 'anilist' | 'tmdb';
export type AiringPrecision = 'datetime' | 'date';

export interface AiringRow {
  itemId: string;
  season: number;
  episode: number;
  episodeTitle: string | null;
  airsAtUtc: string;
  precision: AiringPrecision;
  source: AiringSourceId;
  fetchedAt: string;
}

/** Wall-clock parts of an instant in a time zone. */
export function zonedParts(
  instant: Date,
  timeZone: string,
): { date: string; hour: number; minute: number; weekday: number } {
  const f = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    weekday: 'short',
  });
  const p = Object.fromEntries(f.formatToParts(instant).map((x) => [x.type, x.value]));
  const wd = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(p.weekday ?? 'Sun');
  return {
    date: `${p.year}-${p.month}-${p.day}`,
    hour: Number(p.hour) % 24,
    minute: Number(p.minute),
    weekday: wd < 0 ? 0 : wd,
  };
}

const addDaysIso = (d: string, n: number): string => {
  const t = new Date(`${d}T00:00:00Z`);
  t.setUTCDate(t.getUTCDate() + n);
  return t.toISOString().slice(0, 10);
};

/** The 7 local dates of the week containing `today` (weekStart: 0 = Sunday, 1 = Monday, 6 = Saturday). */
export function weekDates(today: string, weekStart: 0 | 1 | 6): string[] {
  const wd = new Date(`${today}T00:00:00Z`).getUTCDay();
  const back = (wd - weekStart + 7) % 7;
  const start = addDaysIso(today, -back);
  return Array.from({ length: 7 }, (_, i) => addDaysIso(start, i));
}

export function shiftWeek(dates: readonly string[], weeks: number): string[] {
  return dates.map((d) => addDaysIso(d, weeks * 7));
}

/** Local calendar date an entry belongs to (date-only rows keep their date as-is). */
export function localDateOf(row: Pick<AiringRow, 'airsAtUtc' | 'precision'>, timeZone: string): string {
  if (row.precision === 'date') return row.airsAtUtc.slice(0, 10);
  return zonedParts(new Date(row.airsAtUtc), timeZone).date;
}

/**
 * One row per (item, season, episode): rows are merged by the configured source order
 * (first source wins); the losing sources are kept as `alternatives` so the UI can say
 * that providers disagree.
 */
export function mergeSources(
  rows: readonly AiringRow[],
  order: readonly AiringSourceId[],
): (AiringRow & { alternatives: AiringSourceId[] })[] {
  const rank = (s: AiringSourceId) => {
    const i = order.indexOf(s);
    return i < 0 ? order.length : i;
  };
  const by = new Map<string, AiringRow[]>();
  for (const r of rows) {
    const k = `${r.itemId}|${r.season}|${r.episode}`;
    const list = by.get(k) ?? [];
    list.push(r);
    by.set(k, list);
  }
  const out: (AiringRow & { alternatives: AiringSourceId[] })[] = [];
  for (const list of by.values()) {
    list.sort((a, b) => rank(a.source) - rank(b.source));
    const [best, ...rest] = list as [AiringRow, ...AiringRow[]];
    out.push({
      ...best,
      alternatives: rest
        .filter((r) => r.airsAtUtc.slice(0, 10) !== best.airsAtUtc.slice(0, 10))
        .map((r) => r.source),
    });
  }
  return out.sort((a, b) => a.airsAtUtc.localeCompare(b.airsAtUtc) || a.itemId.localeCompare(b.itemId));
}

/** Rows whose local date falls in [from, to] (inclusive local dates). */
export function inRange<T extends Pick<AiringRow, 'airsAtUtc' | 'precision'>>(
  rows: readonly T[],
  from: string,
  to: string,
  timeZone: string,
): T[] {
  return rows.filter((r) => {
    const d = localDateOf(r, timeZone);
    return d >= from && d <= to;
  });
}

/** Has this entry aired at `now`? Date-only entries count as aired once their day is over locally. */
export function hasAired(
  row: Pick<AiringRow, 'airsAtUtc' | 'precision'>,
  now: Date,
  timeZone: string,
): boolean {
  if (row.precision === 'date') return row.airsAtUtc.slice(0, 10) < zonedParts(now, timeZone).date;
  return new Date(row.airsAtUtc).getTime() <= now.getTime();
}

/** "Aired", "Airs today", "Airs tomorrow", "Airs in 2 days". */
export function relativeLabel(
  row: Pick<AiringRow, 'airsAtUtc' | 'precision'>,
  now: Date,
  timeZone: string,
): string {
  if (hasAired(row, now, timeZone)) return 'Aired';
  const today = zonedParts(now, timeZone).date;
  const day = localDateOf(row, timeZone);
  const diff = Math.round((Date.parse(`${day}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);
  if (diff <= 0) return 'Airs today';
  if (diff === 1) return 'Airs tomorrow';
  return `Airs in ${diff} days`;
}

/** Local time text ("8:30 PM" in en-US) or "time TBD" for date-only rows. */
export function timeLabel(
  row: Pick<AiringRow, 'airsAtUtc' | 'precision'>,
  timeZone: string,
  locale = 'en-US',
): string {
  if (row.precision === 'date') return 'time TBD';
  return new Intl.DateTimeFormat(locale, { timeZone, hour: 'numeric', minute: '2-digit' }).format(
    new Date(row.airsAtUtc),
  );
}

/** Full spoken form: "Tuesday 8:30 PM" / "Tuesday, time to be announced". */
export function spokenWhen(
  row: Pick<AiringRow, 'airsAtUtc' | 'precision'>,
  timeZone: string,
  locale = 'en-US',
): string {
  if (row.precision === 'date') {
    const wd = new Intl.DateTimeFormat(locale, { weekday: 'long', timeZone: 'UTC' }).format(
      new Date(`${row.airsAtUtc.slice(0, 10)}T12:00:00Z`),
    );
    return `${wd}, time to be announced`;
  }
  return new Intl.DateTimeFormat(locale, {
    timeZone,
    weekday: 'long',
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(row.airsAtUtc));
}

export function episodeLabel(season: number, episode: number): string {
  return season === 0 ? `Special ${episode}` : `S${season}E${episode}`;
}

/**
 * .ics for the visible week. Date-only rows become all-day events; timed rows become
 * 30-minute UTC events. UIDs are stable per (item, season, episode) so re-imports update.
 */
export function airingIcs(
  rows: readonly (AiringRow & { title: string; spoilerSafeTitle: string | null })[],
  now: Date,
): string {
  const events: IcsEventFull[] = rows.map((r) => ({
    uid: `airing-${r.itemId}-s${r.season}e${r.episode}@maybepile.app`,
    date: r.airsAtUtc.slice(0, 10),
    startUtc: r.precision === 'datetime' ? r.airsAtUtc : null,
    durationMinutes: r.precision === 'datetime' ? 30 : null,
    summary: `${r.title} ${episodeLabel(r.season, r.episode)}${r.spoilerSafeTitle ? ` · ${r.spoilerSafeTitle}` : ''}`,
    description: `Airing time from ${sourceName(r.source)}; may vary by region or service.`,
  }));
  return buildEventIcs(events, now);
}

export const sourceName = (s: AiringSourceId): string =>
  s === 'tvmaze' ? 'TVmaze' : s === 'anilist' ? 'AniList' : 'TMDB';

/** Normalizes provider timestamps to a UTC ISO string; null when unusable. */
export function toUtcIso(value: string | number | null | undefined): string | null {
  if (value === null || value === undefined || value === '') return null;
  const d = typeof value === 'number' ? new Date(value * 1000) : new Date(value);
  const t = d.getTime();
  if (!Number.isFinite(t)) return null;
  if (t < Date.UTC(1950, 0, 1) || t > Date.UTC(2200, 0, 1)) return null;
  return d.toISOString();
}

/** Rows older than this many days are pruned from the cache. */
export const AIRING_KEEP_DAYS = 35;

/**
 * §5 Gaps finder — pure, deterministic detection of holes in what was watched/read.
 *
 * Definitions (docs/features/gaps-finder.md; golden vectors in tests/golden/gaps.json):
 *  1. hole           an unwatched, unskipped episode BEFORE the latest watched episode of the
 *                    same season (season 0 only when specials are included).
 *  2. missing-season a regular season with known episodes, none watched or skipped, sitting
 *                    between two seasons that have watched episodes. Its holes are not listed
 *                    separately (one row per season keeps the list short).
 *  3. aired          an unwatched, unskipped episode AFTER the latest watched episode whose air
 *                    date is known and strictly before today (injected). Unknown/unaired: never.
 *  4. special        (opt-in) unwatched season-0 episodes with a past air date.
 *  Book series: an unfinished entry positioned before the furthest finished entry.
 *
 * Never assumed: unknown totals, unknown air dates and future episodes are not gaps; skipped
 * episodes are not gaps; dismissed gap keys are filtered out by the caller-provided set.
 */
export interface GapEpisode {
  number: number;
  title: string | null;
  /** YYYY, YYYY-MM or YYYY-MM-DD (partial dates are "unknown day" → only past if the whole period is). */
  airDate: string | null;
  watched: boolean;
  skipped: boolean;
  id?: string;
}

export interface GapSeason {
  number: number;
  episodes: GapEpisode[];
}

export type GapKind = 'hole' | 'missing-season' | 'aired' | 'special' | 'series';

export interface Gap {
  key: string;
  kind: GapKind;
  season: number | null;
  episode: number | null;
  /** Episodes covered by a missing-season gap. */
  episodeCount: number;
  label: string;
  episodeId: string | null;
}

export interface GapOptions {
  today: string; // YYYY-MM-DD, local date (injected clock)
  includeSpecials: boolean;
  dismissed?: ReadonlySet<string>;
}

/** Is a (possibly partial) air date entirely before `today`? */
export function airedBefore(airDate: string | null, today: string): boolean {
  if (!airDate) return false;
  if (/^\d{4}-\d{2}-\d{2}$/.test(airDate)) return airDate < today;
  if (/^\d{4}-\d{2}$/.test(airDate)) return `${airDate}-31` < today; // whole month passed
  if (/^\d{4}$/.test(airDate)) return `${airDate}-12-31` < today;
  return false;
}

const code = (s: number, e: number) => (s === 0 ? `Special ${e}` : `S${s}E${e}`);

export function findEpisodeGaps(seasons: readonly GapSeason[], opts: GapOptions): Gap[] {
  const out: Gap[] = [];
  const sorted = [...seasons].sort((a, b) => a.number - b.number);
  const regular = sorted.filter((s) => s.number > 0);

  // Latest watched position across regular seasons (season, episode).
  let latest: { s: number; e: number } | null = null;
  for (const s of regular)
    for (const e of s.episodes)
      if (e.watched && (!latest || s.number > latest.s || (s.number === latest.s && e.number > latest.e)))
        latest = { s: s.number, e: e.number };

  const watchedSeasons = regular.filter((s) => s.episodes.some((e) => e.watched)).map((s) => s.number);
  const firstWatched = watchedSeasons.length ? Math.min(...watchedSeasons) : null;
  const lastWatched = watchedSeasons.length ? Math.max(...watchedSeasons) : null;
  const missing = new Set<number>();

  for (const s of regular) {
    const eps = [...s.episodes].sort((a, b) => a.number - b.number);
    const anyWatched = eps.some((e) => e.watched);
    const allUntouched = eps.length > 0 && eps.every((e) => !e.watched && !e.skipped);
    if (
      firstWatched !== null &&
      lastWatched !== null &&
      s.number > firstWatched &&
      s.number < lastWatched &&
      allUntouched
    ) {
      missing.add(s.number);
      out.push({
        key: `season:${s.number}`,
        kind: 'missing-season',
        season: s.number,
        episode: null,
        episodeCount: eps.length,
        label: `Season ${s.number} not watched (${eps.length} episode${eps.length === 1 ? '' : 's'})`,
        episodeId: null,
      });
      continue;
    }
    if (anyWatched) {
      const lastHere = Math.max(...eps.filter((e) => e.watched).map((e) => e.number));
      for (const e of eps)
        if (e.number < lastHere && !e.watched && !e.skipped)
          out.push({
            key: `ep:${s.number}:${e.number}`,
            kind: 'hole',
            season: s.number,
            episode: e.number,
            episodeCount: 1,
            label: `${code(s.number, e.number)}${e.title ? ` · ${e.title}` : ''} skipped over`,
            episodeId: e.id ?? null,
          });
    }
  }

  // Aired-but-unwatched after the latest watched episode.
  if (latest) {
    for (const s of regular) {
      if (s.number < latest.s || missing.has(s.number)) continue;
      for (const e of [...s.episodes].sort((a, b) => a.number - b.number)) {
        const after = s.number > latest.s || e.number > latest.e;
        if (after && !e.watched && !e.skipped && airedBefore(e.airDate, opts.today))
          out.push({
            key: `ep:${s.number}:${e.number}`,
            kind: 'aired',
            season: s.number,
            episode: e.number,
            episodeCount: 1,
            label: `${code(s.number, e.number)}${e.title ? ` · ${e.title}` : ''} has aired`,
            episodeId: e.id ?? null,
          });
      }
    }
  }

  if (opts.includeSpecials) {
    const sp = sorted.find((s) => s.number === 0);
    for (const e of sp?.episodes ?? [])
      if (!e.watched && !e.skipped && airedBefore(e.airDate, opts.today))
        out.push({
          key: `ep:0:${e.number}`,
          kind: 'special',
          season: 0,
          episode: e.number,
          episodeCount: 1,
          label: `${code(0, e.number)}${e.title ? ` · ${e.title}` : ''} not watched`,
          episodeId: e.id ?? null,
        });
  }

  const d = opts.dismissed;
  return d ? out.filter((g) => !d.has(g.key)) : out;
}

export interface SeriesEntry {
  itemId: string;
  title: string;
  position: number | null;
  finished: boolean;
}

/** Book series / franchise: unfinished entries positioned before the furthest finished one. */
export function findSeriesGaps(entries: readonly SeriesEntry[], dismissed?: ReadonlySet<string>): Gap[] {
  const positioned = entries.filter((e) => e.position !== null) as (SeriesEntry & { position: number })[];
  const finished = positioned.filter((e) => e.finished);
  if (finished.length === 0) return [];
  const furthest = Math.max(...finished.map((e) => e.position));
  return positioned
    .filter((e) => !e.finished && e.position < furthest)
    .sort((a, b) => a.position - b.position)
    .map((e) => ({
      key: `series:${e.itemId}`,
      kind: 'series' as const,
      season: null,
      episode: null,
      episodeCount: 1,
      label: `#${Number.isInteger(e.position) ? e.position : e.position.toFixed(1)} ${e.title} not finished`,
      episodeId: null,
    }))
    .filter((g) => !dismissed?.has(g.key));
}

/** Count used by badges ("2 gaps"): missing seasons count once. */
export function gapCountLabel(n: number): string {
  return n === 1 ? '1 gap' : `${n} gaps`;
}

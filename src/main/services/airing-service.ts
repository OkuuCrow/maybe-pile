/**
 * §6 Airing this week — schedule cache refresh + week view.
 *
 * Followed items: TV and anime that are In Progress (optionally also Planned, On hold and
 * "waiting for more"), with an external id for an enabled source. Refresh is on demand and
 * optionally once at app start (opt-in, never blocking). Rows are replaced per (item, source)
 * and pruned after AIRING_KEEP_DAYS. Offline, the cached rows are shown with "last updated".
 *
 * The cache is regenerable: it is excluded from JSON exports and stripped from backups.
 */
import type { Db } from '../../db/connection';
import { readSettings } from '../../db/repositories/config-repo';
import {
  AIRING_KEEP_DAYS,
  airingIcs,
  inRange,
  mergeSources,
  type AiringRow,
  type AiringSourceId,
} from '../../domain/airing';
import { addDays, localDate } from '../../domain/dates';
import { shieldActive } from '../../domain/spoilers';
import { AIRING_SOURCES, type AiringSource } from '../../providers/airing';
import type { ProviderContext, ProviderResult } from '../../providers/types';
import type { MediaType, SpoilerMode, Status } from '../../shared/enums';
import { appError } from '../../shared/result';
import type { ServiceContext } from './context';
import type { AiringEntryView, AiringRefreshResult, AiringWeekView } from '../../shared/views-24';

export type { AiringEntryView, AiringRefreshResult, AiringWeekView };

export interface AiringDeps {
  sourceContext: (id: string, rateLimit: { maxRequests: number; perMs: number }) => ProviderContext;
  /** Is the provider turned on (Settings → Data sources)? AniList defaults to off. */
  sourceEnabled: (id: string) => boolean;
  hasKey: (id: string) => boolean;
  /** Mark episodes watched through the progress service. */
  markWatched: (itemId: string, episodeIds: string[]) => void;
  /** Create a season/episode row for a provider episode that is not in the library yet. */
  ensureEpisode: (
    itemId: string,
    season: number,
    episode: number,
    title: string | null,
    airDate: string | null,
  ) => string;
}

const NAMES: Record<AiringSourceId, string> = { tvmaze: 'TVmaze', anilist: 'AniList', tmdb: 'TMDB' };

const MESSAGES: Partial<Record<ProviderResult<unknown>['kind'], string>> = {
  rateLimited: 'Too many requests; try again in a minute.',
  notFound: 'Not found at this source.',
  networkError: 'Could not reach the service.',
  timeout: 'The service took too long to answer.',
  malformedResponse: 'The service sent data we could not read.',
  unavailable: 'The service is unavailable right now.',
  unauthorized: 'The API key was refused.',
  notConfigured: 'Needs your API key.',
};

export class AiringService {
  private refreshing: Promise<AiringRefreshResult> | null = null;

  constructor(
    private readonly ctx: ServiceContext,
    private readonly deps: AiringDeps,
    private readonly sources: readonly AiringSource[] = AIRING_SOURCES,
  ) {}

  private get db(): Db {
    return this.ctx.db();
  }

  private usable(s: AiringSource): { ok: boolean; reason: string | null } {
    if (!this.deps.sourceEnabled(s.id)) return { ok: false, reason: 'Turned off in Settings → Providers.' };
    if (s.needsKey && !this.deps.hasKey(s.id)) return { ok: false, reason: 'Needs your API key.' };
    return { ok: true, reason: null };
  }

  private followedSql(): string {
    const inc = readSettings(this.db).settings.tracking.airing.include;
    return inc === 'inProgress'
      ? `(i.status = 'in_progress')`
      : `(i.status IN ('in_progress', 'planned', 'on_hold') OR EXISTS (SELECT 1 FROM waiting_flags w WHERE w.item_id = i.id))`;
  }

  /** Followed items with their usable source ids. */
  followed(
    itemIds?: readonly string[],
  ): { id: string; title: string; type: MediaType; ids: Map<string, string> }[] {
    const rows = this.db.all<{ id: string; title: string; type: MediaType }>(
      `SELECT i.id, i.title, i.type FROM items i WHERE i.deleted_at IS NULL AND i.type IN ('tv', 'anime')
         AND ${this.followedSql()} ${itemIds ? 'AND i.id IN (SELECT value FROM json_each(?))' : ''}
       ORDER BY i.updated_at DESC LIMIT 500`,
      itemIds ? [JSON.stringify(itemIds)] : [],
    );
    return rows.map((r) => ({
      ...r,
      ids: new Map(
        this.db
          .all<{ kind: string; value: string }>(
            "SELECT kind, value FROM external_ids WHERE item_id = ? AND kind IN ('tvmaze', 'anilist', 'tmdb')",
            [r.id],
          )
          .map((x) => [x.kind, x.value]),
      ),
    }));
  }

  /** Refreshes the cache (one refresh at a time; concurrent callers share it). */
  refresh(itemIds?: readonly string[]): Promise<AiringRefreshResult> {
    if (!this.refreshing)
      this.refreshing = this.doRefresh(itemIds).finally(() => {
        this.refreshing = null;
      });
    return this.refreshing;
  }

  private async doRefresh(itemIds?: readonly string[]): Promise<AiringRefreshResult> {
    const order = readSettings(this.db).settings.tracking.airing.sourceOrder;
    const active = order
      .map((id) => this.sources.find((s) => s.id === id))
      .filter((s): s is AiringSource => !!s && this.usable(s).ok);
    const items = this.followed(itemIds);
    const result: AiringRefreshResult = { items: 0, episodes: 0, failures: [], rateLimited: false };
    const now = this.ctx.clock.now();
    const today = localDate(now);
    const keepFrom = addDays(today, -AIRING_KEEP_DAYS);
    const keepTo = addDays(today, 400);
    for (const it of items) {
      let touched = false;
      for (const s of active) {
        if (!s.types.includes(it.type as 'tv' | 'anime')) continue;
        const ext = it.ids.get(s.idKind);
        if (!ext) continue;
        if (result.rateLimited) break;
        const r = await s.fetch(this.deps.sourceContext(s.id, s.rateLimit), ext);
        if (r.kind !== 'ok') {
          if (r.kind === 'rateLimited') result.rateLimited = true;
          result.failures.push({
            title: it.title,
            source: s.id,
            message: MESSAGES[r.kind] ?? 'Could not update.',
          });
          continue;
        }
        const fetchedAt = now.toISOString();
        const keep = r.value.filter(
          (e) => e.airsAtUtc.slice(0, 10) >= keepFrom && e.airsAtUtc.slice(0, 10) <= keepTo,
        );
        this.db.transaction(() => {
          this.db.run('DELETE FROM airing_episodes WHERE item_id = ? AND source = ?', [it.id, s.id]);
          for (const e of keep.slice(0, 2000))
            this.db.run(
              `INSERT OR REPLACE INTO airing_episodes (item_id, season, episode, episode_title, airs_at_utc, precision, source, fetched_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
              [
                it.id,
                e.season,
                e.episode,
                e.title ? e.title.slice(0, 300) : null,
                e.airsAtUtc,
                e.precision,
                s.id,
                fetchedAt,
              ],
            );
        });
        result.episodes += keep.length;
        touched = true;
      }
      if (touched) result.items += 1;
    }
    this.prune();
    this.ctx.log.info('airing.refresh', {
      items: result.items,
      episodes: result.episodes,
      failures: result.failures.length,
      rateLimited: result.rateLimited,
    });
    return result;
  }

  /** Removes rows older than the keep window and rows of items no longer followed or deleted. */
  prune(): number {
    const cutoff = addDays(localDate(this.ctx.clock.now()), -AIRING_KEEP_DAYS);
    return (
      this.db.run('DELETE FROM airing_episodes WHERE substr(airs_at_utc, 1, 10) < ?', [cutoff]).changes +
      this.db.run(
        'DELETE FROM airing_episodes WHERE item_id IN (SELECT id FROM items WHERE deleted_at IS NOT NULL)',
      ).changes
    );
  }

  lastUpdated(): string | null {
    return this.db.get<{ t: string | null }>('SELECT max(fetched_at) AS t FROM airing_episodes')?.t ?? null;
  }

  /** Entries whose local date is within [from, to] (inclusive), merged by source order. */
  week(
    from: string,
    to: string,
    timeZone: string,
    filter: { types: ('tv' | 'anime')[]; inProgressOnly: boolean },
  ): AiringWeekView {
    validTimeZone(timeZone);
    const settings = readSettings(this.db).settings;
    const pad = (d: string, n: number) => addDays(d, n);
    const rows = this.db.all<{
      item_id: string;
      season: number;
      episode: number;
      episode_title: string | null;
      airs_at_utc: string;
      precision: 'datetime' | 'date';
      source: AiringSourceId;
      fetched_at: string;
    }>(
      `SELECT a.* FROM airing_episodes a JOIN items i ON i.id = a.item_id
       WHERE i.deleted_at IS NULL AND substr(a.airs_at_utc, 1, 10) BETWEEN ? AND ? AND ${this.followedSql()}
         ${filter.inProgressOnly ? "AND i.status = 'in_progress'" : ''}
         ${filter.types.length ? `AND i.type IN (${filter.types.map(() => '?').join(',')})` : ''}`,
      [pad(from, -1), pad(to, 1), ...filter.types],
    );
    const merged = mergeSources(
      rows.map((r): AiringRow => ({
        itemId: r.item_id,
        season: r.season,
        episode: r.episode,
        episodeTitle: r.episode_title,
        airsAtUtc: r.airs_at_utc,
        precision: r.precision,
        source: r.source,
        fetchedAt: r.fetched_at,
      })),
      settings.tracking.airing.sourceOrder,
    );
    const visible = inRange(merged, from, to, timeZone);
    const itemCache = new Map<
      string,
      { title: string; type: MediaType; status: Status; thumb: string | null; shield: boolean }
    >();
    const info = (id: string) => {
      let v = itemCache.get(id);
      if (!v) {
        const r = this.db.get<{
          title: string;
          type: MediaType;
          status: Status;
          thumb: string | null;
          mode: SpoilerMode | null;
        }>(
          `SELECT i.title, i.type, i.status, p.spoiler_mode AS mode,
             (SELECT CASE WHEN a.source = 'remote' THEN 'maybepile-art://remote/' || a.id
                          WHEN a.file_name IS NOT NULL THEN 'maybepile-art://file/' || COALESCE(a.thumb_name, a.file_name)
                          ELSE NULL END
                FROM artwork a WHERE a.id = i.artwork_id) AS thumb
           FROM items i LEFT JOIN item_prefs p ON p.item_id = i.id WHERE i.id = ?`,
          [id],
        );
        v = {
          title: r?.title ?? '',
          type: r?.type ?? 'tv',
          status: r?.status ?? 'planned',
          thumb: r?.thumb ?? null,
          shield: shieldActive({
            mode: r?.mode ?? 'default',
            shieldByDefault: settings.spoilers.shieldByDefault,
            status: r?.status ?? 'planned',
          }),
        };
        itemCache.set(id, v);
      }
      return v;
    };
    const entries: AiringEntryView[] = visible.map((r) => {
      const it = info(r.itemId);
      const ep = this.db.get<{ id: string; watched: number }>(
        `SELECT e.id, e.watched FROM episodes e JOIN seasons s ON s.id = e.season_id
         WHERE e.item_id = ? AND s.season_number = ? AND e.episode_number = ?`,
        [r.itemId, r.season, r.episode],
      );
      const watched = ep?.watched === 1;
      const hide = it.shield && !watched;
      return {
        itemId: r.itemId,
        title: it.title,
        type: it.type,
        thumbUrl: it.thumb,
        season: r.season,
        episode: r.episode,
        episodeTitle: hide ? null : r.episodeTitle,
        titleHidden: hide && r.episodeTitle !== null,
        airsAtUtc: r.airsAtUtc,
        precision: r.precision,
        source: r.source,
        alternatives: r.alternatives,
        watched,
        episodeId: ep?.id ?? null,
        status: it.status,
      };
    });
    return {
      entries,
      lastUpdated: this.lastUpdated(),
      followed: this.followed().length,
      sources: this.sources.map((s) => {
        const u = this.usable(s);
        return {
          id: s.id,
          name: NAMES[s.id],
          usable: u.ok,
          reason: u.reason,
          attribution: s.attribution.text,
          url: s.attribution.url,
        };
      }),
    };
  }

  /** Marks an aired entry watched (creating the local episode row when the library lacks it). */
  markWatched(itemId: string, season: number, episode: number): { episodeId: string } {
    const row = this.db.get<{ episode_title: string | null; airs_at_utc: string }>(
      'SELECT episode_title, airs_at_utc FROM airing_episodes WHERE item_id = ? AND season = ? AND episode = ? ORDER BY fetched_at DESC LIMIT 1',
      [itemId, season, episode],
    );
    if (!row)
      throw appError('NOT_FOUND', 'That episode is no longer in the schedule. Refresh and try again.');
    if (row.airs_at_utc > this.ctx.clock.now().toISOString() && row.airs_at_utc.length > 10)
      throw appError('VALIDATION', 'That episode has not aired yet.');
    const existing = this.db.get<{ id: string }>(
      `SELECT e.id FROM episodes e JOIN seasons s ON s.id = e.season_id WHERE e.item_id = ? AND s.season_number = ? AND e.episode_number = ?`,
      [itemId, season, episode],
    );
    const id =
      existing?.id ??
      this.deps.ensureEpisode(itemId, season, episode, row.episode_title, row.airs_at_utc.slice(0, 10));
    this.deps.markWatched(itemId, [id]);
    return { episodeId: id };
  }

  /** .ics text for the given window (the renderer passes the visible week). */
  ics(from: string, to: string, timeZone: string): { text: string; count: number } {
    const w = this.week(from, to, timeZone, { types: [], inProgressOnly: false });
    const text = airingIcs(
      w.entries.map((e) => ({
        itemId: e.itemId,
        season: e.season,
        episode: e.episode,
        episodeTitle: null,
        airsAtUtc: e.airsAtUtc,
        precision: e.precision,
        source: e.source,
        fetchedAt: '',
        title: e.title,
        spoilerSafeTitle: e.episodeTitle,
      })),
      this.ctx.clock.now(),
    );
    return { text, count: w.entries.length };
  }

  /** "Next episode airs in 2 days" for Continue rows: the next unaired entry per item. */
  nextAiring(
    itemIds: readonly string[],
  ): Map<string, { airsAtUtc: string; precision: 'datetime' | 'date'; season: number; episode: number }> {
    const out = new Map<
      string,
      { airsAtUtc: string; precision: 'datetime' | 'date'; season: number; episode: number }
    >();
    if (itemIds.length === 0) return out;
    const now = this.ctx.clock.now().toISOString();
    const today = localDate(this.ctx.clock.now());
    for (const r of this.db.all<{
      item_id: string;
      airs_at_utc: string;
      precision: 'datetime' | 'date';
      season: number;
      episode: number;
    }>(
      `SELECT item_id, min(airs_at_utc) AS airs_at_utc, precision, season, episode FROM airing_episodes
       WHERE item_id IN (SELECT value FROM json_each(?))
         AND ((precision = 'datetime' AND airs_at_utc > ?) OR (precision = 'date' AND airs_at_utc >= ?))
       GROUP BY item_id`,
      [JSON.stringify(itemIds), now, today],
    ))
      out.set(r.item_id, {
        airsAtUtc: r.airs_at_utc,
        precision: r.precision,
        season: r.season,
        episode: r.episode,
      });
    return out;
  }
}

export function validTimeZone(tz: string): void {
  if (!/^[A-Za-z0-9_+\-/]{1,64}$/.test(tz)) throw appError('VALIDATION', 'Unknown time zone.');
  try {
    new Intl.DateTimeFormat('en', { timeZone: tz });
  } catch {
    throw appError('VALIDATION', 'Unknown time zone.');
  }
}

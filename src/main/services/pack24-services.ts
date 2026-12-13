/**
 * Wires the 2.4 (Expansion Pack 3) services. Used by main.ts and the test harnesses so
 * production and tests share the same graph.
 */
import { mergeProviderSeasons } from '../../db/repositories/progress-repo';
import { AIRING_SOURCES, type AiringSource } from '../../providers/airing';
import { appError } from '../../shared/result';
import type { ServiceContext } from './context';
import type { LibraryService } from './library-service';
import type { Pack21Services } from './pack21-services';
import type { ProgressService } from './progress-service';
import type { ProviderService } from './provider-service';
import { AiringService } from './airing-service';
import { TagsService } from './tags-service';
import { TrackingService } from './tracking-service';

export interface Pack24Deps {
  library: LibraryService;
  progress: ProgressService;
  providers: ProviderService;
  pack21: Pack21Services;
  /** Test seam: replace the schedule sources. */
  airingSources?: readonly AiringSource[];
}

export function createPack24Services(ctx: ServiceContext, d: Pack24Deps) {
  const markWatched = (itemId: string, episodeIds: string[], scope: 'episode' | 'season') => {
    if (episodeIds.length === 0) return;
    d.progress.toggleEpisodes({ itemId, episodeIds, watched: true, scope });
  };
  const tracking = new TrackingService(ctx, {
    markWatched,
    markSkipped: (itemId, episodeIds) => {
      if (episodeIds.length > 0) d.pack21.extras21.skipEpisodes(itemId, episodeIds, true);
    },
  });
  const airing = new AiringService(
    ctx,
    {
      sourceContext: (id, rateLimit) => d.providers.sourceContext(id, rateLimit),
      sourceEnabled: (id) => {
        const u = d.providers.usable(id);
        return u === 'ok' || u === 'unconfigured';
      },
      hasKey: (id) => d.providers.usable(id) === 'ok',
      markWatched: (itemId, episodeIds) => markWatched(itemId, episodeIds, 'episode'),
      ensureEpisode: (itemId, season, episode, title, airDate) => {
        const db = ctx.db();
        const find = () =>
          db.get<{ id: string }>(
            `SELECT e.id FROM episodes e JOIN seasons s ON s.id = e.season_id
             WHERE e.item_id = ? AND s.season_number = ? AND e.episode_number = ?`,
            [itemId, season, episode],
          )?.id;
        const have = find();
        if (have) return have;
        // Adds only the missing row as a provider episode (never overwrites user edits).
        db.transaction(() =>
          mergeProviderSeasons(db, itemId, [
            {
              number: season,
              title: null,
              episodeCountKnown: null,
              episodes: [{ number: episode, title, airDate, runtime: null }],
            },
          ]),
        );
        const id = find();
        if (!id) throw appError('NOT_FOUND', 'Could not add that episode.');
        return id;
      },
    },
    d.airingSources ?? AIRING_SOURCES,
  );
  const tags = new TagsService(ctx, d.pack21.history);
  d.library.attachQueryExtras({
    gapIds: () => tracking.itemsWithGaps(),
    decorate: (items) => {
      if (items.length === 0) return;
      const ids = items.map((i) => i.id);
      const gaps = tracking.gapCounts(ids);
      const movies = items.filter((i) => i.type === 'movie').map((i) => i.id);
      const resume = tracking.resumeMap(movies);
      const episodic = items.filter((i) => i.type === 'tv' || i.type === 'anime').map((i) => i.id);
      const next = airing.nextAiring(episodic);
      for (const it of items) {
        const g = gaps.get(it.id);
        if (g) it.gapCount = g;
        const r = resume.get(it.id);
        if (r) it.resume = { summary: r.summary, percent: r.percent, remainingSeconds: r.remainingSeconds };
        const n = next.get(it.id);
        if (n) it.nextAiring = n;
      }
    },
  });
  return { tracking, airing, tags };
}

export type Pack24Services = ReturnType<typeof createPack24Services>;

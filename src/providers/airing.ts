/**
 * §6 Airing sources — provider-agnostic `AiringSource` plus three documented, key-free or
 * user-keyed APIs. No scraping. Every request goes through the shared HttpClient and the
 * provider's own rate limiter (ids shared with metadata so budgets are not doubled).
 *
 *  - TVmaze  GET /shows/{id}/episodes?specials=1 — `airstamp` (ISO with offset) when the
 *            time is known, else `airdate` (date only). CC BY-SA 4.0, attribution + link.
 *  - AniList GraphQL Media.airingSchedule — `airingAt` Unix seconds (exact). AniList's terms
 *            restrict use in tracker apps, so it runs only when the user has turned the
 *            AniList source on (off by default; docs/providers.md).
 *  - TMDB    GET /tv/{id} — `next_episode_to_air` / `last_episode_to_air` (date only); only
 *            with the user's own key.
 * Terms reviewed 2026-12-13 (docs/providers.md). Live calls are not made by tests.
 */
import { z } from 'zod';
import { looseArray, looseNumber, looseString } from './common';
import { requestJson } from './http';
import { auth } from './tmdb';
import type { ProviderContext, ProviderResult } from './types';
import { toUtcIso, type AiringPrecision, type AiringSourceId } from '../domain/airing';

export interface AiringEpisode {
  season: number;
  episode: number;
  title: string | null;
  airsAtUtc: string;
  precision: AiringPrecision;
}

export interface AiringSource {
  id: AiringSourceId;
  /** External-id kind used to find the show at this source. */
  idKind: 'tvmaze' | 'anilist' | 'tmdb';
  rateLimit: { maxRequests: number; perMs: number };
  attribution: { text: string; url: string };
  needsKey: boolean;
  /** Types the source is used for. */
  types: readonly ('tv' | 'anime')[];
  fetch(ctx: ProviderContext, externalId: string): Promise<ProviderResult<AiringEpisode[]>>;
}

const MAX_EPISODES = 5000;

/* ------------------------------------------------------------------ TVmaze */

const TvmazeEpisodes = looseArray(
  z.object({
    season: z.number().int().min(0).max(10_000),
    number: looseNumber,
    name: looseString,
    airdate: looseString,
    airstamp: looseString,
    type: looseString,
  }),
);

export const tvmazeAiring: AiringSource = {
  id: 'tvmaze',
  idKind: 'tvmaze',
  rateLimit: { maxRequests: 18, perMs: 10_000 },
  attribution: { text: 'Schedule data from TVmaze (CC BY-SA 4.0).', url: 'https://www.tvmaze.com/' },
  needsKey: false,
  types: ['tv'],
  async fetch(ctx, externalId) {
    if (!/^\d{1,9}$/.test(externalId)) return { kind: 'notFound' };
    const r = await requestJson(
      ctx.http,
      ctx.limiter,
      {
        url: `https://api.tvmaze.com/shows/${externalId}/episodes?specials=1`,
        headers: {},
        maxBytes: 8 * 1024 * 1024,
        ...(ctx.signal ? { signal: ctx.signal } : {}),
      },
      TvmazeEpisodes,
    );
    if (r.kind !== 'ok') return r;
    const out: AiringEpisode[] = [];
    let specialN = 0;
    for (const e of r.value.slice(0, MAX_EPISODES)) {
      // TVmaze specials have number null and type "insignificant_special"/"significant_special".
      const isSpecial = e.number === null || e.season === 0;
      const season = isSpecial ? 0 : e.season;
      const episode = isSpecial ? (e.number ?? ++specialN) : e.number;
      if (episode === null || !Number.isInteger(episode) || episode < 0) continue;
      const exact = toUtcIso(e.airstamp);
      const dateOnly = e.airdate && /^\d{4}-\d{2}-\d{2}$/.test(e.airdate) ? e.airdate : null;
      // A midnight-UTC airstamp with no real time is still exact per TVmaze; keep it.
      if (exact) out.push({ season, episode, title: e.name, airsAtUtc: exact, precision: 'datetime' });
      else if (dateOnly) out.push({ season, episode, title: e.name, airsAtUtc: dateOnly, precision: 'date' });
    }
    return { kind: 'ok', value: out };
  },
};

/* ------------------------------------------------------------------ AniList */

const ANILIST_QUERY = `query ($id: Int, $page: Int) {
  Media(id: $id, type: ANIME) {
    id
    airingSchedule(page: $page, perPage: 50) {
      pageInfo { hasNextPage }
      nodes { airingAt episode }
    }
  }
}`;

const AnilistSchedule = z.object({
  data: z.object({
    Media: z
      .object({
        id: z.number().int(),
        airingSchedule: z
          .object({
            pageInfo: z.object({ hasNextPage: z.boolean().nullish() }).nullish(),
            nodes: looseArray(z.object({ airingAt: looseNumber, episode: looseNumber })),
          })
          .nullish(),
      })
      .nullish(),
  }),
});

export const anilistAiring: AiringSource = {
  id: 'anilist',
  idKind: 'anilist',
  rateLimit: { maxRequests: 25, perMs: 60_000 },
  attribution: { text: 'Airing times from AniList (anilist.co).', url: 'https://anilist.co/' },
  needsKey: false,
  types: ['anime'],
  async fetch(ctx, externalId) {
    if (!/^\d{1,9}$/.test(externalId)) return { kind: 'notFound' };
    const out: AiringEpisode[] = [];
    for (let page = 1; page <= 10; page++) {
      const r = await requestJson(
        ctx.http,
        ctx.limiter,
        {
          url: 'https://graphql.anilist.co',
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ query: ANILIST_QUERY, variables: { id: Number(externalId), page } }),
          ...(ctx.signal ? { signal: ctx.signal } : {}),
        },
        AnilistSchedule,
      );
      if (r.kind !== 'ok') return page === 1 ? r : { kind: 'ok', value: out };
      const media = r.value.data.Media;
      if (!media) return page === 1 ? { kind: 'notFound' } : { kind: 'ok', value: out };
      for (const n of media.airingSchedule?.nodes ?? []) {
        const at = toUtcIso(n.airingAt);
        if (at && n.episode !== null && Number.isInteger(n.episode) && n.episode > 0)
          out.push({ season: 1, episode: n.episode, title: null, airsAtUtc: at, precision: 'datetime' });
      }
      if (!media.airingSchedule?.pageInfo?.hasNextPage) break;
    }
    return { kind: 'ok', value: out };
  },
};

/* ------------------------------------------------------------------ TMDB */

const TmdbEp = z
  .object({
    air_date: looseString,
    season_number: looseNumber,
    episode_number: looseNumber,
    name: looseString,
  })
  .nullish();
const TmdbShow = z.object({ next_episode_to_air: TmdbEp, last_episode_to_air: TmdbEp });

export const tmdbAiring: AiringSource = {
  id: 'tmdb',
  idKind: 'tmdb',
  rateLimit: { maxRequests: 35, perMs: 10_000 },
  attribution: {
    text: 'Episode dates from TMDB. This product uses the TMDB API but is not endorsed or certified by TMDB.',
    url: 'https://www.themoviedb.org/',
  },
  needsKey: true,
  types: ['tv', 'anime'],
  async fetch(ctx, externalId) {
    if (!ctx.keys.apiKey) return { kind: 'notConfigured' };
    const id = externalId.replace(/^tv[:/]/, '');
    if (!/^\d{1,9}$/.test(id)) return { kind: 'notFound' };
    const a = auth(ctx.keys, `https://api.themoviedb.org/3/tv/${id}`);
    const r = await requestJson(
      ctx.http,
      ctx.limiter,
      { url: a.url, headers: a.headers, ...(ctx.signal ? { signal: ctx.signal } : {}) },
      TmdbShow,
    );
    if (r.kind !== 'ok') return r;
    const out: AiringEpisode[] = [];
    for (const e of [r.value.last_episode_to_air, r.value.next_episode_to_air]) {
      if (!e || e.season_number === null || e.episode_number === null) continue;
      if (!e.air_date || !/^\d{4}-\d{2}-\d{2}$/.test(e.air_date)) continue;
      out.push({
        season: e.season_number,
        episode: e.episode_number,
        title: e.name,
        airsAtUtc: e.air_date,
        precision: 'date',
      });
    }
    return { kind: 'ok', value: out };
  },
};

export const AIRING_SOURCES: readonly AiringSource[] = [tvmazeAiring, anilistAiring, tmdbAiring];

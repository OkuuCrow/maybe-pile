/**
 * §3.1 Paste a link to add — main side. The pasted URL is parsed (src/domain/paste-link.ts)
 * and NEVER fetched. When the URL carries an id a provider can look up directly, we return
 * that provider ref; a few ids need one lookup on a documented provider API first:
 *   - IMDb tt…   → TMDB /find (when a TMDB key is set), else Wikidata (P345, keyless)
 *   - Steam app  → Wikidata (P1733 "Steam application ID", keyless)
 *   - Open Library edition / ISBN → Open Library's JSON API for that id → its work
 * Goodreads and Kitsu slugs only yield a labeled title hint.
 */
import { z } from 'zod';
import {
  externalIdForLink,
  parsePastedLink,
  providerForLink,
  type LinkSource,
} from '../../domain/paste-link';
import { requestJson } from '../../providers/http';
import { auth as tmdbAuth } from '../../providers/tmdb';
import { getEntities, matchesType } from '../../providers/wikidata';
import type { ExternalIdKind, MediaType } from '../../shared/enums';
import type { ProviderRef } from '../../shared/schemas';
import type { ServiceContext } from './context';
import type { ProviderService } from './provider-service';

export type LinkResolveView =
  | { status: 'invalid'; message: string }
  | {
      status: 'found';
      source: LinkSource;
      canonical: string;
      ref: ProviderRef;
      externalId: { kind: ExternalIdKind; value: string } | null;
      note: string | null;
    }
  | {
      /** Provider off/unconfigured/unreachable or the id was not found: manual add with the external id kept. */
      status: 'manual';
      source: LinkSource;
      canonical: string;
      type: MediaType | null;
      titleHint: string | null;
      externalId: { kind: ExternalIdKind; value: string } | null;
      message: string;
    }
  | {
      status: 'hint';
      source: LinkSource;
      canonical: string;
      type: MediaType | null;
      titleHint: string;
      message: string;
    };

const WD_SEARCH = z.object({ query: z.object({ search: z.array(z.object({ title: z.string() })) }) });
const OL_EDITION = z.object({ works: z.array(z.object({ key: z.string() })).optional() });
const TMDB_FIND = z.object({
  movie_results: z.array(z.object({ id: z.number() })).optional(),
  tv_results: z.array(z.object({ id: z.number() })).optional(),
});

const SOURCE_NAMES: Record<LinkSource, string> = {
  imdb: 'IMDb',
  steam: 'Steam',
  anilist: 'AniList',
  mal: 'MyAnimeList',
  kitsu: 'Kitsu',
  'openlibrary-work': 'Open Library',
  'openlibrary-edition': 'Open Library',
  'openlibrary-isbn': 'Open Library',
  tmdb: 'TMDB',
  goodreads: 'Goodreads',
};

export class LinkAddService {
  constructor(
    private readonly ctx: ServiceContext,
    private readonly providers: ProviderService,
  ) {}

  async resolve(text: string, typeHint: MediaType | null): Promise<LinkResolveView> {
    const p = parsePastedLink(text);
    if (!p.ok) return { status: 'invalid', message: p.message };
    const name = SOURCE_NAMES[p.source];
    const externalId = externalIdForLink(p);
    const manual = (message: string, type: MediaType | null = p.type ?? typeHint): LinkResolveView => ({
      status: 'manual',
      source: p.source,
      canonical: p.canonical,
      type,
      titleHint: p.titleHint,
      externalId,
      message,
    });
    if (p.hintOnly)
      return {
        status: 'hint',
        source: p.source,
        canonical: p.canonical,
        type: p.type,
        titleHint: p.titleHint ?? '',
        message: `${name} has no public lookup Maybe Pile can use, so this is only a search hint — check the match yourself.`,
      };
    const found = (ref: ProviderRef, note: string | null = null): LinkResolveView => ({
      status: 'found',
      source: p.source,
      canonical: p.canonical,
      ref,
      externalId,
      note,
    });
    const route = providerForLink(p);
    this.ctx.log.info('linkAdd.resolve', { source: p.source });
    try {
      switch (p.source) {
        case 'anilist':
        case 'kitsu':
        case 'openlibrary-work': {
          const id = route.providerId ?? '';
          const u = this.providers.usable(id);
          if (u !== 'ok')
            return manual(
              `${name} is turned off in Settings → Providers. You can add it by hand; the ${name} id is kept.`,
            );
          return found({ providerId: id, id: p.id, type: p.type ?? 'anime' });
        }
        case 'mal': {
          if (this.providers.usable('mal') === 'ok')
            return found({ providerId: 'mal', id: p.id, type: 'anime' });
          if (this.providers.usable('jikan') === 'ok')
            return found(
              { providerId: 'jikan', id: p.id, type: 'anime' },
              'Looked up through Jikan (the MyAnimeList API needs your client ID).',
            );
          return manual(
            'Looking up MyAnimeList ids needs your MyAnimeList client ID (Settings → Providers). The id is kept for a later refresh.',
          );
        }
        case 'tmdb': {
          if (this.providers.usable('tmdb') !== 'ok')
            return manual(
              'TMDB links need a TMDB API key (Settings → Providers). The id is kept for a later refresh.',
            );
          return found({ providerId: 'tmdb', id: p.id, type: p.type ?? 'movie' });
        }
        case 'openlibrary-edition':
        case 'openlibrary-isbn': {
          if (this.providers.usable('openlibrary') !== 'ok')
            return manual('Open Library is turned off in Settings → Providers.');
          const ctx = this.providers.contextFor('openlibrary');
          if (!ctx) return manual('Open Library is not available.');
          const path = p.source === 'openlibrary-isbn' ? `isbn/${p.id}` : `books/${p.id}`;
          const r = await requestJson(
            ctx.http,
            ctx.limiter,
            { url: `https://openlibrary.org/${path}.json` },
            OL_EDITION,
          );
          const work =
            r.kind === 'ok' ? /^\/works\/(OL\d{1,10}W)$/.exec(r.value.works?.[0]?.key ?? '')?.[1] : undefined;
          if (!work)
            return manual(
              r.kind === 'notFound'
                ? 'Open Library has no record for that id.'
                : 'Could not reach Open Library. You can add it by hand.',
            );
          return found({ providerId: 'openlibrary', id: work, type: 'book' });
        }
        case 'imdb': {
          if (this.providers.usable('tmdb') === 'ok') {
            const ctx = this.providers.contextFor('tmdb');
            if (ctx) {
              const a = tmdbAuth(
                ctx.keys,
                `https://api.themoviedb.org/3/find/${p.id}?external_source=imdb_id`,
              );
              const r = await requestJson(
                ctx.http,
                ctx.limiter,
                { url: a.url, headers: a.headers },
                TMDB_FIND,
              );
              if (r.kind === 'ok') {
                const m = r.value.movie_results?.[0];
                const t = r.value.tv_results?.[0];
                if (m) return found({ providerId: 'tmdb', id: String(m.id), type: 'movie' });
                if (t)
                  return found({
                    providerId: 'tmdb',
                    id: String(t.id),
                    type: typeHint === 'anime' ? 'anime' : 'tv',
                  });
              }
            }
          }
          return this.viaWikidata('P345', p.id, typeHint ? [typeHint] : ['movie', 'tv'], found, manual);
        }
        case 'steam':
          return this.viaWikidata('P1733', p.id, ['game'], found, manual);
        case 'goodreads':
          return manual('Goodreads has no public lookup.');
      }
    } catch (e) {
      this.ctx.log.warn('linkAdd.failed', { source: p.source, error: e });
      return manual(`Could not look this up on ${name} right now. You can add it by hand; the id is kept.`);
    }
  }

  /** Finds the Wikidata item carrying an external id (haswbstatement), then checks its type. */
  private async viaWikidata(
    prop: 'P345' | 'P1733',
    value: string,
    types: MediaType[],
    found: (ref: ProviderRef, note?: string | null) => LinkResolveView,
    manual: (m: string, t?: MediaType | null) => LinkResolveView,
  ): Promise<LinkResolveView> {
    if (this.providers.usable('wikidata') !== 'ok')
      return manual(
        'Wikidata is turned off in Settings → Providers, so this id cannot be looked up. You can add it by hand.',
      );
    const ctx = this.providers.contextFor('wikidata');
    if (!ctx) return manual('Wikidata is not available.');
    const params = new URLSearchParams({
      action: 'query',
      list: 'search',
      srsearch: `haswbstatement:${prop}=${value}`,
      srlimit: '3',
      format: 'json',
    });
    const r = await requestJson(
      ctx.http,
      ctx.limiter,
      { url: `https://www.wikidata.org/w/api.php?${params.toString()}` },
      WD_SEARCH,
    );
    if (r.kind !== 'ok') return manual('Could not reach Wikidata. You can add it by hand; the id is kept.');
    const qids = r.value.query.search.map((s) => s.title).filter((t) => /^Q\d{1,12}$/.test(t));
    if (qids.length === 0)
      return manual('No title with that id was found. You can add it by hand; the id is kept.');
    const ents = await getEntities(ctx, qids, 'claims|descriptions');
    if (ents.kind === 'ok') {
      for (const q of qids)
        for (const t of types) {
          const e = ents.value[q];
          if (e && matchesType(e, t))
            return found({ providerId: 'wikidata', id: q, type: t }, 'Matched through Wikidata.');
        }
    }
    const first = qids[0] ?? '';
    return found(
      { providerId: 'wikidata', id: first, type: types[0] ?? 'movie' },
      'Matched through Wikidata; check the type.',
    );
  }
}

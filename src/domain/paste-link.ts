/**
 * §3.1 Paste a link to add. Parses a pasted URL into an external ID that the normal
 * provider APIs can look up. The pasted URL itself is NEVER fetched or scraped: this
 * module only reads the string. Strict allowlist of https hosts + path shapes;
 * tracking parameters are ignored, credentials/other schemes/overlong input refused.
 * docs/features/paste-link.md
 */
import type { ExternalIdKind, MediaType } from '../shared/enums';

export const PASTE_LINK_MAX = 2048;

export type LinkSource =
  | 'imdb'
  | 'steam'
  | 'anilist'
  | 'mal'
  | 'kitsu'
  | 'openlibrary-work'
  | 'openlibrary-edition'
  | 'openlibrary-isbn'
  | 'tmdb'
  | 'goodreads';

export type ParsedLink =
  | {
      ok: true;
      source: LinkSource;
      /** Normalized external id (e.g. tt0111161, 620, OL45883W, 9780140328721). */
      id: string;
      /** Media type when the URL says it; null = decide later (IMDb). */
      type: MediaType | null;
      /** Clean canonical URL (tracking parameters stripped), safe to show. */
      canonical: string;
      /** Title hint from a URL slug (never treated as a match by itself). */
      titleHint: string | null;
      /** True when only a title hint is available (no usable public API). */
      hintOnly: boolean;
    }
  | {
      ok: false;
      reason: 'not-a-url' | 'too-long' | 'scheme' | 'credentials' | 'unsupported-host' | 'unsupported-path';
      message: string;
    };

const fail = (reason: Extract<ParsedLink, { ok: false }>['reason'], message: string): ParsedLink => ({
  ok: false,
  reason,
  message,
});

/** host → canonical host (exact match only; lookalike hosts like imdb.com.evil.io never match). */
const HOSTS: Record<string, string> = {
  'imdb.com': 'www.imdb.com',
  'www.imdb.com': 'www.imdb.com',
  'm.imdb.com': 'www.imdb.com',
  'store.steampowered.com': 'store.steampowered.com',
  'anilist.co': 'anilist.co',
  'myanimelist.net': 'myanimelist.net',
  'www.myanimelist.net': 'myanimelist.net',
  'kitsu.app': 'kitsu.app',
  'kitsu.io': 'kitsu.app',
  'openlibrary.org': 'openlibrary.org',
  'www.openlibrary.org': 'openlibrary.org',
  'themoviedb.org': 'www.themoviedb.org',
  'www.themoviedb.org': 'www.themoviedb.org',
  'goodreads.com': 'www.goodreads.com',
  'www.goodreads.com': 'www.goodreads.com',
};

/** Turns "the-shawshank-redemption" / "The_Hobbit" into "the shawshank redemption" / "The Hobbit". */
export function slugToTitle(slug: string): string | null {
  let s: string;
  try {
    s = decodeURIComponent(slug);
  } catch {
    s = slug;
  }
  s = s
    .replace(/^\d+[-._]?/, '')
    .replace(/[-_.+]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (s.length < 2 || s.length > 200 || !/\p{L}/u.test(s)) return null;
  return s;
}

/** ISBN-10/13 check digits. */
export function isValidIsbn(raw: string): boolean {
  const s = raw.replace(/[-\s]/g, '').toUpperCase();
  if (/^\d{9}[\dX]$/.test(s)) {
    let sum = 0;
    for (let i = 0; i < 10; i++) sum += (s[i] === 'X' ? 10 : Number(s[i])) * (10 - i);
    return sum % 11 === 0;
  }
  if (/^\d{13}$/.test(s)) {
    let sum = 0;
    for (let i = 0; i < 13; i++) sum += Number(s[i]) * (i % 2 === 0 ? 1 : 3);
    return sum % 10 === 0;
  }
  return false;
}

export function looksLikeUrl(input: string): boolean {
  return /^\s*[a-z][a-z0-9+.-]*:\/\//i.test(input) || /^\s*(www\.)?[a-z0-9-]+\.[a-z]{2,}\/\S/i.test(input);
}

export function parsePastedLink(input: string): ParsedLink {
  if (input.length > PASTE_LINK_MAX) return fail('too-long', 'That link is too long to be a title page.');
  const trimmed = input.trim();
  let url: URL;
  try {
    // Bare "www.imdb.com/title/…" is treated as https.
    url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(trimmed) ? trimmed : `https://${trimmed}`);
  } catch {
    return fail('not-a-url', 'That is not a web link.');
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:')
    return fail('scheme', 'Only web links (https://) can be used.');
  if (url.username || url.password)
    return fail('credentials', 'Links containing a user name or password are not used.');
  if (url.protocol === 'http:') url.protocol = 'https:';
  if (url.port) return fail('unsupported-host', 'Links with a custom port are not supported.');
  const host = HOSTS[url.hostname.toLowerCase()];
  if (!host)
    return fail(
      'unsupported-host',
      'Maybe Pile recognizes links from IMDb, Steam, AniList, MyAnimeList, Kitsu, Open Library, TMDB and Goodreads.',
    );
  const parts = url.pathname.split('/').filter(Boolean);
  const ok = (
    source: LinkSource,
    id: string,
    type: MediaType | null,
    path: string,
    titleHint: string | null = null,
    hintOnly = false,
  ): ParsedLink => ({ ok: true, source, id, type, canonical: `https://${host}${path}`, titleHint, hintOnly });
  const noPath = fail('unsupported-path', 'That link is not a title page Maybe Pile can look up.');
  const p0 = parts[0]?.toLowerCase();

  switch (host) {
    case 'www.imdb.com': {
      // /title/tt0111161/ (optionally /reference etc.), localized /de/title/tt…
      const i = parts.findIndex((x) => x.toLowerCase() === 'title');
      const id = i >= 0 ? parts[i + 1] : undefined;
      if (i > 1 || !id || !/^tt\d{7,10}$/.test(id)) return noPath;
      return ok('imdb', id, null, `/title/${id}/`);
    }
    case 'store.steampowered.com': {
      if (p0 !== 'app' || !parts[1] || !/^\d{1,9}$/.test(parts[1])) return noPath;
      return ok('steam', parts[1], 'game', `/app/${parts[1]}/`, parts[2] ? slugToTitle(parts[2]) : null);
    }
    case 'anilist.co': {
      if (p0 !== 'anime' || !parts[1] || !/^\d{1,10}$/.test(parts[1])) return noPath;
      return ok('anilist', parts[1], 'anime', `/anime/${parts[1]}`, parts[2] ? slugToTitle(parts[2]) : null);
    }
    case 'myanimelist.net': {
      if (p0 !== 'anime' || !parts[1] || !/^\d{1,10}$/.test(parts[1])) return noPath;
      return ok('mal', parts[1], 'anime', `/anime/${parts[1]}`, parts[2] ? slugToTitle(parts[2]) : null);
    }
    case 'kitsu.app': {
      if (p0 !== 'anime' || !parts[1]) return noPath;
      if (/^\d{1,10}$/.test(parts[1])) return ok('kitsu', parts[1], 'anime', `/anime/${parts[1]}`);
      // Slug URLs (/anime/cowboy-bebop): usable only as a search hint.
      if (/^[a-z0-9-]{1,120}$/i.test(parts[1])) {
        const hint = slugToTitle(parts[1]);
        return hint ? ok('kitsu', parts[1], 'anime', `/anime/${parts[1]}`, hint, true) : noPath;
      }
      return noPath;
    }
    case 'openlibrary.org': {
      const id = parts[1];
      if (p0 === 'works' && id && /^OL\d{1,10}W$/.test(id))
        return ok('openlibrary-work', id, 'book', `/works/${id}`, parts[2] ? slugToTitle(parts[2]) : null);
      if (p0 === 'books' && id && /^OL\d{1,10}M$/.test(id))
        return ok('openlibrary-edition', id, 'book', `/books/${id}`, parts[2] ? slugToTitle(parts[2]) : null);
      if (p0 === 'isbn' && id && isValidIsbn(id)) {
        const isbn = id.replace(/[-\s]/g, '').toUpperCase();
        return ok('openlibrary-isbn', isbn, 'book', `/isbn/${isbn}`);
      }
      return noPath;
    }
    case 'www.themoviedb.org': {
      // /movie/550-fight-club, /tv/1396-breaking-bad, localized query (?language=) ignored.
      if ((p0 !== 'movie' && p0 !== 'tv') || !parts[1]) return noPath;
      const m = /^(\d{1,9})(?:-(.*))?$/.exec(parts[1]);
      if (!m || !m[1]) return noPath;
      return ok(
        'tmdb',
        m[1],
        p0 === 'tv' ? 'tv' : 'movie',
        `/${p0}/${m[1]}`,
        m[2] ? slugToTitle(m[2]) : null,
      );
    }
    case 'www.goodreads.com': {
      // No usable public API: title hint only.
      if (p0 !== 'book' || parts[1] !== 'show' || !parts[2]) return noPath;
      const m = /^(\d{1,12})[-.](.+)$/.exec(parts[2]);
      const hint = m?.[2] ? slugToTitle(m[2]) : null;
      if (!m?.[1] || !hint) return noPath;
      return ok('goodreads', m[1], 'book', `/book/show/${m[1]}`, hint, true);
    }
    default:
      return noPath;
  }
}

/** Where a parsed link is looked up (provider ids from src/providers). */
export function providerForLink(p: Extract<ParsedLink, { ok: true }>): {
  providerId: string | null;
  needs: 'none' | 'tmdb-key' | 'mal-key' | 'lookup';
} {
  switch (p.source) {
    case 'anilist':
      return { providerId: 'anilist', needs: 'none' };
    case 'mal':
      return { providerId: 'mal', needs: 'mal-key' };
    case 'kitsu':
      return { providerId: p.hintOnly ? null : 'kitsu', needs: 'none' };
    case 'openlibrary-work':
      return { providerId: 'openlibrary', needs: 'none' };
    case 'openlibrary-edition':
    case 'openlibrary-isbn':
      return { providerId: 'openlibrary', needs: 'lookup' };
    case 'tmdb':
      return { providerId: 'tmdb', needs: 'tmdb-key' };
    case 'imdb':
    case 'steam':
      return { providerId: null, needs: 'lookup' };
    case 'goodreads':
      return { providerId: null, needs: 'none' };
  }
}

/** External id used for duplicate detection / storing on manual add (null: nothing storable). */
export function externalIdForLink(
  p: Extract<ParsedLink, { ok: true }>,
): { kind: ExternalIdKind; value: string } | null {
  switch (p.source) {
    case 'openlibrary-work':
    case 'openlibrary-edition':
      return { kind: 'openlibrary', value: p.id };
    case 'openlibrary-isbn':
      return { kind: p.id.length === 10 ? 'isbn10' : 'isbn13', value: p.id };
    case 'kitsu':
      return p.hintOnly ? null : { kind: 'kitsu', value: p.id };
    case 'goodreads':
      return null;
    default:
      return { kind: p.source, value: p.id };
  }
}

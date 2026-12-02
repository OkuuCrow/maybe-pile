# Paste a link to add (2.3, core)

Paste a title page URL into **Add** (Quick Add) or the omnibox. Maybe Pile reads the **id** from the
link and looks it up through the normal provider APIs. **The pasted URL itself is never fetched.**

| Link | Looked up via | Needs |
| --- | --- | --- |
| `imdb.com/title/tt…` | TMDB `/find` (with a TMDB key), otherwise Wikidata (`haswbstatement:P345`) | none |
| `store.steampowered.com/app/<id>` | Wikidata (`P1733` Steam application ID) | none |
| `anilist.co/anime/<id>` | AniList | AniList turned on (off by default, terms) |
| `myanimelist.net/anime/<id>` | MyAnimeList API, else Jikan | MAL client ID, or Jikan turned on |
| `kitsu.app` / `kitsu.io/anime/<id>` | Kitsu | none |
| `openlibrary.org/works/OL…W` | Open Library | none |
| `openlibrary.org/books/OL…M`, `/isbn/<isbn>` | Open Library JSON API for that id → its work | none |
| `themoviedb.org/movie|tv/<id>` | TMDB | TMDB key |
| `goodreads.com/book/show/<id>.<slug>`, Kitsu slugs | **search hint only** (title from the slug, labeled) | — |

- Only `https` (`http` is upgraded) on an exact host allowlist; lookalike hosts, other schemes, user
  names/passwords in URLs, custom ports and inputs over 2048 characters are refused with a plain
  explanation. Tracking parameters are dropped (the canonical URL keeps only the id path).
- The ID-based hit is shown first, followed by normal search results for its title.
- If the provider is off, unconfigured or unreachable, **Add by hand** keeps the external id
  (e.g. `imdb: tt0111161`) so a later refresh links the item. Duplicates are detected by external id.
- Code: `src/domain/paste-link.ts` (pure parser), `src/main/services/link-add-service.ts`.

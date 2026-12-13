# Part 1 report — Expansion Pack 3 (2.4.0): richer tracking, airing schedule, QoL tools

Built on the existing Electron stack. Date: 2026-12-13. Commit/tag: `part-1-tracking`.

## 1. What was implemented

| § | Feature | Tier | Status |
| --- | --- | --- | --- |
| 1 | Sub-ratings: default aspect sets, per-run values, Settings manager (rename, reorder, add ≤ 6, hide, delete with count + "keep it hidden instead"), "use as overall" suggestion, library filter + sort, Stats averages, JSON + CSV | advanced | done |
| 2 | Highlights: per-item list, H shortcut + dialog, 2,000-char cap with copyright note, location/note/favorite/spoiler, copy/edit/move/delete + Undo, Highlights page (FTS search, filters, copy/export Markdown/text), random Home card (off by default), opt-in Markdown export | advanced | done; no Quick Capture integration (it only adds items) |
| 3 | How I experienced it: platform/format/venue per run, editable option lists, cinema / Steam Deck badges, library filters, Stats counts | advanced | done; not linked to Ownership (kept as plain options) |
| 4 | Movie resume point: flexible input, h:mm:ss display, percent/remaining, ±5/15, Start over, history entries, In Progress suggestion, runtime-change notice, cards + Continue rows, Pile Time and Pick for Me use the remaining time | **core** (movies) | done |
| 5 | Gaps finder: holes, missing seasons, aired-unwatched, optional specials, book series; panel actions, dismiss/restore, badge (core), "Has gaps" filter, Review gaps flow (J/K/W/S/D) | advanced (badge core) | done |
| 6 | Airing this week: grid + agenda, week nav, filters, Mark watched, `AiringSource` interface (TVmaze, AniList, TMDB), local cache with last-updated label, opt-in refresh at startup, `.ics` export, "Episode aired" notification from the cache, next episode on Continue rows/cards | advanced | done; filter by **list** not added (type and In Progress filters only) |
| 7 | Tag manager: counts, search, sort, rename → merge offer, merge with preview, delete, unused cleanup, Undo; normalization rules; autocomplete in item edit, bulk edit and library filters | advanced (autocomplete core) | done; import preview has no tag field, so no autocomplete there; bulk tagging is in Library bulk edit, not in the manager |
| 8 | Custom shortcuts: Settings → Keyboard (record, Esc/Backspace, conflicts Replace/Swap/Cancel, reserved keys, per-command reset, Reset all), Default/Fewer profiles, single-key switch, layout-independent matching, `.mpkeys.json` export/import with preview, menu accelerators and `?` overlay from bindings, Quick Capture shown read-only | advanced | done |

Cross-cutting: features registered in the feature registry, command palette entries (Full mode),
one migration (v9), `formatVersion` 6, import-preview counts, docs (8 feature pages plus updates to
data-model, migrations, backup-and-transfer, security, accessibility, simple-mode, product-decisions,
providers, README, CHANGELOG, verification-log), version 2.4.0.

## 2. Key decisions

Full list in `docs/product-decisions.md` → "2.4".

- **Aspects:** Movies/TV/Anime: Story, Characters & acting, Visuals, Sound & music. Games: Gameplay,
  Story, Visuals & audio, Performance & polish. Books: Plot, Writing, Characters, Pacing. Same 1–10
  storage scale as the overall rating (0.5–5 stars). Never auto-applied; ≤ 6 active per type.
- **Highlights:** 2,000 characters for text and note. Spoiler on by default unless Completed.
- **Experience defaults:** games PC, Steam Deck, Switch, PlayStation, Xbox, Mobile, Other. Movies/TV
  Cinema, Streaming, Disc, Broadcast, Other. Anime adds Streaming (sub)/(dub). Books Print, E-book,
  Audiobook, Library loan, Other.
- **Resume grammar:** `h:mm:ss`, `m:ss` (minutes may exceed 59), unit forms (`1h12m`, `72m`, `90 min`,
  `1.5h`, `4350s`), plain number = minutes. Whole seconds, 0–24 h.
- **Gaps:** as in §5. Unknown totals and air dates, future episodes and skipped episodes are never
  gaps. Dismissals are per current run; series dismissals apply to all runs.
- **Airing sources:** TVmaze on (terms page re-read 2026-12-13); AniList **off by default** (its terms
  pages returned HTTP 403 on 2026-12-13, and the 2.0 review found a clause against tracker services);
  TMDB only with the user's key (terms re-read 2026-12-13). Times are stored in UTC with a precision
  and shown in the computer's zone; date-only entries say "time TBD".
- **Tags:** NFC, controls removed, trim, collapse whitespace, ≤ 64 characters, ≤ 100 per item.
  Uniqueness ignores case **and accents** (the existing `tagKey`, kept so no library changes
  meaning). The first-created spelling is kept.
- **Shortcuts:** scopes app/library/item/dialog. App overlaps every page scope; dialogs suspend the
  others. Conflicts include two-step prefixes. Single keys never fire in text fields and can be
  switched off. Matching uses the produced Latin character, else the physical key.

## 3. Commands run and results

| Command | Result |
| --- | --- |
| `npm run lint` | pass (ESLint + stylelint, 0 warnings) |
| `npm run typecheck` | pass (node, web, ui-tests) |
| `npx vitest run` | 35 files passed, 1 skipped; **1134 passed**, 2 skipped. New: `tracking-domain` 133, `tracking-pack` 17, `ui/tracking` 10, `ui/keymap` 5 |
| `npm run build` | pass |
| Playwright e2e in Debian 12 container + xvfb | run 1: 3 passed, 1 failed (axe found label-content-name-mismatch on the new resume ±minutes buttons). Fixed, run 2: **4 passed** |
| `npm run dist:win` | built `Maybe-Pile-Setup-2.4.0.exe` and `Maybe-Pile-Portable-2.4.0.exe` (unsigned; not launched — App Control blocks unsigned Electron here) |

`npm ci` ran inside the container; dependencies were not changed on the host.

## 4. Verification matrix

✅ = run here and passed; ⚠️ = not verified here.

| Feature | Unit / golden | Integration | UI (jsdom + axe) | Real Electron renderer | Live provider / real desktop |
| --- | --- | --- | --- | --- | --- |
| Sub-ratings | ✅ | ✅ (CRUD, cap, per run, filter/sort, stats, archive/delete, export) | ⚠️ panel not UI-tested (Simple Mode hides it ✅) | ⚠️ | n/a |
| Highlights | ✅ (Markdown opt-in) | ✅ (CRUD, cap, FTS, spoiler, move, export) | ✅ add via H, Highlights page + axe | ⚠️ | n/a |
| How I experienced it | — | ✅ (options, badges, filters, stats) | ⚠️ | ⚠️ | n/a |
| Resume point | ✅ golden vectors | ✅ (history, clear, suggestion, Pile Time remaining 90 of 180 min) | ✅ Simple Mode save + axe | ✅ item page in layout/axe e2e | n/a |
| Gaps finder | ✅ golden vectors, 4,000 episodes < 200 ms | ✅ | ✅ panel, Review gaps (W) + axe | ⚠️ | n/a |
| Airing this week | ✅ (dates, DST, merge, `.ics`) | ✅ FakeHttp TVmaze, cache, failure keeps cache, not in backups | ✅ grid keys, view toggle + axe | ⚠️ | ⚠️ **fixtures only** |
| Episode aired notification | ✅ engine test (injected clock: delivered once, Spoiler Shield, not before airing, catch-up digest) | — | — | — | ⚠️ closed-app OS scheduler |
| Tag manager / autocomplete | ✅ golden vectors, 5,000 tags < 200 ms | ✅ rename/merge/undo/delete/bulk | ✅ rename + Undo + axe; combobox | ⚠️ | n/a |
| Keyboard shortcuts | ✅ golden vectors, layouts | ✅ handler: round trip, hostile files, preview-only | ✅ record, conflict Replace, reserved, reset, single-key off + axe; matcher | ✅ smoke e2e still uses Ctrl+K | ⚠️ macOS ⌘ mapping |
| Backup/restore, JSON v6, v5 import | — | ✅ | — | — | — |
| Compact density / corner styles on new screens | — | — | — | ⚠️ only the item page is in the layout e2e | ⚠️ |

**Manual walkthrough:** not done in a running window. Electron is blocked by Device Guard on this
machine; the automated e2e run in the Linux container is the only real-renderer check.

## 5. Live-API verification

No schedule provider was called live. TVmaze, AniList and TMDB airing data is covered by fixtures
over `FakeHttp`. Manual steps: enable TVmaze (default), follow an In Progress show with a TVmaze id,
open **Airing this week → Refresh schedule**, and compare one episode with tvmaze.com. For TMDB, add
a key in Settings → Providers first. For AniList, turn it on in Providers after reading its terms.

## 6. Android parity notes

- Schema v9 (`docs/data-model.md`): `rating_aspects`, `item_aspect_ratings`, `highlights` (+ FTS),
  `experience_options`, `run_experiences`, `progress_events.kind='position'`, `dismissed_gaps`,
  `airing_episodes` (cache, never synced), `item_tags.added_at`, `tags.created_at`. Seeded rows use
  fixed ids (`00000000-0000-4000-8000-00000000a101…`, `…e001…`).
- Golden vectors in `tests/golden/`: `resume-point.json` (parse/format/percent/remaining/suggestion),
  `aspects.json` (aggregation, suggestion), `gaps.json` (every gap kind, skipped/unknown/unaired),
  `tags.json` (normalization, merge), `shortcuts.json` (chords, conflicts, layouts).
- JSON `pack24` section and `.mpkeys.json` v1 are the interchange formats.

## 7. Limitations and next steps

- No live schedule calls; no hands-on desktop pass; no screen-reader pass; macOS/Linux 2.4.0 packages
  not built; Windows installers unsigned and not launched.
- Airing has no filter by list. Highlights have no Quick Capture entry. The import preview has no tag
  autocomplete because it has no tag field.
- The new screens were checked with axe in jsdom; only the item page was measured in Compact/Normal
  in the real renderer. Suggested next step: extend `tests/e2e/layout.spec.ts` to Airing, Highlights,
  Tag manager and Settings → Keyboard.
- User-supplied: a TMDB key for TMDB air dates; AniList is the user's choice.

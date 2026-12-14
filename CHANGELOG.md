# Changelog

## 3.0.0 — The start of the new app engine (2026-12-13)

### What changed for you

Nothing should look or work differently in this version. Your library, settings, themes, views,
shortcuts and reminders are exactly as you left them, and nothing needs to be redone.

Behind the scenes, work has started on a new engine for Maybe Pile, built on Rust and Tauri.
It will make the download much smaller (about 4 MB instead of about 100 MB on Linux) and use
less memory. Until it can do everything the current app does, the current app stays the one
you download.

When the new engine becomes the regular app (not yet):
- **you will need to enter your provider API keys again** once. The keys are kept by your
  operating system's secure storage, and the new engine cannot read the old copies. They were
  never part of exports or backups.
- **Nothing else** should look different.

### For testers: Tauri preview builds

- Unsigned preview packages (Linux deb, rpm and AppImage; Windows NSIS) can be built with
  `npm run tauri:build`. A CI job for them is added, but it has not run on GitHub yet. They
  open the same interface, but most screens show "This part of Maybe Pile has not moved to the
  new app engine yet". Use them only to try the new shell.
- Webview compatibility was checked on WebKitGTK 2.50.6 (Linux) and WebView2 159 (Windows);
  see docs/migration/webview-compat.md.

### Under the hood

- **Rust workspace:**
  - `mp-core`: resume points, gaps, tags, aspects, shortcuts, data-folder rules;
  - `mp-db`: the same SQLite migrations, SQLite 3.54.1;
  - `mp-notify`: exactly-once reminder claims;
  - `mp-helper`: a native reminder helper skeleton;
  - `src-tauri`: the desktop shell.
- **Tests:**
  - the shared golden vectors pass in Rust unchanged;
  - 36,000 differential cases give identical TypeScript and Rust results;
  - libraries made by either engine open in the other;
  - reminder claims stay exclusive across both engines and racing processes.
- **The renderer talks to its backend through one `Api` seam.** Electron uses the preload
  bridge; Tauri uses one allowlisted, size-capped command.
- **Supply chain:** `cargo deny` (license allowlist, advisories, bans) and `cargo audit` in CI.
  Rust third-party notices are in `THIRD_PARTY_LICENSES-RUST.md`.
- **Security fix in the new engine before release:** the Rust SQLite build was moved from
  3.50.2 to 3.54.1 because of RUSTSEC-2026-0459. The current app was not affected; it already
  used 3.54.1.
- **Version:** 3.0.0 marks the start of the Rust/Tauri line. The shipping app is still the
  Electron build.

## 2.5.0 — Visual pass (2026-12-13)

### New

- **Paper and ink look:**
  - new Pile Light and Pile Dark themes (warm paper, plum accent, marigold highlight, distinct
    media-type accents);
  - bundled Fraunces (headings) and Figtree (text) fonts, SIL OFL 1.1, offline, 180 KB;
  - optional paper grain;
  - card spines in the media-type color, a dog-ear on hover, and stacked collection cards.
- **Accent:** Plum, Teal, Marigold, Ink or Berry, on the built-in Pile themes.
- **High Contrast Light/Dark** built-in themes: solid borders, no shadows, texture or decorative
  motion.
- **Motion setting:** Match my computer / Full / Reduced / Off. Durations and easings come from
  tokens, Compact speeds them up, and Off is fully instant.
- **Motion:**
  - page fade and rise;
  - theme switch cross-fade;
  - list stagger (capped);
  - button press and card lift;
  - status pop;
  - progress fill;
  - dialog and toast entrances;
  - a Pick for Me shuffle and reveal (640 ms);
  - a small completion flourish (Celebrations switch).
- **Illustrations:** original stacked-card drawings for empty Library, no matches, caught-up
  Up Next, Pick for Me, backups, errors and first run.
- **Home:** a time-aware greeting with a one-line pile summary, plus **Quick add**: the omnibox
  and type chips.
- **Toasts:** pause while hovered or focused, with a thin timer line.
- **Skeletons:** loading skeletons in the Library.

### Changed

- Theme schema **v3** adds optional tokens (`accentHover`, `accentSubtle`, `highlight`,
  `onHighlight`, `info`, `divider`, media accents). v2 files import with derived values.
  Theme names refuse markup and URLs.
- JSON export `formatVersion` **7** adds an `appearance` section (accent, motion and the visual
  switches). Older files import unchanged.
- Microcopy: the empty Library now reads "Your pile is empty — for now", and Pick for Me starts
  with "Let’s see what the pile has to say."
- Library grid: covers fill their card again with short text, and Compact cards no longer clip a
  wrapped progress line.
- Home waits for settings, so Simple Mode no longer flashes the Full dashboard.

### Accessibility

- Every built-in theme × accent passes 37 contrast pairs (text 4.5:1, UI 3:1).
- Heatmap and status colors are checked under simulated protanopia, deuteranopia and tritanopia.
- Animations never block input and pause in hidden windows. Screen readers get results without
  waiting for motion. See docs/accessibility.md.

## 2.4.0 — Expansion Pack 3 (2026-12-13)

### New

- **Sub-ratings:** rate a few aspects (story, visuals, gameplay, writing…) per run alongside the overall
  rating, which stays independent. Edit aspects per type in Settings → Features → Tracking. Library
  filter and sort by an aspect, per-aspect averages in Stats, CSV columns.
- **Highlights:** save favourite lines and moments (≤ 2,000 characters) with a location, note, favourite
  star and spoiler flag (H on the item page). The Highlights page has full-text search, filters, copy
  and Markdown/text export, plus an optional random highlight on Home.
- **How I experienced it:** platform, format and venue per run, with "Seen in a cinema" and "Played on
  Steam Deck" badges, library filters and Stats counts.
- **Movie resume point** (Simple Mode: “Where I stopped”): flexible input (`1:12:30`, `72m`, `1h12m`…),
  percent and remaining time, ±5/15 min, Start over, kept in history. Pile Time and Pick for Me use the
  remaining time.
- **Gaps finder:** missed episodes, missing seasons, aired-but-unwatched episodes and unread series
  entries. Mark watched, skip or dismiss from the item page or the Review gaps flow (J/K/W/S/D), a
  “2 gaps” badge, and a “Has gaps” filter. Unknown, unaired and skipped episodes are never gaps.
- **Airing this week:** week grid and agenda list from TVmaze (AniList off by default; TMDB with your
  key). Works offline from a local cache, has Mark watched and `.ics` export, an optional refresh at
  startup, and an optional “Episode aired” notification (off by default).
- **Tag manager:** rename (offers a merge on collision), merge with preview, delete, clean up unused
  tags, all with Undo. **Tag autocomplete** in item edit, bulk edit and filters, also in Simple Mode.
- **Custom keyboard shortcuts:** Settings → Keyboard (record, conflicts with Replace/Swap, reserved
  keys refused, per-command reset, Default and Fewer profiles, single-key shortcuts can be turned off),
  `.mpkeys.json` export/import, menu accelerators and the `?` overlay follow your keys.
- Markdown export: optional *Include highlights*.

### Migration notes

- **Schema v8 → v9:** one migration that adds the new tables, seeds default aspects and options, adds
  tag timestamps, and rebuilds `progress_events` for `position` entries. Tested with realistic v8 data
  and with an injected-failure rollback.
- **JSON export `formatVersion` 5 → 6** (optional `pack24` section). Older files import unchanged. The
  airing cache is not exported or backed up (refresh after restoring).

### Fixed

- Library grid: cards with two-line titles no longer clip their last line (rating, progress); the text area under each cover is taller in every density.

## 2.3.0 — Polish Pack (2026-12-02)

### Fixed

- **Linux: the app icon is now shown in application menus and launcher search** (it only appeared on the
  taskbar before). Packages installed a single 1024px icon, a size icon themes don't index; they now
  install every standard size (16–512 px), a scalable SVG and a `/usr/share/pixmaps` fallback, refresh the
  icon and desktop caches on install/remove, and set `desktopName` so Wayland matches the running window
  to its menu entry. See `docs/linux-integration.md` (diagnosis, verification, troubleshooting).
- AppImage: new optional **Add to application menu** (Settings → Interface / About), with a preview of the
  exact files, one-click removal and repair when the AppImage moves. tar.gz: `install-desktop-entry.sh`.

### Changed — a flatter look

- Smaller corners, thin borders instead of soft shadows, no pill-shaped buttons/chips/badges/progress bars,
  visible focus rings unchanged.
- **Corner style** (Square / **Slight**, the new default / Round) and **Density** (Compact / **Normal** /
  Spacious) in Settings → Appearance, with a live preview strip and **Reset appearance to defaults**.
  **Want the old look back? Choose Corner style: Round.** Your density choice is kept.
- **Compact is much denser:** single-line library rows with columns (title, type, status, progress,
  rating, updated), smaller covers, 24px controls — 30 rows visible at 1920×1080 (Normal: 22).
- Interactive targets are at least 24×24 px and text at least 12px in every density.
- Themes: file format version 2 (corner/density are now Appearance settings; themes can fine-tune scale).
  Version-1 themes import with a note and are converted.

### New

- **Paste a link to add** (IMDb, Steam, AniList, MyAnimeList, Kitsu, Open Library, TMDB; Goodreads as a
  search hint) — the link itself is never opened.
- **Favorites** (star, F key, bulk, filter, sort, Home widget), **Number-key rating** (1–5, Shift for
  halves, 0 clears, with Undo), **Quick look** (Space), **What's new** after updates, **Recent searches**.
- **In-progress soft limits**, **Drop reasons** (feed recommendations as a weak signal; shown in Stats),
  **Waiting for more** with “New content available” after refreshes (+ optional “New content”
  notification), **Finish-by estimates**, **On this day**, **Export to Markdown** (never overwrites),
  **Plan my weekend**.

### Developer

- Design tokens in `src/renderer/styles/tokens.css`; `npm run lint` now includes stylelint with a token
  rule (radii, shadows, control sizes, font floor) and ESLint rejects inline radius/padding styles.
- `npm run verify:linux-packaging` (CI, strict) unpacks every Linux artifact and checks the launcher
  integration. `npm run icons` regenerates the full icon set.
- `tests/e2e/layout.spec.ts` measures densities, target sizes, text sizes, focus, overflow and axe
  (with real contrast) in the Electron renderer (Linux).

### Migration notes

- **Schema v7 → v8** (additive): favorites column, drop reasons, waiting flags; settings density
  `comfortable` → `normal`; saved v1 themes converted. Tested with data and an injected-failure rollback.
- **JSON export `formatVersion` 4 → 5** (optional `pack23` section). Older files import unchanged.

## 2.1.1 (2026-11-26)

### Fixed

- The “How was it?” rating card is now shown inline at the top of the page instead of floating over content; on smaller windows it could cover library cards and block clicks for up to a minute.


## 2.1.0 — Notifications Pack + Simple Mode (2026-11-26)

### New

- **Notifications and reminders** (Windows, Linux; all off by default): delivery modes *While the app is open*, *Keep running in the background (tray)* with optional start at login, and *Wake on schedule* (per-user Task Scheduler task / systemd user timer running a read-only, display-free helper). 15 categories, custom once/repeating reminders, quiet hours, allowed days, daily and per-category caps with digests, catch-up after sleep (at most one summary), privacy levels (titles / generic / count), Spoiler Shield and adult-title rules, pause, per-item mute/snooze, notification history, service status with Test / Run now / Repair / Remove, self-repair when the app moves, exactly-once delivery across modes (`notify-state.sqlite`), and a `maybepile://` link handler with a strict allowlist (click to open; silent snooze/mute).
- **Simple Mode**: Home/Library/Settings navigation, find-or-add omnibox, one-tap progress with Undo, two-step Add, simplified Library and item pages (“More details”), 3-step welcome, plain-language Settings with a single Reminders card and presets, larger text and spacing options. Feature registry with core/advanced tiers.
- **§14**: time-based goals (from sessions), cover wall, quick rating prompt, saved views (pin, export/import), item templates, paste a list to import (text), backup destination check, self-contained share page, checklists, lent/borrowed tracking.
- **§15**: key-free artwork from TVmaze and Wikimedia Commons (terms reviewed; iTunes, Internet Archive and unofficial services excluded), backdrops (Ambient / Banner / Full-page blurred) with an AA-guaranteed scrim, per-item backdrop style, artwork cache cap with LRU eviction and “Clear cached images”.
- **§16**: Recently deleted (30-day trash), Recent changes with per-change undo, Library check-up with previewed, snapshotted fixes, Triage, Bulk edit with preview and one undo, Next step line, offline add queue, automatic status rules, skipped episodes, Recommended by, per-item journal (FTS), theme schedule, richer tray menu, restore my place (route, scroll, window on a connected display), multiple libraries.

### Changed

- Deleted items now stay in **Recently deleted** for 30 days (previously purged at the next start) and are included in backups and exports.
- Release Radar / Leaving Soon notifications moved into the new system; users who had them on keep them (“While the app is open”).
- Settings are read forward-compatibly: new fields added to a setting no longer reset what you chose.
- The dialog focus trap handles radio groups like browsers do.

### Not included / known limits

- Screenshot (OCR) import; macOS background scheduling; bundling the OpenDyslexic font (the option uses it when installed); manual screen-reader passes. See the 2.1 notes in `docs/product-decisions.md`.

### Migration notes

- **Schema v6 → v7** (new tables + three added columns; libraries that already exist stay in Full mode). Tested upgrade with data and injected-failure rollback.
- **JSON export `formatVersion` 3 → 4** (optional `pack21` section). Older files import unchanged.
- `notify-state.sqlite` (new, runtime only) is never backed up; background registrations are never restored from backups.


## 2.0.0 — Expansion Pack 2 (2026-11-25)

### New

- **Anime** media type on the TV progress model: romaji/English/native titles (choose which to show), format, airing status, season, source material, episode count and length, next airing episode, studios, adult flag (hidden by default, artwork blurred), and a sub/dub preference.
- **Anime sources:** Kitsu (default, keyless), official MyAnimeList API (your client ID), TMDB anime, and opt-in AniList and Jikan, plus **All anime sources** search, de-duplicated by cross IDs. Relations become franchise suggestions, and documented streaming links (allowlisted hosts) are shown with sub/dub languages.
- **MyAnimeList XML import** (`.xml`/`.xml.gz`) through the import preview, undoable.
- **Artwork Picker:** five slots (cover, banner, logo, icon, background), a parallel multi-source gallery (item source, TMDB, fanart.tv, SteamGridDB) with filters, preview and keyboard navigation. User choices are never replaced; "Revert to automatic" is available; per-type source priority; **bulk Auto-pick artwork**.
- **Pile Time** totals, What fits?, item estimates (yours, IGDB time-to-beat, or derived), with confidence.
- **Moods**, **Runs**, **Series & Next in series**, **Spoiler Shield**, **Pile Value**, **Sessions** (timer survives restarts), **Ownership & Leaving Soon**, **Recommendations** (offline, explained), **Share card** (local PNG), **Completion heatmap** (with table), **Duplicate merge** with exact undo, and a **Sync folder** (per-device append-only logs, preview, conflict review, snapshot and rollback).
- **Pick for Me:** Mood, Finish within (Pile Time) and "Only the next entry of ordered series" constraints.
- New **Pile** page; settings for anime, artwork, spoilers, currency, sessions, Leaving Soon, recommendations, moods and services.

### Changed

- **AniList is off by default** for every type, because its terms exclude list/tracker services. Re-enable it in Settings → Providers if you accept them. Jikan (unofficial, self-described scraper) is also off by default.
- Image downloads now follow redirects manually (at most 3 hops, same host or declared host only), check pixel dimensions from the header before decoding, and record dimensions and a SHA-256 hash. Proxied remote images get the same magic-byte and size checks.
- Settings → Providers shows each source's terms note and lists artwork-only sources.

### Fixed

- Wikidata type-matching regexes contained literal backspace characters instead of `\b` word boundaries (introduced in this development cycle, never released).

### Migration notes

- **Schema v4 → v6.** v6 adds the sync tables.
- **v5:** Some tables are rebuilt to widen CHECK lists; runs are back-filled from existing passes; existing artwork becomes each item's selected cover; nine moods are seeded. A `VACUUM INTO` backup is taken first, and the migration is tested with real v4 data.
- **JSON export `formatVersion` 2 → 3** (optional `pack2` section). Older files still import; newer ones are refused with a message. API keys and the reserved `sync` setting are never exported.
- **Not included:** per-field source choice *at import time* (per-field choice exists at refresh), and a preview step before bulk artwork auto-pick. Sync covers personal fields and item existence only (see `docs/sync.md`).

## 1.2.0 — Feature pack (2026-11-23)

### New

- **Steam library import.** Connect a Steam account with your own Web API key, load the games you own, review what you haven't played (Unplayed by default; non-games hidden), select with keyboard or mouse, and import as Planned with tags, a list and optional playtime-as-hours. Re-sync shows new, playtime-changed and removed games; nothing in the pile changes unless you choose. Games no longer in your Steam library are flagged, never deleted. Uses only the documented Steam Web API. See `docs/steam-import.md`.
- **Library sources.** A pluggable `LibrarySource` interface with Steam and a **paste/upload game list** source (for GOG, Xbox, PlayStation, Epic or physical shelves), sharing one review/import flow.
- **Import undo.** Every Steam, game-list and tracker import can be undone for 30 days (configurable). Only items you haven't touched are removed.
- **Pick for Me.** Constraint-aware weighted picker (type, list, tags, rating, time tonight, Up Next only, include In Progress/On Hold), "why it matched", Start it / Re-roll / Not now / Add to Up Next, history, and named empty-pool constraints with one-click loosening.
- **Up Next** is now a proper shelf: max size (default 10, 3–25), library filter, "remove from Up Next?" when starting, auto-removal on completion or drop.
- **Pile Health.** Stale Planned and idle In Progress items, with Keep / Snooze / On Hold / Drop triage, pile stats and trend, and an off switch. Never sends OS notifications.
- **Custom lists** with optional colour and icon, manual ordering, a library filter, bulk "Add to list…", and progress summaries.
- **Stats & Year in Review.** Accessible charts (text summaries, data tables, patterns) with CSV and PNG export, built from your real history.
- **Release Radar.** Upcoming releases with date precision and source, a provenance-respecting date refresh shown as a diff, `.ics` export, and opt-in local notifications (only while the app runs).
- **Tracker imports.** Goodreads CSV, Letterboxd export (.zip or CSVs) and a generic CSV column mapper with saved profiles, all through the import preview with row-level messages and conflict choices.
- **Command palette** (Ctrl/⌘+K) and **Quick Capture** (Ctrl/⌘+Shift+N, optional global shortcut).
- **Goals** with period boundaries, scope filters and plain-text pace with the math shown.
- **Settings → Features** for all new preferences; Steam settings in Settings → Providers.
- New dashboard components: Pile Health, Upcoming, Goals, Lists, Stats summary. Pick for Me and Up Next were upgraded.
- Optional theme tokens for state badges (snoozed, ignored, in pile, new).

### Changed

- Navigation: Lists, Stats and Import were added to the header, plus a **Search & commands** button.
- The dashboard "Pick something for me" widget is replaced by the full Pick for Me panel.
- The CSV parser accepts `;`, tab and `|` separated files (delimiter detection), including quoted fields.
- Log redaction also removes SteamID64 values.

### Fixed

- The CSV parser rejected a quoted field followed by a non-comma delimiter (found by the new tracker-import tests).
- Stats aggregation avoids rebuilding a date formatter per history row (10k items / 100k rows: ~9 s → ~0.9 s in `npm run bench`).

### Migration notes

- **Database schema v3 → v4** (automatic, transactional, with the usual pre-migration snapshot in `backups/`). The Up Next queue moves from `items.up_next_position` to the new `up_next` table **in the same order**, and the old column is dropped. New tables: `item_snoozes`, `pick_history`, `lists`, `list_items`, `library_sources`, `library_source_entries`, `import_batches`, `import_batch_items`, `goals`, `csv_mapping_profiles`, `release_notifications`.
- **JSON export `formatVersion` 2.** Adds lists, goals, snoozes, library sources, import batches and mapping profiles. Version-1 files still import. Maybe Pile 1.1 refuses version-2 files with an "update" message.
- **`.mpbackup` container `formatVersion` stays 1.** Backups made by 1.2 carry schema v4, which 1.1 refuses with an "update the app" message. 1.2 restores older backups by migrating the staged copy.
- **Layout files `schemaVersion` 2.** v1 files are migrated on import (new components appended with default visibility).
- **Theme files** are unchanged (`schemaVersion` 1). The four new colour tokens are optional.
- **Secrets:** the Steam Web API key is stored like other provider keys. It is never exported or backed up; re-enter it after moving computers.

## 1.1.0

- Keyless Wikidata and AniList providers, Up Next queue, "Pick something for me" and This-year stats.

## 1.0.0

- Initial release.

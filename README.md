<p align="center">
  <img src="build/icons/128x128.png" width="112" height="112" alt="Maybe Pile app icon">
</p>
<h1 align="center">
  <img src="docs/assets/maybe-pile-title.svg" width="420" alt="Maybe Pile">
</h1>
<p align="center"><strong>Someday, maybe. Now organized.</strong></p>

<p align="center">
  <img src="docs/screenshots/library-grid.png" width="860" alt="Library grid with movies, TV shows and games">
</p>

Maybe Pile is a local-first desktop app for the movies, TV shows, anime, video games and books you mean to get to, are deep into, or have finished. It runs on Windows, macOS and Linux, works fully offline, and keeps your library on your computer in open formats.

- Track items as **Planned, In Progress, Completed, On Hold or Dropped**, with ratings (half-star), notes, tags, custom fields and dates.
- Progress that fits each medium: **movie viewings**, **TV seasons and episodes** (specials, unknown totals, "up to here"), **game progress schemes** (percent, hours, milestones, free text), and **book pages, percent or audiobook time** (unknown or changing page counts are fine). Every update is kept in an editable history.
- **Search online sources**, preview, and import. Wikidata, TVmaze, Open Library and Kitsu need no setup and cover every media type; TMDB, IGDB and the official MyAnimeList API are optional extras with your own free keys. AniList and Jikan can be turned on after reading their terms notes. Or enter everything by hand. Refresh metadata later and choose per field what to keep; your edits are never silently overwritten.
- **Search, filter (type, status, tags, rating, date added) and sort** large libraries instantly. Bulk actions and duplicate detection are included.
- **Steam library import** with your own key: see what you haven't played, choose what joins the pile, re-sync later and undo imports. Other stores work through a pasted or uploaded game list.
- **Pick for Me** (weighted, with constraints such as time tonight, lists, tags and rating), a reorderable **Up Next** shelf, gentle **Pile Health** nudges with snoozes, and your own **Lists**.
- **Stats & Year in Review** (accessible charts, CSV/PNG export), **Release Radar** for upcoming releases (`.ics` export, opt-in notifications) and **Goals** with plain-text pace.
- **Tracker imports** from Goodreads, Letterboxd and any CSV (column mapper with saved profiles), all with preview and undo.
- A **command palette** (Ctrl/⌘+K) and **Quick Capture** (Ctrl/⌘+Shift+N, optional global shortcut).
- **Themes and layouts** you can edit, share and reset. Accessible by design (keyboard, screen readers, WCAG AA contrast).
- **Anime** as its own type: romaji/English/native titles, format, airing status, season, studios, sub/dub preference, adult content hidden by default, "All anime sources" search with de-duplication, relation suggestions, documented streaming links, and **MyAnimeList XML import** with undo.
- An **Artwork Picker** for cover, banner, logo, icon and background, gathering candidates from several sources (TMDB, fanart.tv, SteamGridDB and the item's own source). Your choices are never replaced automatically, and every image passes strict safety checks.
- **Pile Time** (how long your pile would take, with sources and confidence), **Moods**, **Runs** (rewatch/replay history), **Series** with "Next in series", **Spoiler Shield**, **Pile Value** (per currency, no conversion), a **session timer** that survives restarts, **ownership & Leaving Soon**, offline **explainable recommendations**, a local **share card**, a **completion heatmap** (with table view), **duplicate merge** with undo, and a **sync folder** for keeping computers in step without a server.
- **Simple Mode** (new in 2.1, the default for new installs): Home, Library and Settings, a two-step Add, one-tap progress with Undo, a find-or-add omnibox, and a 3-step welcome. **Full mode** keeps every feature; switch any time.
- **Reminders that work even when the app is closed** (Windows and Linux, all off by default): keep-going nudges, Up Next digests, releases, leaving-soon dates, your own once/repeating reminders, goals, backups and more — with quiet hours, daily caps, privacy levels, snooze/mute, and three delivery modes (while open, tray, or a per-user scheduled check). Nothing is installed until you confirm exactly what will be created.
- **Recently deleted** (30 days), **Recent changes** with per-change undo, **Library check-up**, **Triage**, **Bulk edit** with preview, a **Next step** line, **checklists**, **loans** and **Recommended by**, a **journal**, **time goals**, a **cover wall**, **saved views**, **item templates**, **paste a list** to import, **offline add queue**, **automatic status rules**, **skipped episodes**, a script-free **share page**, **backdrops** with guaranteed readable text, key-free TVmaze and Wikimedia Commons artwork, and **multiple libraries**.
- **Backups** (`.mpbackup`), **JSON/CSV export and import** with preview and conflict handling, and safe moves between Windows, macOS and Linux.

## Requirements

| | Version |
| --- | --- |
| Node.js | 22.12 or newer (24 LTS recommended, see `.nvmrc`) |
| npm | 10+ |
| Electron | 45.4.1 (installed as a pinned dev dependency) |

There are no native modules: SQLite comes from Electron's built-in `node:sqlite`.

The Rust/Tauri engine (Part 3, preview) also needs Rust 1.89+ and the system web view's
development files. See [docs/building.md](docs/building.md).

## Setup and development

```bash
npm ci                 # install exactly the locked dependencies
npm run dev            # Vite dev server + esbuild watch + Electron
npm start              # production build + launch
```

| Task | Command |
| --- | --- |
| Lint (ESLint, typescript-eslint strict, jsx-a11y) | `npm run lint` |
| Type-check (strict, 3 configs) | `npm run typecheck` |
| Formatting check / fix | `npm run format:check` / `npm run format` |
| All tests (unit + integration + UI/a11y) | `npm test` |
| Unit / integration / UI / accessibility only | `npm run test:unit`, `npm run test:int`, `npm run test:ui`, `npm run test:a11y` |
| Coverage | `npm run test:coverage` |
| End-to-end smoke (builds, then drives the real app) | `npm run test:e2e` |
| Everything | `npm run test:all` |
| Benchmark (10k items / 100k episodes / 100k history rows, stats, pile health, 10k-row import review) | `npm run bench` |
| Live check of keyless providers (network) | `npm run smoke:providers` |
| Regenerate the app icon | `npm run icons` |
| Rust workspace: fmt, clippy `-D warnings`, tests | `npm run rust:check` (needs Rust; see [docs/building.md](docs/building.md)) |
| TypeScript ↔ Rust differential corpus / cross-engine database checks | `npm run test:differential` / `npm run test:compat` |
| Tauri preview bundle / webview probe (Linux) | `npm run tauri:build` / `npm run tauri:probe` |

Tests never touch the network or your real data: they use temporary folders and fake HTTP.

## Building installers

```bash
npm run dist:win     # NSIS installer + portable .exe  (run on Windows)
npm run dist:mac     # dmg + zip, x64 + arm64          (run on macOS)
npm run dist:linux   # AppImage, deb, rpm, tar.gz      (run on Linux)
```

See [docs/packaging.md](docs/packaging.md) for prerequisites, signing and notarization, and what each installer does. Builds are unsigned unless you provide certificates.

## Using Maybe Pile

1. **Add something:** click **Add item** (or press `N`), type a title, pick the type, then choose a search result or **Add without searching** — it lands as Planned. Offline? **Add now, look up details later**. Full mode also offers advanced search with a preview, **Enter manually**, **From template** and **Paste a list**. New installs start in **Simple Mode**; Settings → Interface switches to Full.
2. **Track it:** on the item page, log a viewing, tick episodes ("Up to here" marks earlier ones too), record hours, milestones, pages or percent. Maybe Pile *suggests* status changes (for example "Mark Completed?") but never forces them.
3. **Find things:** in **Library**, type to search titles, creators, notes and tags. Open **Filters** for type, status, tags, rating and date added. Remove filters with the chips or **Clear all filters**.
4. **Make it yours:** Settings → **Appearance** (duplicate a built-in theme and edit its colours, with live preview and a contrast check) and **Layout** (reorder and hide dashboard and library components).
5. **Keep it safe:** Settings → **Backup & Restore** → **Create backup…**. Restoring shows a preview and asks you to type `RESTORE`; your previous library is snapshotted first.
6. **Online sources:** Wikidata, TVmaze, Open Library and AniList need no setup. TMDB and IGDB are optional and need free API keys: Settings → **Providers** (see [docs/providers.md](docs/providers.md)).
7. **Decide what's next:** add items to **Up Next** from their page (or select several in the Library), reorder the queue on the dashboard, or open **Pick for Me** (Ctrl/⌘+Shift+P) and say how much time you have.
8. **Import your Steam library:** get your own key at steamcommunity.com/dev/apikey, then **Import → Game libraries → Add Steam account**. Make your Steam *Game details* public, load the library, select unplayed games and import them. See [docs/steam-import.md](docs/steam-import.md).
9. **Bring other trackers:** **Import → Other trackers** for Goodreads, Letterboxd or any CSV. Undo any import under **Import history & undo**.
10. **Organize and reflect:** create **Lists**, triage **Pile Health**, set **Goals**, check **Stats** and **Upcoming releases**. Press **Ctrl/⌘+K** to jump anywhere.

11. **Reminders:** Settings → Reminders (Simple) or Notifications (Full). Turn them on, choose how often, quiet hours, and whether they should work when the app is closed. See [docs/notifications.md](docs/notifications.md).

Press `?` at any time for keyboard shortcuts; change them in Settings → **Keyboard** (Full mode).

## Screenshots

| Home | Quick look (Space) |
| --- | --- |
| ![Home: greeting, quick add, library counts, Up Next, Pick for Me, and Continue with Hollow Knight, Project Hail Mary, Frieren and Doctor Who](docs/screenshots/home.png) | ![Quick look over the library grid showing Cowboy Bebop](docs/screenshots/quick-look.png) |
| **Item page**: favorite, “waiting for more” | **Compact density, Square corners, dark theme** |
| ![Hannibal item page with Favorite and Waiting for: Next season](docs/screenshots/item.png) | ![Library list in Compact density with Square corners in the Pile Dark theme](docs/screenshots/library-compact-dark.png) |
| **Plan my weekend** | **Appearance: theme, accent and motion** |
| ![Plan my weekend fitting Severance and Charade into 8 hours](docs/screenshots/weekend.png) | ![Appearance settings with the theme, accent color, motion and personality options](docs/screenshots/appearance.png) |

<sub>Show, anime, book and film data and covers come from TVmaze, Kitsu, Open Library and Wikimedia
Commons through the app's normal keyless lookups; game covers (Steam) were added with “Use my own
image”. All cover art © its respective owners, shown only to illustrate the app. To retake these,
run `npm run build`, then `node scripts/readme-screenshots.mjs`.</sub>

## What's new in 3.0

Nothing changes on screen. Version 3.0 starts the move to a new, much smaller app engine (Rust
and Tauri, using your system's web view). It ships alongside the current app, which stays the
one you download until the new engine can do everything. When the new engine becomes the
regular app, you will need to re-enter your provider API keys once. Nothing else should look
different. Details: [CHANGELOG.md](CHANGELOG.md) and
[docs/migration/](docs/migration/tauri-decisions.md).

## Compatibility

| | Current app (Electron, shipping) | New engine (Tauri preview) |
| --- | --- | --- |
| Windows | Windows 10/11 x64 | Windows 10/11 x64 with the WebView2 runtime (built into Windows 11; the installer downloads it if missing). Probe on WebView2 159: every app feature check passed |
| Linux | AppImage, deb, rpm, tar.gz (x64) | deb and rpm need WebKitGTK 4.1 (`libwebkit2gtk-4.1-0`, 2.44+ recommended); the AppImage bundles it. Probe on WebKitGTK 2.50.6: every app feature check passed |
| macOS | dmg and zip, best effort | Best effort, not built or tested yet |
| Data | Same library, same folder, same backups | Same library, same folder and schema (tested both ways). Provider keys must be re-entered |

The full matrix is in [docs/migration/webview-compat.md](docs/migration/webview-compat.md), and
the feature-by-feature status is in
[docs/migration/parity-matrix.md](docs/migration/parity-matrix.md).

## Installing on Linux

The release builds bring their own browser engine, so they do not need WebKit. They do use a few
common system libraries, which most desktop distros already have.

| Package | Install with | Needs |
| --- | --- | --- |
| `.deb` (Debian, Ubuntu, Mint) | `sudo apt install ./Maybe-Pile-3.0.0-amd64.deb` | `libgtk-3-0`, `libnss3`, `libxss1`, `libxtst6`, `xdg-utils`, `libatspi2.0-0`, `libuuid1`, `libsecret-1-0` (recommends `libappindicator3-1` for the tray icon). apt installs these for you |
| `.rpm` (Fedora, RHEL, openSUSE) | `sudo dnf install ./Maybe-Pile-3.0.0-x86_64.rpm` | `gtk3`, `nss`, `libXScrnSaver`, `libXtst`, `at-spi2-core`, `libsecret`, `libuuid`, `xdg-utils`. dnf installs these for you |
| AppImage | `chmod +x Maybe-Pile-3.0.0-x86_64.AppImage`, then run it | FUSE 2: `libfuse2` (Ubuntu 22.04) or `libfuse2t64` (Ubuntu 24.04 and newer). Other libraries are bundled |
| `.tar.gz` | Extract and run `maybe-pile` | The same libraries as the deb/rpm, installed by hand |

Optional, for every format:

- **Reminders while the app is closed:** `libnotify-bin` (Debian/Ubuntu) or `libnotify` (Fedora),
  which provides `notify-send`.
- **Secure storage for provider keys:** a Secret Service keyring, such as GNOME Keyring or KWallet.
  Without one, keys are saved unencrypted in a file only your user can read.

The Tauri preview builds are not part of the release. If you build them yourself, the deb and rpm
also need WebKitGTK 4.1 (`libwebkit2gtk-4.1-0` / `webkit2gtk4.1`).

For menu icons and troubleshooting, see [docs/linux-integration.md](docs/linux-integration.md).

## What's new in 2.5

A visual pass called **paper and ink**:
- warm paper backgrounds, a plum accent and marigold highlights;
- bundled **Fraunces** headings and **Figtree** text, with no network fonts;
- a small "stacked cards" motif in empty states and on cards;
- a time-aware greeting with **Quick add** on Home.

Settings → Appearance gains:
- **Accent** (Plum, Teal, Marigold, Ink, Berry);
- **Motion** (Match my computer / Full / Reduced / Off);
- **High Contrast Light/Dark** themes;
- switches for celebrations, illustrations, paper texture and the greeting.

Every built-in theme and accent pair is contrast-tested. Theme files are now schema v3, and v2
files still import. See [docs/design-language.md](docs/design-language.md) and
[docs/themes.md](docs/themes.md).

## What's new in 2.4

Richer tracking: **sub-ratings** (rate story, visuals… alongside the overall rating), **highlights**
(favourite lines and moments, searchable), **How I experienced it** (platform, format, "seen in a
cinema"), a **movie resume point** ("Paused at 1:12:30 — 58%", also in Simple Mode), the **gaps finder**
(missed episodes, skipped seasons, unread series entries) and **Airing this week** (a weekly schedule
from TVmaze, optional AniList/TMDB, with `.ics` export and an optional "Episode aired" reminder). Plus a
**Tag manager** (rename, merge, delete, clean up — all undoable), **tag autocomplete** everywhere, and
**custom keyboard shortcuts** in Settings → Keyboard.

## What's new in 2.3

A flatter look with **Density** (Compact / Normal / Spacious) and **Corner style** (Square / Slight /
Round; Round is the old look) in Settings → Appearance, the Linux launcher icon fix, and small helpers:
paste a link to add, favorites, number-key rating, quick look, soft in-progress limits, drop reasons,
“waiting for more”, finish-by estimates, On this day, Markdown export and Plan my weekend.

**Linux:** installed packages now show the icon in your application menu. Using the AppImage? Settings →
Interface → *Add to application menu*. Using the tar.gz? Run `./install-desktop-entry.sh`. Icon still
missing? See [docs/linux-integration.md](docs/linux-integration.md).

## Documentation

| Doc | Contents |
| --- | --- |
| [architecture.md](docs/architecture.md) | Processes, layers, data flow, key decisions |
| [security.md](docs/security.md) | Threat model, Electron hardening, full IPC table, link and secret policies |
| [data-model.md](docs/data-model.md) | ER diagram, tables, JSON exceptions, full-text search |
| [migrations.md](docs/migrations.md) | Adding migrations, testing checklist, recovery |
| [backup-and-transfer.md](docs/backup-and-transfer.md) | Formats, restore semantics, moving between OSes, portable build |
| [customization.md](docs/customization.md) | Theme and layout file formats, validation, examples |
| [providers.md](docs/providers.md) | Providers, keys, attribution, rate limits, caching, adding one |
| [product-decisions.md](docs/product-decisions.md) | Status and progress rules and every other judgement call |
| [accessibility.md](docs/accessibility.md) | Keyboard map, tested behaviours, known gaps |
| [troubleshooting.md](docs/troubleshooting.md) | Installation, network, database, import and recovery problems |
| [packaging.md](docs/packaging.md) | Builds, installers, signing, CI |
| [building.md](docs/building.md) | Prerequisites per OS for the Electron app and the Rust/Tauri engine |
| [migration/](docs/migration/tauri-decisions.md) | Electron → Tauri: decisions, inventory, webview compatibility, parity matrix, Android reuse |
| [linux-integration.md](docs/linux-integration.md) | Linux launcher icon, menu entries (deb/rpm/AppImage/tar.gz), troubleshooting |
| [verification-log.md](docs/verification-log.md) | Exactly what was run for this build, and the results |
| [steam-import.md](docs/steam-import.md) | Steam key setup, privacy settings, review/import/re-sync/undo, troubleshooting |
| [anime.md](docs/anime.md) | Anime fields, sources, episode edge cases, MAL XML import |
| [artwork.md](docs/artwork.md) | Artwork Picker, slots, automatic picks, storage and image safety |
| [sync.md](docs/sync.md) | Sync folder: what syncs, how conflicts work, safety |
| [features/](docs/features/) | One page each: Pick for Me, Up Next, Pile Health, Lists, Stats, Release Radar, Tracker Imports, Quick Capture & palette, Goals, Pile Time, Moods, Runs, Series, Spoiler Shield, Pile Value, Sessions, Ownership, Recommendations, Share card, Heatmap, Duplicate merge; 2.1: time goals, cover wall, quick rating, saved views, templates, paste list, backup check, share page, checklists, loans, trash & changes, check-up, triage, bulk edit, next step, offline queue, auto rules, skipped episodes, recommended by, journal, backdrops, QoL; 2.3: favorites, drop reasons, waiting, finish-by and more; 2.4: sub-ratings, highlights, how I experienced it, resume point, gaps finder, airing this week, tag manager, keyboard shortcuts |
| [notifications.md](docs/notifications.md) | Reminder modes, categories, quiet hours, privacy, helper, per-OS behavior, what was verified |
| [notifications-troubleshooting.md](docs/notifications-troubleshooting.md) | “I don't get notifications”, manual checks, full removal |
| [simple-mode.md](docs/simple-mode.md) | Core vs advanced, interaction rules, click budgets, self-review |
| [CHANGELOG.md](CHANGELOG.md) | Release notes and migration notes |

## AI assistance disclaimer

AI tools were used as an assistant during development of Maybe Pile, including for finding, fixing bugs, and assisting in making the GitHub page. All changes were reviewed and are maintained by the project owner.

## License

[PolyForm Noncommercial License 1.0.0](LICENSE) (free for noncommercial use; see [LICENSE](LICENSE)). Third-party licenses are listed in [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md) (regenerate with `npm run licenses`). Metadata comes from TMDB, TVmaze, Open Library and IGDB under their own terms and attribution requirements (see [docs/providers.md](docs/providers.md)). This product uses the TMDB API but is not endorsed or certified by TMDB.

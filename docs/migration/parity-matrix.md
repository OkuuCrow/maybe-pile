# Parity matrix: Electron → Tauri (Part 3, §9)

One row per feature, setting, data table, file format and visual element that exists in the
repo at 3.0.0. That covers:
- the base app;
- Expansion Packs 1–3 (Part 1 included);
- notifications, Simple Mode, QoL, polish and small features;
- the Part 2 visual pass.

Columns:
- **Electron behavior:** what ships today.
- **Tauri status**, one of:
  - **Ported & verified:** works in the Tauri build and a test run here proves it.
  - **Ported, unverified:** built, but not proven here.
  - **Not ported (reason)**.
- **Test:** the test that proves the Tauri status.
- **Notes.**

## Summary (2026-12-13)

- **Cutover: not done. Electron remains the shipping build** (rule §9.1). Nothing has been
  dropped: every feature below works in the Electron build of 3.0.0, which is tested by the
  existing suites (vitest: unit, integration, ui; Playwright e2e).
- **Ported & verified:**
  - the Tauri shell itself (window, CSP, IPC entry point, channel allowlist, artwork `file/`
    scheme, single instance);
  - `app:info`;
  - data-folder resolution;
  - the SQLite schema and migrations (all 100 tables, both directions);
  - exactly-once notification claims;
  - the webview features the UI needs, on WebKitGTK and WebView2;
  - bundled fonts.
- **Logic ported, not wired:** resume points, gaps, tags, aspects and shortcuts (`mp-core`). They
  match TypeScript on 36,000 differential cases, but the screens still call TypeScript.
- **Not ported:** 393 of 394 IPC channels, so every data-backed screen; providers;
  importers/exporters; backups; native integrations (tray, menu, notifications from the app,
  global shortcut, dialogs, deep links, autostart); the reminder planner.
- **No row is an unexplained "Not ported":** the reason for all of them is the same staged
  plan in [tauri-decisions.md](tauri-decisions.md) §9.

## 1. Shell, platform and security

| Feature | Electron behavior | Tauri status | Test | Notes |
| --- | --- | --- | --- | --- |
| App window loads the real React bundle | `BrowserWindow`, `app://` protocol | Ported & verified | probe `app.real-bundle-renders` on WebKitGTK 2.50.6 and WebView2 159 ([evidence](evidence/)) | Window size and minimum carried over |
| Strict CSP, no remote code, no `unsafe-eval` | `PROD_CSP` via `onHeadersReceived` | Ported & verified | probe runs the full bundle under the shipped CSP on both webviews | Adds only the IPC and artwork origins |
| Renderer can only reach allowlisted channels, payloads capped | preload `buildApi`, Zod per channel | Ported & verified (entry point) | `src-tauri` `hostile_calls_get_structured_errors`; probe `ipc.unknown channel refused`; `tests/ui/api-seam.test.tsx` | Per-channel input validation is ported with each channel |
| `Result<T>` errors with stable codes, no paths or stack traces | `AppError` → `{ok:false,error}` | Ported & verified | `hostile_calls_get_structured_errors`, `mp-core` error tests | |
| App info (About) | `app:info` | Ported & verified | `app_info_matches_the_typescript_shape`; probe `ipc.mp_call app:info` | Shows webview version instead of Electron/Chrome/Node |
| Data folder resolution, portable `MaybePileData/`, `MAYBEPILE_USER_DATA` | `src/main/portable.ts` | Ported & verified (logic) | `mp-core` paths tests (same cases as portable.ts) | The portable ZIP bundle is not produced yet |
| Single instance (second launch focuses the window) | `requestSingleInstanceLock` | Ported, unverified | — | `tauri-plugin-single-instance`; needs a desktop session to try twice |
| Read-only artwork scheme, local files | `maybepile-art://file/…` | Ported & verified | `artwork_scheme_is_read_only_and_traversal_proof`; probe `scheme.*` on both webviews | Remote and preview proxies: not ported (need the providers) |
| Navigation and new windows blocked | `will-navigate`, `setWindowOpenHandler` | Ported, unverified | — | Tauri default; no explicit test yet |
| Permission requests denied (camera, mic, …) | `setPermissionRequestHandler` deny | Not ported (needs per-webview handlers) | — | WebKitGTK and WebView2 defaults prompt or deny |
| Window bounds restore | `restoredBounds()` + display check | Not ported (window-state plugin planned) | — | |
| Application menu and accelerators from bindings | `Menu.buildFromTemplate` | Not ported (`tauri::menu`) | — | |
| Keyboard shortcut overlay `?` | renderer | Not ported (needs the settings channel) | — | Pure UI, but reads shortcut settings |
| Share image PNG (`capturePng`) | `webContents.capturePage` | Not ported (no Tauri API; canvas rendering planned) | — | |
| External links (HTTPS allowlist) | `shell.openExternal` + `checkOpenExternal` | Not ported (opener plugin) | — | |
| Open data / backup folder | `shell.openPath` | Not ported (opener plugin) | — | |
| File dialogs (open, save, message) | `dialog.*` | Not ported (dialog plugin) | — | |
| Secrets (provider keys) | `safeStorage` | Not ported (keyring; users re-enter keys at cutover) | — | See data-model.md, backup-and-transfer.md |
| Auto-update | none | n/a | — | Not added (§5) |

## 2. Data: schema, tables and files

| Item | Electron behavior | Tauri status | Test | Notes |
| --- | --- | --- | --- | --- |
| Migrations 0001–0009, checksums, `schema_migrations`, `user_version` | `src/db/migrate.ts` | Ported & verified | `mp-db` unit tests (fresh, idempotent, backup hook, rollback on failure, newer schema refused, tampered checksum refused, read-only, hostile files); `npm run test:compat` | Same SQL files, generated, with a staleness test |
| Electron-created libraries open in Rust | — | Ported & verified | `crates/mp-db/tests/compat.rs`: empty / typical (60) / large (10,000) fixtures made by the real TypeScript services, opened read-only and read-write, schema dump and per-table counts equal, FTS works | |
| Rust-created libraries open in Electron | — | Ported & verified | `scripts/compat-fixtures.ts check-rust`: v9 accepted, integrity ok, item created, FTS search works | |
| Pre-migration automatic backup | copy before migrating, restore on failure | Ported, unverified (hook + rollback tested; file copy not wired) | `backup_hook_runs_once_before_pending_migrations`, `failure_rolls_back_to_the_previous_version` | |
| Integrity check, foreign-key check | `PRAGMA integrity_check` / `foreign_key_check` | Ported & verified | `mp-db` tests, compat test | |
| SQLite engine | `node:sqlite` 3.54.1 | Ported & verified | `rusqlite` 0.41.1 bundled 3.54.1 (`app:info.sqlite`) | Upgraded from 0.37 for RUSTSEC-2026-0459 |
| Separate `notify-state.sqlite`, exactly-once claims | `src/notifications/state/notify-state.ts` | Ported & verified | `mp-notify` unit tests; `tests/race.rs` (6 processes, 300 keys, one winner each, passed 3 runs in a row); `tests/compat.rs` (TypeScript and Rust claims exclude each other) | |
| `libraries.json` (multiple libraries) | libraries service | Ported & verified (read, for the helper) | `mp-helper` tests | Writing it: not ported |

**All 100 tables of schema v9.** Their schema is ported and verified by the compat test. Every
row and column below is created by the same migrations and compared through `sqlite_master`
dumps in both directions. **Reading and writing them from Rust is not ported**: the
repositories are still TypeScript, except `settings`/`schema_migrations` (read by the migrator)
and the claim tables in `notify-state.sqlite`.

| Tables | Electron behavior | Tauri status | Test |
| --- | --- | --- | --- |
| `airing_episodes`, `anime_details`, `app_events`, `artwork`, `artwork_palettes`, `audit_changes`, `audit_entries`, `availability_entries`, `availability_notifications`, `book_details` | created and used by the TypeScript repositories | Schema: Ported & verified · Data access: Not ported (repositories still TypeScript) | `crates/mp-db/tests/compat.rs`, `compat-fixtures.ts check-rust` |
| `book_series`, `change_log`, `checklist_items`, `checklists`, `creators`, `csv_mapping_profiles`, `custom_field_defs`, `custom_field_options`, `custom_field_values`, `dismissed_gaps` | created and used by the TypeScript repositories | Schema: Ported & verified · Data access: Not ported (repositories still TypeScript) | `crates/mp-db/tests/compat.rs`, `compat-fixtures.ts check-rust` |
| `drop_reasons`, `duplicate_dismissals`, `episodes`, `experience_options`, `external_ids`, `field_provenance`, `franchise_items`, `franchises`, `game_details`, `game_milestones` | created and used by the TypeScript repositories | Schema: Ported & verified · Data access: Not ported (repositories still TypeScript) | `crates/mp-db/tests/compat.rs`, `compat-fixtures.ts check-rust` |
| `game_platforms`, `genres`, `goals`, `highlights`, `highlights_fts`, `import_batch_items`, `import_batches`, `item_alt_titles`, `item_aspect_ratings`, `item_creators` | created and used by the TypeScript repositories | Schema: Ported & verified · Data access: Not ported (repositories still TypeScript) | `crates/mp-db/tests/compat.rs`, `compat-fixtures.ts check-rust` |
| `item_drop_notes`, `item_drop_reasons`, `item_flags`, `item_genres`, `item_moods`, `item_next_steps`, `item_prefs`, `item_recommenders`, `item_relations`, `item_runs` | created and used by the TypeScript repositories | Schema: Ported & verified · Data access: Not ported (repositories still TypeScript) | `crates/mp-db/tests/compat.rs`, `compat-fixtures.ts check-rust` |
| `item_snoozes`, `item_sources`, `item_tags`, `item_templates`, `items`, `items_fts`, `journal_entries`, `journal_fts`, `layout_components`, `library_source_entries` | created and used by the TypeScript repositories | Schema: Ported & verified · Data access: Not ported (repositories still TypeScript) | `crates/mp-db/tests/compat.rs`, `compat-fixtures.ts check-rust` |
| `library_sources`, `list_items`, `lists`, `loans`, `lookup_queue`, `merge_snapshots`, `merged_ids`, `moods`, `movie_details`, `people` | created and used by the TypeScript repositories | Schema: Ported & verified · Data access: Not ported (repositories still TypeScript) | `crates/mp-db/tests/compat.rs`, `compat-fixtures.ts check-rust` |
| `pick_history`, `progress_events`, `purchases`, `rating_aspects`, `rec_feedback`, `relation_suggestions`, `release_notifications`, `reminders`, `run_episode_states`, `run_experiences` | created and used by the TypeScript repositories | Schema: Ported & verified · Data access: Not ported (repositories still TypeScript) | `crates/mp-db/tests/compat.rs`, `compat-fixtures.ts check-rust` |
| `saved_views`, `schema_migrations`, `seasons`, `series_members`, `services`, `sessions`, `settings`, `streaming_links`, `sync_baseline`, `sync_conflicts` | created and used by the TypeScript repositories | Schema: Ported & verified · Data access: Not ported (repositories still TypeScript) | `crates/mp-db/tests/compat.rs`, `compat-fixtures.ts check-rust` |
| `sync_cursors`, `sync_state`, `tags`, `themes`, `time_estimates`, `time_goals`, `tv_details`, `up_next`, `viewing_events`, `waiting_flags` | created and used by the TypeScript repositories | Schema: Ported & verified · Data access: Not ported (repositories still TypeScript) | `crates/mp-db/tests/compat.rs`, `compat-fixtures.ts check-rust` |

| File format | Electron behavior | Tauri status | Test | Notes |
| --- | --- | --- | --- | --- |
| `.mpbackup` (zip, manifest, library copy) | backup service, older imported on a copy, newer refused | Not ported (`mp-io`) | — | Byte compatibility will be tested in both directions at port time |
| JSON export (formatVersion 7 incl. `appearance`) | export service | Not ported (`mp-io`) | — | |
| CSV export / import, mapping profiles | import / export services | Not ported (`mp-io`) | — | |
| Markdown export (items, highlights) | markdown-export service | Not ported (`mp-io`) | — | |
| `.ics` airing export | airing service | Not ported (`mp-io`) | — | |
| Goodreads, Letterboxd, generic CSV, tracker imports, Steam public profile | import services and adapters | Not ported (`mp-io`, `mp-providers`) | — | |
| `.mptheme.json` (theme schema v3, v2 accepted) | customization service | Not ported (`mp-io`) | — | |
| `.mplayout.json` | customization service | Not ported (`mp-io`) | — | |
| `.mpview.json` | saved views | Not ported (`mp-io`) | — | |
| `.mptemplate.json` | item templates | Not ported (`mp-io`) | — | |
| `.mpkeys.json` (shortcuts) | shortcuts service | Not ported (parsing rules in `mp-core::shortcuts`; file I/O not ported) | — | |
| File associations `.mpbackup`, `.mptheme.json`, `.mplayout.json` | electron-builder | Ported, unverified | `tauri.conf.json` `fileAssociations` | Opening a double-clicked file needs the deep-link/argv handler |
| `maybepile://` links (silent snooze/mute, open item) | protocol client + allowlist | Not ported (deep-link plugin) | — | |

## 3. Providers and network

| Feature | Electron behavior | Tauri status | Test | Notes |
| --- | --- | --- | --- | --- |
| TMDB, AniList, MyAnimeList, Kitsu, Jikan, TVmaze, IGDB, Open Library, Wikidata | `src/providers/*` over `net.fetch`, rate limiter, HTTPS only | Not ported (`mp-providers`) | — | Terms and rate limits unchanged (providers.md) |
| Artwork: SteamGridDB, fanart.tv, TVmaze art, Wikimedia Commons, key-free cover search | art registry, redirect allowlist | Not ported (`mp-providers`) | — | |
| Airing sources (TVmaze, AniList, TMDB) and cache | `AiringSource` | Not ported | — | |
| Offline add queue, lookup queue | services | Not ported | — | |
| Sync (folder sync, baseline, conflicts) | sync service | Not ported | — | |

## 4. Notifications and reminders

| Feature | Electron behavior | Tauri status | Test | Notes |
| --- | --- | --- | --- | --- |
| Delivery modes Off / While app open / Keep running in tray / Wake on schedule; all off by default | notification service | Not ported | — | |
| Categories, quiet hours, caps, privacy levels, snooze / mute | notification service | Not ported (claim and retry logic only) | — | |
| Exactly-once delivery when the app and the helper race | claim table | Ported & verified | `mp-notify` race and compat tests | |
| Headless helper: arguments, exit codes, lease, read-only open, exact schema check, claim, deliver, mark | `--reminder-check` | Ported & verified (skeleton) | `mp-helper` unit tests (7) | |
| Helper reminder planner (what is due) | TypeScript engine | Not ported | — | `NotPortedPlanner` returns an error: the helper never invents reminders |
| Helper delivery on Linux | `notify-send` | Ported, unverified | `NotifySend` uses an argument array, no shell | Needs a desktop session |
| Helper delivery on Windows (toast with AUMID) | PowerShell toast | Not ported | — | |
| Task Scheduler task, systemd user timer, XDG autostart, repair/removal | registration installer | Not ported (templates still point at Electron) | — | |
| Tray (resident mode) | `Tray` | Not ported | — | |
| In-app notifications event | `notifications:inApp` | Ported & verified (frontend guard) / Not ported (Rust emitter) | `tests/ui/api-seam.test.tsx` | |

## 5. Features from the feature registry

All 91 entries of `src/shared/feature-registry.ts` (nav, settings, dashboard, library, item,
feature). Each needs data from the backend, so each is "Not ported" until its channels move.

| Feature | Electron behavior | Tauri status | Test | Notes |
| --- | --- | --- | --- | --- |
| Dashboard (`nav.home`, nav) | core; works in Electron 3.0.0 | Not ported (backend still TypeScript/Electron) | — | |
| Library (`nav.library`, nav) | core; works in Electron 3.0.0 | Not ported (backend still TypeScript/Electron) | — | |
| Settings (`nav.settings`, nav) | core; works in Electron 3.0.0 | Not ported (backend still TypeScript/Electron) | — | |
| Pile (`nav.pile`, nav) | advanced; works in Electron 3.0.0 | Not ported (backend still TypeScript/Electron) | — | |
| Lists (`nav.lists`, nav) | advanced; works in Electron 3.0.0 | Not ported (backend still TypeScript/Electron) | — | |
| Stats (`nav.stats`, nav) | advanced; works in Electron 3.0.0 | Not ported (backend still TypeScript/Electron) | — | |
| Upcoming (`nav.upcoming`, nav) | advanced; works in Electron 3.0.0 | Not ported (backend still TypeScript/Electron) | — | |
| Pick for Me (`nav.pick`, nav) | advanced; works in Electron 3.0.0 | Not ported (backend still TypeScript/Electron) | — | |
| Goals (`nav.goals`, nav) | advanced; works in Electron 3.0.0 | Not ported (backend still TypeScript/Electron) | — | |
| Pile Health (`nav.health`, nav) | advanced; works in Electron 3.0.0 | Not ported (backend still TypeScript/Electron) | — | |
| Import (`nav.import`, nav) | advanced; works in Electron 3.0.0 | Not ported (backend still TypeScript/Electron) | — | |
| Cover wall (`nav.wall`, nav) | advanced; works in Electron 3.0.0 | Not ported (backend still TypeScript/Electron) | — | |
| Triage (`nav.triage`, nav) | advanced; works in Electron 3.0.0 | Not ported (backend still TypeScript/Electron) | — | |
| Loans & people (`nav.people`, nav) | advanced; works in Electron 3.0.0 | Not ported (backend still TypeScript/Electron) | — | |
| Recent changes (`nav.changes`, nav) | advanced; works in Electron 3.0.0 | Not ported (backend still TypeScript/Electron) | — | |
| Recently deleted (`nav.trash`, nav) | core; works in Electron 3.0.0 | Not ported (backend still TypeScript/Electron) | — | |
| Appearance (`settings.appearance`, settings) | core; works in Electron 3.0.0 | Not ported (backend still TypeScript/Electron) | — | |
| Notifications (`settings.notifications`, settings) | core; works in Electron 3.0.0 | Not ported (backend still TypeScript/Electron) | — | |
| Backup & Restore (`settings.backup`, settings) | core; works in Electron 3.0.0 | Not ported (backend still TypeScript/Electron) | — | |
| Providers (`settings.providers`, settings) | core; works in Electron 3.0.0 | Not ported (backend still TypeScript/Electron) | — | |
| Interface (`settings.interface`, settings) | core; works in Electron 3.0.0 | Not ported (backend still TypeScript/Electron) | — | |
| Layout (`settings.layout`, settings) | advanced; works in Electron 3.0.0 | Not ported (backend still TypeScript/Electron) | — | |
| Custom fields & series (`settings.library`, settings) | advanced; works in Electron 3.0.0 | Not ported (backend still TypeScript/Electron) | — | |
| Features (`settings.features`, settings) | advanced; works in Electron 3.0.0 | Not ported (backend still TypeScript/Electron) | — | |
| Data & Behavior (`settings.data`, settings) | advanced; works in Electron 3.0.0 | Not ported (backend still TypeScript/Electron) | — | |
| Advanced (`settings.advanced`, settings) | advanced; works in Electron 3.0.0 | Not ported (backend still TypeScript/Electron) | — | |
| About (`settings.about`, settings) | advanced; works in Electron 3.0.0 | Not ported (backend still TypeScript/Electron) | — | |
| Filters (tags, rating, dates, moods, lists) (`library.filters`, library) | advanced; works in Electron 3.0.0 | Not ported (backend still TypeScript/Electron) | — | |
| Saved views (`library.views`, library) | advanced; works in Electron 3.0.0 | Not ported (backend still TypeScript/Electron) | — | |
| Bulk edit with preview (`library.bulkEdit`, library) | advanced; works in Electron 3.0.0 | Not ported (backend still TypeScript/Electron) | — | |
| Basic bulk actions (`library.bulkBasic`, library) | core; works in Electron 3.0.0 | Not ported (backend still TypeScript/Electron) | — | |
| Next step (`item.nextStep`, item) | core; works in Electron 3.0.0 | Not ported (backend still TypeScript/Electron) | — | |
| Skipped episodes (`item.skippedEpisodes`, item) | core; works in Electron 3.0.0 | Not ported (backend still TypeScript/Electron) | — | |
| Recommended by (`item.recommendedBy`, item) | core; works in Electron 3.0.0 | Not ported (backend still TypeScript/Electron) | — | |
| Checklist (`item.checklist`, item) | advanced; works in Electron 3.0.0 | Not ported (backend still TypeScript/Electron) | — | |
| Lent / borrowed (`item.loans`, item) | advanced; works in Electron 3.0.0 | Not ported (backend still TypeScript/Electron) | — | |
| Journal (`item.journal`, item) | advanced; works in Electron 3.0.0 | Not ported (backend still TypeScript/Electron) | — | |
| Backdrop picker (`item.backdropPicker`, item) | advanced; works in Electron 3.0.0 | Not ported (backend still TypeScript/Electron) | — | |
| Quick rating prompt (`feature.quickRating`, feature) | core; works in Electron 3.0.0 | Not ported (backend still TypeScript/Electron) | — | |
| Paste a list to import (`feature.pasteList`, feature) | core; works in Electron 3.0.0 | Not ported (backend still TypeScript/Electron) | — | |
| Backup destination check (`feature.backupCheck`, feature) | core; works in Electron 3.0.0 | Not ported (backend still TypeScript/Electron) | — | |
| Recently deleted (`feature.trash`, feature) | core; works in Electron 3.0.0 | Not ported (backend still TypeScript/Electron) | — | |
| Offline add queue (`feature.offlineQueue`, feature) | core; works in Electron 3.0.0 | Not ported (backend still TypeScript/Electron) | — | |
| Restore my place (`feature.restorePlace`, feature) | core; works in Electron 3.0.0 | Not ported (backend still TypeScript/Electron) | — | |
| Dyslexia-friendly font (`feature.dyslexiaFont`, feature) | core; works in Electron 3.0.0 | Not ported (backend still TypeScript/Electron) | — | |
| Ambient backdrops (`feature.ambientBackdrops`, feature) | core; works in Electron 3.0.0 | Not ported (backend still TypeScript/Electron) | — | |
| Key-free cover search (`feature.keyFreeCovers`, feature) | core; works in Electron 3.0.0 | Not ported (backend still TypeScript/Electron) | — | |
| Time-based goals (`feature.timeGoals`, feature) | advanced; works in Electron 3.0.0 | Not ported (backend still TypeScript/Electron) | — | |
| Cover wall (`feature.coverWall`, feature) | advanced; works in Electron 3.0.0 | Not ported (backend still TypeScript/Electron) | — | |
| Saved views (`feature.savedViews`, feature) | advanced; works in Electron 3.0.0 | Not ported (backend still TypeScript/Electron) | — | |
| Item templates (`feature.templates`, feature) | advanced; works in Electron 3.0.0 | Not ported (backend still TypeScript/Electron) | — | |
| Share page (`feature.sharePage`, feature) | advanced; works in Electron 3.0.0 | Not ported (backend still TypeScript/Electron) | — | |
| Checklists (`feature.checklists`, feature) | advanced; works in Electron 3.0.0 | Not ported (backend still TypeScript/Electron) | — | |
| Lent and borrowed (`feature.loans`, feature) | advanced; works in Electron 3.0.0 | Not ported (backend still TypeScript/Electron) | — | |
| Recent changes (`feature.changeLog`, feature) | advanced; works in Electron 3.0.0 | Not ported (backend still TypeScript/Electron) | — | |
| Library check-up (`feature.checkup`, feature) | advanced; works in Electron 3.0.0 | Not ported (backend still TypeScript/Electron) | — | |
| Triage mode (`feature.triage`, feature) | advanced; works in Electron 3.0.0 | Not ported (backend still TypeScript/Electron) | — | |
| Bulk edit (`feature.bulkEdit`, feature) | advanced; works in Electron 3.0.0 | Not ported (backend still TypeScript/Electron) | — | |
| Automatic status rules (`feature.autoRules`, feature) | advanced; works in Electron 3.0.0 | Not ported (backend still TypeScript/Electron) | — | |
| Journal (`feature.journal`, feature) | advanced; works in Electron 3.0.0 | Not ported (backend still TypeScript/Electron) | — | |
| Theme schedule (`feature.themeSchedule`, feature) | advanced; works in Electron 3.0.0 | Not ported (backend still TypeScript/Electron) | — | |
| Tray menu (`feature.trayMenu`, feature) | advanced; works in Electron 3.0.0 | Not ported (backend still TypeScript/Electron) | — | |
| Multiple libraries (`feature.libraries`, feature) | advanced; works in Electron 3.0.0 | Not ported (backend still TypeScript/Electron) | — | |
| Backdrop picker & storage (`feature.backdropPicker`, feature) | advanced; works in Electron 3.0.0 | Not ported (backend still TypeScript/Electron) | — | |
| Paste a link to add (`feature.pasteLink`, feature) | core; works in Electron 3.0.0 | Not ported (backend still TypeScript/Electron) | — | |
| Favorites (`feature.favorites`, feature) | core; works in Electron 3.0.0 | Not ported (backend still TypeScript/Electron) | — | |
| Rate with number keys (`feature.numberKeyRating`, feature) | core; works in Electron 3.0.0 | Not ported (logic ported: `mp_core::shortcuts`; IPC channels and UI wiring still TypeScript) | golden.rs + differential (0/36,000 mismatches) + properties.rs | |
| Recent searches (`feature.recentSearches`, feature) | core; works in Electron 3.0.0 | Not ported (backend still TypeScript/Electron) | — | |
| Quick look (`feature.quickLook`, feature) | advanced; works in Electron 3.0.0 | Not ported (backend still TypeScript/Electron) | — | |
| In-progress limit (`feature.inProgressLimit`, feature) | advanced; works in Electron 3.0.0 | Not ported (backend still TypeScript/Electron) | — | |
| Drop reasons (`feature.dropReasons`, feature) | advanced; works in Electron 3.0.0 | Not ported (backend still TypeScript/Electron) | — | |
| Waiting for more (`feature.waiting`, feature) | advanced; works in Electron 3.0.0 | Not ported (backend still TypeScript/Electron) | — | |
| Finish-by estimate (`feature.finishBy`, feature) | advanced; works in Electron 3.0.0 | Not ported (backend still TypeScript/Electron) | — | |
| On this day (`feature.onThisDay`, feature) | advanced; works in Electron 3.0.0 | Not ported (backend still TypeScript/Electron) | — | |
| Export to Markdown (`feature.markdownExport`, feature) | advanced; works in Electron 3.0.0 | Not ported (backend still TypeScript/Electron) | — | |
| Plan my weekend (`feature.weekendPlan`, feature) | advanced; works in Electron 3.0.0 | Not ported (backend still TypeScript/Electron) | — | |
| Add to application menu (Linux AppImage) (`feature.linuxMenu`, feature) | core; works in Electron 3.0.0 | Not ported (backend still TypeScript/Electron) | — | |
| Highlights (`nav.highlights`, nav) | advanced; works in Electron 3.0.0 | Not ported (backend still TypeScript/Electron) | — | |
| Airing this week (`nav.airing`, nav) | advanced; works in Electron 3.0.0 | Not ported (backend still TypeScript/Electron) | — | |
| Review gaps (`nav.gaps`, nav) | advanced; works in Electron 3.0.0 | Not ported (logic ported: `mp_core::gaps`; IPC channels and UI wiring still TypeScript) | golden.rs + differential (0/36,000 mismatches) + properties.rs | |
| Tag manager (`nav.tags`, nav) | advanced; works in Electron 3.0.0 | Not ported (logic ported: `mp_core::tags`; IPC channels and UI wiring still TypeScript) | golden.rs + differential (0/36,000 mismatches) + properties.rs | |
| Keyboard (`settings.keyboard`, settings) | advanced; works in Electron 3.0.0 | Not ported (logic ported: `mp_core::shortcuts`; IPC channels and UI wiring still TypeScript) | golden.rs + differential (0/36,000 mismatches) + properties.rs | |
| Rate aspects (`item.aspects`, item) | advanced; works in Electron 3.0.0 | Not ported (logic ported: `mp_core::aspects`; IPC channels and UI wiring still TypeScript) | golden.rs + differential (0/36,000 mismatches) + properties.rs | |
| Highlights (`item.highlights`, item) | advanced; works in Electron 3.0.0 | Not ported (backend still TypeScript/Electron) | — | |
| How I experienced it (`item.experience`, item) | advanced; works in Electron 3.0.0 | Not ported (backend still TypeScript/Electron) | — | |
| Movie resume point (`item.resumePoint`, item) | core; works in Electron 3.0.0 | Not ported (logic ported: `mp_core::resume_point`; IPC channels and UI wiring still TypeScript) | golden.rs + differential (0/36,000 mismatches) + properties.rs | |
| Gaps (`item.gaps`, item) | advanced; works in Electron 3.0.0 | Not ported (logic ported: `mp_core::gaps`; IPC channels and UI wiring still TypeScript) | golden.rs + differential (0/36,000 mismatches) + properties.rs | |
| Gap count badge (`item.gapBadge`, item) | core; works in Electron 3.0.0 | Not ported (logic ported: `mp_core::gaps`; IPC channels and UI wiring still TypeScript) | golden.rs + differential (0/36,000 mismatches) + properties.rs | |
| Tag suggestions while typing (`feature.tagAutocomplete`, feature) | core; works in Electron 3.0.0 | Not ported (logic ported: `mp_core::tags`; IPC channels and UI wiring still TypeScript) | golden.rs + differential (0/36,000 mismatches) + properties.rs | |
| Custom keyboard shortcuts (`feature.customShortcuts`, feature) | advanced; works in Electron 3.0.0 | Not ported (logic ported: `mp_core::shortcuts`; IPC channels and UI wiring still TypeScript) | golden.rs + differential (0/36,000 mismatches) + properties.rs | |
| Random highlight on Home (`feature.randomHighlight`, feature) | advanced; works in Electron 3.0.0 | Not ported (backend still TypeScript/Electron) | — | |

## 6. Core app features not listed in the registry

| Feature | Electron behavior | Tauri status | Test | Notes |
| --- | --- | --- | --- | --- |
| Add / edit / delete items, all media types (movie, TV, anime, game, book) | items service | Not ported | — | |
| Statuses, ratings, progress tracking, runs, sessions, episodes, seasons | services | Not ported | — | |
| Full-text search (`items_fts`, highlights, journal) | FTS5 | Ported & verified (schema and FTS in both directions) / Not ported (search channel) | compat test FTS checks | |
| Omnibox and command palette | renderer + search channel | Not ported | — | |
| Dashboard widgets, Up Next, Pile Time, Pick for Me, Stats, Heatmap, Goals | services | Not ported | — | |
| Lists, franchises, series, custom fields, saved views, templates | services | Not ported | — | |
| Duplicate merge, trash, change log, check-up, triage, auto rules | services | Not ported | — | |
| Simple Mode / Full mode tiering | renderer + settings | Not ported (settings channel) | — | The registry itself is frontend code and unchanged |
| Multiple libraries, library switcher | libraries service | Not ported (list read only, in the helper) | — | |
| Quick Capture global shortcut (opt-in) | `globalShortcut` | Not ported (global-shortcut plugin) | — | |
| Theme schedule | customization service | Not ported | — | |
| Linux "Add to application menu" (AppImage) | linux-integration service | Not ported | — | Tauri deb/rpm install a `.desktop` file and hicolor icons by themselves |

## 7. Part 1: Expansion Pack 3 (2.4.0)

| Feature | Electron behavior | Tauri status | Test | Notes |
| --- | --- | --- | --- | --- |
| Sub-ratings (aspects): sets, per-run values, suggestion, filters, stats | done in 2.4.0 | Not ported (averages and suggestion logic ported in `mp_core::aspects`) | golden `aspects` vectors; differential `aspects` 4,000 cases | |
| Highlights (2,000-char cap, FTS, spoiler, Markdown export) | done | Not ported | — | `highlights` / `highlights_fts` schema verified |
| How I experienced it (platform, format, venue) | done | Not ported | — | |
| Movie resume point (grammar, display, ±5/15, history) | done (core tier) | Not ported (parsing, formatting, progress and summary logic ported in `mp_core::resume_point`) | golden vectors; differential `resumeParse` + `resumeFormat` 8,000 cases; proptest round trip and bounds | |
| Gaps finder, badge, Review gaps flow | done | Not ported (episode and series gap logic ported in `mp_core::gaps`) | golden vectors; differential `gaps` + `series` 8,000 cases | |
| Airing this week, `.ics` export, "Episode aired" notification | done | Not ported | — | |
| Tag manager, normalization, autocomplete | done | Not ported (normalization, folding and keys ported in `mp_core::tags`) | golden vectors; differential `tags` 4,000 cases; proptest idempotence | |
| Custom shortcuts, profiles, `.mpkeys.json`, conflicts | done | Not ported (parse, normalize, resolve and conflict logic ported in `mp_core::shortcuts`) | golden vectors; differential `bindings`, `events`, `conflicts` 12,000 cases; proptest fixed point | |

## 8. Part 2: visual pass "paper and ink" (2.5.0)

The visual layer is frontend code: the same CSS, fonts and components ship in both builds. The
Tauri column says whether the webviews render it, and whether the settings behind it reach Rust.

| Item | Electron behavior | Tauri status | Test | Notes |
| --- | --- | --- | --- | --- |
| Design tokens (`tokens.css`: colors, type scale, motion, elevation, `--scrim`) | applied | Ported & verified (renders) | probe `css.tokens-applied`, `css.variables`, `css.color-mix` on both webviews | |
| Fonts: MP Fraunces (SOFT axis), MP Figtree (Latin + Latin-Ext WOFF2) | bundled | Ported & verified | probe `fonts.*`, `css.font-variation-settings` on both webviews | |
| Dyslexia-friendly font stack | system fonts | Ported & verified (same behavior: first installed font of the stack) | probe `fonts.dyslexia-friendly stack` | |
| Themes: Pile Light, Pile Dark, High Contrast Light, High Contrast Dark | built-ins | Ported, unverified (CSS renders; theme selection needs the settings channel) | — | No Tauri screenshot comparison yet |
| Accents: Plum, Teal, Marigold, Ink, Berry (`withAccent` in main) | main process | Not ported (accent applied in the backend) | — | |
| Theme schema v3 (optional tokens, v2 import) | customization service | Not ported (`mp-io`) | — | |
| `look` settings: accent, motion, celebrations, illustrations, paperTexture, greeting | settings | Not ported (settings channel) | — | |
| Motion: 14 catalog entries, `html[data-motion]`, `prefers-reduced-motion` fallback | CSS + `useLookAttributes` | Ported, unverified (media query and view transitions verified; per-setting motion needs the settings channel) | probe `media.prefers-reduced-motion`, `dom.ViewTransitions` | |
| Illustrations (8 stacked-card drawings) and empty states with art | components | Ported, unverified (inline SVG; screens need data) | — | |
| Skeletons, toasts with timer line, celebration host, home greeting, quick add bar | components | Ported, unverified (frame renders; data-backed parts need channels) | probe renders the app frame | |
| Cards: spine stripe, dog-ear, stacked collections; grid fill fix; Compact `gridText` 136 | CSS | Ported, unverified | — | Electron e2e `visual.spec.ts` is the baseline |
| Normal / Compact density, corner style | CSS + settings | Ported, unverified (CSS) / Not ported (settings) | — | |
| JSON export `formatVersion` 7 `appearance` section | export service | Not ported (`mp-io`) | — | |
| Idle CPU and animation frame budget | measured in Part 2 (Electron) | Not measured for Tauri | — | 10,000-row synthetic scroll in webview-compat.md |

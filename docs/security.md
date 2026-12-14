# Security model

Maybe Pile is a local-first desktop app: the library lives on the user's computer and nothing is collected. Security work focuses on keeping the Electron renderer contained, treating every external input as untrusted, and protecting the user's data and API keys.

## Threat model

| Threat | Where it could come from | Mitigation |
| --- | --- | --- |
| Script injection in the UI | Provider text (titles, summaries), imported JSON/CSV, theme/layout files | React renders text only. ESLint bans `dangerouslySetInnerHTML` and `innerHTML`. Provider HTML is stripped to plain text (`htmlToPlainText`). Strict CSP with no inline or remote script. |
| Renderer compromise escalating to the OS | Any of the above if they slipped through | `contextIsolation`, `sandbox`, no `nodeIntegration`, no `webviewTag`. The preload exposes only enumerated methods, and every IPC payload is validated in main with sender checks. |
| Malicious theme/layout files | Shared files | Strict Zod schemas: hex colours only, bounded numbers, enum fonts. Values are applied via `style.setProperty` with property names from a fixed table. Nothing is ever evaluated as CSS, JS or URLs. Files are capped at 64 KB / 32 KB. |
| Malicious backups (zip bombs, path traversal) | `.mpbackup` from elsewhere | Entry-name allowlist (`manifest.json`, `library.sqlite`, `artwork/<sha256>.(jpg\|png)`). Size, ratio and entry-count limits. SHA-256 checksums. SQLite `integrity_check` and `foreign_key_check` run on a staged copy before the live library is touched. |
| CSV/formula injection when exports are opened in a spreadsheet | User data in CSV | Cells starting with `= + - @ TAB CR` get a `'` prefix. The importer reverses this. |
| Dangerous links | Provider data, user-entered IDs | Links are re-validated in main at click time: https only, no credentials, no custom ports, at most 2048 characters, per-kind host allowlist. They open via `shell.openExternal`, never in-app. |
| API key leakage | Logs, exports, backups, renderer | Keys are stored outside the DB (`secrets.json`), encrypted with `safeStorage`, and are write-only from the renderer, which can only see whether a key is set. The logger redacts key-like values and sensitive fields, and redaction runs again on export. |
| Arbitrary file read/write via IPC | Renderer | The renderer never passes paths. Files are chosen in native dialogs run by main, or are app-managed. The artwork protocol serves only `^[a-f0-9]{64}(\.thumb)?\.(jpg\|png)$` from the artwork folder. |
| Steam key / account leakage | Library sources | The key is a normal provider secret (`steam.apiKey` in `secrets.json`, encrypted, write-only). Library-source rows hold the account as typed and the resolved SteamID64, never the key. Logs redact 32-hex keys and SteamID64s. Requests are never logged. |
| Malicious import files (Goodreads/Letterboxd/CSV, game lists) | Files from elsewhere | 25 MB / 50,000-row caps, ZIP entries filtered by name and capped at 20 MB, strict CSV parsing. Cells are text only: never evaluated, URLs never fetched or opened. Formula prefixes are neutralized again on CSV export. |
| Global shortcut abuse | Settings | Opt-in only, accelerator validated against a strict pattern, registration failure tolerated, unregistered on change/quit. |
| Data loss | Crashes, failed migrations/restores | WAL with transactions. Pre-migration and pre-restore snapshots. Atomic temp-then-rename writes with fsync. Restores swap files by rename, with rollback. |

## Electron hardening checklist

- [x] `contextIsolation: true`, `nodeIntegration: false`, `nodeIntegrationInWorker: false`, `nodeIntegrationInSubFrames: false`, `sandbox: true`, `webviewTag: false`, `webSecurity: true` (`src/main/security/policy.ts → secureWebPreferences`, asserted by `tests/unit/security.test.ts` and checked live in the e2e launch).
- [x] Sandbox-compatible preload: it imports only `electron` and is bundled to a single CJS file.
- [x] The renderer is loaded from a privileged custom scheme `app://maybepile/`, which serves files only inside `dist/renderer` (traversal tested).
- [x] CSP is sent as a response header: `default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data: maybepile-art:; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`. The dev-server CSP (only when `MAYBEPILE_DEV_SERVER_URL` is set and the app is unpacked) also allows inline styles and the Vite websocket.
- [x] `will-navigate` and `will-redirect` block anything outside the app origin. `setWindowOpenHandler` denies all new windows; valid https links are routed to the external opener. `will-attach-webview` is prevented, including for any later webContents.
- [x] Permission request, check and device handlers all deny by default.
- [x] A single-instance lock means only one process opens the database.
- [x] Cached artwork is served through the read-only `maybepile-art://` protocol (`file/`, `remote/`, `preview/` hosts). Remote images are fetched by main from allowlisted provider hosts only, so the renderer never touches the network.
- [x] Every IPC handler checks the sender (`senderFrame.url` origin must be the app origin, the frame must be the main frame, and the `webContents.id` must be the main window's). It then validates the payload with Zod and returns `Result<T>` with a user-safe error (`{ code, message, recovery?, fieldErrors? }`). Unexpected errors are logged and returned as a generic message, never as a stack or path.
- [x] No `eval`, `new Function` or dynamic import of user content (ESLint `no-eval`, `no-implied-eval`, `no-new-func`).
- [x] Renderer code cannot import Node, Electron or main-process modules (ESLint `no-restricted-imports`).

## External link policy

`src/domain/links.ts` and `src/main/security/policy.ts → checkOpenExternal`:

- Only `https:` is allowed. No provider needs `http:`, so there is no exception.
- Hosts must be in the allowlist: `www.imdb.com`, `www.themoviedb.org`, `www.justwatch.com`, `store.steampowered.com`, `www.xbox.com`, `apps.microsoft.com`, `store.playstation.com`, `www.tvmaze.com`, `openlibrary.org`, `www.igdb.com`, plus documentation hosts for attribution and sign-up links.
- URLs with credentials, custom ports, control characters, or more than 2048 characters are rejected. `javascript:`, `file:`, `data:`, `ftp:` and custom schemes are always rejected.
- The URL is checked again immediately before `shell.openExternal`.

## Secret handling

- Storage is `<userData>/secrets.json`, and each value is encrypted with Electron `safeStorage` (DPAPI on Windows, Keychain on macOS, libsecret/kwallet on Linux). Availability is checked with `isAsyncEncryptionAvailable()`. On Linux the `basic_text` backend counts as unavailable.
- Fallback: if OS encryption is unavailable, values are stored base64-encoded (not encrypted) and Settings → Providers shows a warning.
- The Steam Web API key (1.2) uses the same storage under `steam.apiKey`. It is set and cleared through `sources:saveSteam` / `sources:clearSteamKey`; responses only report `keySet: true/false`. Tests assert it never appears in IPC responses, logs, the database, JSON exports or `.mpbackup` files (`tests/integration/steam-import.test.ts`, `feature-pack.test.ts`).
- For developers, environment variables `MAYBEPILE_TMDB_API_KEY`, `MAYBEPILE_IGDB_CLIENT_ID` and `MAYBEPILE_IGDB_CLIENT_SECRET`, or a JSON file named by `MAYBEPILE_PROVIDER_CONFIG`, take precedence.
- Keys are never in the DB, exports, backups, logs or the renderer. Tests assert this in `provider-service.test.ts → "secrets never leak"`.

## Network

The app contacts only these hosts, and only on explicit user action (search, import, refresh, availability check, opening an artwork that is remote-only):

`api.themoviedb.org`, `image.tmdb.org`, `api.tvmaze.com`, `static.tvmaze.com`, `openlibrary.org`, `covers.openlibrary.org` (which may redirect to `archive.org` image servers), `id.twitch.tv`, `api.igdb.com`, `images.igdb.com`, `www.wikidata.org`, `graphql.anilist.co`, `s4.anilist.co`, and (1.2) `api.steampowered.com` for Steam library import (only with your own key, only when you press Test / Load / Sync).

All network calls are made by the main process through the injectable HTTP client and per-host rate limiters. The renderer's CSP keeps `connect-src 'self'`; no new renderer network access was added. Release Radar date refresh uses the existing metadata providers. Steam images are not loaded at all (see providers.md). Store links (`store.steampowered.com`) open only through the HTTPS allowlisted opener.

There are no update checks, analytics or crash reporting.

## IPC / preload API

The preload exposes `window.maybePile` with these namespaces: `app`, `settings`, `items`, `progress`, `catalog`, `providers`, `artwork`, `themes`, `layouts`, `data`, and (1.2) `pick`, `health`, `lists`, `stats`, `radar`, `sources`, `batches`, `tracker`, `goals`, plus `events.onMenuCommand(cb)`. The last one receives only the fixed menu command names. Every method maps to exactly one channel; there is no generic `invoke`. "Who may call" is the same for every row: only the main frame of the app window at `app://maybepile` (or the dev-server origin in unpacked dev mode). The table below is generated by `node scripts/run-ts.mjs scripts/gen-ipc-docs.ts`, and the API shape is snapshot-tested in `tests/unit/__snapshots__/security.test.ts.snap`.

<!-- IPC-TABLE:START -->
| Channel | Preload method | Purpose | Request (validated in main) | Response | Side effects |
| --- | --- | --- | --- | --- | --- |
| `app:info` | `app.info` | App/version/data-location info | — | `Result<…>` | none |
| `app:openDataFolder` | `app.openDataFolder` | Open the userData folder in the OS file manager | — | `Result<…>` | launches file manager |
| `app:openExternal` | `app.openExternal` | Open a validated https link in the default browser | { url } | `Result<…>` | shell.openExternal (allowlisted hosts only) |
| `app:exportLog` | `app.exportLog` | Save the redacted diagnostic log | — | `Result<…>` | save dialog → file write |
| `app:chooseBackupFolder` | `app.chooseBackupFolder` | Choose default export/backup folder | — | `Result<…>` | folder dialog → main-owned setting |
| `app:acknowledgeNotices` | `app.acknowledgeNotices` | Dismiss upgrade/recovery notices | — | `Result<…>` | in-memory |
| `settings:get` | `settings.get` | Read settings | — | `Result<…>` | none |
| `settings:update` | `settings.update` | Update non-secret settings (strict schema) | { activeThemeId, region, autoApplySuggestions, libraryView, libraryQuery, providerEnabled, csvBom, lastSeenSchemaVersion, upNextMax, pick, pileHealth, releaseRadar, quickCapture, stats, importUndoRetentionDays, anime, artwork, spoilers, value, sessions, availability, recommendations, interface, backdrops, artworkSources, trash, changeLog, ratingPrompt, autoRules, themeSchedule, place, nextStep, polish, tracking, shortcuts } | `Result<…>` | DB write |
| `items:query` | `items.query` | Search/filter/sort library page | { text, types, statuses, tags, tagMode, ratingMin, ratingMax, addedFrom, addedTo, sort, direction, offset, limit, listId, upNextOnly, health, favoritesOnly, waiting, dropReasonId, aspectId, aspectMin, platformId, formatId, seenInCinema, hasGaps } | `Result<…>` | none |
| `items:get` | `items.get` | Item detail | { id } | `Result<…>` | none |
| `items:create` | `items.create` | Create item (duplicate check) | { type, meta, personal, seasons, milestones, allowDuplicate } | `Result<…>` | DB write |
| `items:update` | `items.update` | Edit metadata/personal fields (provenance → user) | { id, meta, personal } | `Result<…>` | DB write |
| `items:setStatus` | `items.setStatus` | Status change with confirmed options | { id, status, startNewPass, clearDateCompleted, fillRemaining } | `Result<…>` | DB write |
| `items:acceptSuggestion` | `items.acceptSuggestion` | Apply a status suggestion | { id, suggestion } | `Result<…>` | DB write |
| `items:setRating` | `items.setRating` | Set rating | { id, rating } | `Result<…>` | DB write |
| `items:delete` | `items.remove` | Soft-delete items (undoable) | { ids } | `Result<…>` | DB write |
| `items:undoDelete` | `items.undoRemove` | Undo soft delete | { ids } | `Result<…>` | DB write |
| `items:bulk` | `items.bulk` | Bulk status/tag/delete | discriminated union | `Result<…>` | DB write |
| `items:checkDuplicates` | `items.checkDuplicates` | Likely duplicates | { type, title, releaseDate, externalIds, excludeId } | `Result<…>` | none |
| `items:dashboard` | `items.dashboard` | Dashboard aggregates | — | `Result<…>` | none |
| `items:tags` | `items.tags` | Tag counts | — | `Result<…>` | none |
| `items:audit` | `items.audit` | Metadata audit log | { id } | `Result<…>` | none |
| `items:setUpNext` | `items.setUpNext` | Add to / remove from the Up Next queue | { id, queued } | `Result<…>` | DB write |
| `items:moveUpNext` | `items.moveUpNext` | Reorder the Up Next queue | { id, direction } | `Result<…>` | DB write |
| `items:pickRandom` | `items.pickRandom` | Random Planned item ("Pick something for me") | { types, excludeId } | `Result<…>` | none |
| `items:titles` | `items.titles` | Id/title/type list for the command palette | — | `Result<…>` | none |
| `items:quickCapture` | `items.quickCapture` | Quick Capture: add a Planned item (same validation as Add) | { title, type, allowDuplicate } | `Result<…>` | DB write |
| `pick:roll` | `pick.roll` | Weighted constraint-aware pick | { constraints, avoid, seed } | `Result<…>` | DB write (pick history) |
| `pick:respond` | `pick.respond` | Start / Not now / Add to Up Next for a pick | { historyId, outcome } | `Result<…>` | DB write |
| `pick:history` | `pick.history` | Recent picks | — | `Result<…>` | none |
| `pick:clearSkips` | `pick.clearSkips` | Clear "Not now" skips | — | `Result<…>` | DB write |
| `health:overview` | `health.overview` | Stale items, snoozes and pile stats | — | `Result<…>` | none |
| `health:snooze` | `health.snooze` | Snooze items until a date | { ids, until } | `Result<…>` | DB write |
| `health:unsnooze` | `health.unsnooze` | Remove snoozes | { ids } | `Result<…>` | DB write |
| `health:keep` | `health.keep` | Keep: stop nudging for one threshold period | { ids } | `Result<…>` | DB write |
| `lists:list` | `lists.list` | Custom lists with counts | — | `Result<…>` | none |
| `lists:get` | `lists.get` | List detail with ordered items | { id } | `Result<…>` | none |
| `lists:save` | `lists.save` | Create/rename a list | { id, name, description, color, icon } | `Result<…>` | DB write |
| `lists:delete` | `lists.remove` | Delete a list (items are kept) | { id } | `Result<…>` | DB write |
| `lists:move` | `lists.move` | Reorder lists | { id, direction } | `Result<…>` | DB write |
| `lists:setMembership` | `lists.setMembership` | Add/remove items to a list | { listId, itemIds, member } | `Result<…>` | DB write |
| `lists:moveItem` | `lists.moveItem` | Reorder items inside a list | { listId, itemId, direction } | `Result<…>` | DB write |
| `stats:get` | `stats.get` | Stats aggregates (local only) | { year } | `Result<…>` | none |
| `stats:yearInReview` | `stats.yearInReview` | Year in Review summary | { year } | `Result<…>` | none |
| `stats:exportCsv` | `stats.exportCsv` | Save one chart's data as CSV | { chart, year } | `Result<…>` | save dialog → file write |
| `stats:saveImage` | `stats.saveImage` | Save a chart region as PNG | { name, rect } | `Result<…>` | window capture → save dialog → file write |
| `stats:heatmap` | `stats.heatmap` | Completion heatmap for a year (all runs) | { year } | `Result<…>` | none |
| `radar:upcoming` | `radar.upcoming` | Upcoming releases | — | `Result<…>` | none |
| `radar:refreshPreview` | `radar.refreshPreview` | Re-fetch release dates (diff only) | — | `Result<…>` | network (provider, rate-limited) |
| `radar:refreshApply` | `radar.refreshApply` | Apply chosen release-date updates | { token, choices } | `Result<…>` | DB write |
| `radar:exportIcs` | `radar.exportIcs` | Export upcoming releases as .ics | — | `Result<…>` | save dialog → file write |
| `sources:list` | `sources.list` | Library sources (Steam/manual) with counts; key presence only | — | `Result<…>` | none |
| `sources:saveSteam` | `sources.saveSteam` | Save Steam account + key (key → safeStorage) | { sourceId, label, account, apiKey } | `Result<…>` | secrets write, DB write |
| `sources:clearSteamKey` | `sources.clearSteamKey` | Forget the Steam key | — | `Result<…>` | secrets write |
| `sources:delete` | `sources.remove` | Delete a library source and its snapshot (items kept) | { sourceId } | `Result<…>` | DB write |
| `sources:testSteam` | `sources.testSteam` | Test the Steam connection | { sourceId } | `Result<…>` | network (api.steampowered.com) |
| `sources:startFetch` | `sources.startFetch` | Start a Steam library fetch job | { sourceId } | `Result<…>` | network, DB write (snapshot) |
| `sources:fetchStatus` | `sources.fetchStatus` | Poll a fetch job | { jobId } | `Result<…>` | none |
| `sources:cancelFetch` | `sources.cancelFetch` | Cancel a fetch job | { jobId } | `Result<…>` | aborts request |
| `sources:entries` | `sources.entries` | Review list for a source snapshot | { sourceId, view, search, showNonGames, sort, direction } | `Result<…>` | none |
| `sources:setIgnored` | `sources.setIgnored` | Ignore / un-ignore entries | { sourceId, externalIds, ignored } | `Result<…>` | DB write |
| `sources:import` | `sources.importSelected` | Import selected entries as items (batched, undoable) | { sourceId, externalIds, status, tags, listId, importPlaytime, enrich } | `Result<…>` | DB write (+ optional provider lookups) |
| `sources:diff` | `sources.diff` | Re-sync diff (new / playtime / removed) | { sourceId } | `Result<…>` | none |
| `sources:applyPlaytime` | `sources.applyPlaytime` | Record Steam playtime as new hours entries (opt-in) | { sourceId, externalIds } | `Result<…>` | DB write |
| `sources:loadManual` | `sources.loadManual` | Create/update a pasted game list | { sourceId, label, text } | `Result<…>` | DB write |
| `sources:loadManualFile` | `sources.loadManualFile` | Load a game list from a chosen file | { sourceId, label } | `Result<…>` | open dialog → file read, DB write |
| `batches:list` | `batches.list` | Recent import batches | — | `Result<…>` | none |
| `batches:undoPreview` | `batches.undoPreview` | What undo would remove / keep | { batchId } | `Result<…>` | none |
| `batches:undo` | `batches.undo` | Undo an import (untouched items only) | { batchId } | `Result<…>` | DB write |
| `tracker:preview` | `tracker.preview` | Preview a Goodreads/Letterboxd/CSV import | { kind, profileId } | `Result<…>` | open dialog → file read |
| `tracker:remap` | `tracker.remap` | Re-map CSV columns | { mapToken, previousToken, mapping } | `Result<…>` | none |
| `tracker:apply` | `tracker.apply` | Apply a tracker import | { token, defaultResolution, resolutions, confirmation } | `Result<…>` | DB transaction |
| `tracker:profiles` | `tracker.profiles` | CSV mapping profiles | — | `Result<…>` | none |
| `tracker:saveProfile` | `tracker.saveProfile` | Save a mapping profile | { name, mapping } | `Result<…>` | DB write |
| `tracker:deleteProfile` | `tracker.deleteProfile` | Delete a mapping profile | { id } | `Result<…>` | DB write |
| `goals:list` | `goals.list` | Goals with progress and pace | { includeArchived } | `Result<…>` | none |
| `goals:save` | `goals.save` | Create/edit a goal | { id, title, mediaType, metric, period, startDate, endDate, target, listId, tag } | `Result<…>` | DB write |
| `goals:archive` | `goals.archive` | Archive/unarchive a goal | { id, archived } | `Result<…>` | DB write |
| `goals:delete` | `goals.remove` | Delete a goal | { id } | `Result<…>` | DB write |
| `progress:add` | `progress.add` | Add progress entry | { itemId, entry, occurredAt, note } | `Result<…>` | DB write |
| `progress:edit` | `progress.edit` | Edit history entry | { eventId, occurredAt, note, value, text } | `Result<…>` | DB write |
| `progress:remove` | `progress.remove` | Delete history entry | { eventId } | `Result<…>` | DB write |
| `progress:history` | `progress.history` | List history | { itemId } | `Result<…>` | none |
| `progress:addViewing` | `progress.addViewing` | Log movie viewing | { itemId, watchedAt, note } | `Result<…>` | DB write |
| `progress:editViewing` | `progress.editViewing` | Edit viewing | { viewingId, watchedAt, note } | `Result<…>` | DB write |
| `progress:removeViewing` | `progress.removeViewing` | Delete viewing | { viewingId } | `Result<…>` | DB write |
| `progress:viewings` | `progress.viewings` | List viewings | { itemId } | `Result<…>` | none |
| `progress:toggleEpisodes` | `progress.toggleEpisodes` | Mark episodes (un)watched | { itemId, episodeIds, watched, scope } | `Result<…>` | DB write |
| `progress:upsertSeason` | `progress.upsertSeason` | Add/edit season | { itemId, seasonId, number, title, episodeCountKnown } | `Result<…>` | DB write |
| `progress:deleteSeason` | `progress.deleteSeason` | Delete season | { itemId, seasonId } | `Result<…>` | DB write |
| `progress:upsertEpisode` | `progress.upsertEpisode` | Add/edit episode | { itemId, seasonId, episodeId, number, title, airDate, runtime } | `Result<…>` | DB write |
| `progress:deleteEpisode` | `progress.deleteEpisode` | Delete episode | { itemId, episodeId } | `Result<…>` | DB write |
| `progress:setMilestones` | `progress.setMilestones` | Replace game milestones | { itemId, milestones } | `Result<…>` | DB write |
| `progress:setScheme` | `progress.setScheme` | Switch game progress scheme | { itemId, scheme } | `Result<…>` | DB write |
| `customFields:list` | `catalog.customFields` | List custom fields | — | `Result<…>` | none |
| `customFields:save` | `catalog.saveCustomField` | Create/edit custom field | { id, name, type, options } | `Result<…>` | DB write |
| `customFields:delete` | `catalog.deleteCustomField` | Delete custom field | { id } | `Result<…>` | DB write |
| `series:list` | `catalog.series` | List book series | — | `Result<…>` | none |
| `series:save` | `catalog.saveSeries` | Create/edit series | { id, name, description, totalKnown } | `Result<…>` | DB write |
| `series:delete` | `catalog.deleteSeries` | Delete series | { id } | `Result<…>` | DB write |
| `series:setMembership` | `catalog.setSeriesMembership` | Add/remove book in series | { seriesId, itemId, position, member } | `Result<…>` | DB write |
| `providers:list` | `providers.list` | Provider info (keys: set/unset only) | — | `Result<…>` | none |
| `providers:search` | `providers.search` | Search a provider | { providerId, type, query, year } | `Result<…>` | network (provider API) |
| `providers:preview` | `providers.preview` | Fetch details for import preview | { providerId, id, type } | `Result<…>` | network |
| `providers:import` | `providers.importPreviewed` | Import the previewed item | { previewToken, status, tags, allowDuplicate } | `Result<…>` | network (artwork) + DB write + artwork file |
| `providers:refreshPreview` | `providers.refreshPreview` | Compare current vs provider metadata | { itemId } | `Result<…>` | network |
| `providers:refreshApply` | `providers.refreshApply` | Apply per-field refresh choices | { token, choices } | `Result<…>` | DB write |
| `providers:setKey` | `providers.setKey` | Store/clear an API key (write-only) | { providerId, field, value } | `Result<…>` | secrets.json write |
| `providers:setEnabled` | `providers.setEnabled` | Enable/disable provider | { providerId, enabled } | `Result<…>` | DB write |
| `providers:watch` | `providers.watch` | Where-to-watch for a region (TMDB) | { itemId, region } | `Result<…>` | network |
| `artwork:chooseLocal` | `artwork.chooseLocal` | Pick a local image | { itemId } | `Result<…>` | open dialog → artwork file + DB |
| `artwork:remove` | `artwork.remove` | Remove item artwork | { itemId } | `Result<…>` | DB write + artwork GC |
| `artwork:retry` | `artwork.retry` | Cache remote artwork (cache-allowed providers) | { itemId } | `Result<…>` | network + artwork file |
| `artwork:slots` | `artwork.slots` | Selected art per slot (cover/banner/logo/icon/background) | { itemId } | `Result<…>` | none |
| `artwork:gallery` | `artwork.gallery` | Fetch candidate art from all sources in parallel (tokens only) | { itemId } | `Result<…>` | network (allowlisted art sources) |
| `artwork:choose` | `artwork.choose` | Apply a gallery choice as the user’s selection | { itemId, token } | `Result<…>` | image fetch (cache-allowed only) → DB write |
| `artwork:revert` | `artwork.revert` | Clear the user’s choice and auto-pick again | { itemId, slot } | `Result<…>` | network → DB write |
| `artwork:clearSlot` | `artwork.clearSlot` | Remove the image from a slot | { itemId, slot } | `Result<…>` | DB write |
| `artwork:autoPick` | `artwork.autoPick` | Auto-pick art for an item (never over a user choice) | { itemId, slots } | `Result<…>` | network → DB write |
| `artwork:bulkAutoPick` | `artwork.bulkAutoPick` | Auto-pick art for many items (sequential, rate-limited) | { itemIds, slots } | `Result<…>` | network → DB writes |
| `anime:searchAll` | `anime.searchAll` | Search all enabled anime sources and merge by cross ids | { query, year } | `Result<…>` | network (enabled anime sources) |
| `pileTime:item` | `pileTime.item` | Time estimate for an item, with source and confidence | { itemId } | `Result<…>` | none |
| `pileTime:totals` | `pileTime.totals` | Backlog time totals by type and confidence | — | `Result<…>` | none |
| `pileTime:fits` | `pileTime.fits` | Unfinished items that fit a time budget | { budgetMinutes, types, moodIds } | `Result<…>` | none |
| `pileTime:setManual` | `pileTime.setManual` | Set/clear the user’s own estimate | { itemId, minutes } | `Result<…>` | DB write |
| `pileTime:fetchIgdb` | `pileTime.fetchIgdb` | Fetch typical time-to-beat from IGDB (user keys) | { itemId } | `Result<…>` | network (IGDB) → DB write |
| `moods:list` | `moods.list` | List moods | — | `Result<…>` | none |
| `moods:create` | `moods.create` | Create a custom mood | { name, icon, color } | `Result<…>` | DB write |
| `moods:update` | `moods.update` | Rename/recolor/hide a mood | { id, name, icon, color, hidden } | `Result<…>` | DB write |
| `moods:delete` | `moods.remove` | Delete a custom mood | { id } | `Result<…>` | DB write |
| `moods:reorder` | `moods.reorder` | Reorder moods | { ids } | `Result<…>` | DB write |
| `moods:forItem` | `moods.forItem` | Moods on an item | { itemId } | `Result<…>` | none |
| `moods:setForItem` | `moods.setForItem` | Replace an item’s moods | { itemId, moodIds } | `Result<…>` | DB write |
| `moods:bulk` | `moods.bulk` | Add/remove a mood on many items | { itemIds, moodId, add } | `Result<…>` | DB transaction |
| `itemExtras:prefs` | `itemExtras.prefs` | Item preferences (spoilers, hours source, sub/dub) | { itemId } | `Result<…>` | none |
| `itemExtras:setPrefs` | `itemExtras.setPrefs` | Update item preferences | { itemId, spoilerMode, notesSpoiler, hoursSource, audioPref } | `Result<…>` | DB write |
| `itemExtras:runs` | `itemExtras.runs` | Run (rewatch/replay) history | { itemId } | `Result<…>` | DB write (syncs current run) |
| `itemExtras:updateRun` | `itemExtras.updateRun` | Edit a finished run | { itemId, runNumber, dateStarted, dateCompleted, rating, notes } | `Result<…>` | DB write |
| `itemExtras:streaming` | `itemExtras.streaming` | Provider-documented streaming links (allowlisted hosts) | { itemId } | `Result<…>` | none |
| `itemExtras:relations` | `itemExtras.relations` | Linked items (sequel, spin-off…) | { itemId } | `Result<…>` | none |
| `itemExtras:addRelation` | `itemExtras.addRelation` | Link two items | { itemId, otherId, relation } | `Result<…>` | DB write |
| `itemExtras:removeRelation` | `itemExtras.removeRelation` | Unlink two items | { itemId, relationId } | `Result<…>` | DB write |
| `itemExtras:suggestions` | `itemExtras.suggestions` | Pending provider relation suggestions | { itemId } | `Result<…>` | none |
| `itemExtras:resolveSuggestion` | `itemExtras.resolveSuggestion` | Accept/dismiss a relation suggestion | { itemId, suggestionId, accept } | `Result<…>` | DB write |
| `itemExtras:franchisesForItem` | `itemExtras.franchisesForItem` | Series containing an item, with Next in series | { itemId } | `Result<…>` | none |
| `franchises:list` | `franchises.list` | List series/franchises | — | `Result<…>` | none |
| `franchises:get` | `franchises.get` | Series detail | { id } | `Result<…>` | none |
| `franchises:create` | `franchises.create` | Create a series | { name, itemIds } | `Result<…>` | DB transaction |
| `franchises:update` | `franchises.update` | Rename / toggle order | { id, name, respectOrder } | `Result<…>` | DB write |
| `franchises:setEntries` | `franchises.setEntries` | Replace ordered entries | { id, entries } | `Result<…>` | DB transaction |
| `franchises:delete` | `franchises.remove` | Delete a series (items kept) | { id } | `Result<…>` | DB write |
| `value:list` | `value.list` | Purchases for an item | { itemId } | `Result<…>` | none |
| `value:add` | `value.add` | Add a purchase (minor units + currency) | { itemId, purchase } | `Result<…>` | DB write |
| `value:update` | `value.update` | Edit a purchase | { id, purchase } | `Result<…>` | DB write |
| `value:delete` | `value.remove` | Delete a purchase | { id } | `Result<…>` | DB write |
| `value:summary` | `value.summary` | Per-currency totals (no conversion) | — | `Result<…>` | none |
| `sessions:open` | `sessions.open` | Running/paused timers | — | `Result<…>` | none |
| `sessions:forItem` | `sessions.forItem` | Sessions for an item | { itemId } | `Result<…>` | none |
| `sessions:start` | `sessions.start` | Start a timer (pauses any running timer) | { itemId } | `Result<…>` | DB transaction |
| `sessions:pause` | `sessions.pause` | Pause a timer | { id } | `Result<…>` | DB write |
| `sessions:resume` | `sessions.resume` | Resume a timer | { id } | `Result<…>` | DB transaction |
| `sessions:stop` | `sessions.stop` | Stop a timer (optional correction) | { id, adjustedSeconds, note } | `Result<…>` | DB transaction (+ hours if source = sessions) |
| `sessions:log` | `sessions.log` | Log a past session | { itemId, startedAt, seconds, note } | `Result<…>` | DB transaction |
| `sessions:edit` | `sessions.edit` | Edit a finished session | { id, seconds, note } | `Result<…>` | DB transaction |
| `sessions:delete` | `sessions.remove` | Delete a session | { id } | `Result<…>` | DB transaction |
| `availability:services` | `availability.services` | List services | — | `Result<…>` | none |
| `availability:addService` | `availability.addService` | Add a service | { name, kind } | `Result<…>` | DB write |
| `availability:updateService` | `availability.updateService` | Edit a service | { id, name, kind, active } | `Result<…>` | DB write |
| `availability:removeService` | `availability.removeService` | Delete a service | { id } | `Result<…>` | DB write |
| `availability:forItem` | `availability.forItem` | Ownership/availability for an item | { itemId } | `Result<…>` | none |
| `availability:add` | `availability.add` | Add an availability entry | { itemId, entry } | `Result<…>` | DB write |
| `availability:update` | `availability.update` | Edit an availability entry | { id, entry } | `Result<…>` | DB write |
| `availability:delete` | `availability.remove` | Delete an availability entry | { id } | `Result<…>` | DB write |
| `availability:leavingSoon` | `availability.leavingSoon` | Unfinished items whose access ends soon | — | `Result<…>` | none |
| `recs:list` | `recs.list` | Offline, explained recommendations from the pile | { limit, types } | `Result<…>` | none |
| `recs:feedback` | `recs.feedback` | Not now / Not interested | { itemId, kind } | `Result<…>` | DB write |
| `recs:clearFeedback` | `recs.clearFeedback` | Reset recommendation feedback | — | `Result<…>` | DB write |
| `merge:pairs` | `merge.pairs` | Possible duplicate pairs | — | `Result<…>` | none |
| `merge:dismiss` | `merge.dismiss` | Mark a pair as not duplicates | { keepId, removeId } | `Result<…>` | DB write |
| `merge:preview` | `merge.preview` | Field-by-field merge preview | { keepId, removeId } | `Result<…>` | none |
| `merge:apply` | `merge.apply` | Merge two items (full snapshot for undo) | { keepId, removeId, fields } | `Result<…>` | DB transaction |
| `merge:lastUndoable` | `merge.lastUndoable` | Most recent undoable merge | — | `Result<…>` | none |
| `merge:undo` | `merge.undo` | Undo a merge from its snapshot | { id } | `Result<…>` | DB transaction |
| `share:saveCard` | `share.saveCard` | Save a locally drawn share card PNG (validated in main) | { name, pngBase64 } | `Result<…>` | save dialog → file write |
| `sync:status` | `sync.status` | Sync folder status, devices, open conflicts | — | `Result<…>` | reads sync folder |
| `sync:chooseFolder` | `sync.chooseFolder` | Choose the sync folder (native dialog in main) | — | `Result<…>` | folder dialog → settings |
| `sync:disable` | `sync.disable` | Turn sync off | — | `Result<…>` | settings write |
| `sync:setDeviceName` | `sync.setDeviceName` | Rename this device | { name } | `Result<…>` | settings write |
| `sync:preview` | `sync.preview` | Dry run: outgoing, incoming, conflicts (writes nothing) | — | `Result<…>` | reads sync folder |
| `sync:apply` | `sync.apply` | Apply sync (snapshot → transaction → append own log) | — | `Result<…>` | DB snapshot + transaction; writes own .jsonl |
| `sync:conflicts` | `sync.conflicts` | Open sync conflicts | — | `Result<…>` | none |
| `sync:resolve` | `sync.resolve` | Keep mine / take theirs | { id, choice } | `Result<…>` | DB transaction |
| `themes:list` | `themes.list` | List themes | — | `Result<…>` | none |
| `themes:get` | `themes.get` | Theme tokens + contrast warnings | { id } | `Result<…>` | none |
| `themes:active` | `themes.active` | Resolved active theme (with fallback) | — | `Result<…>` | may reset setting to fallback |
| `themes:save` | `themes.save` | Create/update custom theme (validated) | { id, name, tokens } | `Result<…>` | DB write |
| `themes:duplicate` | `themes.duplicate` | Duplicate a theme | { id } | `Result<…>` | DB write |
| `themes:delete` | `themes.remove` | Delete custom theme | { id } | `Result<…>` | DB write |
| `themes:import` | `themes.importFile` | Import .mptheme.json (validated, never executed) | — | `Result<…>` | open dialog → DB write |
| `themes:export` | `themes.exportFile` | Export theme file | { id } | `Result<…>` | save dialog → file write |
| `themes:reset` | `themes.reset` | Reset to System (optionally delete custom) | { deleteCustom } | `Result<…>` | DB write |
| `layouts:get` | `layouts.get` | Dashboard/library layouts | — | `Result<…>` | none |
| `layouts:set` | `layouts.set` | Save layout (whitelisted ids, repaired) | { surface, entries } | `Result<…>` | DB write |
| `layouts:reset` | `layouts.reset` | Reset layout(s) | { surface } | `Result<…>` | DB write |
| `layouts:import` | `layouts.importFile` | Import .mplayout.json (validated) | — | `Result<…>` | open dialog → DB write |
| `layouts:export` | `layouts.exportFile` | Export layout file | — | `Result<…>` | save dialog → file write |
| `data:exportJson` | `data.exportJson` | JSON export | — | `Result<…>` | save dialog → file write |
| `data:exportCsv` | `data.exportCsv` | CSV export | — | `Result<…>` | save dialog → file write |
| `data:importPreview` | `data.importPreview` | Validate JSON/CSV/backup and stage preview | { kind } | `Result<…>` | open dialog → read; backup staged in temp folder |
| `data:importApply` | `data.importApply` | Apply staged import/restore (typed confirm for restore) | { token, defaultResolution, resolutions, confirmation, kind } | `Result<…>` | DB transaction / atomic swap + pre-restore snapshot |
| `data:importCancel` | `data.importCancel` | Discard staged import/restore | { token, kind } | `Result<…>` | temp cleanup |
| `data:backupCreate` | `data.backupCreate` | Create .mpbackup | — | `Result<…>` | save dialog → file write |
| `data:backupList` | `data.backupList` | List safety snapshots | — | `Result<…>` | none |
| `data:restoreInternalPreview` | `data.restoreInternalPreview` | Preview restoring a safety snapshot | { label } | `Result<…>` | staging in temp folder |
| `notify:status` | `notify.status` | Notification mode, adapter and background-component health | — | `Result<…>` | reads Task Scheduler / systemd status |
| `notify:plan` | `notify.plan` | List the exact components a mode would create (confirmation dialog) | { settings } | `Result<…>` | none |
| `notify:apply` | `notify.apply` | Save notification settings; installs/removes background components only after confirmation | { settings, confirmed } | `Result<…>` | DB write; per-user scheduled task / systemd user units / autostart file / login item |
| `notify:test` | `notify.test` | Show a test notification | — | `Result<…>` | OS notification |
| `notify:runNow` | `notify.runNow` | Run one reminder check now | — | `Result<…>` | notify-state.sqlite write; OS notification |
| `notify:repair` | `notify.repair` | Re-register background components for this executable | — | `Result<…>` | per-user OS registrations |
| `notify:removeBackground` | `notify.removeBackground` | Remove all background components and verify by re-query | — | `Result<…>` | per-user OS registrations |
| `notify:history` | `notify.history` | Notification history (category, time, outcome) | { days } | `Result<…>` | none |
| `notify:clearHistory` | `notify.clearHistory` | Clear notification history | — | `Result<…>` | notify-state.sqlite write |
| `notify:preview` | `notify.preview` | Exact text a category would show | { category, settings } | `Result<…>` | none |
| `notify:pause` | `notify.pause` | Pause/resume all notifications | { duration } | `Result<…>` | notify-state.sqlite write |
| `notify:itemControls` | `notify.itemControls` | Per-item mute/snooze state and reminders | { itemId } | `Result<…>` | none |
| `notify:setItemMute` | `notify.setItemMute` | Mute/unmute reminders for an item | { itemId, muted } | `Result<…>` | notify-state.sqlite write |
| `notify:snoozeItem` | `notify.snoozeItem` | Snooze reminders for an item | { itemId, duration } | `Result<…>` | notify-state.sqlite write |
| `reminders:list` | `reminders.list` | Custom reminders (optionally for one item) | { itemId } | `Result<…>` | none |
| `reminders:save` | `reminders.save` | Create/edit a custom reminder (structured repeat rule) | { id, itemId, message, kind, date, time, rule, enabled } | `Result<…>` | DB write |
| `reminders:delete` | `reminders.remove` | Delete a custom reminder | { id } | `Result<…>` | DB write |
| `reminders:setEnabled` | `reminders.setEnabled` | Enable/disable a custom reminder | { id, enabled } | `Result<…>` | DB write |
| `quick:act` | `quick.act` | One-tap progress/status action (Simple Mode) with undo token | { itemId, action, value } | `Result<…>` | DB write (logged in Recent changes) |
| `quick:undo` | `quick.undo` | Undo a one-tap action | { token } | `Result<…>` | DB write |
| `quick:omnibox` | `quick.omnibox` | Search the library for the omnibox | { text } | `Result<…>` | none |
| `trash:list` | `trash.list` | Recently deleted items with purge dates | — | `Result<…>` | none |
| `trash:restore` | `trash.restore` | Restore items from Recently deleted | { ids } | `Result<…>` | DB write |
| `trash:purge` | `trash.purge` | Delete selected trashed items permanently (confirmed in UI) | { ids } | `Result<…>` | DB write |
| `trash:empty` | `trash.empty` | Empty Recently deleted (count must match the confirmed count) | { confirmCount } | `Result<…>` | DB write |
| `changes:list` | `changes.list` | Recent changes log (no notes text) | { limit } | `Result<…>` | none |
| `changes:undo` | `changes.undo` | Undo one logged change if unchanged since | { id } | `Result<…>` | DB write |
| `changes:undoBatch` | `changes.undoBatch` | Undo a bulk/rule/triage batch | { batchId } | `Result<…>` | DB write |
| `changes:clear` | `changes.clear` | Clear the change log | — | `Result<…>` | DB write |
| `extras:forItem` | `extras.forItem` | Next step, checklist, loans, recommender for an item | { itemId } | `Result<…>` | none |
| `extras:setNextStep` | `extras.setNextStep` | Set/clear the Next step line | { itemId, text, spoiler } | `Result<…>` | DB write |
| `extras:checklist` | `extras.checklist` | Add/edit/check/move/delete a checklist entry | discriminated union | `Result<…>` | DB write |
| `extras:loans` | `extras.loans` | Loans (lent / borrowed) | { openOnly } | `Result<…>` | none |
| `extras:saveLoan` | `extras.saveLoan` | Create/edit a loan (person name stored locally) | { id, itemId, person, direction, loanedOn, dueOn, returnedOn, note } | `Result<…>` | DB write |
| `extras:deleteLoan` | `extras.deleteLoan` | Delete a loan | { id } | `Result<…>` | DB write |
| `extras:setRecommender` | `extras.setRecommender` | Set/clear Recommended by | { itemId, person, note, recommendedOn } | `Result<…>` | DB write |
| `extras:people` | `extras.people` | People with loan/recommendation counts | — | `Result<…>` | none |
| `extras:peopleNames` | `extras.peopleNames` | Autocomplete names | — | `Result<…>` | none |
| `extras:renamePerson` | `extras.renamePerson` | Rename (merges on clash) | { id, name } | `Result<…>` | DB write |
| `extras:mergePeople` | `extras.mergePeople` | Merge two people | { fromId, intoId } | `Result<…>` | DB write |
| `extras:forgetPerson` | `extras.forgetPerson` | Anonymize a person everywhere | { id } | `Result<…>` | DB write |
| `extras:recommendedBy` | `extras.recommendedBy` | Items recommended by a person | { id } | `Result<…>` | none |
| `extras:journal` | `extras.journal` | Journal entries of an item | { itemId } | `Result<…>` | none |
| `extras:saveJournal` | `extras.saveJournal` | Create/edit a journal entry (FTS indexed) | { id, itemId, entryDate, body, progressLabel, spoiler } | `Result<…>` | DB write |
| `extras:deleteJournal` | `extras.deleteJournal` | Delete a journal entry | { id } | `Result<…>` | DB write |
| `extras:searchJournal` | `extras.searchJournal` | Local full-text search over journal entries | { text } | `Result<…>` | none |
| `extras:skipEpisodes` | `extras.skipEpisodes` | Mark episodes skipped / not skipped | { itemId, episodeIds, skipped } | `Result<…>` | DB write |
| `extras:ratingPrompt` | `extras.ratingPrompt` | Save the quick rating prompt (rating, note, moods) | { itemId, rating, note, moodIds } | `Result<…>` | DB write |
| `views:list` | `views.list` | Saved views | — | `Result<…>` | none |
| `views:save` | `views.save` | Create/edit a saved view (validated query) | { id, name, query, viewMode, pinned } | `Result<…>` | DB write |
| `views:duplicate` | `views.duplicate` | Duplicate a view | { id } | `Result<…>` | DB write |
| `views:delete` | `views.remove` | Delete a view (confirmed in UI) | { id } | `Result<…>` | DB write |
| `views:move` | `views.move` | Reorder views | { id, direction } | `Result<…>` | DB write |
| `views:starters` | `views.starters` | Starter view suggestions (not auto-created) | — | `Result<…>` | none |
| `views:export` | `views.exportFile` | Export a view as .mpview.json | { id } | `Result<…>` | save dialog → file write |
| `views:import` | `views.importFile` | Import a validated .mpview.json (64 KB cap) | — | `Result<…>` | open dialog → DB write |
| `templates:list` | `templates.list` | Item templates | — | `Result<…>` | none |
| `templates:save` | `templates.save` | Create/edit a template (validated body) | { id, name, body } | `Result<…>` | DB write |
| `templates:duplicate` | `templates.duplicate` | Duplicate a template | { id } | `Result<…>` | DB write |
| `templates:delete` | `templates.remove` | Delete a template (items keep their data) | { id } | `Result<…>` | DB write |
| `templates:starters` | `templates.starters` | Starter templates (user-accepted) | — | `Result<…>` | none |
| `templates:export` | `templates.exportFile` | Export a template as .mptemplate.json | { id } | `Result<…>` | save dialog → file write |
| `templates:import` | `templates.importFile` | Import a validated .mptemplate.json (64 KB cap) | — | `Result<…>` | open dialog → DB write |
| `timeGoals:list` | `timeGoals.list` | Time-based goals with progress and pace | { includeArchived } | `Result<…>` | none |
| `timeGoals:save` | `timeGoals.save` | Create/edit a time goal | { id, title, targetMinutes, period, mediaType, listId, moodId } | `Result<…>` | DB write |
| `timeGoals:archive` | `timeGoals.archive` | Archive/unarchive a time goal | { id, archived } | `Result<…>` | DB write |
| `timeGoals:delete` | `timeGoals.remove` | Delete a time goal | { id } | `Result<…>` | DB write |
| `wall:items` | `wall.items` | Completed items for the cover wall | { year, type, sort } | `Result<…>` | none |
| `wall:years` | `wall.years` | Years with completed items | — | `Result<…>` | none |
| `wall:savePng` | `wall.savePng` | Capture the cover wall as PNG | { rect } | `Result<…>` | save dialog → file write |
| `paste:parse` | `paste.parse` | Parse a pasted list (no network) | { text, defaultType } | `Result<…>` | none |
| `paste:match` | `paste.match` | Look up parsed lines one at a time (rate-limited) | { token, lineIds } | `Result<…>` | provider HTTP |
| `paste:apply` | `paste.apply` | Import confirmed lines as one undoable batch | { token, decisions, status } | `Result<…>` | DB write; provider HTTP |
| `queue:add` | `queue.add` | Add an item offline; queue its lookup | { title, type, year } | `Result<…>` | DB write |
| `queue:list` | `queue.list` | Offline lookup queue | — | `Result<…>` | none |
| `queue:process` | `queue.process` | Retry queued lookups now | — | `Result<…>` | provider HTTP; DB write |
| `queue:retry` | `queue.retry` | Retry one queued lookup | { id } | `Result<…>` | DB write |
| `queue:cancel` | `queue.cancel` | Cancel a queued lookup (item kept) | { id } | `Result<…>` | DB write |
| `queue:apply` | `queue.apply` | Apply a reviewed match (fills empty fields only) | { id, candidate } | `Result<…>` | provider HTTP; DB write |
| `checkup:run` | `checkup.run` | Read-only library diagnostics | — | `Result<…>` | none (records last check-up time) |
| `checkup:fix` | `checkup.fix` | Apply previewed fixes after a DB snapshot, in one transaction | { fixes } | `Result<…>` | DB snapshot + write; artwork gc |
| `checkup:exportReport` | `checkup.exportReport` | Save a redacted check-up report | — | `Result<…>` | save dialog → file write |
| `bulkEdit:preview` | `bulkEdit.preview` | Before/after counts and exceptions | { ids, change } | `Result<…>` | none |
| `bulkEdit:apply` | `bulkEdit.apply` | Apply bulk edit in one transaction (one undo batch) | { ids, change } | `Result<…>` | DB write |
| `rules:preview` | `rules.preview` | What the opt-in status rules would change now | — | `Result<…>` | none |
| `rules:run` | `rules.run` | Run opt-in rules (never deletes; one undo batch) | — | `Result<…>` | DB write |
| `triage:queue` | `triage.queue` | Items for triage | { source, id } | `Result<…>` | none |
| `triage:act` | `triage.act` | Apply a triage action; returns its undo | { itemId, action, snoozeDays } | `Result<…>` | DB write |
| `triage:undo` | `triage.undo` | Undo a triage action | { undo } | `Result<…>` | DB write |
| `backupCheck:current` | `backupCheck.current` | Same-drive / cloud / removable hints for the backup folder | — | `Result<…>` | stat of that folder only |
| `sharePage:preview` | `sharePage.preview` | Build the share page in memory | { title, source, fields, includeAdult, includeProviderArt } | `Result<…>` | none |
| `sharePage:save` | `sharePage.save` | Save the self-contained share page | { title, source, fields, includeAdult, includeProviderArt } | `Result<…>` | save dialog → file write |
| `backdrop:forItem` | `backdrop.forItem` | Backdrop palette/images for an item | { itemId } | `Result<…>` | may compute + cache a palette |
| `backdrop:setItemStyle` | `backdrop.setItemStyle` | Per-item backdrop style | { itemId, style } | `Result<…>` | DB write |
| `backdrop:storage` | `backdrop.storage` | Artwork cache size | — | `Result<…>` | none |
| `backdrop:clearCache` | `backdrop.clearCache` | Clear re-downloadable cached images (never user-selected/added) | — | `Result<…>` | file delete; DB write |
| `backdrop:enforceCap` | `backdrop.enforceCap` | Evict LRU cached images over the cap | — | `Result<…>` | file delete; DB write |
| `libraries:list` | `libraries.list` | Libraries | — | `Result<…>` | none |
| `libraries:create` | `libraries.create` | Create a library | { name } | `Result<…>` | folder + registry write |
| `libraries:rename` | `libraries.rename` | Rename a library | { id, name } | `Result<…>` | registry write |
| `libraries:duplicate` | `libraries.duplicate` | Copy a library (DB snapshot + artwork) | { id } | `Result<…>` | file copy |
| `libraries:delete` | `libraries.remove` | Delete a non-active library after a snapshot | { id } | `Result<…>` | file delete |
| `libraries:switch` | `libraries.switchTo` | Switch library (restarts the app) | { id } | `Result<…>` | registry write; relaunch |
| `linux:integrationStatus` | `linux.integrationStatus` | AppImage menu entry state (none/ok/moved/foreign) | — | `Result<…>` | reads ~/.local/share/applications |
| `linux:integrationPreview` | `linux.integrationPreview` | Exact files "Add to application menu" would write | — | `Result<…>` | none |
| `linux:integrationApply` | `linux.integrationApply` | Write/repair the per-user .desktop entry + icons (AppImage only, user-initiated) | — | `Result<…>` | file write under ~/.local/share; update-desktop-database/gtk-update-icon-cache |
| `linux:integrationRemove` | `linux.integrationRemove` | Remove exactly the files the menu integration wrote | — | `Result<…>` | file delete; cache refresh |
| `favorites:set` | `favorites.set` | Mark/unmark favorites | { ids, favorite } | `Result<…>` | DB write |
| `favorites:list` | `favorites.list` | Favorite items | — | `Result<…>` | none |
| `drops:reasons` | `drops.reasons` | Drop reason list | { includeArchived } | `Result<…>` | none |
| `drops:saveReason` | `drops.saveReason` | Create/rename a drop reason | { id, label } | `Result<…>` | DB write |
| `drops:archiveReason` | `drops.archiveReason` | Archive/restore a drop reason (items keep it) | { id, archived } | `Result<…>` | DB write |
| `drops:forItem` | `drops.forItem` | An item's drop reasons + note | { itemId } | `Result<…>` | none |
| `drops:setForItems` | `drops.setForItems` | Set drop reasons for items | { ids, reasonIds, note } | `Result<…>` | DB write |
| `drops:stats` | `drops.stats` | Dropped items per reason | — | `Result<…>` | none |
| `waiting:get` | `waiting.get` | "Waiting for more" flag | { itemId } | `Result<…>` | none |
| `waiting:set` | `waiting.set` | Set the flag (status unchanged) | { itemId, kind, expectedDate } | `Result<…>` | DB write |
| `waiting:clear` | `waiting.clear` | Clear the flag | { itemId } | `Result<…>` | DB write |
| `waiting:acknowledge` | `waiting.acknowledge` | Accept new content as the new baseline | { itemId } | `Result<…>` | DB write |
| `waiting:list` | `waiting.list` | Flagged items | — | `Result<…>` | none |
| `insights:finishBy` | `insights.finishBy` | Finish-by range from recent pace | { itemId } | `Result<…>` | none |
| `insights:onThisDay` | `insights.onThisDay` | Started/finished on this date in earlier years | — | `Result<…>` | none |
| `insights:weekend` | `insights.weekend` | Plan my weekend (seeded, local) | { blocks, types, moodId, manual, seed } | `Result<…>` | none |
| `limits:status` | `limits.status` | In-progress counts vs. soft limits | — | `Result<…>` | none |
| `limits:checkStart` | `limits.checkStart` | Would starting this item pass the soft limit? | { itemId } | `Result<…>` | none |
| `limits:inProgress` | `limits.inProgress` | In-progress items of a type ("Put another on hold…") | { type, excludeId } | `Result<…>` | none |
| `mdExport:chooseFolder` | `mdExport.chooseFolder` | Choose the Markdown export folder (token) | — | `Result<…>` | folder dialog |
| `mdExport:preview` | `mdExport.preview` | Files, size and name conflicts (nothing written) | { token, ids, layout, includeNotes, includeJournal, includeHighlights, includeSpoilers, includePrivate, copyArtwork } | `Result<…>` | reads folder listing |
| `mdExport:write` | `mdExport.write` | Write Markdown files (never overwrites: O_EXCL) | { token, ids, layout, includeNotes, includeJournal, includeHighlights, includeSpoilers, includePrivate, copyArtwork } | `Result<…>` | file write |
| `linkAdd:resolve` | `linkAdd.resolve` | Parse a pasted link and look up its id (the pasted URL is never fetched) | { text, typeHint } | `Result<…>` | provider API request (TMDB/Wikidata/Open Library) when needed |
| `aspects:list` | `aspects.list` | Sub-rating aspects per media type | { type, includeArchived } | `Result<…>` | none |
| `aspects:save` | `aspects.save` | Add or rename an aspect (max 6 active per type) | { type, id, name } | `Result<…>` | DB write |
| `aspects:reorder` | `aspects.reorder` | Reorder aspects | { type, ids } | `Result<…>` | DB write |
| `aspects:archive` | `aspects.archive` | Archive/restore an aspect (values kept) | { id, archived } | `Result<…>` | DB write |
| `aspects:usage` | `aspects.usage` | How many values an aspect has | { id } | `Result<…>` | none |
| `aspects:delete` | `aspects.remove` | Delete an aspect and its values | { id } | `Result<…>` | DB write |
| `aspects:forItem` | `aspects.forItem` | Aspect values for one run + suggestion | { itemId, runNumber } | `Result<…>` | none |
| `aspects:setForItem` | `aspects.setForItem` | Set/clear one aspect value | { itemId, runNumber, aspectId, value } | `Result<…>` | DB write |
| `aspects:stats` | `aspects.stats` | Aspect averages for Stats | — | `Result<…>` | none |
| `highlights:forItem` | `highlights.forItem` | Highlights of one item | { itemId } | `Result<…>` | none |
| `highlights:save` | `highlights.save` | Create/edit a highlight (text never logged) | { id, itemId, text, locationKind, locationValue, note, favorite, spoiler } | `Result<…>` | DB write |
| `highlights:setFavorite` | `highlights.setFavorite` | Star/unstar a highlight | { id, favorite } | `Result<…>` | DB write |
| `highlights:delete` | `highlights.remove` | Delete a highlight (returns it for Undo) | { id } | `Result<…>` | DB write |
| `highlights:restore` | `highlights.restore` | Undo a highlight delete | { id, itemId, runNumber, text, locationKind, locationValue, note, favorite, spoiler, shielded, createdAt, updatedAt } | `Result<…>` | DB write |
| `highlights:move` | `highlights.move` | Move highlights to another item | { ids, toItemId } | `Result<…>` | DB write |
| `highlights:search` | `highlights.search` | Search all highlights (FTS) | { text, types, favoritesOnly, itemId, from, to, offset, limit } | `Result<…>` | none |
| `highlights:random` | `highlights.random` | A random non-spoiler highlight for Home | { seed } | `Result<…>` | none |
| `highlights:copyText` | `highlights.copyText` | Highlights as Markdown/plain text for the clipboard | { ids, format, includeSpoilers } | `Result<…>` | none |
| `highlights:exportFile` | `highlights.exportFile` | Save highlights as Markdown/text | { ids, format, includeSpoilers } | `Result<…>` | save dialog → file write |
| `experience:options` | `experience.options` | Platforms/formats per media type | { type, includeArchived } | `Result<…>` | none |
| `experience:saveOption` | `experience.saveOption` | Add or rename a platform/format | { type, kind, id, name } | `Result<…>` | DB write |
| `experience:archiveOption` | `experience.archiveOption` | Archive/restore a platform/format | { id, archived } | `Result<…>` | DB write |
| `experience:reorderOptions` | `experience.reorderOptions` | Reorder platforms/formats | { type, kind, ids } | `Result<…>` | DB write |
| `experience:forItem` | `experience.forItem` | How I experienced one run | { itemId, runNumber } | `Result<…>` | none |
| `experience:setForItem` | `experience.setForItem` | Set platform/format/venue note for a run | { itemId, runNumber, platformId, formatId, venueNote } | `Result<…>` | DB write |
| `experience:stats` | `experience.stats` | Platform/format counts for Stats | { year } | `Result<…>` | none |
| `resume:get` | `resume.get` | Movie resume point | { itemId } | `Result<…>` | none |
| `resume:set` | `resume.set` | Save a resume point (+ status suggestion) | { itemId, seconds } | `Result<…>` | DB write |
| `resume:clear` | `resume.clear` | Start over (clears the resume point) | { itemId } | `Result<…>` | DB write |
| `gaps:forItem` | `gaps.forItem` | Episode/season/series gaps of an item | { itemId } | `Result<…>` | none |
| `gaps:dismiss` | `gaps.dismiss` | Dismiss or restore a gap | { itemId, key, dismissed } | `Result<…>` | DB write |
| `gaps:resolve` | `gaps.resolve` | Mark a gap watched or skipped | { itemId, key, action } | `Result<…>` | DB write |
| `gaps:review` | `gaps.review` | Items with open gaps | — | `Result<…>` | none |
| `airing:week` | `airing.week` | Cached airing schedule for a date range | { from, to, timeZone, types, inProgressOnly } | `Result<…>` | none |
| `airing:refresh` | `airing.refresh` | Refresh the airing cache | — | `Result<…>` | provider API requests (TVmaze; AniList/TMDB only if enabled) |
| `airing:markWatched` | `airing.markWatched` | Mark an aired episode watched | { itemId, season, episode } | `Result<…>` | DB write |
| `airing:exportIcs` | `airing.exportIcs` | Save the airing schedule as .ics | { from, to, timeZone } | `Result<…>` | save dialog → file write |
| `tags:list` | `tags.list` | Tags with counts | { sort, query } | `Result<…>` | none |
| `tags:suggest` | `tags.suggest` | Tag autocomplete | { query, exclude, limit } | `Result<…>` | none |
| `tags:planRename` | `tags.planRename` | Check a rename (collision → merge offer) | { id, name } | `Result<…>` | none |
| `tags:rename` | `tags.rename` | Rename a tag (undoable) | { id, name } | `Result<…>` | DB write |
| `tags:mergePreview` | `tags.mergePreview` | Preview a tag merge | { ids, survivorId } | `Result<…>` | none |
| `tags:merge` | `tags.merge` | Merge tags (undoable) | { ids, survivorId, newName } | `Result<…>` | DB write |
| `tags:delete` | `tags.remove` | Delete a tag (undoable) | { id } | `Result<…>` | DB write |
| `tags:unused` | `tags.unused` | Tags with no items | — | `Result<…>` | none |
| `tags:cleanupUnused` | `tags.cleanupUnused` | Delete unused tags (undoable) | — | `Result<…>` | DB write |
| `tags:bulk` | `tags.bulk` | Add/remove tags on many items (undoable) | { itemIds, add, remove } | `Result<…>` | DB write |
| `tags:undo` | `tags.undo` | Undo a tag operation (this session) | { token } | `Result<…>` | DB write |
| `shortcuts:exportFile` | `shortcuts.exportFile` | Save keyboard shortcuts (.mpkeys) | — | `Result<…>` | save dialog → file write |
| `shortcuts:importFile` | `shortcuts.importFile` | Read and validate a shortcut profile for preview | — | `Result<…>` | open dialog → file read (64 KB cap) |
<!-- IPC-TABLE:END -->


## Expansion Pack 2 additions

- **New keys:** MyAnimeList client ID, fanart.tv personal/project keys, SteamGridDB key. All are stored with `safeStorage` (like TMDB/IGDB) and sent only as request **headers** (`X-MAL-CLIENT-ID`, `client-key`/`api-key`, `Authorization: Bearer`), never in URLs, logs or exports.
- **Image fetching** is main-process only, with per-source host allowlists. Redirects are manual: at most 3 hops, same host or declared host only. Electron's `net.fetch` can't do manual redirects, so `src/main/electron-fetch.ts` uses `net.request` and its `redirect` event; this is verified in `tests/e2e/pack2.spec.ts`. Further limits: byte caps, header-based pixel caps before decoding, a magic-byte allowlist (SVG rejected), re-encoding to strip EXIF, and SHA-256 file names. The remote proxy (`maybepile-art://remote|preview`) applies the same magic-byte and dimension checks before passing bytes to the renderer.
- **The renderer never sees remote image URLs:** artwork candidates are 128-bit random tokens, mapped in main.
- **MAL XML import** rejects DOCTYPE/ENTITY declarations (XXE), decodes only built-in entities, and caps decompressed size (60 MB, checking the gzip ISIZE first) and entry count.
- **Share card PNGs** from the renderer are re-validated in main (magic bytes, dimensions, size) before being written through the save dialog.
- **E2E hook:** when `MAYBEPILE_E2E_HOOKS=1`, main exposes its HTTP client on a main-process global for the Playwright suite. The renderer can't reach main globals, and the variable is never set in normal use.
- **IPC:** 80 new channels, each with a strict Zod request schema validated in main. The table above is regenerated by `scripts/gen-ipc-docs.ts`, and the preload snapshot test was updated (additions only).
- **Sync folder:** the path comes only from main's native folder dialog. `settings:update` rejects the `sync` key. Logs of other devices are size-capped and validated line by line (Zod). Only file names matching `<uuid>.jsonl` are read, and only this device's own file is written (temp file + rename). A database snapshot is taken before every apply.

## 2.1 additions

**New IPC namespaces** (table above): `notify`, `reminders`, `quick`, `trash`, `changes`, `extras`, `views`,
`templates`, `timeGoals`, `wall`, `paste`, `queue`, `checkup`, `bulkEdit`, `rules`, `triage`, `backupCheck`,
`sharePage`, `backdrop`, `libraries`. Every request is a strict Zod object (snapshot + garbage-payload tests).
`settings:update` cannot change `notifications` (only `notify:apply`, which confirms and installs) or `window`.
Two push events, validated in the preload: `event:inAppNotification` (strings capped, UUID item id) and
`event:openItem` (UUID only).

**Protocol `maybepile://`** — allowlist in `src/notifications/protocol.ts`: `item/<uuid>`, `open`,
`action/snooze?target=&for=1h|tomorrow`, `action/mute?target=`; targets `item:<uuid>`, `reminder:<uuid>`,
`category:<known>`. Rejected: unknown hosts/paths/params, duplicate params, credentials, ports, fragments,
whitespace/control characters, > 300 chars. Threat model: any web page or file can launch the URL; the worst
outcome is a snoozed or muted reminder in `notify-state.sqlite` or the app focusing an item. Nothing can be
deleted, exported, revealed or changed in the library. Silent actions run in a separate short-lived process
with no window and no library access.

**Headless helper**: no window/renderer, no network (asserted with a throwing `fetch` stub in tests), library
opened read-only (`SQLITE_READONLY` on any write), strict arguments (only `--reminder-check`, `--dry-run`,
`--data-dir <absolute>`), hard timeout, redacted logs.

**Registration files** are generated from fixed templates; paths are validated (Windows: no quotes,
wildcards, redirection or control characters; Linux: absolute, no quotes, backslashes, backticks, `$`, `%`,
`..`) and refused otherwise; commands run with argument arrays (`execFile`, no shell, hidden window).

**Share page**: see features/share-page.md (escaping, `data:`-only images, CSP without scripts).
**Imported view/template files**: 64 KB cap, strict versioned schemas, whitelisted query fields only.
**Images (key-free sources)**: same pipeline as before — per-source host allowlist (`static.tvmaze.com`,
`upload.wikimedia.org`), https only, no cross-host redirects, size caps, magic-byte check, SVG rejected,
pixel caps, metadata stripped on re-encode. Unofficial image services are not used at all.
**Notification text** is built only from validated DB values, plain text, control/bidi characters stripped,
then escaped per channel (toast XML, GVariant strings, body markup when the daemon advertises it).

## 2.3 additions

- **Paste a link:** the pasted URL is parsed, never requested. Exact host allowlist (imdb.com,
  store.steampowered.com, anilist.co, myanimelist.net, kitsu.app/io, openlibrary.org, themoviedb.org,
  goodreads.com); https only; no credentials, ports or other schemes; ≤ 2048 characters; ids validated by
  strict patterns (ISBN check digits). Lookups go only to existing provider API hosts already on the
  outbound allowlist (TMDB, Wikidata, Open Library). Tested: no request ever targets the pasted host.
- **Markdown export:** folder chosen in main, referenced by token; exclusive-create writes; cross-platform
  filename sanitization; YAML scalars always double-quoted with escapes; Markdown structure characters
  in notes are escaped; spoiler and private fields opt-in.
- **Linux menu integration:** only for AppImage runs, only on explicit confirmation after a preview of the
  exact files; writes only under `$XDG_DATA_HOME`/`~/.local/share`; `Exec` escaped per the Desktop Entry
  spec, control characters refused; never touches a `.desktop` file it didn't create; commands run with
  argument arrays (no shell). deb/rpm maintainer scripts never touch per-user files.
- **Themes v2:** tuning values are validated numbers, clamped again when applied (24px / 12px floors),
  and applied with `setProperty` from a fixed name table — still no CSS text from files.
- New IPC channels are listed in the table above (regenerated by `scripts/gen-ipc-docs.ts`).

## 2.4 additions

- **New IPC channels** (aspects, highlights, experience, resume, gaps, airing, tags, shortcuts) are in
  the table above. Every request is validated with a strict Zod schema in main: id formats, integer
  ranges (rating 1–10, resume 0–86400 s, tag ids), text caps, and enums for location kinds, option
  kinds, sort orders and export formats.
- **Files:** highlight Markdown/text export, `.ics` export and shortcut export use the native save
  dialog run in main with atomic writes; the renderer never supplies a path. `.mpkeys.json` import:
  native open dialog, size checked with `stat` before reading (64 KB, else `TOO_LARGE`), BOM
  stripped, `JSON.parse` only (never evaluated), whitelisted command ids, `__proto__` and unknown keys
  ignored, chord syntax validated, reserved keys refused. The result is returned for preview and
  applied only through the validated `settings:update`.
- **Airing sources:** only documented API hosts that were already on the outbound allowlist
  (`api.tvmaze.com`, `graphql.anilist.co`, `api.themoviedb.org`); shared rate limiter; responses
  validated and size-limited before they are cached; episode titles capped at 300 characters. The
  cache holds only public schedule data and is never exported or backed up.
- **Privacy:** highlight text, notes, venue notes and aspect names are not logged and are kept out of
  notifications, share cards/pages and change-log text. The "Episode aired" notification follows the
  privacy level ("A new episode of something you follow has aired." at the private level).
- **Tag undo** snapshots stay in main-process memory for the session only (at most 20) and are
  addressed by random UUID tokens.

## 3.0 additions: the Tauri shell (Part 3)

The Tauri build is a preview; Electron stays the shipping build. Its threat model is the same
as above (local attacker with file access is out of scope; untrusted inputs are provider data,
imported files and anything the renderer sends), with these controls:

- **One entry point.**
  - The renderer can call `mp_call` only. The probe-only `compat_mode` and `compat_report` do
    nothing unless `MP_COMPAT_OUT` was set at startup.
  - Unknown channels get `VALIDATION`, payloads over 2 MiB get `TOO_LARGE`, and unported
    channels get a calm `INTERNAL` with a recovery hint.
  - No stack traces or paths appear in errors.
  - Tests: `src-tauri` `hostile_calls_get_structured_errors`, and the probe on both webviews.
- **Capabilities:**
  - windows `main` and `compat` only;
  - permissions `core:event:allow-listen` and `core:event:allow-unlisten`;
  - no fs, http, shell or opener plugin.
  - `cargo deny` bans `tauri-plugin-shell`.
- **CSP:** Electron's `PROD_CSP` plus `ipc:`, `http://ipc.localhost`, `maybepile-art:` and
  `http://maybepile-art.localhost`. There is no `unsafe-eval` or `unsafe-inline`, and no remote
  scripts, styles or frames.
- **Other hardening:**
  - `withGlobalTauri: false`;
  - `freezePrototype: true`, stricter than Electron;
  - the isolation pattern is not enabled yet (reason in migration/tauri-decisions.md §4.2).
- **Artwork scheme:**
  - read-only, `GET` only;
  - names are `^[0-9a-z.]{1,80}$` without `..`;
  - files come only from `<data>/artwork/`, served with `nosniff`;
  - any other host or path answers 404.

  Traversal, encoded slashes, uppercase, other hosts and POST are unit-tested.
- **Helper:**
  - `mp-helper` opens the library read-only and requires the exact schema version;
  - it never uses the network;
  - it delivers on Linux through `notify-send` with an argument array (no shell);
  - its error reasons are sanitized (`safe_reason`).
- **Supply chain:**
  - `deny.toml`: license allowlist, crates.io only, bans;
  - `cargo audit` in CI;
  - both lockfiles are committed.

  At release: deny ok; audit reports 0 vulnerabilities and 3 "unmaintained" warnings (zbus
  helpers, transitive).
- **Secrets:** not handled by the Tauri build yet. At cutover, keys move to the OS keychain
  (`keyring`). Electron `safeStorage` ciphertext is not migrated, so users re-enter keys once.
- **Fixed before release:** the Rust SQLite build moved from 3.50.2 to 3.54.1
  (RUSTSEC-2026-0459).

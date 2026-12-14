# Tauri migration: decisions (Part 3)

Every choice the prompt left open, with what was decided, why, and the alternatives considered.
The newest entries are at the bottom of each section. Status as of **3.0.0 (2026-12-13)**.

## 0. Where the migration stands

3.0.0 is a **strangler checkpoint**, not a cutover. These are done and tested:
- the renderer `Api` seam;
- the Tauri shell;
- the pure-logic core (`mp-core`);
- the database layer (`mp-db`);
- exactly-once notification claims (`mp-notify`);
- the skeleton of the native reminder helper (`mp-helper`).

The other 393 of 394 IPC channels, the providers, importers/exporters, backups and native
integrations still run in the TypeScript/Electron backend.

Per the cutover rule (§9), **Electron stays the shipping build**. The Tauri build is an
unsigned **preview** whose screens need data the Rust backend does not serve yet.
[parity-matrix.md](parity-matrix.md) lists every feature and its status.

**Version 3.0.0.** The maintainer asked for this release to be 3.0.0. The number marks the
start of the Rust/Tauri line. The app people download is still the Electron build, with no
user-visible change from 2.5.0 apart from the version.

## 1. Differences between the repo and the prompt's assumptions

| Prompt assumed | Repo has | Consequence |
| --- | --- | --- |
| `better-sqlite3` | `node:sqlite` (SQLite 3.54.1, built into Node 24+) | `rusqlite` 0.41 with `bundled` is the matching engine (also SQLite 3.54.1) |
| An auto-updater might exist | None | None is added (§5) |
| Printing / PDF export | None (Markdown export writes a file) | Nothing to port |
| The helper is a separate entry | On Windows, Task Scheduler runs the app exe with `--reminder-check`. On Linux, systemd runs Electron as Node (`ELECTRON_RUN_AS_NODE=1`) on `reminder-check.cjs` | `mp-helper` replaces both. The scheduler templates change at cutover |
| Golden vectors "TS↔Kotlin" | `tests/golden/*.json` (aspects, gaps, resume point, shortcuts, tags) | Consumed unchanged by `crates/mp-core/tests/golden.rs` |
| `docs/building.md` exists | It did not (packaging.md covered Electron) | Created; packaging.md links to it |

## 2. Architecture

**2.1 One validated command instead of 394 typed commands.**
- **Decision:** the renderer calls one Tauri command, `mp_call(channel, payload)`. Rust checks
  the channel against an allowlist generated from the renderer's own `API_SHAPE`
  (`src-tauri/channels.json`), caps the payload at 2 MiB, and dispatches to per-channel
  handlers. Each handler validates its input with serde plus explicit checks.
- **Why:** it is the exact shape of the Electron bridge (`buildApi(invoke)`), so the UI, its
  tests and its error handling stay unchanged, and channels can move to Rust one at a time. A
  channel that has not moved answers with a calm, structured `INTERNAL` error and a recovery
  hint ("not moved to the new app engine yet").
- **Alternatives:**
  - 394 `#[tauri::command]`s generated with `tauri-specta`: better per-command types, but a
    big-bang change to the UI wiring, revisited per channel as they are ported;
  - raw `invoke` in components: rejected; ESLint forbids `@tauri-apps/*` outside
    `src/renderer/api/tauri-api.ts` and the probe.

**2.2 Type generation direction (for now: TypeScript → Rust).**
- **Decision:** while the TypeScript backend is the source of truth, the generated artifacts flow
  from TypeScript into Rust:
  - `src-tauri/channels.json` from `API_SHAPE`;
  - `crates/mp-db/migrations/*` from `src/db/migrations`;
  - `crates/mp-notify/sql/state_v1.sql`;
  - `crates/mp-core/data/commands.json`.

  `npm run rust:data` writes them, and `tests/unit/rust-data.test.ts` fails CI if any is out of
  date.
- **Why:** the prompt asks for "TS types generated from Rust" to keep both sides in sync. With
  one Rust command and 393 TypeScript-served channels, the side that defines the contract today
  is TypeScript. Generating the other way now would invent a second source of truth.
- **Next:** as channels move, each Rust handler gets `serde` types exported with `ts-rs`. At
  cutover the direction flips and the staleness test checks the TypeScript side instead.

**2.3 Crates.**
- `mp-core` has no I/O and no Tauri (Android/UniFFI candidate; android-reuse.md).
- `mp-db` and `mp-notify` hold the SQLite access.
- `mp-helper` links only `mp-core`, `mp-db` and `mp-notify`.
- `mp-app` (src-tauri) is the thin shell.
- `mp-providers` and `mp-io` are **not created** yet: nothing in them would be wired to a
  caller, and creating empty crates would only look like progress.

**2.4 `#![forbid(unsafe_code)]`** is in every first-party crate (workspace lint
`unsafe_code = "forbid"`). `tauri::generate_context!` compiles under it. No exceptions were
needed.

## 3. Data compatibility

**3.1 Same schema, same files.** `mp-db` embeds the same nine migration files and checks the
same SHA-256 checksums (CRLF normalized) against `schema_migrations`. A database opened by
either implementation stays valid for the other. This is tested both ways:
- `npm run test:compat` builds empty, typical (60 items) and large (10,000 items) libraries with
  the real TypeScript services;
- Rust opens each read-only and read-write and compares schema dumps and per-table counts;
- Rust then creates a library, which TypeScript opens, migrates (no-op), checks, writes to and
  searches with FTS.

**3.2 SQLite engine version.**
- The first Rust build used `rusqlite` 0.37 (SQLite 3.50.2). `cargo deny` then flagged
  **RUSTSEC-2026-0459** (CVE-2026-119375: stale page-cache memory when a database is opened
  with a sibling `-wal` file of a different page size).
- **Decision:** upgrade to `rusqlite` 0.41.1 / `libsqlite3-sys` 0.39.1, which bundles
  **SQLite 3.54.1**, the same version as Node's `node:sqlite`. This removes the engine-version
  difference between the two backends. It needed no code changes, and all tests pass after the
  upgrade.
- Workspace `rust-version` is raised to 1.89 (the crate's minimum).

**3.3 Data location.** `mp_core::paths::resolve_data_location` reimplements
`src/main/portable.ts`, tested with the same cases:
- `MAYBEPILE_USER_DATA` override;
- `PORTABLE_EXECUTABLE_DIR` / `portable.flag` → `MaybePileData/`;
- unwritable portable folder → `MaybePile-Portable` with a notice;
- otherwise `<appData>/MaybePile`.

The shell passes Tauri's `config_dir()`, which is the same folder as Electron's
`app.getPath('appData')` on each OS:
- Windows: `%APPDATA%`;
- Linux: `$XDG_CONFIG_HOME` or `~/.config`;
- macOS: `~/Library/Application Support`.

Existing installs are therefore found in place. The identifier stays `app.maybepile.desktop`.

**3.4 Secrets.**
- Electron `safeStorage` ciphertext is **not** decrypted or migrated; Chromium's key handling is
  not a stable format.
- **Decision (for cutover):** keys move to the OS keychain through the `keyring` crate. On the
  first run of the Tauri build, Settings → Providers shows "Re-enter your API keys" for every
  provider whose encrypted key is present. Nothing else is lost, and keys were never in exports.
- On Linux without a Secret Service, the user chooses between session-only keys and an
  app-encrypted file with a passphrase they set, and the limits of each are stated. Plaintext is
  never stored silently.
- **Not built yet:** this is a cutover item.

**3.5 Pre-migration backup.** The existing TypeScript rule (back up before migrating; restore
and explain on failure) is the behavior to port. `mp_db::migrate` takes a `before_migrate` hook
for exactly this, and its tests cover failure rollback. Copying the file is wired at cutover.

## 4. Security

**4.1 CSP.** `tauri.conf.json` carries the Electron `PROD_CSP` directives. It adds only:
- `ipc:` and `http://ipc.localhost` (Tauri IPC);
- `maybepile-art:` and `http://maybepile-art.localhost` (artwork on WebKit and WebView2).

There is no `unsafe-eval` and no `unsafe-inline`; Tauri hashes its own injected scripts. The
real bundle and the probe run under it on both webviews.

**4.2 Isolation pattern: not enabled yet.**
- **Why:** the app loads one first-party bundle with no third-party scripts, `withGlobalTauri`
  is off, and the only reachable command is the allowlisted `mp_call` (plus `compat_mode` and
  `compat_report`, which do nothing outside probe mode).
- The isolation pattern adds an iframe hop that encrypts IPC between the page and core. Its main
  benefit is against compromised frontend dependencies tampering with IPC.
- **Revisit** when real write commands move to Rust; it is listed as a cutover item.

**4.3 `freezePrototype: true`.** This is on, which is stricter than Electron. It breaks axe-core
(a test tool), not the app; see webview-compat.md. Real-webview axe runs use a compile-time
`TAURI_CONFIG` override.

**4.4 Capabilities.** Two windows are known:
- `main`: the app;
- `compat`: the probe, which exists only when `MP_COMPAT_OUT` is set at startup.

Both get only `core:event:allow-listen` and `core:event:allow-unlisten`. There is **no shell
plugin**: `cargo deny` bans `tauri-plugin-shell`. There are no fs, http or opener plugins yet.

**4.5 Artwork scheme.**
- `GET` only.
- The name must match `^[0-9a-z.]{1,80}$` without `..`, the same rule as the artwork table's
  CHECK.
- Reads come only from `<data>/artwork/`, served with `nosniff`.
- Remote and preview proxies return 404 until the provider layer is in Rust.
- The handler accepts these forms:
  - `maybepile-art://file/<name>` (WebKitGTK, WKWebView);
  - `maybepile-art://localhost/file/<name>`, which is how wry passes
    `http://maybepile-art.localhost/file/<name>` from WebView2. This was found in the Windows
    probe run.

**4.6 Supply chain.**
- `deny.toml` holds an explicit license allowlist: MIT, MIT-0, Apache-2.0 (incl. LLVM
  exception), BSD-3-Clause, Zlib, Unicode-3.0, CC0-1.0, MPL-2.0, Unlicense, 0BSD.
- Our own unpublished PolyForm crates are skipped.
- Banned: `tauri-plugin-shell` and `openssl-sys`.
- Only the crates.io registry is allowed.
- `cargo audit` runs in CI too.
- Current state:
  - deny: advisories, bans, licenses and sources all ok;
  - audit: 0 vulnerabilities, 3 "unmaintained" warnings for `zbus_names`, `zvariant` and
    `zvariant_derive`, pulled in on Linux by Tauri's D-Bus stack. No fixed version exists yet.
    Tracked, not ignored.
- **MPL-2.0:** file-level copyleft. Servo's `cssparser` / `selectors` are used by Tauri's build
  tooling. Distribution is fine as long as their source stays available, which crates.io
  provides. `THIRD_PARTY_LICENSES-RUST.md` lists them.

## 5. Webview

**5.1** No feature the UI uses needed a fallback on WebKitGTK 2.50.6 or WebView2 159
(webview-compat.md).

**5.2 Drag and drop:** `disable_drag_drop_handler()` on the window, so HTML5 file and image
drops reach the page as in Electron. The trade-off is that Tauri's native drop paths are not
available, and the app does not use them.

**5.3 WebView2:**
- download bootstrapper by default;
- `offlineInstaller` or `fixedRuntime` documented for offline installs;
- NSIS `installMode: currentUser`, like Electron's per-user installer.

**5.4 Linux test-only environment variables:** `WEBKIT_DISABLE_SANDBOX_THIS_IS_DANGEROUS=1`
(containers lack user namespaces), `WEBKIT_DISABLE_COMPOSITING_MODE=1` and
`LIBGL_ALWAYS_SOFTWARE=1`. These are used by `scripts/tauri-probe.sh` and
`scripts/measure-shells.sh` only.

## 6. Testing strategy

- **Rust:**
  - unit tests per module;
  - the shared golden vectors, read from `tests/golden` unchanged;
  - proptest (2,000 cases each): resume-point round trip and parse bounds, tag
    normalization idempotence, shortcut binding fixed point, ISO time round trip;
  - a **differential corpus** of 36,000 seeded cases, 4,000 in each of 9 areas: resume-point
    parsing, resume-point formatting/summary/progress, aspect averages and suggestions, episode
    gaps, series gaps, tag cleaning/folding/keys, binding normalization, key-event chords,
    shortcut conflicts. TypeScript writes inputs and outputs, and Rust must match exactly. 0
    mismatches.
- **Cross-implementation tests:**
  - DB fixtures in both directions (§3.1);
  - notification claims are exclusive across TypeScript and Rust (a TypeScript claim blocks
    Rust, and the other way round);
  - a 6-process race on 300 keys yields exactly one winner per key.
- **E2E:**
  - `tauri-driver`/WebDriver is not used yet, because every Tauri screen beyond the frame needs
    unported data;
  - instead, the probe page runs inside the real webviews and boots the real bundle;
  - the UI keeps its jsdom tests against a mocked `Api` (`tests/ui/api-seam.test.tsx` covers the
    Tauri backend selection and event guards);
  - the Electron Playwright e2e suite remains the real-app e2e.

  `tauri-driver` e2e is a cutover item.

## 7. Packaging

- `tauri.conf.json` keeps the product name, identifier, file associations (`.mpbackup`,
  `.mptheme.json`, `.mplayout.json`) and a per-user NSIS installer.
- **Linux launcher integration.** `src-tauri/tauri.linux.conf.json` sets the Linux product
  name to `maybe-pile`, so the desktop file is `maybe-pile.desktop` (the same desktop id as
  Electron). It also installs:
  - a desktop entry from `src-tauri/linux/maybe-pile.desktop` (Name "Maybe Pile",
    `StartupWMClass=maybe-pile`, which matches the GTK window's WM_CLASS instance seen with
    `xprop`; Electron uses "Maybe Pile");
  - the full hicolor set (16 to 512 plus scalable SVG) and the `/usr/share/pixmaps` fallback;
  - cache-refresh maintainer scripts (`postinst.sh` / `postrm.sh`).

  `npm run verify:linux-packaging -- --dir <bundles> --shell tauri` passes 53 checks with 0
  failures; the only skip is the tar.gz, which is not produced.
- **Artifact names still differ:** Tauri produces `maybe-pile_3.0.0_amd64.deb`,
  `maybe-pile-3.0.0-1.x86_64.rpm` and `maybe-pile_3.0.0_amd64.AppImage`, where electron-builder
  produced `Maybe-Pile-3.0.0-amd64.deb` and so on. This needs a rename step in CI before cutover.
  On Windows the product name stays "Maybe Pile".
- Not reproduced yet:
  - the Linux `tar.gz` with install script;
  - the Windows portable ZIP honoring `MaybePileData/`;
  - `maybepile://` registration (needs the deep-link plugin).
- Icons are generated from `build/icon.png` with `tauri icon` into `src-tauri/icons/`.
- Nothing is signed or published. Signing needs, at cutover:
  - Windows: an Authenticode certificate (`bundle.windows.certificateThumbprint` or a signing
    command);
  - macOS: a Developer ID plus notarization credentials;
  - Linux: optional AppImage/GPG signing.

## 8. Measurements (Electron baseline vs Tauri, measured here on 2026-12-13)

Same machine and same version (3.0.0) for both. Raw files are in [evidence/](evidence/).

### Linux

Docker `mp-rust` image (Debian 12) on Windows 11 / WSL 2, Xvfb, software rendering; packages
built in the same image.

| Metric | Electron 45 | Tauri 2 | How |
| --- | --- | --- | --- |
| `.deb` | 97.2 MiB | **3.75 MiB** | file size |
| `.rpm` | 86.8 MiB | **3.75 MiB** | file size |
| AppImage | 121.1 MiB | **95.2 MiB** (bundles WebKitGTK + GTK) | file size |
| `tar.gz` | 115.5 MiB | not produced yet | file size |
| Installed size | 278.4 MiB (`linux-unpacked`) | **7.4 MiB** (deb `Installed-Size`: binary 6.5 MiB, license notices 0.6 MiB, icons, GStreamer asset plugin) + the system WebKitGTK, shared with other apps | `du -sb`, `dpkg-deb -I` |
| Idle memory after 60 s, fresh profile | 337.0 MiB PSS (6 processes; RSS 655.5) | **240.1 MiB PSS** (3 processes; RSS 407.3) | `scripts/measure-shells.sh`: PSS summed over the process tree |
| Cold start to the app frame (main navigation), median of 3 | 368 ms (777 / 368 / 343) | **266 ms** (554 / 266 / 227) | Electron: Playwright, launch → `nav[aria-label="Main"]`. Tauri: in-process, `run()` start → the same element |

### Windows

Host, Windows 11, WebView2 159. App Control on this machine blocks the release-profile build
script and electron-builder's uninstaller step, so both sides are **development builds** here.

| Metric | Electron 45 | Tauri 2 | How |
| --- | --- | --- | --- |
| Installer | ≥ 116.0 MiB (NSIS payload `maybe-pile-3.0.0-x64.nsis.7z`; the final installer step was blocked) | **4.30 MiB** NSIS, from the *debug* profile | file size |
| Idle memory after 60 s | 460.1 MiB working set / 252.5 MiB private (4 processes, `electron .`) | **404.3 / 176.3 MiB** (8 processes incl. WebView2, debug exe) | `scripts/measure-windows.ps1` |
| Cold start to the app frame, median of 3 | 445 ms (547 / 432 / 445, `electron .`) | **357 ms** (421 / 357 / 347, debug exe) | as above |

### Caveats

- The two startup timers differ:
  - Electron's includes Playwright attaching over CDP;
  - Tauri's starts in `main` and leaves out process exec and dynamic linking, a few ms.
- The finish line is the app frame, not the dashboard `<h1>`: the Tauri dashboard cannot load
  its data yet, so a later finish line would not be a fair comparison.
- The first-contentful-paint entry was not captured in Tauri: the probe reads it the moment the
  navigation exists, before the first paint.
- Software rendering in the container affects both shells equally.

### Not measurable yet

These need the backend in Rust:
- 10,000-item library scroll, filter and search latency in the real app (the probe's synthetic
  10,000-row scroll is in webview-compat.md);
- importing a 5,000-row CSV;
- backup and restore time;
- idle CPU and animation numbers for Tauri.

## 9. Cutover checklist (not started)

Electron is removed only when every parity row is "Ported & verified" or has a documented,
user-visible exception:
1. Port the 393 remaining channels, then `mp-providers`, `mp-io` and the reminder planner.
2. Build keyring secrets with the re-entry prompt.
3. Add the plugins: window-state, tray, menu, global-shortcut, dialog, opener, deep-link,
   autostart, notification.
4. Run `tauri-driver` e2e.
5. Run the upgrade test: Electron 3.0.0 data opened by the Tauri build, with settings, views,
   themes, shortcuts and reminders intact and keys prompting for re-entry.
6. Align artifact names, and produce the portable ZIP and the `tar.gz`.
7. Add a friendly message when the WebView2 runtime is missing.
8. Decide on the isolation pattern.
9. Sign the builds.
10. Rollback path: the last Electron release stays downloadable. The schema stays at v9 until a
    documented bump, so Electron can always open a Tauri-touched library.

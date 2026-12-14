# Electron surface inventory (Part 3, §2.1)

Every use of an Electron or Node API in the shipping 3.0.0 code, where it is, and its Tauri 2 /
Rust replacement. Written from the source on 2026-12-13 (`grep` over `src/`), before any porting.

The **Status** column says where each item stands in 3.0.0:
- **Done:** the replacement exists in `src-tauri` or the crates and is tested.
- **Planned:** the replacement is chosen but not built yet.

The parity matrix ([parity-matrix.md](parity-matrix.md)) tracks the user-visible features built
on top of these.

## Process model and IPC

| Electron / Node use | Where | Tauri 2 / Rust replacement | Status |
| --- | --- | --- | --- |
| `contextBridge.exposeInMainWorld('maybePile', …)` + `ipcRenderer.invoke` | `src/preload/preload.ts` | One `#[tauri::command] mp_call(channel, payload)`, wrapped by `createTauriApi()` in `src/renderer/api/tauri-api.ts` (the only module allowed to import `@tauri-apps/api`; enforced by ESLint) | Done (seam, allowlist and size cap); 1 of 394 channels served by Rust |
| `ipcMain.handle` for 394 channels, Zod validation | `src/main/main.ts`, `src/main/ipc/handlers*.ts`, `src/shared/ipc-schemas.ts` | `handle_call()` in `src-tauri/src/lib.rs`: channel allowlist generated from `API_SHAPE` (`src-tauri/channels.json`), 2 MiB payload cap, `Result<T>`-shaped JSON answers, serde + explicit checks per command | Done for `app:info`; Planned for the rest |
| `webContents.send` events (`menu:command`, `notifications:inApp`, `quick:capture`) | `main.ts`, `notify-electron.ts` | Tauri events through `listen()`, checked by the same guards as Electron (`src/shared/event-guards.ts`) | Done (frontend side); Planned (Rust emitters) |
| Headless `--reminder-check` (Task Scheduler runs the app exe; systemd runs Electron with `ELECTRON_RUN_AS_NODE=1` on `reminder-check.cjs`) | `main.ts` `HELPER_MODE`, `src/helper/reminder-check.ts`, `src/notifications/registration/templates.ts` | `crates/mp-helper`: native binary, read-only library, claims in `notify-state.sqlite` through `mp-notify`, no network, no webview | Partly done: arguments, exit codes, libraries list, read-only open, claim/deliver/mark and Linux `notify-send` delivery are built and tested. The reminder planner is not ported. |

## Windows, menus, tray, shortcuts

| Electron / Node use | Where | Replacement | Status |
| --- | --- | --- | --- |
| `BrowserWindow` + `secureWebPreferences` (contextIsolation, sandbox, no node, no webview tag) | `main.ts`, `src/main/security/policy.ts` | `WebviewWindowBuilder` in `setup()`. Tauri webviews never get Node. `withGlobalTauri: false`; capabilities per window (`src-tauri/capabilities/main.json`) | Done |
| Window bounds restore, display visibility check (`screen.getAllDisplays`) | `main.ts` `restoredBounds()` | `tauri-plugin-window-state` | Planned |
| `setWindowOpenHandler` deny, `will-navigate` block | `main.ts` | Tauri blocks navigation away from the app origin by default; `on_navigation` hook for anything else | Planned (default behavior only) |
| `Menu.buildFromTemplate` / `setApplicationMenu` | `main.ts` | `tauri::menu` | Planned |
| `Tray` (resident mode, GNOME/AppIndicator caveats) | `src/main/notify-electron.ts` | `tauri::tray` (`tray-icon` feature) | Planned |
| `globalShortcut` (Quick Capture, opt-in) | `src/main/quick-capture.ts` | `tauri-plugin-global-shortcut` | Planned |
| `app.requestSingleInstanceLock` + `second-instance` | `main.ts` | `tauri-plugin-single-instance`: focuses the main window | Done (focus only; argv forwarding for deep links Planned) |
| `webContents.capturePage` (share card / share image PNG) | `main.ts` `capturePng` | No Tauri API for this. Render the card to a `<canvas>` in the renderer, or use the webview's native snapshot per OS | Planned (decision in tauri-decisions.md) |

## OS integration

| Electron / Node use | Where | Replacement | Status |
| --- | --- | --- | --- |
| `Notification` | `notify-electron.ts` | `tauri-plugin-notification`. Helper: Windows toast (AUMID), Linux D-Bus with `notify-send` fallback | Linux `notify-send` from the helper: Done. The rest is Planned. |
| `app.setAppUserModelId`, `shell.writeShortcutLink` (Start Menu shortcut carrying the AUMID) | `main.ts` | NSIS installer creates the shortcut; the AUMID equals the identifier `app.maybepile.desktop` | Planned |
| `app.setDesktopName` (Linux `.desktop` match) | `main.ts` | Tauri deb/rpm/AppImage install `Maybe Pile.desktop`. The `desktop-entry` hint must match it | Planned (see linux-integration.md) |
| `app.setAsDefaultProtocolClient('maybepile')` | `notify-electron.ts` | `tauri-plugin-deep-link` with allowlisted actions | Planned |
| `app.setLoginItemSettings` (resident mode autostart) | `main.ts` | `tauri-plugin-autostart` | Planned |
| `powerMonitor` `resume` / `unlock-screen` | `main.ts` | `tao` window events, plus a timer check on wake | Planned |
| `net.isOnline` | `main.ts` | Rust: treat a failed request as offline (the offline queue already does this) | Planned |
| `dialog.showOpenDialog` / `showSaveDialog` / `showMessageBox` | `main.ts` | `tauri-plugin-dialog` | Planned |
| `shell.openExternal` (HTTPS allowlist, `checkOpenExternal`) | `main.ts`, `src/domain/links.ts` | `tauri-plugin-opener`, behind the same allowlist ported to Rust | Planned |
| `shell.openPath` (open data/backup folder) | `main.ts` | `tauri-plugin-opener` `open_path`, scoped to the data folder | Planned |
| `app.getPath`, portable detection (`MaybePileData/`, `MAYBEPILE_USER_DATA`) | `src/main/portable.ts` | `mp_core::paths::resolve_data_location`: the same rules, unit-tested; the shell feeds it `config_dir()` | Done |
| `safeStorage` (provider keys) | `main.ts`, `src/main/services/secrets-service.ts` | `keyring` crate. Existing ciphertext is not migrated: users re-enter keys (data-model.md, backup-and-transfer.md) | Planned |
| `nativeImage` (tray and notification icons) | `main.ts` | `tauri::image::Image` | Planned |
| Auto-update | none (never shipped) | None: no updater is added (§5) | Not applicable |
| Printing / PDF export | none (the Markdown export is a file) | None | Not applicable |
| `powerSaveBlocker`, `crashReporter`, `nativeTheme` | none | None | Not applicable |
| Clipboard (text and images) | renderer `navigator.clipboard` | The same web API in the webview (probe: `writeText`, `read` and `ClipboardItem` are available on WebKitGTK 2.50.6 and WebView2 159) | Done (webview) |
| Drag and drop of files and images | renderer `DataTransfer` | The same web API. Tauri's native file-drop handler is turned off for the main window so HTML5 drops reach the page (decision record) | Probe: synthetic `DataTransfer` works. A real OS drag needs a desktop: unverified |

## Protocols, CSP, network

| Electron / Node use | Where | Replacement | Status |
| --- | --- | --- | --- |
| `protocol.handle('app', …)` serving `dist/renderer` | `main.ts` | Tauri's built-in asset protocol (`tauri://localhost`, or `http://tauri.localhost` on WebView2) from `frontendDist` | Done |
| `protocol.handle('maybepile-art', …)`: read-only artwork; `file/`, `remote/`, `preview/` proxies | `main.ts`, `src/main/services/artwork-service.ts` | `register_uri_scheme_protocol("maybepile-art")`: `file/<name>` only (GET, name rule, no traversal, nosniff). Remote and preview need the Rust provider layer | `file/`: Done (unit tests + probe on both webviews). `remote/` and `preview/`: Planned |
| `session.webRequest.onHeadersReceived` adding `PROD_CSP`; `setPermissionRequestHandler` deny all | `main.ts`, `src/main/security/policy.ts` | `app.security.csp` in `tauri.conf.json` (the same directives plus the IPC and artwork origins); Tauri adds hashes for its own scripts | Done |
| `net.fetch` / `net.request` (provider HTTP, manual redirects for images) | `src/main/electron-fetch.ts`, `src/providers/*` | `crates/mp-providers` (not created yet): `reqwest` + rustls, HTTPS only, the same rate limiter and redirect rules | Planned |

## Node-only modules and processes

| Node use | Where | Replacement | Status |
| --- | --- | --- | --- |
| `node:sqlite` (`DatabaseSync`, SQLite 3.54.1) | `src/db/connection.ts`, `src/db/migrate.ts` | `rusqlite` 0.41 with `bundled` (SQLite 3.54.1), the same migration files (`crates/mp-db/migrations`, generated from `src/db/migrations`) | Done (open, pragmas, migrate, integrity; cross-tested both ways) |
| `node:fs` services (backups, imports, exports, artwork, logs, themes and layouts) | `src/main/services/*` | `crates/mp-io` (not created yet) | Planned |
| `node:child_process.execFile` (no shell; `schtasks`, `systemctl --user`, `notify-send`, PowerShell toast fallback) | `src/notifications/exec.ts`, `src/notifications/adapters/*`, `registration/installer.ts` | `std::process::Command` with argument arrays (no shell). Already used by `mp-helper` for `notify-send` | Partly done |
| `node:crypto` (SHA-256 checksums, ids) | `src/db/migrate.ts`, services | `sha2` crate (`mp-db` migration checksums: Done) | Partly done |
| `fflate` (zip in `.mpbackup`) | `src/main/services/backup-service.ts` | `zip` crate in `mp-io` | Planned |
| Native Node modules | none (`node:sqlite` is built in; no `better-sqlite3`) | n/a | n/a |

## Difference from the prompt's assumptions

- The app uses `node:sqlite`, not `better-sqlite3`.
- There is no auto-updater and no printing.
- The helper on Linux runs `reminder-check.cjs` with `ELECTRON_RUN_AS_NODE=1`, not the app
  binary.

These are recorded in [tauri-decisions.md](tauri-decisions.md) as well.

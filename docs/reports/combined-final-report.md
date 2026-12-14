# Combined final report: Parts 1–3 (2026-12-13)

## 1. Per part

| Part | Status | Commit / tag |
| --- | --- | --- |
| 1: Expansion Pack 3, richer tracking (2.4.0) | **done**, with small documented gaps (see [part-1-tracking.md](part-1-tracking.md): no list filter in Airing, no tag field in import preview) | `d5c8692`, tag `part-1-tracking` |
| 2: visual pass "paper and ink" (2.5.0) | **done** (sidebar items applied to the top bar; 7 motion items cut, with reasons; [part-2-visual.md](part-2-visual.md)) | `893a089`, tag `part-2-visual` |
| 3: Electron → Tauri 2 + Rust (3.0.0) | **partly done, by design.** Done and verified: the seam, the shell, core logic, the database, claims, packaging, CI and docs. Not done: the backend (1 of 394 channels in Rust). **No cutover:** Electron remains the shipping build ([part-3-tauri.md](part-3-tauri.md)) | the 3.0.0 commit, tag `part-3-tauri` |

## 2. Commands run on the final state, and results

| Command | Result |
| --- | --- |
| `npm run lint` | pass, 0 warnings |
| `npm run typecheck` | pass |
| `npx vitest run` | 40 files passed, 1 skipped; **1199 tests passed**, 2 skipped |
| `npm run build` | pass |
| `npx playwright test` (Electron, Debian 12 container + xvfb) | **6 passed** (smoke, Simple Mode, Pack 2, layout + axe, startup, visual) |
| `npm run format:check` | **fixed after release:** the 3.0.0 push failed `format:check` in CI on 65 files, most from 2.4.0/2.5.0 changes that had never run through CI (an earlier note here wrongly called this pre-existing; CI passed it at 2.3.x). `prettier --write .` fixed it; lint, typecheck, Vitest and the Rust golden tests pass after formatting |
| `cargo fmt --check`, `cargo clippy -D warnings`, `cargo test --workspace` | pass; 51 tests passed, 3 ignored (run separately below) |
| `npm run test:differential` / `npm run test:compat` | 36,000 cases with 0 mismatches / pass both directions |
| `cargo deny check` / `cargo audit` | ok / 0 vulnerabilities, 3 unmaintained warnings |
| Host-OS package (Windows) | Tauri NSIS 4.30 MiB (debug profile; the release profile and electron-builder's NSIS step are blocked by App Control here). Electron Windows payload built (116.0 MiB) |
| Linux packages | Electron 3.0.0 deb/rpm/AppImage/tar.gz (strict verifier: 70/0/0); Tauri deb/rpm/AppImage (verifier: 53/0/1) |

## 3. Verification matrix across all parts

✅ = run here and passed; ⚠️ = not verified here.

| Area | Automated tests | Real app here | Needs a real desktop / webview / live service |
| --- | --- | --- | --- |
| Part 1 tracking features (sub-ratings, highlights, experience, resume point, gaps, airing, tag manager, shortcuts) | ✅ unit + integration + UI/axe | ✅ Electron e2e (smoke) | ⚠️ live TVmaze/AniList/TMDB airing (fixtures only); ⚠️ closed-app "Episode aired" via the OS scheduler; ⚠️ macOS ⌘ mapping; ⚠️ some panels not UI-tested (part-1 §4) |
| Part 2 visual pass (tokens, themes, accents, fonts, motion, illustrations) | ✅ contrast for every theme × accent, font budget, UI | ✅ Electron e2e visual (screenshots, offline fonts, idle, frame times) | ⚠️ screen reader, 200% zoom / 320 px reflow; ⚠️ confetti in a real window; ⚠️ idle CPU % |
| Part 3 core logic, database, claims | ✅ golden, proptest, differential, cross-engine | ✅ | — |
| Part 3 shell and webviews | ✅ hostile-IPC and artwork tests | ✅ real bundle on WebKitGTK 2.50.6 and WebView2 159 | ⚠️ macOS WKWebView; ⚠️ real drag-and-drop and clipboard image paste |
| Part 3 packaging | ✅ Linux launcher verifier | ✅ bundles built | ⚠️ menus on GNOME/KDE; ⚠️ Windows release build, install and signing |
| Part 3 backend features (393 channels, providers, imports, backups, native integrations) | ⚠️ not ported | ⚠️ | ⚠️ |
| Windows / macOS Electron windows | — | ⚠️ e2e ran on Linux only | ⚠️ |

## 4. Parity confirmation

- **In the shipping build (Electron 3.0.0), every Part 1 and Part 2 feature works.** That is
  confirmed by the unchanged test suites above.
- **After the Tauri migration, they do not yet.** The migration is not complete, so it is not
  the shipping build.
- [parity-matrix.md](../migration/parity-matrix.md) lists every feature, setting, table, file
  format and visual element with its Tauri status:
  - **Ported & verified:** the shell, schema, claims, fonts and CSS features.
  - **Logic ported:** resume points, gaps, tags, aspects and shortcuts.
  - **Not ported:** every data-backed screen, with the reason given for each row.
- **Exceptions:** none are silent. The cutover is blocked until the matrix is complete.

## 5. User-visible changes in the final build

- **3.0.0, as shipped (Electron):**
  - the version number;
  - About shows the right engine details (unchanged on Electron);
  - the What's new note explains the coming engine change.

  Everything else is as in 2.5.0, including all Part 1 and Part 2 features.
- **When the Tauri engine becomes the app:**
  - a much smaller download;
  - **API keys must be re-entered once** (Electron's encrypted keys cannot be read by the new
    engine; they were never in exports);
  - nothing else should look different.

## 6. Measured results

| | Electron | Tauri |
| --- | --- | --- |
| Linux deb / AppImage | 97.2 / 121.1 MiB | **3.75 / 95.2 MiB** |
| Linux installed | 278.4 MiB | **7.4 MiB** + system WebKitGTK |
| Linux idle memory, 60 s (PSS) | 337.0 MiB | **240.1 MiB** |
| Linux start to app frame (median) | 368 ms | **266 ms** |
| Windows installer | ≥ 116.0 MiB | **4.30 MiB** (debug) |
| Windows idle memory (private) | 252.5 MiB | **176.3 MiB** (debug) |
| Windows start to app frame (median) | 445 ms | **357 ms** (debug) |
| Animation frame times (Part 2, Electron, xvfb) | p95 ≤ 16.8 ms, no dropped frames | not measured (screens need data) |
| Synthetic 10,000-row scroll (probe) | — | p95 17 ms (WebKitGTK), 5.1 ms (WebView2) |
| Idle CPU % | not measured (no meaningful per-process figure in the container) | not measured |
| Library performance (10k scroll/filter/search, 5k CSV import, backup/restore) | not re-measured in Part 3 (`npm run bench` exists for the Electron backend) | **not measurable**: the backend is not ported |

Method and caveats are in [tauri-decisions.md](../migration/tauri-decisions.md) §8. In short:
the startup timers differ slightly, the Windows figures are development builds, and the
container uses software rendering.

## 7. Risks, open questions and next steps

**Risks:**
- The migration is mostly ahead: 393 channels, providers, `mp-io`, secrets, native
  integrations and the helper planner.
- System webviews change with the OS.
- macOS was not tested.
- Windows release builds could not be made on this machine (App Control).
- `format:check` failed in CI on the first push (fixed in a follow-up commit).
- The new Rust and Tauri bundle CI jobs passed on GitHub (Linux, macOS, Windows).

**Open questions for the maintainer:**
- **Signing:** who holds the Authenticode certificate and the Apple Developer ID?
- **Isolation pattern:** enable it at cutover or not?
- **Artifact names:** keep the Electron-style names (needs a CI rename step)?

**Next steps:**
- Port channels area by area, with `ts-rs` types.
- Then `mp-io` with cross-engine `.mpbackup` round trips.
- Then keyring and key re-entry.
- Then the plugins, `tauri-driver` e2e and the helper planner.
- Then the upgrade test, signing and the cutover.
- Separately: UniFFI for Android (`mp-core`).

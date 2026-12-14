# Building Maybe Pile

Two builds live in this repository:
- **the Electron app**, which is the one that ships;
- **the Rust/Tauri engine**, a preview (Part 3, see [migration/](migration/tauri-decisions.md)).

For installers, signing and what each package does, see [packaging.md](packaging.md).

## Prerequisites

| | Windows | Linux | macOS |
| --- | --- | --- | --- |
| Node.js 22.12+ (24 LTS recommended, `.nvmrc`), npm 10+ | ✓ | ✓ | ✓ |
| **For the Rust/Tauri engine only:** | | | |
| Rust 1.89+ via rustup, with `rustfmt` and `clippy` | ✓ | ✓ | ✓ |
| C/C++ toolchain | Visual Studio 2022 Build Tools, "Desktop development with C++" (MSVC + Windows SDK) | `build-essential` (or your distribution's equivalent) | Xcode Command Line Tools |
| Web view (development) | WebView2 runtime (built into Windows 11; Evergreen installer otherwise) | `libwebkit2gtk-4.1-dev libsoup-3.0-dev libayatana-appindicator3-dev librsvg2-dev` (Debian/Ubuntu names; Fedora: `webkit2gtk4.1-devel libsoup3-devel libappindicator-gtk3-devel librsvg2-devel`) | WKWebView (built in) |
| Optional checks | | `cargo-deny`, `cargo-audit` (prebuilt releases, or `cargo install --locked`) | |

SQLite is compiled in by `rusqlite`'s `bundled` feature (SQLite 3.54.1); no system SQLite is
needed. The Electron app uses Node's built-in `node:sqlite`, which is the same version.

## Electron app

```bash
npm ci
npm run build          # main + renderer
npm start              # build + launch
npm run dist:linux     # or dist:win / dist:mac: installers (see packaging.md)
```

## Rust workspace and Tauri engine

```bash
npm run rust:data            # regenerate the files Rust embeds (migrations, channels, commands)
npm run build:renderer       # Tauri embeds dist/renderer at compile time
npm run rust:check           # cargo fmt --check, clippy -D warnings, cargo test --workspace
npm run test:differential    # TypeScript vs Rust on 36,000 generated cases
npm run test:compat          # libraries and claims across both engines
npm run tauri:build          # release bundles for this OS (runs build:renderer first)
npm run licenses:rust        # regenerate THIRD_PARTY_LICENSES-RUST.md
cargo deny check && cargo audit
```

| Output | Where |
| --- | --- |
| Linux deb / rpm / AppImage | `target/release/bundle/{deb,rpm,appimage}/` |
| Windows NSIS installer | `target/release/bundle/nsis/` |
| Shell binary | `target/release/maybe-pile` (`.exe`) |

### Webview compatibility probe

```bash
MP_COMPAT=1 npm run build:renderer   # adds compat.html (never in release builds)
npm run tauri:probe                  # Linux: builds, runs under Xvfb, writes target/compat/webview-linux.json
```

On Windows, build with `cargo build -p mp-app --features custom-protocol` and run
`target\debug\maybe-pile.exe` with these variables set:
- `MP_COMPAT_OUT=<file>`;
- `MP_COMPAT_EXIT=1`;
- optionally `MP_COMPAT_MODE=startup`, for startup timing only.

To run axe in the real webview, add `TAURI_CONFIG={"app":{"security":{"freezePrototype":false}}}`
for that build only (see migration/webview-compat.md).

### Measurements

- `scripts/measure-shells.sh` (Linux, in the container, as an unprivileged user) and
  `scripts/measure-windows.ps1` measure idle memory and startup for both shells.
- `tests/e2e/startup.spec.ts` accepts `MP_ELECTRON_EXE` (packaged Electron) and
  `MP_STARTUP_SELECTOR` (finish line).
- Results are in [migration/tauri-decisions.md](migration/tauri-decisions.md) §8.

## This development machine (Windows with App Control)

Windows App Control sometimes blocks freshly built unsigned binaries ("os error 4551"). This
has hit cargo build scripts, test binaries, release builds and electron-builder's uninstaller
step. When that happens, use the Linux container:

```bash
bash scripts/cargo-docker.sh "test --workspace"        # any cargo command
bash scripts/cargo-docker.sh --sh "npm run tauri:probe" # any command in the same image
```

The `mp-rust` image is Debian 12 with Node 24, Rust stable, WebKitGTK 4.1 development files,
Xvfb and dbus. Cargo caches live in the Docker volumes `mp-cargo-registry` and
`mp-cargo-target`.

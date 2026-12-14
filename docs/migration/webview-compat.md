# Webview compatibility (Part 3, §2.3 and §6)

Electron ships one Chromium. Tauri uses the system webview:
- WebKitGTK on Linux;
- WebView2 (Edge/Chromium) on Windows;
- WKWebView on macOS.

This page records what the Maybe Pile UI needs from the webview, and what the probe saw in real
runs on 2026-12-13.

## How it was tested

`src/renderer/compat.html` + `src/renderer/compat/compat.ts` is a probe page. It is built only
with `MP_COMPAT=1`, so it never ships. When `MP_COMPAT_OUT` is set, the Tauri shell opens it
instead of the app. It then:
1. checks the CSS, JS and DOM features below, the bundled fonts and the artwork scheme;
2. scrolls a 10,000-row virtualized list and records frame times;
3. runs axe-core on a sample of real components;
4. boots the **real React bundle** through the Tauri `Api` (`app:info` answers from Rust; an
   unknown channel is refused);
5. sends everything to Rust (`compat_report`), which writes JSON.

Raw reports are in [evidence/](evidence/).

| Run | Webview | Machine | Command |
| --- | --- | --- | --- |
| Linux | WebKitGTK **2.50.6** (Debian 12 package) | Docker `mp-rust` image on Windows 11 / WSL 2, Xvfb, software rendering | `MP_COMPAT=1 npm run build:renderer && npm run tauri:probe` (in the image) |
| Windows | WebView2 **159.0.4402.55** (Edge 159) | Windows 11 host, real display | `MP_COMPAT=1 vite build`, `cargo build -p mp-app --features custom-protocol`, then run `target\debug\maybe-pile.exe` with `MP_COMPAT_OUT`/`MP_COMPAT_EXIT=1` |
| macOS | WKWebView | not available here | **unverified** |

The Linux run disables WebKit's bubblewrap sandbox, because containers have no user
namespaces. It also uses software GL and no compositing (`WEBKIT_DISABLE_*`,
`LIBGL_ALWAYS_SOFTWARE`). These are test-environment settings only; release builds never set
them.

## Matrix

Key: ✅ = passed in a real run here; ⚠️ = works with a caveat, or only partly verifiable here;
❌ = failed.

| Feature the UI uses | WebKitGTK 2.50.6 | WebView2 159 | macOS | Notes and fallback |
| --- | --- | --- | --- | --- |
| CSS custom properties / design tokens applied | ✅ | ✅ | unverified | `--dur-base` resolved from the real stylesheet |
| `backdrop-filter` (unprefixed) | ✅ | ✅ | unverified | Checked because the prompt lists it. The current stylesheets do not use it: the Part 2 "paper and ink" pass uses solid surfaces and scrims, so no fallback is needed |
| Container queries | ✅ | ✅ | unverified | |
| `:has()` | ✅ | ✅ | unverified | |
| `color-mix()` | ✅ | ✅ | unverified | |
| `aspect-ratio`, `scrollbar-gutter`, `text-wrap: balance`, `font-variation-settings` | ✅ | ✅ | unverified | |
| View transitions (`view-transition-name`, `startViewTransition`) | ✅ | ✅ | unverified | The app already feature-detects them |
| Bundled fonts: MP Fraunces (SOFT axis), MP Figtree | ✅ | ✅ | unverified | Loaded from `font-src 'self'` under the strict CSP |
| Dyslexia-friendly font stack | ⚠️ | ✅ (uses Verdana) | unverified | The font is not bundled (simple-mode.md), so the first installed font of the stack is used, as in Electron. The container has none of them, so it used generic sans-serif. A desktop with any of the stack's fonts behaves like Windows |
| `prefers-reduced-motion`, `prefers-color-scheme`, `prefers-contrast`, `forced-colors` media | ✅ | ✅ | unverified | The queries are supported; Windows reported `dark=true` from the OS setting |
| 10,000-row virtualized list, scroll frame times (240 frames) | ✅ p50 16 ms, p95 17 ms, max 68 ms | ✅ p50 5 ms, p95 5.1 ms, max 120 ms | unverified | Linux holds 60 fps vsync even with software rendering. One slow frame on each, at the first scroll |
| `maybepile-art://file/<name>` artwork scheme | ✅ `maybepile-art://file/…` | ✅ `http://maybepile-art.localhost/file/…` | unverified | **Fixed during the spike:** WebView2 requests reach the handler as `maybepile-art://localhost/file/…`, which the first handler refused. Unit tests cover all three forms |
| Artwork scheme refuses traversal | ✅ | ✅ | unverified | Also unit-tested (`..`, `%2F`, uppercase, other hosts, POST) |
| `<dialog>` `showModal()` opens modally and moves focus inside | ✅ | ✅ | unverified | |
| Clipboard API (`writeText`, `read`, `ClipboardItem`) | ⚠️ | ⚠️ | unverified | The APIs exist on both. Pasting a real image from the OS needs a person at a desktop: **unverified** |
| Drag and drop of files and images | ⚠️ | ⚠️ | unverified | A synthetic `DataTransfer` with a `File` works. Tauri's native drop handler is turned off for the window (`disable_drag_drop_handler`) so HTML5 drops reach the page as in Electron. A real drag from the file manager is **unverified** |
| axe-core on real components | ❌ with `freezePrototype` · ✅ without | ❌ with `freezePrototype` · ✅ without | unverified | See below |
| JS: `structuredClone`, `findLast`/`toSorted`, `Object.groupBy`, `Promise.withResolvers`, `Intl.Segmenter`, `ResizeObserver`, `IntersectionObserver` | ✅ | ✅ | unverified | The bundle targets `chrome130` syntax; WebKitGTK 2.50 runs it unchanged |
| Real React bundle renders through the Tauri `Api` | ✅ (first render 153 ms after import) | ✅ (162 ms) | unverified | The app frame and navigation render. Screens that need data show the calm "not moved yet" error, because only `app:info` is served by Rust |
| IPC: `mp_call` answers, unknown channel refused with `VALIDATION` | ✅ | ✅ | unverified | |

### axe-core and `freezePrototype`

`tauri.conf.json` sets `app.security.freezePrototype: true`, which freezes `Object.prototype`.
Electron never did this. axe-core's bundled color library assigns `toString` onto its own
objects, which fails on frozen built-ins on both webviews:
- WebKitGTK: "Attempted to assign to readonly property";
- WebView2: "Cannot assign to read only property 'toString'".

The app bundle itself runs fine with the freeze on: the real React app renders, and every other
check passes.

To still get a real-webview axe result, the probe was rebuilt with
`TAURI_CONFIG='{"app":{"security":{"freezePrototype":false}}}'`, a compile-time override used
only for that probe build. axe then reported **no violations** on both webviews
([evidence/webview-linux-nofreeze.json](evidence/webview-linux-nofreeze.json),
[evidence/webview-windows-nofreeze.json](evidence/webview-windows-nofreeze.json)).

**Decision:** keep `freezePrototype: true` in shipped builds, since axe is a test tool and never
ships. Run real-webview axe with the override.

## Platform notes

- **Linux minimum:** WebKitGTK **4.1 API, 2.44 or newer** recommended (tested: 2.50.6). The deb
  declares `libwebkit2gtk-4.1-0, libgtk-3-0`. Distributions with only the 4.0 API (e.g.
  Ubuntu 20.04) are not supported.
- **Linux GPU / compositor problems:** if the window is blank or flickers on a specific driver,
  `WEBKIT_DISABLE_DMABUF_RENDERER=1` (or `WEBKIT_DISABLE_COMPOSITING_MODE=1`) is the known
  WebKitGTK workaround. Apply it per machine, in a launcher override. Never bake it into the app,
  so real bugs stay visible.
- **AppImage:** the Tauri AppImage bundles its own WebKitGTK and GTK (95.2 MiB). The deb and rpm
  use the system's copy (3.75 MiB).
- **Windows:** the NSIS installer uses the WebView2 **download bootstrapper**
  (`webviewInstallMode: downloadBootstrapper`) when the runtime is missing. Windows 11 and
  current Windows 10 already have it. For offline installs, switch to `offlineInstaller`
  (+~130 MB) or `fixedRuntime`. If the runtime is missing at launch, Tauri shows its own error
  dialog; a friendlier message is a cutover item (parity-matrix.md).
- **macOS:** best effort, as before. Not built or run here.

## Status vs. Electron

None of the checked features needed a fallback; the only ❌ is the test tool under the
prototype freeze. Two items still need a person at a real desktop on each OS: real OS
drag-and-drop and real clipboard image paste. Visual-regression screenshots in Tauri are not
taken yet. The Electron Playwright screenshots (Part 2) remain the visual baseline.

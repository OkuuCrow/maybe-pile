# Linux desktop integration (launcher icon, menu entries)

Applies from 2.3.0. Covers why the app icon was missing in application menus and launcher search
up to 2.1.1, how icons and desktop entries are built and installed for each package type, and how
to troubleshoot.

## 1. Diagnosis (2.1.1): icon on the taskbar, blank in the menu and launcher search

**Symptom.** While Maybe Pile was running, its icon appeared on the taskbar or panel. In the
application menu and in launcher search results, the icon was blank or generic.

**What was checked, in order, against the published 2.1.1 packages** (downloaded from the GitHub
release and unpacked with `dpkg-deb`, `rpm2archive`, `--appimage-extract` and `tar`):

| # | Check | Finding in 2.1.1 |
| --- | --- | --- |
| 1 | `Icon=` in `maybe-pile.desktop` | `Icon=maybe-pile`, correct name. |
| 2 | Icon installed in the icon theme | **Root cause.** Only `/usr/share/icons/hicolor/1024x1024/apps/maybe-pile.png` was installed. electron-builder was given one 1024px `build/icon.png`, so it shipped one size. The `hicolor` theme index (`hicolor-icon-theme` 0.17 in Debian 12 and Ubuntu 24.04) **has no `1024x1024` directory**: its largest bitmap size is 512. Icon lookups only search directories listed in `index.theme`, so the icon could not be found. The rpm and AppImage had the same problem. |
| 3 | Name consistency | `.desktop` file name, `Icon=` and the executable all used `maybe-pile`, which is fine. Electron sets the Wayland `app_id` from `package.json` `desktopName`, which was **missing**. Electron therefore fell back to the app name, so the window would not match `maybe-pile.desktop` on Wayland. X11 `WM_CLASS` is `Maybe Pile` (Electron uses the app name), which matched `StartupWMClass=Maybe Pile`. |
| 4 | Cache refresh | `postinst` ran `update-desktop-database` and `update-mime-database`, but **not** `gtk-update-icon-cache`. |
| 5 | Minimal launchers | No `/usr/share/pixmaps/maybe-pile.png`, which some simple launchers rely on. |
| 6 | AppImage | `.DirIcon` and the desktop file were present, but the AppDir only had the 1024px icon. There was no way to get a menu entry without a third-party tool. |
| 7 | tar.gz | No integration and no instructions. |
| 8 | Wayland vs. X11 | See row 3. The taskbar worked because the window icon (`BrowserWindow` `icon`, `_NET_WM_ICON` on X11) is set at runtime. That never involves the desktop entry. |

**Evidence from a launcher-style lookup.** Each `.deb` was installed in a fresh Debian 12 container.
GTK's icon theme (the lookup GTK-based launchers use) was then asked to resolve `maybe-pile`:

```
2.1.1: maybe-pile @16px -> NOT FOUND   … @256px -> NOT FOUND   (only hicolor/1024x1024 installed)
2.3.0: maybe-pile @16px -> /usr/share/icons/hicolor/16x16/apps/maybe-pile.png
       maybe-pile @48px -> /usr/share/icons/hicolor/48x48/apps/maybe-pile.png
       maybe-pile @256px -> /usr/share/icons/hicolor/256x256/apps/maybe-pile.png  (all sizes resolve)
```

This is a GTK icon-theme lookup in a container, not a real desktop session. See §7 for what still
has to be checked by hand.

## 2. Naming rules (single source of truth)

`src/shared/app-identity.json` is the only place the names are written down. Everything else is
derived from it or checked against it:

| Name | Value | Where it is used |
| --- | --- | --- |
| `id` | `maybe-pile` | `package.json` `name` (checked), executable (`linux.executableName`), `.desktop` file name, `Icon=`, hicolor and pixmaps file names, AppImage/tar entries |
| Desktop file | `maybe-pile.desktop` | `package.json` `desktopName` (checked; this is the Wayland `app_id`), `linux.syncDesktopName: true`, `app.setDesktopName()` at runtime on Linux |
| `StartupWMClass` | `Maybe Pile` | equals Electron's X11 `WM_CLASS` class, which is the app name |
| `appId` | `app.maybepile.desktop` | Windows AppUserModelID, macOS bundle id |

The app name is deliberately **not** changed to `maybe-pile` at runtime. On Linux, Electron's
`safeStorage` keys its keyring entry by app name, so renaming would make saved API keys unreadable.
`electron-builder.config.cjs` refuses to build if `package.json` disagrees with the identity file.
`npm run verify:linux-packaging` and `tests/unit/linux-integration.test.ts` check the built output.

## 3. How icons and entries are produced and installed

- `npm run icons` (`scripts/generate-icons.mjs`) renders **one master definition** into:
  - `build/icons/<N>x<N>.png` for 16, 24, 32, 48, 64, 96, 128, 256, 512 and 1024. Each size is
    rendered directly (no blurry downscaling), RGBA, with a transparent background.
  - `build/icon.png` (1024px, used for Windows and macOS).
  - `build/maybe-pile.svg` (scalable).
- **deb/rpm:**
  - `linux.icon: build/icons` installs every size to `/usr/share/icons/hicolor/<N>x<N>/apps/maybe-pile.png`.
  - The `fpm` mappings add `/usr/share/icons/hicolor/scalable/apps/maybe-pile.svg` and the
    `/usr/share/pixmaps/maybe-pile.png` fallback (256px).
  - The `.desktop` file contains Name, GenericName, Comment, `Exec=… %U`, `Icon=maybe-pile`,
    `Terminal=false`, `Type=Application`, `Categories=Utility;`, `StartupWMClass`, `StartupNotify=true`
    and `MimeType` for `.mpbackup` plus `x-scheme-handler/maybepile`. There is one main category,
    because two make some menus list the app twice.
- **Maintainer scripts** (`build/linux/after-install.tpl` and `after-remove.tpl`) are electron-builder's
  defaults plus a block that runs `update-desktop-database`, `gtk-update-icon-cache -f -t
  /usr/share/icons/hicolor`, `xdg-icon-resource forceupdate` and `xdg-desktop-menu forceupdate`.
  Each tool is skipped if it is missing, and the scripts end with `exit 0`. They never touch files
  under any home directory.
- **Runtime window icon:** unchanged. The `BrowserWindow` `icon` is `build/icon.png` inside
  `app.asar`, so the X11 taskbar and dev runs keep working.

## 4. AppImage

AppImages are not installed, so no menu entry exists until something creates one. The AppImage
contains the desktop file, `.DirIcon` and the full hicolor tree. To add it to the menu:

**Settings → Interface (or About) → Application menu (AppImage) → *Add to application menu…***

- The button only appears when running from an AppImage on Linux. Nothing happens automatically.
- A preview lists the exact files, including the full `.desktop` text:
  `~/.local/share/applications/maybe-pile.desktop` (or `$XDG_DATA_HOME/applications/`) and
  `~/.local/share/icons/hicolor/<N>x<N>/apps/maybe-pile.png`.
- **Write these files** creates them, then runs `update-desktop-database` and `gtk-update-icon-cache`
  (best effort; missing tools are fine).
- `Exec` points at the current `$APPIMAGE`. It is quoted and escaped per the Desktop Entry spec:
  `"`, `` ` ``, `$` and `\` are escaped, backslashes are doubled at string level, and `%` becomes `%%`.
  Paths with control characters are refused.
- If the AppImage moves, the section shows **Repair menu entry…**, which re-points `Exec`.
  **Remove from application menu** deletes exactly the files it wrote.
- A `maybe-pile.desktop` that Maybe Pile did not create is never overwritten or removed. Entries
  created here carry `X-MaybePile-Integration=appimage`.
- Alternative: [AppImageLauncher](https://github.com/TheAssassin/AppImageLauncher) does the same
  integration for all AppImages.

## 5. tar.gz

The archive includes `install-desktop-entry.sh` and an `icons/` folder.

```sh
tar -xzf Maybe-Pile-2.3.0-x64.tar.gz
cd Maybe-Pile-2.3.0-x64
./install-desktop-entry.sh           # user-level, no root: entry + icons under ~/.local/share
./install-desktop-entry.sh --remove  # undo
```

To do it by hand instead: copy `icons/<N>x<N>.png` to
`~/.local/share/icons/hicolor/<N>x<N>/apps/maybe-pile.png`, then write a `maybe-pile.desktop` like
the one in §3 with `Exec="<folder>/maybe-pile" %U` to `~/.local/share/applications/`.

## 6. Verification

- `npm run verify:linux-packaging [-- --strict]` (`scripts/verify-linux-integration.mjs`) runs after
  `npm run dist:linux`. It unpacks every artifact in `release/` and checks:
  - `desktop-file-validate` (or a key parse when the tool is missing);
  - `Icon=`, every required hicolor size (valid PNG, exact dimensions), the scalable SVG and the
    pixmaps fallback;
  - `StartupWMClass` and the names against `package.json`, `desktopName` and `main.ts`;
  - that maintainer scripts refresh caches, tolerate missing tools, exit 0 and touch no per-user files;
  - the AppImage AppDir and the tar.gz user script, which it runs against a throwaway `$HOME`.

  Missing tools are reported as SKIP, never PASS. `--strict` turns SKIPs into failures. CI runs it
  in strict mode on Ubuntu after packaging.
- **2.3.0 result** (Debian 12 container, real artifacts): **70 passed, 0 failed, 0 skipped**.
- The same script against the published **2.1.1** packages: 37 passed, **21 failed**, including missing
  hicolor sizes, the missing pixmaps fallback, `postinst` not refreshing the icon cache, and missing
  `GenericName`/`StartupNotify`.
- Unit tests (`tests/unit/linux-integration.test.ts`) cover:
  - deriving names from the identity file;
  - `Exec` escaping, including hostile paths with spaces, quotes, `$`, backticks, backslashes, `%`
    and newlines;
  - idempotent apply, repair after a move, and clean removal;
  - refusing to touch a foreign entry;
  - the icon generator.

## 7. Manual launcher checklist (not verified here)

None of these were checked in a real desktop session while preparing 2.3.0. There was no Linux
desktop here, only containers without a session.

| Desktop | Install via deb/rpm | AppImage, no integration | AppImage + “Add to application menu” | After `gtk-update-icon-cache` | After logout/login |
| --- | --- | --- | --- | --- | --- |
| GNOME (Activities search), X11 and Wayland | ⚠️ not verified | expected: not in menu | ⚠️ | ⚠️ | ⚠️ |
| KDE Plasma (Kickoff / KRunner), X11 and Wayland | ⚠️ | expected: not in menu | ⚠️ | ⚠️ | ⚠️ |
| XFCE (Whisker menu) | ⚠️ | expected: not in menu | ⚠️ | ⚠️ | ⚠️ |
| Cinnamon / MATE | ⚠️ | expected: not in menu | ⚠️ | ⚠️ | ⚠️ |
| Minimal (e.g. `rofi -show drun`, dmenu-style) | ⚠️ | expected: not in menu | ⚠️ | ⚠️ | ⚠️ |

**How to check:**

1. Install the package (`sudo apt install ./maybe-pile_2.3.0_amd64.deb` or `sudo dnf install ./…rpm`).
2. Open the launcher and type “Maybe Pile”. The blue tile icon should show.
3. If it doesn't, run `sudo gtk-update-icon-cache -f -t /usr/share/icons/hicolor`, then log out and
   back in.
4. Start the app. On Wayland the running window should group under the same launcher entry
   (`app_id` = `maybe-pile`). On X11 it groups via `StartupWMClass`.

## 8. Troubleshooting “icon missing in the menu”

1. Refresh caches: `sudo gtk-update-icon-cache -f -t /usr/share/icons/hicolor && sudo update-desktop-database`.
   For per-user entries: `gtk-update-icon-cache -f -t ~/.local/share/icons/hicolor; update-desktop-database ~/.local/share/applications`.
2. Check the entry: `desktop-file-validate /usr/share/applications/maybe-pile.desktop` and
   `grep -E '^(Icon|Exec|StartupWMClass)=' /usr/share/applications/maybe-pile.desktop`.
3. Check the icon files: `find /usr/share/icons ~/.local/share/icons /usr/share/pixmaps -name 'maybe-pile*'`.
   You should see 16 to 512 px under `hicolor/<N>x<N>/apps/`.
4. Minimal launchers: some only read `/usr/share/pixmaps` or need a PNG. Both are installed by the
   deb and rpm. For AppImage or tar.gz with such a launcher, copy `icons/256x256.png` to
   `~/.local/share/pixmaps/maybe-pile.png` if your launcher looks there.
5. Still blank after all that: log out and back in. Some shells cache menus per session.

## 9. Tauri preview bundles (3.0, Part 3)

The Tauri deb, rpm and AppImage use the same desktop id and icon name as Electron (`maybe-pile`),
so launcher integration works the same way:

| | Electron | Tauri |
| --- | --- | --- |
| Desktop file | `/usr/share/applications/maybe-pile.desktop` | the same (`productName` is `maybe-pile` in `src-tauri/tauri.linux.conf.json`; the template is `src-tauri/linux/maybe-pile.desktop`) |
| `Exec=` | `/opt/Maybe Pile/maybe-pile %U` | `maybe-pile %U` (`/usr/bin/maybe-pile`) |
| `StartupWMClass=` | `Maybe Pile` | `maybe-pile`: the GTK window reports `WM_CLASS("maybe-pile", "Maybe-pile")`, checked with `xprop` under Xvfb |
| Icons | hicolor 16–512 + scalable SVG + `/usr/share/pixmaps/maybe-pile.png` | the same (Tauri's own sizes, plus `files` entries from `build/icons` and `build/maybe-pile.svg`) |
| Maintainer scripts | refresh desktop, MIME and icon caches; never fail | `src-tauri/linux/postinst.sh` / `postrm.sh`: the same refreshes, best-effort, `exit 0` |
| Runtime dependency | none (Chromium bundled) | `libwebkit2gtk-4.1-0`, `libgtk-3-0` (deb `Depends`); the AppImage bundles them |

**Verification:** `npm run verify:linux-packaging -- --dir <folder with the bundles> --shell tauri`
was run on the 3.0.0 bundles in the `mp-rust` container: **53 passed, 0 failed, 1 skipped**
(there is no Tauri tar.gz yet). The same script on the Electron 3.0.0 bundles in strict mode:
**70 passed, 0 failed, 0 skipped**.

The rpm payload unpack had been failing with ENOBUFS on the >100 MB Electron rpm since the
"no shell" change. It now gets a 1 GiB buffer.

**Not verified here** (needs a real desktop): the icon appearing in GNOME, KDE and XFCE menus
after installing the Tauri deb or rpm, and AppImage menu integration. The Electron-only "Add to
application menu" action is not ported (parity-matrix.md).

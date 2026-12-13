# Themes and layouts

Both are customised in Settings (Appearance, Layout), stored in the library database (so they're included in backups and JSON exports), and can be exchanged as files. Files are **data only**: they are validated against strict schemas and never evaluated as code, CSS, HTML or URLs.

## Theme files (`*.mptheme.json`)

```json
{
  "format": "maybepile-theme",
  "schemaVersion": 3,
  "name": "Ocean",
  "tokens": {
    "colorScheme": "light",
    "colors": { "bg": "#F2F7F9", "surface": "#FFFFFF", "...": "..." },
    "fontScale": 1.05,
    "fontFamily": "humanist",
    "tuning": { "radiusScale": 1.25, "spaceScale": 1.05 },
    "preferred": { "cornerStyle": "slight", "density": "normal" }
  }
}
```

Complete, valid examples: [`examples/ocean.mptheme.json`](../examples/ocean.mptheme.json) and [`examples/compact-slate.mptheme.json`](../examples/compact-slate.mptheme.json). The test suite validates both.

### Field reference

| Field | Type / allowed values | CSS custom property |
| --- | --- | --- |
| `format` | `"maybepile-theme"` | — |
| `schemaVersion` | `3` (version-2 files import unchanged with derived 2.5 tokens; version-1 files are converted, with a note) | — |
| `name` | 1–60 characters | — |
| `tokens.colorScheme` | `"light"` \| `"dark"` | `color-scheme` |
| `tokens.colors.bg` | hex colour | `--mp-bg` (page background) |
| `tokens.colors.surface` | hex | `--mp-surface` (cards, dialogs, inputs) |
| `tokens.colors.surfaceAlt` | hex | `--mp-surface-alt` (hover, chips, selected) |
| `tokens.colors.text` | hex | `--mp-text` |
| `tokens.colors.textMuted` | hex | `--mp-text-muted` |
| `tokens.colors.accent` | hex | `--mp-accent` (primary buttons, links, progress) |
| `tokens.colors.onAccent` | hex | `--mp-on-accent` (text on accent) |
| `tokens.colors.border` | hex | `--mp-border` (control borders) |
| `tokens.colors.snoozed` *(optional, 1.2)* | hex | `--mp-state-snoozed` ("Snoozed" badge) |
| `tokens.colors.ignored` *(optional, 1.2)* | hex | `--mp-state-ignored` ("Ignored" badge) |
| `tokens.colors.inPile` *(optional, 1.2)* | hex | `--mp-state-in-pile` ("In pile" badge) |
| `tokens.colors.newItem` *(optional, 1.2)* | hex | `--mp-state-new` ("New" badge) |
| `tokens.colors.focus` | hex | `--mp-focus` (focus ring) |
| `tokens.colors.planned` / `inProgress` / `completed` / `onHold` / `dropped` | hex | `--mp-status-*` |
| `tokens.colors.success` / `warning` / `danger` | hex | `--mp-success`, `--mp-warning`, `--mp-danger` |
| `tokens.tuning.radiusScale` *(optional)* | number 0–2; multiplies the Corner style radii, each capped at 16px | `--mp-radius-scale` |
| `tokens.tuning.spaceScale` *(optional)* | number 0.75–1.25 | `--mp-space-scale` |
| `tokens.tuning.controlHeight` / `compactControlHeight` *(optional)* | integer 22–48 px (applied with floors of 28 px Normal / 24 px Compact) | `--mp-tune-control-h*` |
| `tokens.tuning.baseFontSize` / `compactBaseFontSize` *(optional)* | number 12–20 px | `--mp-tune-font*` |
| `tokens.preferred.cornerStyle` / `density` *(optional)* | `square`/`slight`/`round`, `normal`/`compact` — a suggestion only | — |
| `tokens.fontScale` | number 0.85–1.5 | `--mp-font-scale` (root font size) |
| `tokens.fontFamily` | `"system"` \| `"humanist"` \| `"serif"` \| `"mono"` (fixed lists of locally installed fonts, no URLs) | `--mp-font-family` |

Hex colours must be `#RRGGBB` or `#RRGGBBAA`. Named colours, `rgb()`, `url()` and anything else are rejected.

### Validation rules

- Maximum file size is 64 KB. The file must be valid JSON.
- **Unknown keys are rejected** (not ignored), so typos are surfaced instead of silently doing nothing.
- `schemaVersion` greater than the app supports gives a clear "update Maybe Pile" error. Missing or wrong types give an error with the JSON path.
- Values are applied with `document.documentElement.style.setProperty(name, value)`, where `name` comes only from the fixed token table in `src/domain/themes.ts`.
- If the active custom theme becomes invalid, missing or corrupt, the app falls back to **Pile Light** and shows a notice.
- Contrast: the editor checks 37 text/UI colour pairs (2.5) against WCAG 2.2 AA (4.5:1 for text, 3:1 for focus ring and borders). It shows a non-blocking warning listing each failing pair and its ratio. Built-in themes pass every pair (tested).

### Error examples

```
$.tokens.colors.bg: Colors must be hex values like #1A2B3C or #1A2B3CFF.
$.tokens: Unknown key(s): script. Remove them.
$.tokens.preferred.density: Invalid value. Allowed: "normal", "compact".
$.tokens.fontScale: Too big: expected number to be <=1.5
$.schemaVersion: This theme uses format version 4, but this app supports up to 3. Update Maybe Pile to import it.
$.name: Theme names cannot contain markup, links or control characters.
$: File is not valid JSON.
```

### Built-in themes

**Pile Light**, **Pile Dark**, **System** (follows the OS setting live via `prefers-color-scheme`), and since 2.5 **High Contrast Light** and **High Contrast Dark**. The 2.5 palettes, tokens and schema v3 are described in [themes.md](themes.md). Built-ins are read-only: duplicate one to customise it. **Reset themes** switches back to System and can optionally delete all custom themes, after confirmation.

## Layout files (`*.mplayout.json`)

```json
{
  "format": "maybepile-layout",
  "schemaVersion": 1,
  "dashboard": [{ "id": "continue", "visible": true, "span": 2 }, "..."],
  "library": [{ "id": "search", "visible": true }, "..."]
}
```

Complete example: [`examples/focused.mplayout.json`](../examples/focused.mplayout.json) (validated by tests).

| Surface | Component IDs | Settings |
| --- | --- | --- |
| `dashboard` | `counts`, `upNext`, `pick`, `continue`, `recentlyUpdated`, `recentlyAdded`, `recentlyCompleted`, `activity`, `yearStats`, `tags` | `visible` (bool), optional `span` (`1` half width, `2` full width) |
| `library` | `search`, `filters`, `sort`, `viewToggle`, `statusStrip`, `bulkBar` | `visible` (bool) |

Rules:
- Only these IDs and settings are allowed. Unknown IDs or keys, duplicates, wrong types and oversized arrays are rejected. Maximum file size is 32 KB.
- Order in the array is display order.
- **Repair:** an imported layout missing some components (for example, written by an older version) is accepted. The missing components are appended with their defaults, and the app shows a notice naming them. Saved layouts get components added by app updates (such as `upNext`, `pick` and `yearStats` in 1.1) appended silently.
- Settings → Layout has an accessible list editor (Move up/Move down buttons that keep focus, Visible checkboxes, width select), a one-click **Reset both to defaults**, and import/export.

## Versioning and migration policy

`schemaVersion` changes only when a file written by the new version could be misread by an older one (for example, a token whose meaning changes). Adding new **optional** tokens would also bump the version, because unknown keys are rejected. When the version bumps, the importer keeps accepting all older versions and upgrades them in memory (filling new tokens from the built-in theme that matches `colorScheme`). Exports always write the newest version.

## Feature-pack additions (1.2)

### State badge tokens

`snoozed`, `ignored`, `inPile` and `newItem` are **optional**, so theme files made for 1.0/1.1 stay valid. Missing values fall back to safe defaults for the theme's colour scheme (light: `#5B4B8A`, `#57534B`, `#276B2B`, `#1F5FA6`; dark: `#C4B5FD`, `#ABA79F`, `#7BD389`, `#7DB9F0`). All of them pass AA (4.5:1) on both built-in surfaces, and the contrast checker now covers these four pairs too. Badges always combine an icon and text with the colour. `examples/ocean.mptheme.json` sets them explicitly.

### Layout schema v2

`schemaVersion: 2` adds the dashboard components **`pileHealth`** (Pile Health), **`upcoming`** (Upcoming releases), **`goals`**, **`lists`** and **`statsSummary`** (Stats summary, hidden by default). `pick` (Pick for Me) and `upNext` already existed. Version-1 layout files are **migrated** on import: the new components are appended with their default visibility, with no "missing component" notice. Saved layouts in the database get the new components appended the same way. Files with an unknown component id or a newer `schemaVersion` are still rejected. [`examples/focused.mplayout.json`](../examples/focused.mplayout.json) is a v2 file.



## Expansion Pack 2

No new *required* theme tokens. The new components (artwork grid, mood toggles, heatmap levels, timer) derive their colors from the existing tokens with `color-mix()`, so built-in and custom themes work unchanged. The layout schema is unchanged; the new item-page panels and the Pile page aren't part of the configurable dashboard/library layouts.

## 2.1: layouts per interface level

Simple Mode always shows its fixed Home (search/add, Continue, Up Next, counts, pinned views); your saved
dashboard layout is used — unchanged — whenever you are in Full mode. Themes apply in both modes. Theme
tokens: backdrops use `--mp-bg` as the scrim color and `--mp-text` for the contrast solve, so any theme that
passes the existing AA checks keeps backdrop text readable; no new theme tokens were added (the scrim bounds
are fixed in code: minimum 35 % opacity, raised as needed for 4.5:1).

## 2.3: design tokens, Density and Corner style

Shape and density are no longer part of a theme. They are two **Appearance settings** that apply
everywhere (dialogs, menus, toasts, tables, forms, Settings, Quick Capture, notification settings):

- **Density:** Compact / Normal (default) / Spacious, set as `<html data-density>`.
- **Corner style:** Square / Slight (default) / Round, set as `<html data-corners>`. Round is the
  pre-2.3 look.

All values live in [`src/renderer/styles/tokens.css`](../src/renderer/styles/tokens.css). That is the
only stylesheet allowed to use px radii, heights or elevation; `npm run lint:css` (stylelint plugin
`maybe-pile/use-tokens`) enforces this.

| Token | Square | Slight | Round |
| --- | --- | --- | --- |
| `--radius-xs` (badges, chips, tags) | 0 | 2px | 12px |
| `--radius-sm` (buttons, inputs, selects) | 1px | 3px | 8px |
| `--radius-md` (cards, covers, panels) | 2px | 4px | 12px |
| `--radius-lg` (dialogs, popovers, toasts) | 2px | 6px | 16px |
| `--radius-round` | 9999px, only for toggles, radio buttons and circular avatars/spinners | | |

| Token | Normal | Compact | Spacious |
| --- | --- | --- | --- |
| Base font (`--font-base`) | 87.5% of the default (14px) | 78.125% (12.5px) | 93.75% (15px) |
| Line height | 1.4 | 1.3 | 1.5 |
| `--control-h` | 32px | 24px | 44px |
| `--control-px` | 11px | 7px | 14px |
| `--gap` / `--card-pad` | 8 / 12px | 4 / 8px | 10 / 16px |
| `--row-h` (library list) | 34px (36px row incl. border) | 26px (28px) | 48px |
| `--icon-size` | 16px | 14px | 18px |
| `--header-h` | 44px | 32px | 52px |
| `--sidebar-w` (Settings navigation) | 208px | 156px | 220px |
| `--cover-min` (grid column) | 140px | 92px | 160px |
| `--thumb-w` × `--thumb-h` (list covers) | 24×34 | 18×26 | 30×44 |
| `--dialog-pad` / `--toast-pad` | 20 / 12px | 12 / 7px | 24 / 14px |
| Spacing scale | `--space-0_5` … `--space-6` on a 4px grid, with 2px half steps | | |

Surfaces use `--border-subtle` (1px) instead of soft shadows. There is a single elevation,
`--elevation-overlay`, used only for overlays. Floors that no theme or setting can break: interactive
targets ≥ 24px, text ≥ 12px, focus ring 3px with a 2px offset.

**Theme schema v2:** themes keep their colours and fonts. They may *tune* the scale within ranges
(`tuning`) and *suggest* presets (`preferred`). Version-1 files are converted when imported:
`radius` none→square, small/medium→slight, large→round; `density` comfortable→normal. The import shows
a note. Saved v1 themes are converted by migration v8.

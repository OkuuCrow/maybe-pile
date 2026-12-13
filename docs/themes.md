# Themes (2.5): schema v3, tokens, migration

The file format basics (fields, validation, error messages) are in
[customization.md](customization.md). This page covers what 2.5 changed. The look itself is
described in [design-language.md](design-language.md).

## Schema version 3

- `schemaVersion: 3`. Exports always write 3.
- **Version 2 files import unchanged.** Every 2.5 token is optional; missing tokens are derived
  from the closest older token (see below), and the import notes say so.
- **Version 1 files** are still converted as before (corner shape and density become
  suggestions).
- **Version 4 and newer** are refused with "Update Maybe Pile to import it."

### New optional color tokens

| Token | CSS variable | Derived default when missing |
|---|---|---|
| `accentHover` | `--mp-accent-hover` | `accent` mixed 18% toward black (light) or white (dark) |
| `accentSubtle` | `--mp-accent-subtle` | `surface` mixed 12% (light) or 20% (dark) toward `accent` |
| `highlight` | `--mp-highlight` | marigold: `#E0A100` (light) or `#F0B93A` (dark) |
| `onHighlight` | `--mp-on-highlight` | `#26211D` (light) or `#1E1B19` (dark) |
| `info` | `--mp-info` | `inProgress` |
| `divider` | `--mp-divider` | `border` mixed 55% toward `surface` |
| `movie`, `tv`, `anime`, `game`, `book` | `--mp-media-*` | scheme defaults (see design-language.md) |

The complete token list is:

- **Required:** `bg surface surfaceAlt text textMuted accent onAccent border focus planned
  inProgress completed onHold dropped success warning danger`.
- **Optional (1.2):** `snoozed ignored inPile newItem`.
- **Optional (2.5):** the eleven above.

### Font family

`fontFamily` accepts `pile` (new default: bundled Figtree for UI and Fraunces for headings),
`system`, `humanist`, `serif` or `mono`.

- Only `pile` uses the display serif for headings. Other choices use the same family for
  headings and body.
- Fonts are always local: the stacks are a fixed allowlist, never URLs.

### Stricter validation (hostile files)

- The file can be at most 64 KB and must be valid JSON. Unknown keys are rejected.
- Colors must be strict `#RRGGBB` or `#RRGGBBAA`. `url()`, `rgb()`, named colors and anything
  else are refused.
- **Names** (new in v3 validation, applied to every version) may not contain `<`, `>`, `url(`,
  `://` or control characters. Names are shown as plain text anyway, but files are untrusted.
- Contrast is **warned, never refused.** A theme that fails a pair imports with a list of the
  failing pairs and their ratios.

These cases are tested in `tests/integration/look.test.ts` and `tests/unit/domain.test.ts`:
oversized, `url()` in a color, invalid colors, script-like names, links in names, unknown
tokens and newer versions.

## Built-in themes

| Id | Name | Notes |
|---|---|---|
| `system` | System (follows OS) | Pile Light or Pile Dark, switching live |
| `pile-light` | Pile Light | linen + plum + marigold |
| `pile-dark` | Pile Dark | cocoa-charcoal + plum + marigold |
| `pile-contrast-light` | High Contrast Light | new in 2.5: black on white, plum accent |
| `pile-contrast-dark` | High Contrast Dark | new in 2.5: white on black, marigold focus ring |

**Accent** is set in Settings → Appearance: Plum, Teal, Marigold, Ink or Berry-red.

- It replaces `accent`, `onAccent`, `accentHover`, `accentSubtle` and `focus` on System, Pile
  Light and Pile Dark.
- Custom and High Contrast themes keep their own colors.
- "Duplicate selected" copies the colors you see, accent included.

## Settings, export and backup

The 2.5 appearance settings live in the `look` setting:

- `accent`
- `motion` (`system | full | reduced | off`)
- `celebrations`
- `illustrations`
- `paperTexture`
- `greeting`

How they travel:

- **Full backups:** included, because the backup is the whole database.
- **JSON export:** `formatVersion` 7 adds an optional `appearance` section carrying `look`.
  - Files with versions 1–6 import unchanged.
  - Newer versions are refused with a clear message.
  - Invalid values in a file are ignored rather than applied.
  - A merge import never overwrites an existing value.

Density, corner style, text size, font and Reduce effects stay in the `interface` setting, as
before.

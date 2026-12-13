# Maybe Pile design language (2.5 "paper and ink")

Maybe Pile should feel calm, warm, a little cozy and a little cheeky, like a tidy desk with a
stack of things you might get to. **Readable first, playful second.**

The fun comes from color, type, illustration, microcopy and motion. It does not come from big
pill radii or heavy shadows: the flatter 2.3 shape language stays.

All values below are **design tokens**:

- Theme colors: `src/domain/themes.ts`.
- Accents and motion: `src/domain/look.ts`.
- CSS mirror: `src/renderer/styles/tokens.css`.

Components only use `var(--…)`. The stylelint rule `maybe-pile/use-tokens` rejects raw colors,
radii, shadows, durations and easings outside `tokens.css`.

## Principles

1. **Information first.** Decoration collapses before content does. Compact density drops grain,
   dog-ears, stacked layers and decorative motion first, and never drops information.
2. **Never color alone.** Status and media type always show an icon and a text label. Active nav
   uses a tint, a marker and the text. The heatmap has dots and a table view.
3. **Small and purposeful motion.** Motion confirms an action, explains a change or adds a touch
   of delight. It is fast, subtle and interruptible, and it never blocks you.
4. **Offline and private.** Fonts, illustrations and textures are bundled. Nothing is fetched to
   draw the interface.
5. **Your settings win.** Corner style, density, text size, the dyslexia-friendly font, Reduce
   effects, High Contrast and Motion override the decorative defaults.

## Originality checklist

This look was designed from the written brief only. No other product's site, CSS or assets were
opened for reference.

| Rule | Status |
|---|---|
| No other product's logo, mark, mascot, icon style, wordmark, fonts, exact colors, layouts, illustrations or copy | Followed |
| Own motif: the pile, a loose stack of offset cards with a dog-eared top card, a paper clip and sometimes a tiny face | Followed: illustrations, Pick for Me shuffle, empty states, collection cards, card dog-ears |
| Own palette: plum/berry primary, marigold secondary; oat/linen neutrals (light) and cocoa-charcoal (dark), not an orange/terracotta primary | Followed (see Palettes) |
| Own type: Fraunces (headings, modest SOFT axis, no WONK) + Figtree (UI). Both OFL 1.1, neither a lookalike of a proprietary brand face | Followed |
| Own shapes: small radii (Slight default), 1px borders, paper edges, dog-ears; no large round chat bubbles | Followed |
| Illustrations and icons are original SVG drawn for this project; the existing icon set is kept | Followed |
| The application icon files that fix the Linux launcher integration are unchanged | Followed |

What makes it distinct:

- The plum + marigold pairing.
- A card spine stripe per media type.
- The offset paper stack and dog-ear motif.
- A serif greeting over a sans UI.
- A small cast of pile drawings that change props (magnifier, check, sparkle, warning) rather
  than a mascot character.

## Palettes

Final token values are those in `src/domain/themes.ts` (PILE_LIGHT, PILE_DARK,
PILE_CONTRAST_LIGHT, PILE_CONTRAST_DARK) and `src/domain/look.ts` (ACCENT_PALETTES).

Where they differ from the brief's starting values, it is for contrast. Each change is listed
here, starting value → final value:

| Token | Light | Dark |
|---|---|---|
| `textMuted` | `#6A6058` → `#62584F` | `#B0A69B` → `#B4AA9F` |
| `accent` | — | `#C98BBB` → `#D49AC6` |
| `border` (control boundaries, ≥ 3:1) | `#DDD5C9` → `#8C8175` | `#3A3430` → `#8A7F75` |

The brief's border values are kept as the `divider` token, used for decorative edges.

| Token | Pile Light | Pile Dark |
|---|---|---|
| bg (surface) | `#F6F3EE` linen | `#1E1B19` cocoa-charcoal |
| surface (raised) | `#FCFAF7` | `#2A2623` |
| surfaceAlt (sunken) | `#EDE8E0` | `#171513` |
| divider | `#DDD5C9` | `#3A3430` |
| border (controls) | `#8C8175` | `#8A7F75` |
| text | `#26211D` | `#EFE9E1` |
| textMuted | `#62584F` | `#B4AA9F` |
| accent (plum) | `#7A3E6D` | `#D49AC6` |
| accentHover / accentSubtle | `#64305A` / `#F1E4EE` | `#E2B4D6` / `#3D2C38` |
| highlight (marigold, fills only) / onHighlight | `#E0A100` / `#26211D` | `#F0B93A` / `#1E1B19` |
| info | `#275B87` | `#8CC0EA` |
| media: movie · tv · anime · game · book | `#A63A57` · `#2A688B` · `#7A4BAE` · `#3A7536` · `#946000` | `#F08FA8` · `#7FC1E6` · `#C3A3EE` · `#93CF8A` · `#E6B860` |
| status: planned · in progress · completed · on hold · dropped | `#585566` · `#275B87` · `#2E6A33` · `#875400` · `#A33224` | `#BDB8C6` · `#8CC0EA` · `#8FD49A` · `#F0B93A` · `#FF9C8C` |

**Accent setting:** Plum (default), Teal, Marigold, Ink (monochrome) and Berry-red, each with a
light and a dark set.

- Accents apply to Pile Light, Pile Dark and System.
- Custom themes and High Contrast keep their own accent, because they were checked as a whole.

**High Contrast Light/Dark** use near-black and white neutrals, solid borders and a strong focus
ring. High Contrast Dark uses a marigold ring. Paper texture, card shadows and decorative motion
are off while High Contrast is active.

### Measured contrast ratios

These were generated with `node scripts/run-ts.mjs scripts/contrast-report.ts` on 2026-12-13.
Every built-in theme × accent passes **every** pair in `CONTRAST_PAIRS`: 37 pairs covering
text, links, focus, borders, status, badges, the highlight and media accents. This is enforced
by `tests/unit/look.test.ts`.

Density changes sizes only, never colors, so these results hold for every density.

#### Pile Light

| Pair (min) | plum | teal | marigold | ink | berry |
|---|---:|---:|---:|---:|---:|
| Text on background (4.5) | 14.40 | 14.40 | 14.40 | 14.40 | 14.40 |
| Muted text on background (4.5) | 6.27 | 6.27 | 6.27 | 6.27 | 6.27 |
| Text on surface (4.5) | 15.30 | 15.30 | 15.30 | 15.30 | 15.30 |
| Button text on accent (4.5) | 7.67 | 6.59 | 6.19 | 13.81 | 7.41 |
| Accent (links) on surface (4.5) | 7.36 | 6.32 | 5.94 | 13.81 | 7.11 |
| Text on accent tint (active nav) (4.5) | 12.96 | 13.17 | 13.22 | 12.16 | 12.67 |
| Focus ring on background (3) | 6.93 | 5.95 | 5.59 | 12.99 | 6.69 |
| Control borders on surface (3) | 3.66 | 3.66 | 3.66 | 3.66 | 3.66 |
| Text on marigold highlight (4.5) | 7.03 | 7.03 | 7.03 | 7.03 | 7.03 |

Closest to its floor: control borders on the background, 3.44:1 (needs 3:1).

#### Pile Dark

| Pair (min) | plum | teal | marigold | ink | berry |
|---|---:|---:|---:|---:|---:|
| Text on background (4.5) | 14.20 | 14.20 | 14.20 | 14.20 | 14.20 |
| Muted text on background (4.5) | 7.50 | 7.50 | 7.50 | 7.50 | 7.50 |
| Text on surface (4.5) | 12.44 | 12.44 | 12.44 | 12.44 | 12.44 |
| Button text on accent (4.5) | 7.53 | 8.79 | 9.55 | 12.96 | 7.19 |
| Accent (links) on surface (4.5) | 6.60 | 7.84 | 8.36 | 11.35 | 6.30 |
| Text on accent tint (active nav) (4.5) | 10.78 | 10.80 | 10.73 | 10.48 | 11.65 |
| Focus ring on background (3) | 9.57 | 10.65 | 11.11 | 17.13 | 9.21 |
| Control borders on surface (3) | 3.84 | 3.84 | 3.84 | 3.84 | 3.84 |
| Text on marigold highlight (4.5) | 9.55 | 9.55 | 9.55 | 9.55 | 9.55 |

Closest to its floor: control borders on the surface, 3.84:1 (needs 3:1).

#### High Contrast

- **Light:** text 21:1, muted 12.63:1, links 12.22:1, focus 21:1, borders 21:1. Closest pair:
  dropped status, 9.77:1.
- **Dark:** text 21:1, muted 15.46:1, links 14.24:1, focus 14.57:1, borders 21:1. Closest pair:
  dropped status, 12.35:1.

### Color vision

`tests/unit/look.test.ts` simulates protanopia, deuteranopia and tritanopia using the Machado,
Oliveira and Fernandes 2009 matrices at full severity. It asserts:

- the heatmap scale stays monotonic in luminance for every theme × accent;
- every status color stays at least 3:1 against the surface;
- status and media chips always render their own icon and text label.

## Type

| Token | Value | Use |
|---|---|---|
| `--font-display` | "MP Fraunces" → Iowan/Palatino/Georgia serif | h1–h3, greeting, dialog titles, empty-state titles, Pick for Me title |
| `--font-ui` | "MP Figtree" → system-ui stack | everything else |
| `--font-mono` | ui-monospace → Cascadia/Menlo/Consolas | code, aligned numbers (`tabular-nums` on stats and progress) |
| `--display-variation` / `--display-weight` | `'SOFT' 50` / 600 | subtle softness, no WONK |
| `--text-display` · `h1` · `h2` · `h3` | 1.9 · 1.6 · 1.2 · 1.04 rem | |
| `--text-small` · `--text-caption` | max(12px, .9rem) · max(12px, .8rem) | Compact keeps the 12 px floor |
| `--measure` | 68ch | reading column for notes and long text |

**Bundled fonts:**

- Fraunces: Latin + Latin-Ext, wght + SOFT axes.
- Figtree: Latin + Latin-Ext, wght axis, normal + italic.
- Format: WOFF2 with `font-display: swap`. Latin-Ext loads only when needed (`unicode-range`).
- **Total payload: 179.8 KB.** The budget is 350 KB, enforced by a test.
- Both fonts are SIL OFL 1.1 with no Reserved Font Names. License texts are in
  `src/renderer/assets/fonts/` and THIRD_PARTY_LICENSES.md, and ship in `resources/licenses/`.

The dyslexia-friendly font option replaces the serif headings too.

The theme font choice "Figtree + Fraunces headings" (`pile`) is the default for built-in themes.
Custom themes that pick another family use that family for headings as well.

## Shape, depth, texture

- **Radii:** the existing corner-style tokens (Slight default; Square and Round still work on
  every new component).
- **Cards:** a 1px `divider` border plus `--elevation-card`, a very soft shadow. Hover/focus adds
  `--elevation-lift` and a 1px rise.
- **Collections:** lists show `--elevation-stack`, two offset paper layers.
- **High Contrast and Reduce effects:** all elevations are `none` (borders only).
- **Spine stripe:** a 3px left edge keyed to media type. It is decorative; the type is also in
  text.
- **Dog-ear:** grid cards get a dog-ear in Full mode, except in Compact.
- **Paper grain:** an SVG noise tile (347 bytes) at 3% opacity on the page background. It is off
  in High Contrast, Reduce effects and forced colors, and can be turned off in Settings.

## Motion

**Tokens:**

- Durations: `--dur-instant` 90 ms · `--dur-quick` 150 ms · `--dur-base` 220 ms · `--dur-slow`
  320 ms · `--dur-celebrate` 900 ms (the only long one).
- Easings: `--ease-standard`, `--ease-enter` (ease-out), `--ease-exit` (ease-in),
  `--ease-spring-soft` (small overshoot, used sparingly).
- Only `transform` and `opacity` are animated. The shimmer uses background-position.

**Settings → Appearance → Motion** offers Match my computer (default), Full, Reduced and Off.

- **Match my computer** resolves to Reduced when the OS asks for reduced motion, otherwise Full.
- **Reduced** turns movement into fades of 120 ms or less and drops celebrations and decoration.
- **Off** makes every change instant. The spinner stays as a static ring next to "Loading…".
- **Reduce effects and High Contrast** downgrade Full to Reduced.
- **Compact** multiplies durations by 0.75 and drops decorative motion.
- **Hidden or minimized window:** every animation pauses (`data-hidden`).
- **Resolution logic:** `resolveMotion()` in `domain/look.ts` is unit-tested. It is mirrored on
  `<html data-motion|data-decorative|data-celebrate>`.

### Catalog status

| # | Animation | Status | Duration |
|---|---|---|---|
| 1 | Page/view transition: fade + 6px rise between main views; none between tabs inside a screen | Shipped | base 220 ms |
| 2 | List item entrance: Continue, Up Next and mini lists, staggered 30 ms, first 8 only | Shipped | base 220 ms |
| 2 | List exit collapse and FLIP reorder (Up Next, lists) | **Cut.** Reorders use explicit up/down buttons and re-render instantly. FLIP measurement on every reorder was judged not worth the complexity and risk; the Library is virtualized and never animates rows | — |
| 3 | Add to pile: card drops onto a stack glyph, count ticks up | **Cut.** The app has a top bar, not a sidebar with counts, so there is no stack/count target to drop onto. Adding a counter would be a new feature | — |
| 4 | Status chip cross-fade with a tiny pop | Shipped | quick 150 ms |
| 4 | Mark complete: checkmark draws + paper confetti (10 pieces, once) | Shipped. Celebrations setting; off in Reduced/Off | ≤ 900 ms |
| 5 | Progress bar eases to the new value (scaleX) | Shipped | slow 320 ms |
| 5 | +1 number tick | **Cut** (clarity: the label already updates) | — |
| 6 | Rating: soft pop on the selected star | Shipped | quick 150 ms |
| 6 | Stars fill in sequence | **Cut** (no measurable benefit over the single pop) | — |
| 7 | Pick for Me: shuffle out of the pile + flip reveal; text announced immediately | Shipped. Instant in Reduced/Off | 640 ms |
| 8 | Hover/press: cards lift 1px, buttons press 1px, focus ring instant | Shipped | instant 90 ms / quick 150 ms |
| 9 | Dialogs/menus: fade + 4px rise; backdrop fades; exits instant (faster than entries) | Shipped | quick 150 ms / instant 90 ms |
| 10 | Toasts: slide/fade in, timer line, pause on hover/focus | Shipped | base 220 ms |
| 11 | Skeleton shimmer (Library first load) | Shipped. ≤ 1.2 s cycle; decorative only; stops when content arrives | 1200 ms |
| 12 | Empty-state illustration rises in once; one wiggle on hover only | Shipped | slow 320 ms |
| 13 | Heatmap cells fade in once per visit | Shipped as a uniform fade (no diagonal stagger) | base 220 ms |
| 13 | Stats count-up | **Cut** (numbers must be readable immediately) | — |
| 14 | Artwork cross-fade on load | **Not changed.** Covers keep reserved dimensions; the existing Ambient/Banner backdrops are unchanged | — |
| 15 | Sidebar/panel collapse | **N/A** (no sidebar). The "More" menu uses #9 | — |
| 16 | Theme switch cross-fade (View Transitions API); none at first load | Shipped. Falls back to instant where unsupported | quick 150 ms |

No animation flashes, there is no parallax, and nothing loops forever. The two exceptions are the
loading spinner and the skeleton shimmer, which exist only while something is loading.

## Illustrations

Eight original SVGs live in `components/Illustration.tsx`: library, upNext, search, caughtUp,
pick, backup, error and welcome. All share the pile drawing: three offset cards, a dog-eared top
card, a plum spine and a paper clip. Each variant changes props: a magnifier, a marigold check, a
sparkle, a warning dot.

- Each one renders to less than 6 KB (tested).
- Fills come only from token classes (`.ill-*`), so they follow light, dark, accent and High
  Contrast.
- They are `aria-hidden`; the copy next to them carries the meaning.
- Settings → Appearance → Illustrations hides them.

To add one, reuse `<Stack>`, use 2–3 token colors, keep shapes simple, and never draw a known
character.

## Voice

Friendly, brief, never smug. Light humor is allowed **only** in empty states, greetings and
success moments.

| Do | Don't |
|---|---|
| "Your pile is empty — for now." | "Whoa, nothing here!!! 🎉" |
| "Nothing waiting. Enjoy the quiet." | "You crushed it, legend." |
| "Let's see what the pile has to say." | "Spinning the wheel of destiny…" |
| Errors: "The backup could not be read. It may be damaged." | Errors: "Oops! Something went sideways 🙈" |
| Destructive: "Delete 3 items? You can restore them from Recently deleted for 30 days." | Destructive: "Bye-bye, items!" |

- Errors, warnings, destructive confirmations, data-loss and privacy/security text stay plain
  and exact.
- No emoji except where the app already used them.
- Don't use an exclamation mark in every message.
- Avoid idioms that don't translate. Strings live in `app/strings.ts` and next to components:
  the app has no i18n framework yet, so plain sentences keep a translation path open.

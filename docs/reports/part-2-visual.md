# Part 2 report: visual pass "paper and ink" (2.5.0)

Date: 2026-12-13 · Branch `combined-build` · Tag `part-2-visual`

Design reference: [docs/design-language.md](../design-language.md) · theme schema reference:
[docs/themes.md](../themes.md) · decisions: [product-decisions.md § 2.5](../product-decisions.md)

## 1. What changed

### Tokens
- `tokens.css` now holds all theme color defaults, list colors, `--scrim`, the type scale, motion
  tokens (`--dur-*`, `--ease-*`, `--rise`, `--lift`, `--press`, `--stagger`) and elevation tokens
  (`--elevation-card|lift|stack`).
- Motion tokens are overridden per `html[data-motion]`, with a `prefers-reduced-motion` fallback.
- The stylelint plugin `maybe-pile/use-tokens` now forbids raw colors, durations and easings
  outside `tokens.css`.

### Fonts
- Fraunces (headings) and Figtree (text), bundled as WOFF2 Latin and Latin-Ext subsets with
  `font-display: swap`.
- They are registered as "MP Fraunces" and "MP Figtree", so an installed copy is never used by
  accident.

### Themes
- New Pile Light and Pile Dark (the defaults), plus High Contrast Light and Dark built-ins.
- Five accents: Plum, Teal, Marigold, Ink, Berry.
- Theme schema **v3** adds optional tokens: `accentHover`, `accentSubtle`, `highlight`,
  `onHighlight`, `info`, `divider` and five media accents. v2 files import with derived values.
  Theme names refuse `<`, `>`, `url(`, `://` and control characters.
- Accents are applied in the main process (`withAccent`) for the built-in Pile themes only.

### Settings
- New `look` block: accent, motion, celebrations, illustrations, paperTexture, greeting.
- JSON export `formatVersion` **7** adds an `appearance` section. Import never overwrites existing
  settings.

### Components
- `Illustration`: eight original stacked-card drawings, `aria-hidden`.
- `Skeleton`.
- `EmptyState` gets an `art` prop; `TypeBadge` and `StatusBadge` get data keys for spine and status
  colors.
- The progress bar animates with `scaleX`.
- Toasts pause on hover or focus and show a timer line.
- `CelebrationHost`, `HomeGreeting`, `QuickAddBar`, `LookControls` / `LookMore`, `crossFade`,
  `useLookAttributes`.

### Screens
- **Home (Simple and Full):** greeting with a one-line pile summary, plus Quick add (omnibox and
  type chips).
- **Empty states with art:** Library (empty and no-match), Up Next widget, Pick for Me,
  Gaps, Triage, Highlights, Upcoming, Tag manager, Wall, Lists.
- **Cards:** spine stripe in the media color, dog-ear, stacked collection cards.
- **Settings → Appearance:** Accent and Motion. In Simple Mode, the rest is under "More
  appearance options".

### Motion
- Fourteen catalog entries shipped and seven cut; see §3.

### Copy
- New greetings, Library empty and no-match text, and the Pick for Me idle line. The voice guide is
  in design-language.md.

### Fixes found during the visual review
- The Settings nav marker was full height.
- **Library grid links shrink-wrapped short text, so covers were narrower than their cards.** This
  was probably present before 2.5 and hidden by long text. It now fills the card.
- The grid row height underestimated cover height, so Compact clipped a wrapped progress line. The
  formula was corrected and Compact `gridText` raised to 136.
- With Simple Mode on, the Full dashboard briefly showed before Simple Home, and its Quick add box
  lost what the user had typed. Home now waits for settings to load.

### Skipped, with reasons
- **No sidebar exists.** Sidebar items were applied to the top bar and the Settings section list,
  and the collapsible sidebar was not built. Adding one would change the information
  architecture.
- Cut motion items are listed in §3.
- **Item detail and charts** got token and type changes only, with no structural redesign.

## 2. Final palette and type

| Token | Pile Light | Pile Dark |
|---|---|---|
| bg / surface | `#F6F3EE` / `#FCFAF7` | `#1E1B19` / `#2A2623` |
| text / muted | `#26211D` / `#62584F` | `#EFE9E1` / `#B4AA9F` |
| accent (plum) | `#7A3E6D` | `#D49AC6` |
| highlight (marigold) | `#E0A100` | `#F0B93A` |
| border (controls) / divider | `#8C8175` / `#DDD5C9` | `#8A7F75` / `#3A3430` |

Measured contrast ratios (the full tables, including all five accents, are in design-language.md):

| Pair (minimum) | Pile Light, plum | Pile Dark, plum |
|---|---:|---:|
| Text on background (4.5) | 14.40 | 14.20 |
| Muted text on background (4.5) | 6.27 | 7.50 |
| Button text on accent (4.5) | 7.67 | 7.53 |
| Links on surface (4.5) | 7.36 | 6.60 |
| Focus ring on background (3) | 6.93 | 9.57 |
| Control borders (3) | 3.44 (on bg) | 3.84 (on surface) |

- Every built-in theme × accent passes all 37 `CONTRAST_PAIRS`.
- The tightest pair is Pile Light control borders on the background at **3.44:1** (needs 3:1).
- High Contrast: text 21:1; the lowest pair is the dropped status at 9.77:1 (light) and 12.35:1
  (dark).
- **Fonts:** Fraunces and Figtree, both **SIL Open Font License 1.1**, no Reserved Font Names.
  **Payload 179.8 KB** of WOFF2, against a 350 KB budget enforced by a test.

## 3. Motion catalog status

| Shipped | Duration |
|---|---|
| Page/view fade + rise | 220 ms |
| List entrance stagger (30 ms, first 8) | 220 ms |
| Status pop | 150 ms |
| Completion check + paper confetti (Celebrations) | ≤ 900 ms |
| Progress fill (scaleX) | 320 ms |
| Rating star pop | 150 ms |
| Pick for Me shuffle + flip | 640 ms |
| Card lift / button press | 150 / 90 ms |
| Dialog in / out | 150 / 90 ms |
| Toast in + timer line | 220 ms + real TTL |
| Skeleton shimmer | 1.2 s cycle while loading |
| Empty-state art rise | 320 ms |
| Heatmap fade | 220 ms |
| Theme cross-fade (View Transitions) | 150 ms |

Motion level adjustments:
- **Reduced:** fades of 120 ms or less, no movement, no celebrations.
- **Off:** everything is instant.
- **Compact:** durations ×0.75, no decorative motion.

**Cut:**

| Item | Reason |
|---|---|
| FLIP reorder and exit collapse | Complexity and risk; reorders are instant and the Library is virtualized |
| Add-to-pile drop + count tick | No sidebar count to drop onto |
| +1 number tick | The label already updates |
| Sequential star fill | No benefit over the single pop |
| Stats count-up | Numbers must be readable immediately |
| Artwork cross-fade | Covers keep reserved space; unchanged |
| Sidebar collapse | No sidebar |

The definition of done names "add-to-pile drop" and "list reorder animations". Both were cut for
the reasons above.

## 4. Commands run and results

All on Windows 11 and Node 27 unless noted. e2e ran in the `mp-linux-build` Debian 12 container
under xvfb.

| Command | Result |
|---|---|
| `npm run lint` (ESLint `--max-warnings 0` + stylelint with the token rules) | pass |
| `npm run typecheck` | pass |
| `npx vitest run` | **38 files passed, 1 skipped; 1183 tests passed, 2 skipped** (1134 before Part 2, plus 49 new: 21 unit, 16 integration, 12 UI with axe) |
| `npm run build` | pass |
| `npx playwright test` (e2e: smoke, simple, pack2, layout + axe, startup, visual) | **6 passed** |

Failures on the way, all fixed:
- toast timers still running during the idle check;
- axe measuring the Add dialog mid-fade;
- the smoke test expecting the old dark background;
- the new grid assertions (link width and clipped text).

The visual-regression run is `tests/e2e/visual.spec.ts`:
- **46 screenshots**: four screens × ten configs (light/dark × Normal/Compact, the square and
  round corner styles, teal accent light/dark, HC light/dark), plus item, dialog, empty Library
  and Pick idle;
- font checks, a network log, the idle-animation check, frame sampling;
- per-card grid geometry assertions.

There is **no pixel-diff baseline**. The screenshots were reviewed by eye, and the assertions cover
geometry and behavior.

## 5. Verification matrix

✅ = run here and passed · 👁 = judged by eye from screenshots taken here · ⚠️ = not verified

| Area | Status |
|---|---|
| Token-only styling (stylelint rule) | ✅ |
| Contrast, every theme × accent × 37 pairs | ✅ unit test |
| Color-vision simulation (heatmap monotonic, status ≥ 3:1) | ✅ unit test (simulated, not tested with users) |
| Fonts bundled, under budget, offline, actually used by h1 and body | ✅ unit + e2e |
| No network requests during the visual run | ✅ e2e (`networkRequests: []`) |
| Theme schema v3; v2 loads; hostile names rejected | ✅ unit + integration |
| Export/import round-trip of `look` / `appearance` | ✅ integration |
| Motion resolution (system/full/reduced/off × reduce effects × compact × HC) | ✅ unit |
| Off = no running animations; idle = zero running animations | ✅ UI + e2e |
| Pick for Me result announced immediately; flourish `aria-hidden` | ✅ UI test |
| axe on new screens (jsdom) and the layout run (Electron) | ✅ |
| Simple and Full in Normal and Compact, all corner styles, HC | 👁 screenshots |
| Grid cards fill the width and do not clip text (10 configs) | ✅ e2e assertion |
| Pick reveal interruptible | 👁 (it is keyed per result, so a new pick replaces it) |
| Celebration confetti in a real window | ⚠️ (the e2e path did not emit it, `confettiPiecesSeen: 0`; covered by a UI test) |
| Screen reader pass, 200% zoom / 320 px reflow of the new Home | ⚠️ not done |
| Windows window, macOS | ⚠️ (Electron is blocked by Device Guard on this machine; e2e ran on Linux) |

## 6. Performance

- **Frame times (xvfb, software rendering, 60 Hz):**

  | Scenario | Frames | p50 | p95 | max |
  |---|---:|---:|---:|---:|
  | Page transition | 73 | 16.7 ms | 16.7 ms | 16.8 ms |
  | Pick reveal | 73 | 16.7 ms | 16.8 ms | 16.8 ms |
  | Status change | 72 | 16.7 ms | 16.8 ms | 16.8 ms |

  No dropped frames.
- **Idle:** zero running animations after the UI settles. Idle CPU percentage was **not measured**;
  the container gives no meaningful per-process CPU figure.
- **Startup** (median of 3 launches to a visible h1, same container):

  | Build | Time to h1 | First contentful paint |
  |---|---:|---:|
  | 2.4 baseline | 411 ms | 176 ms |
  | 2.5 | 426 ms | 144 ms |
  | Latest 2.5 run | 406 ms | 148 ms |

  The differences are within run-to-run noise.
- Font payload 179.8 KB. The renderer bundle grew by the new components only (no new
  dependencies).

## 7. Originality

The checklist in design-language.md is completed:
- the palette, the "pile" motif, the stacked-card illustrations and the paper grain were drawn for
  this app;
- no third-party brand assets, icon sets, layouts or copy were used;
- the fonts are open-licensed and unmodified;
- the voice was written fresh.

One uncertainty: warm paper backgrounds with a serif display face are a common "editorial" look.
The identity rests on the plum/marigold pair and the pile motif, not on the paper alone.

## 8. Limitations and next steps

### Limitations
- No manual screen-reader pass.
- No 200% zoom or 320 px reflow walkthrough of the new Home. The existing layout spec's overflow
  checks pass.
- Frame times come from software rendering, so they show the absence of jank, not GPU headroom.
- Color-vision checks are simulations.
- No pixel-diff baseline.

### Next steps
- A pixel-diff baseline for the visual spec.
- A custom illustration pack.
- Seasonal accent themes.
- If a sidebar ever lands, the add-to-pile drop.
- FLIP reorder for Up Next.
- An opt-in sound for celebrations (off by default).

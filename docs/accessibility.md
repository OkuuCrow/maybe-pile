# Accessibility

The target is WCAG 2.2 AA.

## Keyboard map

| Shortcut | Alternative | Action |
| --- | --- | --- |
| Ctrl/⌘ + N (menu) | `N` | Add a new item |
| Ctrl/⌘ + F (menu) | `/` | Focus library search |
| Ctrl/⌘ + 1 | `G` then `D` | Dashboard |
| Ctrl/⌘ + 2 | `G` then `L` | Library |
| Ctrl/⌘ + , | `G` then `S` | Settings |
| Ctrl/⌘ + S | Save button | Save the item form |
| Esc | Cancel button | Close the current dialog (non-destructive dialogs) |
| Arrow keys / Home / End | Tab | Move between library items (grid: all four arrows; list: up/down) |
| `X` or Space | Item checkbox | Select/deselect the focused library item |
| Enter | Click | Open the focused item |
| `?` | Help → Keyboard Shortcuts | Show the shortcut list |
| Ctrl/⌘ + K | **Search & commands** button | Command palette (items, views, actions) |
| Ctrl/⌘ + Shift + N | Command palette → Quick Capture | Quick Capture (optional global shortcut in Settings → Features) |
| Ctrl/⌘ + Shift + P | Command palette → Pick for Me | Pick for Me |
| ↑ ↓ Home End PgUp PgDn | — | Import review list: move focus |
| Space / Shift + ↑↓ / Ctrl/⌘ + A | Click / Shift+click / "Select all shown" | Import review list: toggle / extend / select all shown |
| `I` / `O` | "Ignore" / "Open on Steam" buttons | Import review list: ignore / open the focused game |

Single-key shortcuts are ignored while focus is in a text field, select or text area, and while a modal is open. Modifier shortcuts are native menu accelerators, so they never compete with text editing. The shortcut list is available from the Help menu, the `?` key, and Settings → About.

## Implemented behaviours

- Landmarks: one `header` (banner), `nav` (labelled "Main"), `main`. Settings has its own labelled `nav`. A skip link ("Skip to main content") appears on focus.
- One `h1` per view, with a logical `h2`/`h3` order. On route change, focus moves to `main`.
- A visible focus ring (3px, theme `focus` colour, ≥3:1 contrast) on every interactive element.
- Dialogs: `role="dialog"` or `"alertdialog"`, `aria-modal`, labelled by their title. Focus moves inside on open, Tab and Shift+Tab are trapped, Esc closes non-destructive dialogs, and focus returns to the opener on close.
- Destructive confirmations focus **Cancel** first, so Enter is safe. Bulk delete and restore require typing `DELETE` / `RESTORE`.
- Forms: every control has a `<label>`. Hints and errors are linked through `aria-describedby`, and invalid fields set `aria-invalid`. On submit, an error summary (`role="alert"`) receives focus once and links to each invalid field. Unsaved input is kept on errors.
- Status is never colour-only: badges combine an icon, a text label and colour. Progress bars have `role="progressbar"` with `aria-valuetext` such as "12 of 30 episodes". Errors use an icon plus text.
- Live regions: toasts use `role="status"` (polite) for success/info and `role="alert"` for errors. The library result count and async search results are announced.
- Charts: the dashboard activity chart is decorative (`aria-hidden`), and the same data is available as a table ("Show as table"). Stats and Pile Health charts are `role="img"` with a title and text summary. Bars carry their numbers as text and use fill **patterns** as well as colour, and each chart has a **Show data table** toggle (`aria-expanded`).
- Command palette: ARIA combobox + listbox with `aria-activedescendant`. The result count is announced, Esc closes, and focus returns to where it was.
- Import review list: a virtualized `listbox` with `aria-multiselectable`, `aria-activedescendant`, and `aria-setsize`/`aria-posinset` on each option. Rows contain no nested controls; per-row actions are in a toolbar that acts on the focused row (and on `I`/`O`).
- Pick for Me results, Steam sync progress, import results and Year in Review are polite live regions.
- Goal pace and Pile Health reasons are plain text ("Behind pace", "No progress for 3 months"), never colour alone. State badges (Snoozed, Ignored, In pile, New, Possible duplicate) pair an icon with text.
- Motion: `prefers-reduced-motion` disables animations. The only animation is a loading spinner.
- Text scaling: sizes are rem-based, so OS/browser zoom (Ctrl +/−) and the theme's text-size setting reflow the layout. The window minimum is 760×520; below 900px wide the layouts become single-column with no horizontal page scroll.
- Images have alt text ("Cover of …"). Missing or unavailable covers render a labelled placeholder.
- Contrast: both built-in themes pass WCAG AA for 18 checked pairs (tested). The theme editor warns about failing pairs in custom themes.
- Windows High Contrast / forced colours: progress bars use system `Highlight`.

## How it is tested

- **Automated (`npm run test:a11y`):** axe-core 4.14 runs WCAG 2.0/2.1/2.2 A and AA rules plus best practices on the empty and populated dashboard, library, item detail, add dialog (search and manual form with errors), status-change dialog, and all eight Settings tabs. In 1.2 it also covers (`tests/ui/features.test.tsx`): the **Steam review screen** and its import/confirm/result dialogs, the Steam setup form with field errors, **Pick for Me** (result and empty pool), the dashboard with **Up Next / Pick / Pile Health / Goals / Upcoming / Lists**, the **Pile Health** page and snooze dialog, **Lists** (index, editor, detail), **Stats** (charts and Year in Review), the **Command Palette**, **Goals** (editor with errors), and **Quick Capture**. Keyboard multi-select (Space, Shift+↓, Ctrl+A, `I`) and palette focus return are tested too. Colour contrast is excluded from axe (jsdom can't compute styles) and is verified by `tests/unit/domain.test.ts › built-in themes meet WCAG AA`.
- **Automated keyboard and focus tests** (`tests/ui/app.test.tsx`): focus trap and restore in dialogs, Esc to close, Enter on a destructive confirmation activates Cancel, `X` toggles selection in the library, `?` doesn't trigger while typing, and error-summary focus.
- **End-to-end** (`tests/e2e/smoke.spec.ts`): drives the real app through role-based locators (labels, roles, accessible names). Each step that passes also confirms the elements are reachable by accessible name.

## Manual verification status

A full manual keyboard-only and screen-reader pass by a person was **not** performed in this build environment, for 1.0 or for the 1.2 feature pack. Before release, include in the manual pass: the Steam review list (NVDA/VoiceOver announce option name, selection state and position), the command palette, Stats data tables, and the Pile Health triage buttons. The automated tests above cover keyboard operation of the main flows. Before release, do a manual pass with NVDA (Windows), VoiceOver (macOS) and Orca (Linux) covering add → track → complete, library filtering, refresh, theme editing and restore.

## Known gaps

- Library grid arrow-key navigation moves focus between item links. A full ARIA `grid` pattern (row/column semantics) isn't implemented; items are exposed as a list with position and set size.
- The colour picker inputs (`<input type="color">`) rely on the OS picker's accessibility. A hex text field next to each one is the accessible alternative.
- Toasts disappear after 5–10 seconds. Undo stays available for 10 seconds, and the same action (restore deleted items) isn't otherwise available after that.


## Expansion Pack 2

- **Artwork Picker:** slot tabs (`role=tab`, `aria-selected`) with counts. Candidates are buttons whose accessible names include source, size, language and an adult flag. Arrow keys move between them, Enter or Space previews, and selection is shown by a thick outline **and** `aria-pressed`. A per-source status list explains missing sources in text.
- **Spoiler Shield:** hidden text is replaced by plain text and a labelled Reveal button, never only blurred or colored.
- **Moods:** toggle buttons with `aria-pressed` and a ✓/+ glyph.
- **Heatmap:** a grid with a focusable, labelled cell per active day, intensity shown with dots as well as color, and a **Show as table** alternative. Forced-colors styles are included.
- **Session timer:** a labelled group. The readout isn't a live region (so it doesn't announce every second); the header link states the running or paused status and duration.
- **Pile page:** every card is a labelled section; tables have captions and row headers.
- **Tests:** `tests/ui/pack2.test.tsx` runs axe (WCAG 2.2 A/AA plus best practices, with contrast checked separately) on the Pile page, the item page panels, the Artwork Picker, Spoiler Shield, settings and the heatmap. All pass.

## 2.1

- New screens (Simple Home, Library, item page, Add, Settings, Reminders card, confirmation dialog, first run)
  are checked with axe-core in `tests/ui/simple.test.tsx`; existing suites still pass.
- Toggles are `role="switch"` buttons with visible On/Off text. Mode pickers are radio groups with labels.
- Undo toasts use the polite live region with a keyboard-reachable Undo button; status changes in
  Notifications, check-up and triage are announced through `role="status"` regions.
- Omnibox: ARIA 1.2 combobox + listbox; arrow keys and Enter; Esc clears.
- Cover wall: `role="grid"` with roving tabindex (arrows, Home/End, Enter), accessible names per cover.
- Triage: single-key actions with visible key hints and `aria-keyshortcuts`; each action announced.
- The dialog focus trap now treats radio groups like browsers do (only the checked radio is a Tab stop).
- Backdrops keep text at WCAG AA via a computed scrim; “Reduce effects / high contrast”, `prefers-contrast`
  and `prefers-reduced-transparency` turn them off; nothing animates.
- Text options: larger text, line/letter spacing, dyslexia-friendly font preference, “more space” density.
- Not done: manual screen-reader passes (NVDA, Orca) on the new screens.

## 2.3 — flatter look, Compact density

Guarantees in every density × corner style × text size (enforced by tokens, stylelint and tests):

- Interactive targets ≥ 24×24 CSS px (WCAG 2.2 SC 2.5.8). A checkbox/radio and its label form one
  ≥ 24px target; standalone links are ≥ 24px tall; inline text links are exempt. Exception: the
  completion heatmap's 14px cells (the same data is available as a table, the “equivalent” exception).
- Text never below 12px (`max(12px, …)` everywhere; stylelint rejects smaller sizes); the base size is a
  percentage of the user's default, so OS/browser text scaling still applies.
- Focus ring 3px with 2px offset (unchanged), never clipped (`outline-offset: -3px` inside scroll rows).
- Flat control borders keep `--mp-border` (checked ≥ 3:1 by the theme contrast check).
- Long titles truncate with an ellipsis; the full title stays in the link text (accessible name) and
  `title` tooltip.

**Measured in the real Electron renderer** (`tests/e2e/layout.spec.ts`, Debian 12 container with xvfb,
window 1920×1080, DPR 1, DejaVu fonts — run 2026-12-02):

| | Normal | Compact |
| --- | --- | --- |
| Library list rows fully visible | **22** (target ≥ 20) | **30** (target ≥ 30) |
| List row height | 36px | 28px |
| Grid covers per row | 8 | 13 |
| Root font / control height | 14px / 32px | 12.5px / 24px |
| Targets < 24px, text < 12px, missing focus ring, axe WCAG 2.2 AA violations (incl. real colour contrast) on Home, Library list + grid, Item, Add dialog, Settings Appearance/Interface, Plan my weekend | 0 | 0 |
| Horizontal overflow at 760×520 with “Larger” text (Library, Home, Settings) | 0px | 0px |

Not done: manual screen-reader passes, Windows/macOS font metrics (the spec runs on Linux only), and a
keyboard-only pass by a person (the keyboard paths are covered by UI tests).

New keyboard behaviour: Space = Quick look (Full mode; X selects), F = favorite, 1–5 / Shift+1–5 / 0 =
rating. All appear in the `?` overlay and never fire while typing.

## 2.4 — Expansion Pack 3

- **Airing grid:** `role="grid"` labelled “Airing this week”, one tab stop (roving tabindex), ←/→,
  Home/End, Enter moves into the day; each day cell has a full label (“Tuesday Dec 15, today: 2
  episode(s)”). The **Agenda list** is a plain table alternative. Times are announced in full.
- **Tag autocomplete:** ARIA 1.2 combobox (`aria-expanded`, `aria-controls`,
  `aria-activedescendant`, listbox options) with ↑/↓, Enter and Esc.
- **Shortcut recorder:** a status message announces “Press the new key combination. Escape cancels;
  Backspace removes the shortcut.” Conflicts open an alertdialog. Single-key shortcuts never fire in
  text fields or while a dialog is open and can be turned off (WCAG 2.1.4).
- Status by text + icon everywhere (Aired / Airs in 2 days, ◌ 2 gaps, ⏸ Paused at …); values of
  sub-ratings are text plus a bar.
- Async results (saves, refreshes, undo) are announced by toasts (live regions).
- **Tested:** axe-core on the item page (Simple and Full), Highlights, Airing, Review gaps, Tag manager
  and Settings → Keyboard (`tests/ui/tracking.test.tsx`), plus the real-renderer layout/axe run in
  `tests/e2e/layout.spec.ts`. That run found that the resume ±minutes buttons had accessible names
  without their visible text (label-content-name-mismatch); fixed by dropping the extra `aria-label`.
- **Not done:** a manual screen-reader pass.

## 2.5 visual pass

- **Contrast:** every built-in theme × accent passes all 37 pairs in `CONTRAST_PAIRS` (text
  4.5:1; UI, borders, focus and media accents 3:1). This is tested in `tests/unit/look.test.ts`;
  measured ratios are in design-language.md. Density changes sizes only, so the results hold for
  Compact, Normal and Spacious.
- **High Contrast Light/Dark:** new built-in themes with solid borders, no shadows, no paper
  texture and no decorative motion.
- **Color vision:** simulated protanopia, deuteranopia and tritanopia (Machado 2009). The heatmap
  scale stays monotonic, and status colors stay at least 3:1 against the surface. Status and
  media chips always carry their own icon and text.
- **Motion:** Settings → Appearance → Motion (Match my computer / Full / Reduced / Off).
  - Reduced uses short fades only; Off makes every change instant.
  - Nothing flashes, there is no parallax, and nothing loops except loading indicators while
    loading.
  - The focus ring is never animated. Animations pause while the window is hidden.
- **Screen readers:**
  - Pick for Me results are in the live region from the first frame; the flip is CSS only.
  - The completion flourish is `aria-hidden`; the toast or live region already announces the
    change.
  - Illustrations are `aria-hidden` with the meaning in the text.
- **Toasts:** they pause while hovered or focused and are never dismissed while focused.
  Polite and assertive announcement is unchanged.
- **Fonts:**
  - The dyslexia-friendly font also replaces the serif headings.
  - Text size and the 12 px floor are unchanged.
  - Fallback stacks keep the app usable if a bundled font fails.
- **Tested:**
  - axe-core in jsdom on Home (Simple and Full), Settings → Appearance, the empty Library and
    Pick for Me (`tests/ui/look.test.tsx`).
  - The real-renderer axe/targets/overflow run in `tests/e2e/layout.spec.ts`. That run caught axe
    measuring the Add dialog mid-fade (13 color-contrast nodes). The spec now waits for finite
    animations to settle before running axe; the settled dialog passes.
- **Not done:**
  - a manual screen-reader pass;
  - a manual 200%-zoom and 320 px reflow walkthrough of the new Home. The existing e2e overflow
    checks still pass at the sizes they cover.

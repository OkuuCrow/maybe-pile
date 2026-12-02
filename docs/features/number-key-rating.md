# Number-key rating (2.3, core)

With a library row focused (or on an item page), not in a text field:

| Key | Rating (stored 1–10, shown as stars) |
| --- | --- |
| 1 … 5 | 1 … 5 stars (2, 4, 6, 8, 10) |
| Shift + 1 … 5 | ½, 1½, 2½, 3½, 4½ stars |
| 0 | clear the rating |

Uses `KeyboardEvent.code` (works on every layout and the numpad). Each change is announced through the
toast live region with **Undo**. Settings → Interface → Small helpers → *Rate with number keys*
(default on). Listed in the `?` shortcut overlay; no conflicts (Ctrl/⌘+1/2 navigation still work).

# Favorites (2.3, core)

A star toggle on library rows/cards and the item page marks a favorite, independent of rating. It is
a `button` with `aria-pressed` and a visible text state (“Favorite” / “Add to Favorites”; compact
stars have a full accessible name).

- Keyboard: **F** on a focused library row or on the item page. Bulk: **Favorite / Unfavorite** in the
  bulk bar. Every change shows an **Undo** toast.
- Library filter **Only favorites** (Filters → Marks), sort **Favorites first**, route `#/library/favorites`.
- Home (Full mode): **Favorites** widget (layout component `favorites`).
- Stored as `items.favorited_at` (timestamp). Included in JSON export (`pack23.favorites`), the CSV
  `favorite` column and full backups.

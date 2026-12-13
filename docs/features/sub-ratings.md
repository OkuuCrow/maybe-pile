# Sub-ratings (2.4, Full mode)

Rate a few **aspects** of an item next to the overall rating. Aspects are optional, and the
overall rating is never computed from them.

- **Item page → Rate aspects:** each active aspect has the same 0.5–5 star control as the overall
  rating (stored on the 1–10 scale like every rating). Values are shown as text plus a small bar,
  never as color alone. A run picker appears when the item has more than one run; the latest run is
  shown by default.
- **Suggestion:** with two or more aspect values, "Average of your aspects: 4 stars — use as overall
  rating?" offers a one-click copy. It never applies itself. Turn the offer off in
  Settings → Features → Tracking.
- **Default aspects** (editable per type):
  - Movies / TV / Anime: Story, Characters & acting, Visuals, Sound & music
  - Games: Gameplay, Story, Visuals & audio, Performance & polish
  - Books: Plot, Writing, Characters, Pacing
- **Settings → Features → Tracking → Sub-rating aspects:** rename, reorder, add (at most 6 active per
  type), **Hide** (archive: values are kept and come back when shown again) and **Delete**. Deleting
  an aspect that has values states how many items have one and offers **Keep it hidden instead**.
- **Library:** Filters → Tracking → *Aspect* + *at least*, and the sort *Aspect rating*.
- **Stats:** Sub-ratings table with the average per aspect and type (Full mode).
- **Export:** JSON `pack24.aspects` / `pack24.aspectRatings`. CSV adds one `aspect: <Name>` column
  per active aspect (current run, star value). CSV aspect columns are export-only; importing a CSV
  ignores them without a warning.

Storage: `rating_aspects`, `item_aspect_ratings` (see [data-model](../data-model.md)). Golden
vectors: `tests/golden/aspects.json`.

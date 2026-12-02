# Drop reasons (2.3, advanced)

When a single item becomes **Dropped**, a non-blocking, skippable card asks why (defaults: Too long,
Lost interest, Didn't run well, Not for me, Other + an optional one-line note). Bulk drops never prompt;
the toast offers **Set reason for all…**.

- Shown on the item page (editable), filterable in the library (Filters → Marks → Drop reason), counted
  in Stats (“Why things were dropped”, a table).
- The list is editable in Settings → Interface. Renaming changes the label everywhere; “Remove from
  list” archives the reason, so items that used it keep it (never data loss).
- **Recommendation signal** (`src/domain/polish.ts` `dropPenalty`): for a candidate, each dropped item
  with reasons contributes `jaccard(features) × weight`, where features are genres + creators and weight
  is Not for me 0.25, Lost interest 0.15, Too long 0.10, Other/custom 0.10, Didn't run well **0**. The
  total is capped at 0.3 and the score becomes `score × (1 − penalty)`; the recommendation lists
  “Similar to things you dropped, so ranked a little lower”.

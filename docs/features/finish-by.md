# Finish-by estimate (2.3, advanced)

“Likely done around *date* (between *a* and *b*; medium confidence, 1.3 episodes a day)” on the item
page and Continue rows (Full mode).

- Pace = progress in the last 30 days (Settings: 14/30/60/90) ÷ days since the first activity in that
  window, at least 7 days (one binge is not a daily pace). Sources: watched episodes (TV/anime), page
  deltas (books with a page count), session hours or hours entries (games, remaining from Pile Time),
  percent entries (anything else). Current run only.
- Confidence by active days: ≥ 8 high (range ×0.8–1.3), ≥ 4 medium (×0.65–1.6), 2–3 low (×0.5–2.2).
- “Not enough data yet” when the total is unknown, there is no recent progress, fewer than two active
  days, or the pace implies more than three years. Calendar-day maths (no DST drift); injected clock.
- Code: `src/domain/finish-by.ts`.

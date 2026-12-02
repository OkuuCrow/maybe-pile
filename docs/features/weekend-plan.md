# Plan my weekend (2.3, advanced)

`#/weekend` (More → Plan my weekend). Enter total hours or per-day blocks (Fri/Sat/Sun), optionally
types and a mood. Maybe Pile proposes Up Next / Planned items whose **remaining** time (Pile Time) fits.

- Deterministic 0/1 knapsack in 5-minute units with a seeded bonus (re-roll = new seed → a different
  near-optimal mix) and a preference for Up Next order. Per-day blocks are filled in turn; an item never
  spans two blocks.
- Items without an estimate are excluded and listed; enter minutes to include them in this plan.
- **Add to Up Next** adds the plan; nothing changes before that. Pure local logic
  (`src/domain/weekend-plan.ts`).

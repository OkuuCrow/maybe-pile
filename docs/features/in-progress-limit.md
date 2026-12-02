# In-progress limit (2.3, advanced)

Optional **soft** limit per media type (Settings → Interface → Small helpers; default: no limit).

- After anything starts an item beyond the limit — a status change, bulk edit, one-tap progress that
  auto-starts, Triage, Pick for Me — an inline notice says e.g. “4 games in progress — your soft limit
  is 3. Nothing was blocked.” with **Start anyway** and **Put another on hold…** (lists the other
  in-progress items of that type, least recently updated first).
- It never blocks and never reverts. Imports never start items, so they never warn.
- Home (Full mode) shows “3 of 3 games in progress” above Continue for types with a limit.
- Detection is in one place: the renderer API wrapper emits a status-change event after every
  successful status-changing call (`src/renderer/app/api.ts`).

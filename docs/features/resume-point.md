# Movie resume point (2.4, core for movies)

A movie can be partly watched. Simple Mode shows this as **Where I stopped**.

- **Item page:** a *Paused at* field with ±5 / ±15 minute buttons, *Save resume point* and *Start over*.
  With a known runtime it shows "Paused at 1:12:30 — 58%" with a progress bar and the remaining time.
  Without one, any value up to 24 hours is accepted and no percent is shown.
- **Input grammar** (case-insensitive): `1:12:30` (h:mm:ss), `72:30` (m:ss, minutes may exceed 59),
  `1h12m`, `1h 12m 30s`, `72m`, `90 min`, `1.5h`, `4350s`, or a plain number meaning minutes.
  Stored as whole seconds, shown as `h:mm:ss`. Errors are shown next to the field.
- **Status:** saving a resume point on a Planned movie *suggests* In Progress (toast with a button);
  it is never changed automatically.
- **Clearing:** a later viewing (marking it watched), Completed status, or *Start over* clears it.
  Every change stays in History as a "Paused at …" entry (unit: seconds), editable like any other
  entry.
- **Runtime changes:** if a refresh shortens the runtime below the saved position, the position is
  kept, the percent is clamped for display, and a notice says so.
- **Elsewhere:** library cards and Continue rows show the summary; Pile Time and Pick for Me use
  the remaining minutes ("Runtime 2.0 h, paused after 72 min").

Storage: `progress_events` rows of kind `position` (value = seconds, NULL = Start over), per run.
Golden vectors: `tests/golden/resume-point.json`.

# Waiting for more (2.3, advanced)

On a Completed or On Hold item: **Mark as waiting** for the next season, a sequel, the next book, DLC or
something else, with an optional expected date. The status never changes.

- Home widget and library filter (Waiting / New content available), route `#/library/waiting`.
- When a **user-initiated** metadata refresh (item → Refresh details) or a **Release Radar update** finds
  more seasons/episodes, a newer air date (incl. anime next airing) or a changed release date compared
  with the snapshot taken when the flag was set, the item gets a **New content available** badge with
  actions: Add to Up Next, Move back to In Progress, Keep waiting (new baseline), Clear flag.
- Notification category **New content** (off by default; quiet hours, caps, privacy levels, mute and
  exactly-once claims apply). Detection requires an in-app refresh: the headless reminder helper has no
  network access, it only reports what the app already found.

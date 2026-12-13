# How I experienced it (2.4, Full mode)

Record how and where you played, watched or read something, per run.

- **Item page → How I experienced it:** *Platform / service* (games) and *Format* pickers, plus an
  optional venue or service note (120 characters, e.g. the cinema's name). Derived badges are shown
  as text chips: **Seen in a cinema**, **Played on Steam Deck**.
- **Default options** (editable per type in Settings → Features → Tracking):
  - Games, platform: PC, Steam Deck, Switch, PlayStation, Xbox, Mobile, Other
  - Movies and TV, format: Cinema, Streaming, Disc, Broadcast, Other
  - Anime, format: Cinema, Streaming (sub), Streaming (dub), Disc, Broadcast, Other
  - Books, format: Print, E-book, Audiobook, Library loan, Other
- Options can be added, renamed, reordered and hidden. Hidden options stay on records that already
  use them. The built-in *Cinema* and *Steam Deck* options keep their badge after a rename.
- **Library:** Filters → Tracking → *Platform / service*, *Format*, *Seen in cinema*.
- **Stats:** "How I experienced it" counts per platform/format for the selected year (by the run's
  completion date, else its start date, else when the record was last changed).
- The Ownership feature is not linked: options stay plain (decision recorded in
  [product-decisions](../product-decisions.md)).

Storage: `experience_options`, `run_experiences`. JSON `pack24.experienceOptions` /
`pack24.experiences`. Options merge on import by built-in key, then by name.

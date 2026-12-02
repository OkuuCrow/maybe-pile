# Export to Markdown (2.3, advanced)

Settings → Data → **Export to Markdown**. Export only — JSON export and full backups are the formats
that restore.

- One `.md` per item in a folder per type (Movies, TV, Anime, Games, Books) or one combined file.
  YAML front matter: id, type, title, status, rating (stars), favorite, dates, tags, moods, lists,
  external ids, progress; optional notes and journal.
- Spoiler-flagged notes/journal entries are excluded unless you opt in. Private data (loans, prices
  paid, who recommended it) only with an explicit opt-in. Covers: only images **you** chose, copied to
  `covers/`; provider artwork is never copied.
- Safety: folder via the native dialog in main (renderer only sees a token); **Preview** lists every
  name that already exists and the numbered name the new file will get; files are written with
  exclusive create (`wx`), so nothing is ever overwritten even if a file appears between preview and
  export. File names: Windows-reserved names (CON, NUL, COM1…), `<>:"/\|?*`, control characters,
  trailing dots/spaces, NFC normalization, 120-byte cap, case-insensitive collisions. YAML strings are
  always double-quoted and fully escaped (tested by round-trip).

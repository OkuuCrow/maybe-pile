# Quotes & highlights (2.4, Full mode)

Keep favorite lines, passages or moments tied to an item, separate from notes and the journal.

- **Add:** the *Add highlight* button on the item page or the **H** key (remappable). Paste the text
  and press Ctrl/⌘+S or *Save highlight*. Up to **2,000 characters**; the dialog notes that long
  excerpts of copyrighted works don't belong here.
- **Fields:** text, optional location (page, chapter, timestamp, episode or free text), optional
  personal note, favorite star, and a **spoiler** flag that is on by default for items that aren't
  Completed.
- **Actions per highlight:** copy, star, edit, move to another item (e.g. after merging duplicates),
  delete with **Undo**.
- **Highlights page** (More → Highlights, `#/highlights`): full-text search (FTS5, accent-insensitive),
  filters by type, favorites and date range, select, *Copy as Markdown*, *Export Markdown* / *Export
  plain text* (native save dialog, never overwrites). Spoiler highlights of items with Spoiler Shield
  on stay hidden until revealed and are left out of copies and exports unless **Include spoilers** is
  ticked.
- **Random highlight on Home:** optional card (Settings → Features → Tracking, off by default). It
  never picks a spoiler highlight of a shielded item.
- **Markdown export** (Settings → Data): *Include highlights* is off by default.
- **Privacy:** highlight text is never written to logs, notifications, share cards/pages or the
  change-log text.
- **Export/backup:** JSON `pack24.highlights`; full backups include them. Deleting an item removes
  its highlights; moving an item to Recently deleted keeps them until it's purged.

Storage: `highlights` + `highlights_fts` (triggers keep the index in sync).

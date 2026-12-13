# Tag manager (2.4, Full mode) and tag autocomplete (core)

**Tag manager** (More → Tag manager, `#/tags`; also linked from Settings → Data and from an item's
tags):

- Every tag with its item count and last use. Search, and sort by name, most used or recently used.
  Clicking a tag opens the library filtered by it.
- **Rename:** if the new name matches another tag (ignoring case, accents and spacing), you're offered
  **Merge into the existing tag** instead of an error.
- **Merge:** select two or more tags, choose the one to keep (optionally give it a new name), see a
  preview (items affected, items that had several of them), confirm. One transaction.
- **Delete:** removes the tag from items (the items stay); the confirmation states the count.
- **Clean up unused tags:** lists tags no item uses, then removes them.
- **Undo:** every rename, merge, delete and cleanup shows an **Undo** toast. Undo uses a snapshot kept
  for the session (the last 20 operations) and works once per operation.

**Normalization** (golden vectors `tests/golden/tags.json`): Unicode NFC, control characters
removed, trimmed, inner whitespace collapsed, at most 64 characters. Uniqueness ignores case **and
accents** ("Café" = "cafe"), as every library since 1.0 has done. The display spelling of the
first-created tag is kept. At most 100 tags per item.

**Autocomplete** (core, also in Simple Mode): the Tags field in item edit and bulk edit, and *Find a
tag* in library filters (shown when there are more than 60 tags) is an ARIA combobox. Suggestions
rank prefix matches first, then by how often and how recently a tag is used, and end with an
explicit **Create "…"** entry. Use ↑/↓ and Enter to pick, Esc to close; typing a comma adds the text
as typed. Import previews show counts only, so there's nothing to autocomplete there.

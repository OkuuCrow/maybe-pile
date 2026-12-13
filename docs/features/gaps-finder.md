# Gaps finder (2.4, Full mode; the badge also shows in Simple Mode)

Find holes in what you've watched or read.

**What counts as a gap** (TV and anime with episode data):
1. **Hole:** an unwatched episode before your latest watched episode in the same season.
2. **Missing season:** a regular season with known episodes, none watched, between two seasons you
   have watched (one row per season).
3. **Aired:** an unwatched episode after your latest watched one whose air date is known and before
   today.
4. **Specials** (Settings → Features → Tracking, off by default): unwatched season-0 episodes that
   have aired.
5. **Book series:** an unfinished entry positioned before the furthest finished entry ("You've
   finished #1 and #3 but not #2").

Never gaps: unknown totals, unknown or future air dates, and **skipped** episodes.

- **Item page → Gaps:** each gap with **Mark watched**, **Mark skipped**, **Dismiss** and **Jump to
  episode** (or **Open** for a series entry). Dismissed gaps are listed under *Dismissed* with
  **Restore**. Dismissals apply to the current run; series dismissals apply to every run.
- **Badge:** "2 gaps" on the item page header and library cards. In Simple Mode the badge shows but
  isn't a link, because the Gaps panel is Full-mode only.
- **Library:** Filters → Tracking → *Has gaps*.
- **Review gaps** (More → Review gaps, `#/gaps`): steps through every item with gaps. Keys: **J / K**
  next and previous, **W / S / D** mark the first gap watched, skipped, or dismiss it. These single
  keys never fire in text fields or dialogs, and they are off when single-key shortcuts are turned
  off.

Gaps are computed, not stored; only dismissals are (`dismissed_gaps`). Golden vectors:
`tests/golden/gaps.json`. A unit test checks a 4,000-episode show in under 200 ms.

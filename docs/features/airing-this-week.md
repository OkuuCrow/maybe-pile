# Airing this week (2.4, Full mode)

A weekly schedule of new episodes for the shows and anime you follow (More → Airing this week,
`#/airing`).

- **Week grid** (a labelled ARIA grid: ←/→ between days, Home/End, Enter moves into a day's entries)
  or the **Agenda list** table. Previous / Today / Next week. Filters: TV only, Anime only, In
  Progress only. Your view choice is remembered.
- Each entry has the cover, title, `S2E5` and episode title (hidden by Spoiler Shield), the **local**
  air time (or "time TBD" for date-only entries), the source, and **Aired** / **Airs in 2 days** as
  text. Aired episodes have a **Mark watched** button that records the episode in progress and
  history. An episode the item doesn't have yet is added first.
- **Followed shows:** TV and anime that are In Progress, plus (by default) Planned and
  waiting-for-more shows. Each needs a TVmaze, AniList or TMDB id (shows added from those sources
  have one).
- **Sources** (Settings → Providers turns them on or off; Settings → Features → Tracking sets their
  order):
  - **TVmaze** (TV, key-free, CC BY-SA, on by default)
  - **AniList** (anime, key-free, **off by default**)
  - **TMDB** (TV and anime, only with your own key)
  When sources disagree, the first in your order wins and the entry says the others differ.
  Attribution for each source is listed under the schedule.
- **Cache:** fetched entries are stored locally with `fetched_at` and `source`, so the page works
  offline with a "Last updated" label. Refresh on demand, or opt in to a background refresh shortly
  after startup (online only, rate-limited, never blocks startup). Entries more than 35 days old are
  pruned. A failed refresh keeps the old cache. The cache is **not** included in exports or backups
  because it can be rebuilt.
- **Times:** stored in UTC with a precision (`datetime` / `date`), shown in your computer's time
  zone (DST-aware) and announced in full ("Tuesday 8:30 PM"). Times are as reported by the source
  and may vary by region or service.
- **Export week (.ics):** native save dialog, stable UIDs, RFC 5545 escaping and 75-octet folding.
- **Episode aired notification** (Settings → Notifications, off by default): fires from the cached
  schedule, so the closed-app reminder check needs no network. It follows quiet hours, caps,
  privacy levels and the exactly-once rules.
- **Next episode** on Continue rows and library cards ("Next episode: airs tomorrow").

Live provider calls were **not** made in this build; see [providers](../providers.md) and the
2.4 report.

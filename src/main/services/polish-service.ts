/**
 * 2.3 Polish Pack (§3) — main-process logic. Pure rules live in src/domain
 * (paste-link, finish-by, on-this-day, weekend-plan, polish, markdown-export);
 * this service reads/writes the library and composes them.
 *
 * Nothing here changes an item's status automatically: "waiting for more"
 * detection only sets a badge; limits only warn; drop reasons are optional.
 */
import { randomUUID } from 'node:crypto';
import type { Db } from '../../db/connection';
import { readSettings } from '../../db/repositories/config-repo';
import { summariesWhere } from '../../db/repositories/items-repo';
import { addDays, localDate } from '../../domain/dates';
import { estimateFinishBy, type FinishByResult, type PacePoint, type PaceUnit } from '../../domain/finish-by';
import { onThisDay, type DayEntry, type OnThisDayGroup } from '../../domain/on-this-day';
import { planWeekend, type PlanCandidate, type WeekendPlan } from '../../domain/weekend-plan';
import {
  checkInProgressLimit,
  detectNewContent,
  type ContentSnapshot,
  type LimitCheck,
  type WaitingKind,
} from '../../domain/polish';
import { tagKey } from '../../domain/normalize';
import { MEDIA_TYPES, type MediaType } from '../../shared/enums';
import { appError } from '../../shared/result';
import type { ItemSummary } from '../../shared/types';
import type { ServiceContext } from './context';
import type { PileTimeService } from './pile-time-service';

export interface DropReasonView {
  id: string;
  key: string | null;
  label: string;
  archived: boolean;
  /** Items currently carrying this reason. */
  count: number;
}

export interface ItemDropView {
  reasons: { id: string; label: string; archived: boolean }[];
  note: string | null;
}

export interface WaitingView {
  kind: WaitingKind;
  expectedDate: string | null;
  newContentAt: string | null;
  newContentSummary: string | null;
  createdAt: string;
}

export interface LimitStatusView {
  type: MediaType;
  limit: number;
  inProgress: number;
}

const toLocalDate = (iso: string | null): string | null => {
  if (!iso) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso;
  const t = Date.parse(iso);
  return Number.isFinite(t) ? localDate(new Date(t)) : null;
};

export class PolishService {
  constructor(
    private readonly ctx: ServiceContext,
    private readonly pileTime: PileTimeService,
  ) {}

  private get db(): Db {
    return this.ctx.db();
  }
  private now(): string {
    return this.ctx.clock.now().toISOString();
  }
  private today(): string {
    return localDate(this.ctx.clock.now());
  }
  private requireItem(id: string): { id: string; type: MediaType; status: string; title: string } {
    const r = this.db.get<{ id: string; type: MediaType; status: string; title: string }>(
      'SELECT id, type, status, title FROM items WHERE id = ? AND deleted_at IS NULL',
      [id],
    );
    if (!r) throw appError('NOT_FOUND', 'That item no longer exists.');
    return r;
  }

  /* ------------------------------------------------------------------ §3.2 favorites */

  setFavorite(ids: readonly string[], favorite: boolean): { changed: number } {
    const now = this.now();
    let changed = 0;
    this.db.transaction(() => {
      for (const id of ids) {
        changed += this.db.run(
          favorite
            ? 'UPDATE items SET favorited_at = ? WHERE id = ? AND deleted_at IS NULL AND favorited_at IS NULL'
            : 'UPDATE items SET favorited_at = NULL WHERE id = ? AND deleted_at IS NULL AND favorited_at IS NOT NULL',
          favorite ? [now, id] : [id],
        ).changes;
      }
    });
    return { changed };
  }

  favorites(limit = 24): ItemSummary[] {
    return summariesWhere(
      this.db,
      'i.favorited_at IS NOT NULL',
      [],
      `ORDER BY i.favorited_at DESC LIMIT ${Math.min(200, limit)}`,
    );
  }

  /* ------------------------------------------------------------------ §3.6 drop reasons */

  dropReasons(includeArchived = false): DropReasonView[] {
    return this.db
      .all<{ id: string; key: string | null; label: string; archived_at: string | null; n: number }>(
        `SELECT r.id, r.key, r.label, r.archived_at,
                (SELECT count(*) FROM item_drop_reasons x JOIN items i ON i.id = x.item_id
                  WHERE x.reason_id = r.id AND i.deleted_at IS NULL) AS n
         FROM drop_reasons r ${includeArchived ? '' : 'WHERE r.archived_at IS NULL'} ORDER BY r.position, r.label`,
      )
      .map((r) => ({ id: r.id, key: r.key, label: r.label, archived: r.archived_at !== null, count: r.n }));
  }

  /** Create (id null) or rename. Renaming never touches items; they reference the reason by id. */
  saveDropReason(id: string | null, label: string): DropReasonView[] {
    const clean = label.trim().replace(/\s+/g, ' ');
    if (!clean || clean.length > 40) throw appError('VALIDATION', 'A reason needs 1–40 characters.');
    const key = tagKey(clean);
    const clash = this.db.get<{ id: string }>(
      'SELECT id FROM drop_reasons WHERE label_key = ? AND archived_at IS NULL AND id <> ?',
      [key, id ?? ''],
    );
    if (clash) throw appError('VALIDATION', `There is already a reason called “${clean}”.`);
    const now = this.now();
    if (id) {
      if (
        this.db.run('UPDATE drop_reasons SET label = ?, label_key = ?, updated_at = ? WHERE id = ?', [
          clean,
          key,
          now,
          id,
        ]).changes === 0
      )
        throw appError('NOT_FOUND', 'That reason no longer exists.');
    } else {
      const pos = this.db.get<{ p: number | null }>('SELECT max(position) AS p FROM drop_reasons')?.p ?? -1;
      if (
        (this.db.get<{ n: number }>('SELECT count(*) AS n FROM drop_reasons WHERE archived_at IS NULL')?.n ??
          0) >= 30
      )
        throw appError('VALIDATION', 'You can have at most 30 reasons.');
      this.db.run(
        'INSERT INTO drop_reasons (id, key, label, label_key, position, created_at, updated_at) VALUES (?, NULL, ?, ?, ?, ?, ?)',
        [randomUUID(), clean, key, pos + 1, now, now],
      );
    }
    return this.dropReasons();
  }

  /** "Delete" archives: the reason leaves the list but items that used it keep showing it. */
  archiveDropReason(id: string, archived: boolean): DropReasonView[] {
    this.db.run('UPDATE drop_reasons SET archived_at = ?, updated_at = ? WHERE id = ?', [
      archived ? this.now() : null,
      this.now(),
      id,
    ]);
    return this.dropReasons();
  }

  itemDrop(itemId: string): ItemDropView {
    const reasons = this.db
      .all<{ id: string; label: string; archived_at: string | null }>(
        `SELECT r.id, r.label, r.archived_at FROM item_drop_reasons x JOIN drop_reasons r ON r.id = x.reason_id
         WHERE x.item_id = ? ORDER BY r.position`,
        [itemId],
      )
      .map((r) => ({ id: r.id, label: r.label, archived: r.archived_at !== null }));
    const note =
      this.db.get<{ note: string }>('SELECT note FROM item_drop_notes WHERE item_id = ?', [itemId])?.note ??
      null;
    return { reasons, note };
  }

  setItemDrop(
    itemIds: readonly string[],
    reasonIds: readonly string[],
    note: string | null,
  ): { changed: number } {
    const valid = new Set(this.dropReasons(true).map((r) => r.id));
    for (const r of reasonIds) if (!valid.has(r)) throw appError('VALIDATION', 'Unknown drop reason.');
    const cleanNote = note?.trim().replace(/\s+/g, ' ').slice(0, 140) || null;
    const now = this.now();
    let changed = 0;
    this.db.transaction(() => {
      for (const id of itemIds) {
        this.requireItem(id);
        this.db.run('DELETE FROM item_drop_reasons WHERE item_id = ?', [id]);
        for (const r of reasonIds)
          this.db.run('INSERT INTO item_drop_reasons (item_id, reason_id, set_at) VALUES (?, ?, ?)', [
            id,
            r,
            now,
          ]);
        this.db.run('DELETE FROM item_drop_notes WHERE item_id = ?', [id]);
        if (cleanNote)
          this.db.run('INSERT INTO item_drop_notes (item_id, note, set_at) VALUES (?, ?, ?)', [
            id,
            cleanNote,
            now,
          ]);
        changed++;
      }
    });
    return { changed };
  }

  /** Stats: dropped items per reason (items without a reason are counted as "No reason given"). */
  dropStats(): { label: string; count: number }[] {
    const rows = this.db.all<{ label: string; n: number }>(
      `SELECT r.label, count(*) AS n FROM item_drop_reasons x JOIN drop_reasons r ON r.id = x.reason_id
       JOIN items i ON i.id = x.item_id WHERE i.deleted_at IS NULL AND i.status = 'dropped'
       GROUP BY r.id ORDER BY n DESC, r.label`,
    );
    const none =
      this.db.get<{ n: number }>(
        `SELECT count(*) AS n FROM items i WHERE i.deleted_at IS NULL AND i.status = 'dropped'
         AND NOT EXISTS (SELECT 1 FROM item_drop_reasons x WHERE x.item_id = i.id)`,
      )?.n ?? 0;
    return [
      ...rows.map((r) => ({ label: r.label, count: r.n })),
      ...(none ? [{ label: 'No reason given', count: none }] : []),
    ];
  }

  /** Dropped items with reasons, as recommendation signals (§3.6 formula in src/domain/polish.ts). */
  droppedSignals(): { features: string[]; reasonKeys: string[] }[] {
    const rows = this.db.all<{ item_id: string; key: string | null }>(
      `SELECT x.item_id, COALESCE(r.key, 'other') AS key FROM item_drop_reasons x JOIN drop_reasons r ON r.id = x.reason_id
       JOIN items i ON i.id = x.item_id WHERE i.deleted_at IS NULL AND i.status = 'dropped'`,
    );
    const byItem = new Map<string, string[]>();
    for (const r of rows) byItem.set(r.item_id, [...(byItem.get(r.item_id) ?? []), r.key ?? 'other']);
    return [...byItem.entries()].map(([id, keys]) => ({ features: this.features(id), reasonKeys: keys }));
  }

  features(itemId: string): string[] {
    const g = this.db.all<{ v: string }>(
      'SELECT lower(g.name) AS v FROM item_genres ig JOIN genres g ON g.id = ig.genre_id WHERE ig.item_id = ?',
      [itemId],
    );
    const c = this.db.all<{ v: string }>(
      'SELECT lower(c.name) AS v FROM item_creators ic JOIN creators c ON c.id = ic.creator_id WHERE ic.item_id = ?',
      [itemId],
    );
    return [...g.map((x) => `g:${x.v}`), ...c.map((x) => `c:${x.v}`)];
  }

  /* ------------------------------------------------------------------ §3.7 waiting for more */

  snapshot(itemId: string): ContentSnapshot {
    const s = this.db.get<{
      seasons: number;
      episodes: number;
      latest: string | null;
      release: string | null;
    }>(
      `SELECT (SELECT count(*) FROM seasons WHERE item_id = i.id AND season_number > 0) AS seasons,
              (SELECT count(*) FROM episodes WHERE item_id = i.id) AS episodes,
              (SELECT max(air_date) FROM episodes WHERE item_id = i.id) AS latest,
              i.release_date AS release
       FROM items i WHERE i.id = ?`,
      [itemId],
    );
    let latest = s?.latest ?? null;
    const anime = this.db.get<{ next: string | null }>(
      'SELECT substr(next_airing_at, 1, 10) AS next FROM anime_details WHERE item_id = ?',
      [itemId],
    );
    if (anime?.next && (!latest || anime.next > latest)) latest = anime.next;
    return {
      seasons: s?.seasons ?? 0,
      episodes: s?.episodes ?? 0,
      latestDate: latest,
      releaseDate: s?.release ?? null,
    };
  }

  waiting(itemId: string): WaitingView | null {
    const r = this.db.get<{
      kind: WaitingKind;
      expected_date: string | null;
      new_content_at: string | null;
      new_content_summary: string | null;
      created_at: string;
    }>(
      'SELECT kind, expected_date, new_content_at, new_content_summary, created_at FROM waiting_flags WHERE item_id = ?',
      [itemId],
    );
    return r
      ? {
          kind: r.kind,
          expectedDate: r.expected_date,
          newContentAt: r.new_content_at,
          newContentSummary: r.new_content_summary,
          createdAt: r.created_at,
        }
      : null;
  }

  setWaiting(itemId: string, kind: WaitingKind, expectedDate: string | null): WaitingView {
    const it = this.requireItem(itemId);
    if (it.status !== 'completed' && it.status !== 'on_hold')
      throw appError('VALIDATION', '“Waiting for more” is for Completed or On Hold items.');
    const now = this.now();
    const base = JSON.stringify(this.snapshot(itemId));
    this.db.run(
      `INSERT INTO waiting_flags (item_id, kind, expected_date, baseline, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(item_id) DO UPDATE SET kind = excluded.kind, expected_date = excluded.expected_date, updated_at = excluded.updated_at`,
      [itemId, kind, expectedDate, base, now, now],
    );
    const w = this.waiting(itemId);
    if (!w) throw appError('INTERNAL', 'The flag could not be saved.');
    return w;
  }

  clearWaiting(itemId: string): null {
    this.db.run('DELETE FROM waiting_flags WHERE item_id = ?', [itemId]);
    return null;
  }

  /** "Got it": keeps waiting, but the current content becomes the new baseline. */
  acknowledgeNewContent(itemId: string): WaitingView | null {
    this.db.run(
      'UPDATE waiting_flags SET baseline = ?, new_content_at = NULL, new_content_summary = NULL, updated_at = ? WHERE item_id = ?',
      [JSON.stringify(this.snapshot(itemId)), this.now(), itemId],
    );
    return this.waiting(itemId);
  }

  /**
   * Called after a user-initiated metadata refresh or Release Radar update. Compares the
   * current content with the flag's baseline; sets the badge, never the status.
   * Returns the item ids that newly gained "New content available".
   */
  checkWaiting(itemIds?: readonly string[]): string[] {
    const rows = this.db.all<{ item_id: string; baseline: string; new_content_at: string | null }>(
      `SELECT item_id, baseline, new_content_at FROM waiting_flags${itemIds ? ` WHERE item_id IN (${itemIds.map(() => '?').join(',') || "''"})` : ''}`,
      itemIds ? [...itemIds] : [],
    );
    const found: string[] = [];
    const today = this.today();
    for (const r of rows) {
      if (r.new_content_at) continue;
      let base: ContentSnapshot;
      try {
        base = JSON.parse(r.baseline) as ContentSnapshot;
      } catch {
        continue;
      }
      const f = detectNewContent(base, this.snapshot(r.item_id), today);
      if (f.found) {
        this.db.run(
          'UPDATE waiting_flags SET new_content_at = ?, new_content_summary = ?, updated_at = ? WHERE item_id = ?',
          [this.now(), f.summary, this.now(), r.item_id],
        );
        found.push(r.item_id);
      }
    }
    return found;
  }

  waitingList(): ItemSummary[] {
    return summariesWhere(
      this.db,
      'EXISTS (SELECT 1 FROM waiting_flags w WHERE w.item_id = i.id)',
      [],
      'ORDER BY (wf.new_content_at IS NULL), wf.expected_date IS NULL, wf.expected_date, i.sort_title LIMIT 200',
    );
  }

  /* ------------------------------------------------------------------ §3.5 limits */

  private limits() {
    return readSettings(this.db).settings.polish.inProgressLimits;
  }

  limitStatus(): LimitStatusView[] {
    const limits = this.limits();
    const counts = new Map(
      this.db
        .all<{ type: MediaType; n: number }>(
          "SELECT type, count(*) AS n FROM items WHERE deleted_at IS NULL AND status = 'in_progress' GROUP BY type",
        )
        .map((r) => [r.type, r.n]),
    );
    return MEDIA_TYPES.flatMap((t) => {
      const l = limits[t];
      return l ? [{ type: t, limit: l, inProgress: counts.get(t) ?? 0 }] : [];
    });
  }

  /** Before starting `itemId`: would it go past the soft limit? (null = no limit set) */
  checkStart(itemId: string): LimitCheck | null {
    const it = this.requireItem(itemId);
    const n =
      this.db.get<{ n: number }>(
        "SELECT count(*) AS n FROM items WHERE deleted_at IS NULL AND status = 'in_progress' AND type = ?",
        [it.type],
      )?.n ?? 0;
    return checkInProgressLimit(this.limits(), it.type, n, it.status === 'in_progress');
  }

  /** In-progress items of a type (for "Put another on hold…"), least recently active first. */
  inProgressOfType(type: MediaType, excludeId: string | null): ItemSummary[] {
    return summariesWhere(
      this.db,
      "i.status = 'in_progress' AND i.type = ? AND i.id <> ?",
      [type, excludeId ?? ''],
      'ORDER BY i.updated_at ASC LIMIT 50',
    );
  }

  /* ------------------------------------------------------------------ §3.8 finish-by */

  finishBy(itemId: string): FinishByResult & { unitLabel: string | null } {
    const it = this.requireItem(itemId);
    const windowDays = readSettings(this.db).settings.polish.finishByWindowDays;
    const today = this.today();
    const from = addDays(today, -(windowDays + 1));
    const res = (unit: PaceUnit, points: PacePoint[], remaining: number | null) => ({
      ...estimateFinishBy({ today, unit, points, remaining, windowDays }),
      unitLabel: unit,
    });
    const pass = this.db.get<{ pass: number }>('SELECT pass FROM items WHERE id = ?', [itemId])?.pass ?? 1;

    if (it.type === 'tv' || it.type === 'anime') {
      const t = this.db.get<{ total: number; watched: number }>(
        'SELECT count(*) AS total, sum(watched) AS watched FROM episodes WHERE item_id = ?',
        [itemId],
      );
      const known = this.db.get<{ k: number | null }>(
        'SELECT sum(episode_count_known) AS k FROM seasons WHERE item_id = ? AND season_number > 0',
        [itemId],
      )?.k;
      const total = Math.max(t?.total ?? 0, known ?? 0);
      const points = this.db
        .all<{ at: string }>(
          'SELECT watched_at AS at FROM episodes WHERE item_id = ? AND watched = 1 AND watched_at IS NOT NULL',
          [itemId],
        )
        .map((r) => ({ date: toLocalDate(r.at) ?? '', amount: 1 }))
        .filter((p) => p.date >= from);
      return res('episodes', points, total > 0 ? total - (t?.watched ?? 0) : null);
    }

    const events = this.db.all<{ kind: string; value: number | null; at: string }>(
      `SELECT kind, value, COALESCE(occurred_at, recorded_at) AS at FROM progress_events
       WHERE item_id = ? AND deleted_at IS NULL AND pass = ? AND kind IN ('pages', 'hours', 'percent') ORDER BY seq`,
      [itemId, pass],
    );
    const deltas = (kind: string) => {
      const out: PacePoint[] = [];
      let prev = 0;
      for (const e of events.filter((x) => x.kind === kind && x.value !== null)) {
        const v = e.value ?? 0;
        const d = toLocalDate(e.at);
        if (d && v > prev) out.push({ date: d, amount: v - prev });
        prev = Math.max(prev, v);
      }
      return { points: out, latest: prev };
    };

    if (it.type === 'book' && events.some((e) => e.kind === 'pages')) {
      const pages =
        this.db.get<{ n: number | null }>('SELECT page_count AS n FROM book_details WHERE item_id = ?', [
          itemId,
        ])?.n ?? null;
      const d = deltas('pages');
      return res('pages', d.points, pages ? pages - d.latest : null);
    }
    if (it.type === 'game') {
      const sessions = this.db
        .all<{ at: string; secs: number }>(
          "SELECT started_at AS at, duration_seconds AS secs FROM sessions WHERE item_id = ? AND state = 'done' AND duration_seconds > 0",
          [itemId],
        )
        .map((s) => ({ date: toLocalDate(s.at) ?? '', amount: s.secs / 3600 }));
      const d = deltas('hours');
      const points = sessions.length ? sessions : d.points;
      const est = this.pileTime.forItem(itemId);
      const remainingHours = est.remainingMinutes !== null ? est.remainingMinutes / 60 : null;
      if (points.length) return res('hours', points, remainingHours);
    }
    const pct = deltas('percent');
    if (pct.points.length) return res('percent', pct.points, 100 - pct.latest);
    return { kind: 'not-enough-data', reason: 'no-recent-progress', unitLabel: null };
  }

  /* ------------------------------------------------------------------ §3.9 on this day */

  onThisDay(): OnThisDayGroup[] {
    const db = this.db;
    const entries: DayEntry[] = [];
    const adult = new Set(
      db
        .all<{ item_id: string }>('SELECT item_id FROM anime_details WHERE is_adult = 1')
        .map((r) => r.item_id),
    );
    const summaries = new Map<string, ItemSummary>();
    const sum = (id: string) => {
      if (!summaries.has(id)) {
        const s = summariesWhere(db, 'i.id = ?', [id], 'LIMIT 1')[0];
        if (s) summaries.set(id, s);
      }
      return summaries.get(id);
    };
    const md = this.today().slice(5);
    const mds = md === '02-28' ? ['02-28', '02-29'] : [md];
    const ph = mds.map(() => '?').join(',');
    const rows = db.all<{ item_id: string; kind: 'started' | 'finished'; date: string; run: number }>(
      `SELECT item_id, 'finished' AS kind, date_completed AS date, run_number AS run FROM item_runs WHERE substr(date_completed, 6, 5) IN (${ph})
       UNION ALL SELECT item_id, 'started', date_started, run_number FROM item_runs WHERE substr(date_started, 6, 5) IN (${ph})
       UNION ALL SELECT id, 'finished', date_completed, pass FROM items WHERE substr(date_completed, 6, 5) IN (${ph})
       UNION ALL SELECT id, 'started', date_started, pass FROM items WHERE substr(date_started, 6, 5) IN (${ph})`,
      [...mds, ...mds, ...mds, ...mds],
    );
    for (const r of rows) {
      const s = sum(r.item_id);
      if (!s) continue;
      entries.push({
        itemId: r.item_id,
        title: s.title,
        type: s.type,
        kind: r.kind,
        date: r.date,
        runNumber: r.run,
        thumbUrl: s.thumbUrl,
        adult: adult.has(r.item_id),
      });
    }
    return onThisDay(entries, this.today());
  }

  /* ------------------------------------------------------------------ §3.11 plan my weekend */

  weekendPlan(input: {
    blocks: { label: string; minutes: number }[];
    types: MediaType[] | null;
    moodId: string | null;
    manual: Record<string, number>;
    seed: number;
  }): WeekendPlan & { unknown: { id: string; title: string; type: MediaType }[] } {
    const upNext = new Map(
      this.db
        .all<{ item_id: string; position: number }>('SELECT item_id, position FROM up_next ORDER BY position')
        .map((r) => [r.item_id, r.position]),
    );
    const moodItems = input.moodId
      ? new Set(
          this.db
            .all<{ item_id: string }>('SELECT item_id FROM item_moods WHERE mood_id = ?', [input.moodId])
            .map((r) => r.item_id),
        )
      : null;
    const pool: PlanCandidate[] = this.pileTime
      .backlog()
      .filter(
        (r) => (r.status === 'planned' || upNext.has(r.id)) && (!input.types || input.types.includes(r.type)),
      )
      .filter((r) => !moodItems || moodItems.has(r.id))
      .map((r) => ({
        id: r.id,
        title: r.title,
        type: r.type,
        minutes: input.manual[r.id] ?? r.estimate.remainingMinutes ?? null,
        upNextPos: upNext.get(r.id) ?? null,
      }));
    const unknown = pool
      .filter((c) => c.minutes === null)
      .slice(0, 50)
      .map((c) => ({ id: c.id, title: c.title, type: c.type as MediaType }));
    return { ...planWeekend(pool, input.blocks, input.seed), unknown };
  }
}

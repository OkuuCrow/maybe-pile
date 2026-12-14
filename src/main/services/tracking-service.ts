/**
 * Expansion Pack 3 (2.4) — richer tracking: sub-ratings (§1), highlights (§2), "how I
 * experienced it" (§3), movie resume point (§4) and the gaps finder (§5).
 *
 * Pure rules live in src/domain (aspects, resume-point, gaps). Per-run data attaches to the
 * item's current run (run_number = items.pass) unless a run number is given.
 *
 * Privacy: highlight text, notes and venue notes are never written to the log, the change
 * log, notifications or share outputs; only counts/ids are logged.
 */
import { randomUUID } from 'node:crypto';
import type { Db } from '../../db/connection';
import { readSettings } from '../../db/repositories/config-repo';
import { syncRuns } from '../../db/repositories/runs-repo';
import { insertProgressEvent } from '../../db/repositories/progress-repo';
import { summariesWhere } from '../../db/repositories/items-repo';
import {
  MAX_ACTIVE_ASPECTS,
  aspectNameKey,
  aspectSuggestion,
  cleanAspectName,
  suggestionText,
  aspectAverages,
} from '../../domain/aspects';
import { localDate } from '../../domain/dates';
import { findEpisodeGaps, findSeriesGaps, type GapSeason } from '../../domain/gaps';
import {
  currentResume,
  resumeProgress,
  resumeStatusSuggestion,
  resumeSummary,
} from '../../domain/resume-point';
import { shieldActive } from '../../domain/spoilers';
import type { MediaType, SpoilerMode, Status } from '../../shared/enums';
import { appError } from '../../shared/result';
import type { ItemSummary } from '../../shared/types';
import type { ServiceContext } from './context';
import type {
  AspectView,
  ItemAspectsView,
  LocationKind,
  HighlightView,
  HighlightListItem,
  HighlightInput,
  HighlightQuery,
  ExperienceOptionView,
  ItemExperienceView,
  ResumeView,
  GapView,
  ItemGapsView,
} from '../../shared/views-24';

export type {
  AspectView,
  ItemAspectsView,
  LocationKind,
  HighlightView,
  HighlightListItem,
  HighlightInput,
  HighlightQuery,
  ExperienceOptionView,
  ItemExperienceView,
  ResumeView,
  GapView,
  ItemGapsView,
};

/* ------------------------------------------------------------------ helpers */

interface ItemBasics {
  id: string;
  type: MediaType;
  status: Status;
  pass: number;
  title: string;
}

const SAFE_TEXT_MAX = 2000;

/* ------------------------------------------------------------------ service */

export class TrackingService {
  constructor(
    private readonly ctx: ServiceContext,
    private readonly hooks: {
      /** Marks episodes watched through the progress service (history + suggestions). */
      markWatched: (itemId: string, episodeIds: string[], scope: 'episode' | 'season') => void;
      /** Marks episodes skipped (2.1 skipped-episodes service). */
      markSkipped: (itemId: string, episodeIds: string[]) => void;
    },
  ) {}

  private get db(): Db {
    return this.ctx.db();
  }

  private nowIso(): string {
    return this.ctx.clock.now().toISOString();
  }

  private today(): string {
    return localDate(this.ctx.clock.now());
  }

  private item(id: string): ItemBasics {
    const r = this.db.get<ItemBasics>(
      'SELECT id, type, status, pass, title FROM items WHERE id = ? AND deleted_at IS NULL',
      [id],
    );
    if (!r) throw appError('NOT_FOUND', 'That item no longer exists.');
    return r;
  }

  /** Run id for a run number (default: current run), creating missing run rows. */
  private runId(item: ItemBasics, runNumber: number | null): { id: string; number: number } {
    const n = runNumber ?? item.pass;
    if (n < 1 || n > item.pass) throw appError('VALIDATION', 'That run does not exist.');
    let r = this.db.get<{ id: string }>('SELECT id FROM item_runs WHERE item_id = ? AND run_number = ?', [
      item.id,
      n,
    ]);
    if (!r) {
      syncRuns(this.db, item.id, this.nowIso());
      r = this.db.get<{ id: string }>('SELECT id FROM item_runs WHERE item_id = ? AND run_number = ?', [
        item.id,
        n,
      ]);
    }
    if (!r) throw appError('VALIDATION', 'That run does not exist.');
    return { id: r.id, number: n };
  }

  private shielded(itemId: string, status: Status): boolean {
    const s = readSettings(this.db).settings.spoilers;
    const mode =
      this.db.get<{ m: SpoilerMode }>('SELECT spoiler_mode AS m FROM item_prefs WHERE item_id = ?', [itemId])
        ?.m ?? 'default';
    return shieldActive({ mode, shieldByDefault: s.shieldByDefault, status });
  }

  private touch(itemId: string): void {
    this.db.run('UPDATE items SET updated_at = ? WHERE id = ?', [this.nowIso(), itemId]);
  }

  /* ============================================================ §1 sub-ratings */

  aspects(type: MediaType | null, includeArchived: boolean): AspectView[] {
    return this.db
      .all<{
        id: string;
        media_type: MediaType;
        name: string;
        position: number;
        archived_at: string | null;
        n: number;
      }>(
        `SELECT a.id, a.media_type, a.name, a.position, a.archived_at,
           (SELECT count(DISTINCT r.item_id) FROM item_aspect_ratings r WHERE r.aspect_id = a.id) AS n
         FROM rating_aspects a
         WHERE (? IS NULL OR a.media_type = ?) AND (? = 1 OR a.archived_at IS NULL)
         ORDER BY a.media_type, a.archived_at IS NOT NULL, a.position, a.name`,
        [type, type, includeArchived ? 1 : 0],
      )
      .map((r) => ({
        id: r.id,
        type: r.media_type,
        name: r.name,
        position: r.position,
        archived: r.archived_at !== null,
        count: r.n,
      }));
  }

  private activeAspectCount(type: MediaType): number {
    return (
      this.db.get<{ n: number }>(
        'SELECT count(*) AS n FROM rating_aspects WHERE media_type = ? AND archived_at IS NULL',
        [type],
      )?.n ?? 0
    );
  }

  saveAspect(type: MediaType, id: string | null, rawName: string): AspectView[] {
    const name = cleanAspectName(rawName);
    if (name.length < 1 || name.length > 40)
      throw appError('VALIDATION', 'Aspect names need 1–40 characters.', {
        fieldErrors: { name: 'Use 1–40 characters.' },
      });
    const key = aspectNameKey(name);
    const clash = this.db.get<{ id: string }>(
      'SELECT id FROM rating_aspects WHERE media_type = ? AND name_key = ? AND archived_at IS NULL AND id <> ?',
      [type, key, id ?? ''],
    );
    if (clash)
      throw appError('VALIDATION', 'An aspect with that name already exists.', {
        fieldErrors: { name: 'Choose a different name.' },
      });
    const now = this.nowIso();
    if (id) {
      const changed = this.db.run(
        'UPDATE rating_aspects SET name = ?, name_key = ?, updated_at = ? WHERE id = ? AND media_type = ?',
        [name, key, now, id, type],
      ).changes;
      if (changed === 0) throw appError('NOT_FOUND', 'That aspect no longer exists.');
    } else {
      if (this.activeAspectCount(type) >= MAX_ACTIVE_ASPECTS)
        throw appError('VALIDATION', `Each type can have at most ${MAX_ACTIVE_ASPECTS} aspects.`, {
          recovery: 'Archive one first.',
        });
      const pos =
        (this.db.get<{ p: number | null }>(
          'SELECT max(position) AS p FROM rating_aspects WHERE media_type = ?',
          [type],
        )?.p ?? -1) + 1;
      this.db.run(
        'INSERT INTO rating_aspects (id, media_type, name, name_key, position, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [randomUUID(), type, name, key, pos, now, now],
      );
    }
    return this.aspects(type, true);
  }

  reorderAspects(type: MediaType, ids: readonly string[]): AspectView[] {
    this.db.transaction(() => {
      ids.forEach((id, i) =>
        this.db.run('UPDATE rating_aspects SET position = ? WHERE id = ? AND media_type = ?', [i, id, type]),
      );
    });
    return this.aspects(type, true);
  }

  archiveAspect(id: string, archived: boolean): AspectView[] {
    const a = this.db.get<{ media_type: MediaType; name_key: string; archived_at: string | null }>(
      'SELECT media_type, name_key, archived_at FROM rating_aspects WHERE id = ?',
      [id],
    );
    if (!a) throw appError('NOT_FOUND', 'That aspect no longer exists.');
    if (!archived && a.archived_at !== null) {
      if (this.activeAspectCount(a.media_type) >= MAX_ACTIVE_ASPECTS)
        throw appError('VALIDATION', `Each type can have at most ${MAX_ACTIVE_ASPECTS} aspects.`, {
          recovery: 'Archive another aspect first.',
        });
      const clash = this.db.get(
        'SELECT 1 AS x FROM rating_aspects WHERE media_type = ? AND name_key = ? AND archived_at IS NULL AND id <> ?',
        [a.media_type, a.name_key, id],
      );
      if (clash)
        throw appError('VALIDATION', 'An active aspect already has that name. Rename one of them first.');
    }
    this.db.run('UPDATE rating_aspects SET archived_at = ?, updated_at = ? WHERE id = ?', [
      archived ? this.nowIso() : null,
      this.nowIso(),
      id,
    ]);
    return this.aspects(a.media_type, true);
  }

  /** Items with values for an aspect (shown in the delete confirmation). */
  aspectUsage(id: string): { items: number; values: number } {
    const r = this.db.get<{ items: number; values: number }>(
      'SELECT count(DISTINCT item_id) AS items, count(*) AS "values" FROM item_aspect_ratings WHERE aspect_id = ?',
      [id],
    );
    return { items: r?.items ?? 0, values: r?.values ?? 0 };
  }

  /** Permanent deletion; values are removed with it (the UI offers "keep hidden" = archive). */
  deleteAspect(id: string): AspectView[] {
    const a = this.db.get<{ media_type: MediaType }>('SELECT media_type FROM rating_aspects WHERE id = ?', [
      id,
    ]);
    if (!a) throw appError('NOT_FOUND', 'That aspect no longer exists.');
    this.db.transaction(() => this.db.run('DELETE FROM rating_aspects WHERE id = ?', [id]));
    this.ctx.log.info('tracking.aspectDeleted', { type: a.media_type });
    return this.aspects(a.media_type, true);
  }

  itemAspects(itemId: string, runNumber: number | null): ItemAspectsView {
    const it = this.item(itemId);
    const run = this.runId(it, runNumber);
    const rows = this.db.all<{ id: string; name: string; archived_at: string | null; value: number | null }>(
      `SELECT a.id, a.name, a.archived_at, r.value
       FROM rating_aspects a
       LEFT JOIN item_aspect_ratings r ON r.aspect_id = a.id AND r.item_id = ? AND r.run_id = ?
       WHERE a.media_type = ? AND (a.archived_at IS NULL OR r.value IS NOT NULL)
       ORDER BY a.archived_at IS NOT NULL, a.position, a.name`,
      [itemId, run.id, it.type],
    );
    // Archived aspects keep their values but are hidden from rating; only active ones count.
    const active = rows.filter((r) => r.archived_at === null);
    const values = active.map((r) => r.value);
    return {
      runNumber: run.number,
      runs: Array.from({ length: it.pass }, (_, i) => i + 1),
      aspects: active.map((r) => ({ id: r.id, name: r.name, value: r.value, archived: false })),
      suggestion: aspectSuggestion(values),
      suggestionText: suggestionText(values),
    };
  }

  setItemAspect(
    itemId: string,
    runNumber: number | null,
    aspectId: string,
    value: number | null,
  ): ItemAspectsView {
    const it = this.item(itemId);
    const run = this.runId(it, runNumber);
    const a = this.db.get<{ media_type: MediaType; archived_at: string | null }>(
      'SELECT media_type, archived_at FROM rating_aspects WHERE id = ?',
      [aspectId],
    );
    if (!a || a.media_type !== it.type)
      throw appError('VALIDATION', 'That aspect does not apply to this item.');
    if (a.archived_at !== null) throw appError('VALIDATION', 'That aspect is archived.');
    if (value !== null && !(Number.isInteger(value) && value >= 1 && value <= 10))
      throw appError('VALIDATION', 'Ratings use ½–5 stars.');
    const now = this.nowIso();
    this.db.transaction(() => {
      if (value === null)
        this.db.run('DELETE FROM item_aspect_ratings WHERE item_id = ? AND run_id = ? AND aspect_id = ?', [
          itemId,
          run.id,
          aspectId,
        ]);
      else
        this.db.run(
          `INSERT INTO item_aspect_ratings (item_id, run_id, aspect_id, value, updated_at) VALUES (?, ?, ?, ?, ?)
           ON CONFLICT (item_id, COALESCE(run_id, ''), aspect_id) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
          [itemId, run.id, aspectId, value, now],
        );
      this.touch(itemId);
    });
    return this.itemAspects(itemId, run.number);
  }

  /** Stats: per type → per aspect averages (current runs only). */
  aspectStats(): {
    type: MediaType;
    aspects: { id: string; name: string; average: number; count: number }[];
  }[] {
    const rows = this.db.all<{ type: MediaType; aspect_id: string; value: number }>(
      `SELECT i.type, r.aspect_id, r.value FROM item_aspect_ratings r
       JOIN items i ON i.id = r.item_id AND i.deleted_at IS NULL
       JOIN item_runs ru ON ru.id = r.run_id AND ru.run_number = i.pass`,
    );
    const avgs = aspectAverages(rows.map((r) => ({ group: r.type, aspectId: r.aspect_id, value: r.value })));
    const names = new Map(this.aspects(null, true).map((a) => [a.id, a]));
    return [...avgs.entries()].map(([type, m]) => ({
      type: type as MediaType,
      aspects: [...m.entries()]
        .map(([id, v]) => ({ id, name: names.get(id)?.name ?? '?', average: v.avg, count: v.count }))
        .sort((a, b) => (names.get(a.id)?.position ?? 0) - (names.get(b.id)?.position ?? 0)),
    }));
  }

  /* ============================================================ §2 highlights */

  private highlightRow(r: HlRow, status: Status, shieldCache?: Map<string, boolean>): HighlightView {
    let sh = shieldCache?.get(r.item_id);
    if (sh === undefined) {
      sh = this.shielded(r.item_id, status);
      shieldCache?.set(r.item_id, sh);
    }
    return {
      id: r.id,
      itemId: r.item_id,
      runNumber: r.run_number,
      text: r.text,
      locationKind: r.location_kind,
      locationValue: r.location_value,
      note: r.note,
      favorite: r.favorite === 1,
      spoiler: r.spoiler === 1,
      shielded: r.spoiler === 1 && sh,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    };
  }

  highlights(itemId: string): HighlightView[] {
    const it = this.item(itemId);
    const cache = new Map<string, boolean>();
    return this.db
      .all<HlRow>(`${HL_SELECT} WHERE h.item_id = ? ORDER BY h.favorite DESC, h.created_at DESC`, [itemId])
      .map((r) => this.highlightRow(r, it.status, cache));
  }

  private validateHighlight(input: HighlightInput): void {
    const text = input.text.trim();
    if (text.length < 1)
      throw appError('VALIDATION', 'Enter the highlight text.', { fieldErrors: { text: 'Required.' } });
    if (text.length > SAFE_TEXT_MAX)
      throw appError('VALIDATION', 'Highlights can be at most 2,000 characters.', {
        fieldErrors: { text: 'Shorten it to 2,000 characters.' },
      });
    if ((input.locationKind === null) !== (input.locationValue === null || input.locationValue.trim() === ''))
      throw appError('VALIDATION', 'Choose a location type and enter where it is.', {
        fieldErrors: { locationValue: 'Enter a page, chapter, time or episode.' },
      });
    if (input.locationValue !== null && input.locationValue.trim().length > 80)
      throw appError('VALIDATION', 'The location can be at most 80 characters.', {
        fieldErrors: { locationValue: 'Too long.' },
      });
    if (input.note !== null && input.note.trim().length > SAFE_TEXT_MAX)
      throw appError('VALIDATION', 'The note can be at most 2,000 characters.', {
        fieldErrors: { note: 'Too long.' },
      });
  }

  saveHighlight(input: HighlightInput): HighlightView {
    this.validateHighlight(input);
    const it = this.item(input.itemId);
    const now = this.nowIso();
    const loc = input.locationKind !== null && input.locationValue ? input.locationValue.trim() : null;
    const note = input.note && input.note.trim() ? input.note.trim() : null;
    const spoiler = input.spoiler ?? it.status !== 'completed';
    let id = input.id;
    this.db.transaction(() => {
      if (id) {
        const changed = this.db.run(
          `UPDATE highlights SET text = ?, location_kind = ?, location_value = ?, note = ?, favorite = ?, spoiler = ?, updated_at = ?
           WHERE id = ? AND item_id = ?`,
          [
            input.text.trim(),
            loc ? input.locationKind : null,
            loc,
            note,
            input.favorite ? 1 : 0,
            spoiler ? 1 : 0,
            now,
            id,
            it.id,
          ],
        ).changes;
        if (changed === 0) throw appError('NOT_FOUND', 'That highlight no longer exists.');
      } else {
        id = randomUUID();
        const run = this.runId(it, null);
        this.db.run(
          `INSERT INTO highlights (id, item_id, run_id, text, location_kind, location_value, note, favorite, spoiler, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            id,
            it.id,
            run.id,
            input.text.trim(),
            loc ? input.locationKind : null,
            loc,
            note,
            input.favorite ? 1 : 0,
            spoiler ? 1 : 0,
            now,
            now,
          ],
        );
      }
    });
    this.ctx.log.info('tracking.highlightSaved', { created: input.id === null });
    return this.getHighlight(id as string);
  }

  getHighlight(id: string): HighlightView {
    const r = this.db.get<HlRow & { status: Status }>(
      `${HL_SELECT.replace('SELECT', 'SELECT i.status,')} JOIN items i ON i.id = h.item_id WHERE h.id = ?`,
      [id],
    );
    if (!r) throw appError('NOT_FOUND', 'That highlight no longer exists.');
    return this.highlightRow(r, r.status);
  }

  setHighlightFavorite(id: string, favorite: boolean): HighlightView {
    if (
      this.db.run('UPDATE highlights SET favorite = ?, updated_at = ? WHERE id = ?', [
        favorite ? 1 : 0,
        this.nowIso(),
        id,
      ]).changes === 0
    )
      throw appError('NOT_FOUND', 'That highlight no longer exists.');
    return this.getHighlight(id);
  }

  /** Deletes and returns the full row so the UI can undo. */
  deleteHighlight(id: string): HighlightView {
    const before = this.getHighlight(id);
    this.db.run('DELETE FROM highlights WHERE id = ?', [id]);
    return before;
  }

  /** Undo of a delete: re-creates the highlight with the same id and timestamps. */
  restoreHighlight(h: HighlightView): HighlightView {
    const it = this.item(h.itemId);
    if (this.db.get('SELECT 1 AS x FROM highlights WHERE id = ?', [h.id])) return this.getHighlight(h.id);
    this.validateHighlight({ ...h, id: null, spoiler: h.spoiler });
    const runId =
      h.runNumber !== null && h.runNumber <= it.pass
        ? this.runId(it, h.runNumber).id
        : this.runId(it, null).id;
    this.db.run(
      `INSERT INTO highlights (id, item_id, run_id, text, location_kind, location_value, note, favorite, spoiler, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        h.id,
        it.id,
        runId,
        h.text,
        h.locationKind,
        h.locationValue,
        h.note,
        h.favorite ? 1 : 0,
        h.spoiler ? 1 : 0,
        h.createdAt,
        this.nowIso(),
      ],
    );
    return this.getHighlight(h.id);
  }

  /** Moves highlights to another item (e.g. after a duplicate merge). Runs reset to that item's current run. */
  moveHighlights(ids: readonly string[], toItemId: string): { moved: number } {
    const target = this.item(toItemId);
    const run = this.runId(target, null);
    let moved = 0;
    this.db.transaction(() => {
      for (const id of ids)
        moved += this.db.run('UPDATE highlights SET item_id = ?, run_id = ?, updated_at = ? WHERE id = ?', [
          target.id,
          run.id,
          this.nowIso(),
          id,
        ]).changes;
    });
    return { moved };
  }

  searchHighlights(q: HighlightQuery): { total: number; items: HighlightListItem[] } {
    const clauses = ['i.deleted_at IS NULL'];
    const params: (string | number)[] = [];
    const terms = q.text
      .trim()
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 8)
      .map((t) => `"${t.replace(/"/g, '""')}"*`)
      .join(' ');
    let rank = '';
    if (terms) {
      clauses.push('h.rid IN (SELECT rowid FROM highlights_fts WHERE highlights_fts MATCH ?)');
      params.push(terms);
      rank =
        '(SELECT bm25(highlights_fts) FROM highlights_fts WHERE highlights_fts MATCH ? AND rowid = h.rid) ASC, ';
    }
    if (q.types.length > 0) {
      clauses.push(`i.type IN (${q.types.map(() => '?').join(',')})`);
      params.push(...q.types);
    }
    if (q.favoritesOnly) clauses.push('h.favorite = 1');
    if (q.itemId) {
      clauses.push('h.item_id = ?');
      params.push(q.itemId);
    }
    if (q.from) {
      clauses.push('substr(h.created_at, 1, 10) >= ?');
      params.push(q.from);
    }
    if (q.to) {
      clauses.push('substr(h.created_at, 1, 10) <= ?');
      params.push(q.to);
    }
    const where = clauses.join(' AND ');
    const total =
      this.db.get<{ n: number }>(
        `SELECT count(*) AS n FROM highlights h JOIN items i ON i.id = h.item_id WHERE ${where}`,
        params,
      )?.n ?? 0;
    const rows = this.db.all<HlRow & { status: Status; title: string; type: MediaType }>(
      `${HL_SELECT.replace('SELECT', 'SELECT i.status, i.title, i.type,')} JOIN items i ON i.id = h.item_id
       WHERE ${where} ORDER BY ${rank}h.created_at DESC LIMIT ? OFFSET ?`,
      [...params, ...(terms ? [terms] : []), q.limit, q.offset],
    );
    const cache = new Map<string, boolean>();
    return {
      total,
      items: rows.map((r) => ({
        ...this.highlightRow(r, r.status, cache),
        itemTitle: r.title,
        itemType: r.type,
      })),
    };
  }

  /**
   * One random highlight for the Home card. Spoiler-flagged highlights are only eligible when
   * the item is Completed AND its Spoiler Shield is not forced on.
   */
  randomHighlight(seed: number): HighlightListItem | null {
    const rows = this.db.all<HlRow & { status: Status; title: string; type: MediaType }>(
      `${HL_SELECT.replace('SELECT', 'SELECT i.status, i.title, i.type,')} JOIN items i ON i.id = h.item_id
       WHERE i.deleted_at IS NULL ORDER BY h.rid`,
    );
    const cache = new Map<string, boolean>();
    const eligible = rows
      .map((r) => ({
        ...this.highlightRow(r, r.status, cache),
        itemTitle: r.title,
        itemType: r.type,
        status: r.status,
      }))
      .filter((h) => !h.spoiler || (h.status === 'completed' && !h.shielded));
    if (eligible.length === 0) return null;
    const pick = eligible[Math.abs(Math.floor(seed)) % eligible.length];
    if (!pick) return null;
    const { status: _s, ...view } = pick;
    return view;
  }

  /** Markdown / plain text of the given highlights (export selection). Spoilers only on request. */
  highlightsText(ids: readonly string[], format: 'markdown' | 'text', includeSpoilers: boolean): string {
    const rows = ids
      .map((id) => {
        try {
          return this.getHighlight(id);
        } catch {
          return null;
        }
      })
      .filter((h): h is HighlightView => h !== null && (includeSpoilers || !h.spoiler));
    const titles = new Map<string, string>();
    for (const h of rows)
      if (!titles.has(h.itemId))
        titles.set(
          h.itemId,
          this.db.get<{ t: string }>('SELECT title AS t FROM items WHERE id = ?', [h.itemId])?.t ?? '',
        );
    const out: string[] = [];
    for (const h of rows) {
      const where = h.locationKind ? ` (${locationText(h.locationKind, h.locationValue ?? '')})` : '';
      if (format === 'markdown') {
        out.push(
          `> ${h.text.replace(/\r?\n/g, '\n> ')}`,
          '',
          `— *${mdEscape(titles.get(h.itemId) ?? '')}*${where}`,
        );
        if (h.note) out.push('', h.note);
        out.push('');
      } else {
        out.push(`“${h.text}”`, `— ${titles.get(h.itemId) ?? ''}${where}`);
        if (h.note) out.push(`Note: ${h.note}`);
        out.push('');
      }
    }
    return out.join('\n').trimEnd() + '\n';
  }

  /* ============================================================ §3 experiences */

  experienceOptions(type: MediaType | null, includeArchived: boolean): ExperienceOptionView[] {
    return this.db
      .all<{
        id: string;
        media_type: MediaType;
        kind: 'platform' | 'format';
        name: string;
        position: number;
        archived_at: string | null;
        builtin_key: string | null;
        n: number;
      }>(
        `SELECT o.*, (SELECT count(*) FROM run_experiences e WHERE e.platform_id = o.id OR e.format_id = o.id) AS n
         FROM experience_options o
         WHERE (? IS NULL OR o.media_type = ?) AND (? = 1 OR o.archived_at IS NULL)
         ORDER BY o.media_type, o.kind, o.archived_at IS NOT NULL, o.position, o.name`,
        [type, type, includeArchived ? 1 : 0],
      )
      .map((r) => ({
        id: r.id,
        type: r.media_type,
        kind: r.kind,
        name: r.name,
        position: r.position,
        archived: r.archived_at !== null,
        builtinKey: r.builtin_key,
        count: r.n,
      }));
  }

  /** Which option kinds exist for a type: games have platforms, everything has formats. */
  static kindsFor(type: MediaType): ('platform' | 'format')[] {
    return type === 'game' ? ['platform', 'format'] : ['format'];
  }

  saveExperienceOption(
    type: MediaType,
    kind: 'platform' | 'format',
    id: string | null,
    rawName: string,
  ): ExperienceOptionView[] {
    const name = cleanAspectName(rawName);
    if (name.length < 1 || name.length > 40)
      throw appError('VALIDATION', 'Names need 1–40 characters.', {
        fieldErrors: { name: 'Use 1–40 characters.' },
      });
    const key = aspectNameKey(name);
    const clash = this.db.get(
      'SELECT 1 AS x FROM experience_options WHERE media_type = ? AND kind = ? AND name_key = ? AND archived_at IS NULL AND id <> ?',
      [type, kind, key, id ?? ''],
    );
    if (clash)
      throw appError('VALIDATION', 'That option already exists.', {
        fieldErrors: { name: 'Choose a different name.' },
      });
    const count = this.db.get<{ n: number }>(
      'SELECT count(*) AS n FROM experience_options WHERE media_type = ? AND kind = ? AND archived_at IS NULL',
      [type, kind],
    )?.n;
    if (id) {
      if (
        this.db.run(
          'UPDATE experience_options SET name = ?, name_key = ? WHERE id = ? AND media_type = ? AND kind = ?',
          [name, key, id, type, kind],
        ).changes === 0
      )
        throw appError('NOT_FOUND', 'That option no longer exists.');
    } else {
      if ((count ?? 0) >= 30) throw appError('VALIDATION', 'At most 30 options per list.');
      const pos =
        (this.db.get<{ p: number | null }>(
          'SELECT max(position) AS p FROM experience_options WHERE media_type = ? AND kind = ?',
          [type, kind],
        )?.p ?? -1) + 1;
      this.db.run(
        'INSERT INTO experience_options (id, media_type, kind, name, name_key, position, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [randomUUID(), type, kind, name, key, pos, this.nowIso()],
      );
    }
    return this.experienceOptions(type, true);
  }

  archiveExperienceOption(id: string, archived: boolean): ExperienceOptionView[] {
    const o = this.db.get<{ media_type: MediaType; kind: string; name_key: string }>(
      'SELECT media_type, kind, name_key FROM experience_options WHERE id = ?',
      [id],
    );
    if (!o) throw appError('NOT_FOUND', 'That option no longer exists.');
    if (!archived) {
      const clash = this.db.get(
        'SELECT 1 AS x FROM experience_options WHERE media_type = ? AND kind = ? AND name_key = ? AND archived_at IS NULL AND id <> ?',
        [o.media_type, o.kind, o.name_key, id],
      );
      if (clash)
        throw appError('VALIDATION', 'An active option already has that name. Rename one of them first.');
    }
    this.db.run('UPDATE experience_options SET archived_at = ? WHERE id = ?', [
      archived ? this.nowIso() : null,
      id,
    ]);
    return this.experienceOptions(o.media_type, true);
  }

  reorderExperienceOptions(
    type: MediaType,
    kind: 'platform' | 'format',
    ids: readonly string[],
  ): ExperienceOptionView[] {
    this.db.transaction(() =>
      ids.forEach((id, i) =>
        this.db.run(
          'UPDATE experience_options SET position = ? WHERE id = ? AND media_type = ? AND kind = ?',
          [i, id, type, kind],
        ),
      ),
    );
    return this.experienceOptions(type, true);
  }

  itemExperience(itemId: string, runNumber: number | null): ItemExperienceView {
    const it = this.item(itemId);
    const run = this.runId(it, runNumber);
    const r = this.db.get<{
      platform_id: string | null;
      format_id: string | null;
      venue_note: string | null;
    }>('SELECT platform_id, format_id, venue_note FROM run_experiences WHERE item_id = ? AND run_id = ?', [
      itemId,
      run.id,
    ]);
    return {
      runNumber: run.number,
      platformId: r?.platform_id ?? null,
      formatId: r?.format_id ?? null,
      venueNote: r?.venue_note ?? null,
      badges: this.badges(itemId),
    };
  }

  setItemExperience(
    itemId: string,
    runNumber: number | null,
    platformId: string | null,
    formatId: string | null,
    venueNote: string | null,
  ): ItemExperienceView {
    const it = this.item(itemId);
    const run = this.runId(it, runNumber);
    const check = (id: string | null, kind: 'platform' | 'format') => {
      if (id === null) return;
      const o = this.db.get<{ media_type: MediaType; kind: string }>(
        'SELECT media_type, kind FROM experience_options WHERE id = ?',
        [id],
      );
      if (!o || o.media_type !== it.type || o.kind !== kind)
        throw appError('VALIDATION', `That ${kind} does not apply to this item.`);
    };
    check(platformId, 'platform');
    check(formatId, 'format');
    const note = venueNote && venueNote.trim() ? venueNote.trim().slice(0, 120) : null;
    this.db.transaction(() => {
      if (platformId === null && formatId === null && note === null)
        this.db.run('DELETE FROM run_experiences WHERE item_id = ? AND run_id = ?', [itemId, run.id]);
      else
        this.db.run(
          `INSERT INTO run_experiences (item_id, run_id, platform_id, format_id, venue_note, updated_at) VALUES (?, ?, ?, ?, ?, ?)
           ON CONFLICT (item_id, COALESCE(run_id, '')) DO UPDATE SET platform_id = excluded.platform_id,
             format_id = excluded.format_id, venue_note = excluded.venue_note, updated_at = excluded.updated_at`,
          [itemId, run.id, platformId, formatId, note, this.nowIso()],
        );
      this.touch(itemId);
    });
    return this.itemExperience(itemId, run.number);
  }

  /** Derived chips across all runs: "Seen in theaters", "Played on Steam Deck", "Listened as audiobook"… */
  badges(itemId: string): string[] {
    const rows = this.db.all<{ kind: string; name: string; builtin_key: string | null; type: MediaType }>(
      `SELECT o.kind, o.name, o.builtin_key, o.media_type AS type FROM run_experiences e
       JOIN experience_options o ON o.id IN (e.platform_id, e.format_id)
       WHERE e.item_id = ? ORDER BY o.kind, o.position`,
      [itemId],
    );
    const out = new Set<string>();
    for (const r of rows) {
      if (r.builtin_key === 'cinema') out.add('Seen in theaters');
      else if (r.kind === 'platform') out.add(`Played on ${r.name}`);
      else if (r.type === 'book')
        out.add(r.name === 'Audiobook' ? 'Listened as audiobook' : `Read as ${r.name.toLowerCase()}`);
    }
    return [...out];
  }

  /** Stats: counts by platform/format for a year (null = all time), current and earlier runs. */
  experienceStats(year: number | null): { type: MediaType; kind: string; name: string; count: number }[] {
    return this.db
      .all<{ type: MediaType; kind: string; name: string; n: number }>(
        `SELECT o.media_type AS type, o.kind, o.name, count(*) AS n
         FROM run_experiences e
         JOIN experience_options o ON o.id IN (e.platform_id, e.format_id)
         JOIN items i ON i.id = e.item_id AND i.deleted_at IS NULL
         LEFT JOIN item_runs r ON r.id = e.run_id
         WHERE (? IS NULL OR substr(COALESCE(r.date_completed, r.date_started, e.updated_at), 1, 4) = ?)
         GROUP BY o.id ORDER BY n DESC, o.name`,
        [year, year === null ? null : String(year)],
      )
      .map((r) => ({ type: r.type, kind: r.kind, name: r.name, count: r.n }));
  }

  /* ============================================================ §4 resume point */

  private runtime(itemId: string): number | null {
    return (
      this.db.get<{ r: number | null }>('SELECT runtime_minutes AS r FROM movie_details WHERE item_id = ?', [
        itemId,
      ])?.r ?? null
    );
  }

  /** Current resume point of the current run (null when none, after "Start over" or after watching). */
  resume(itemId: string): ResumeView | null {
    const it = this.item(itemId);
    if (it.type !== 'movie') return null;
    return this.resumeFor(it);
  }

  private resumeFor(it: ItemBasics): ResumeView | null {
    if (it.status === 'completed') return null;
    const events = this.db.all<{ value: number | null; at: string; seq: number }>(
      `SELECT value, COALESCE(occurred_at, recorded_at) AS at, seq FROM progress_events
       WHERE item_id = ? AND kind = 'position' AND pass = ? AND deleted_at IS NULL`,
      [it.id, it.pass],
    );
    const lastViewing =
      this.db.get<{ at: string | null }>(
        'SELECT max(COALESCE(watched_at, created_at)) AS at FROM viewing_events WHERE item_id = ? AND pass = ?',
        [it.id, it.pass],
      )?.at ?? null;
    const seconds = currentResume(events, lastViewing);
    if (seconds === null) return null;
    const setAt = events.reduce((a, e) => (e.at > a ? e.at : a), '');
    const runtimeMinutes = this.runtime(it.id);
    const p = resumeProgress(seconds, runtimeMinutes);
    return { ...p, summary: resumeSummary(p), runtimeMinutes, setAt };
  }

  setResume(
    itemId: string,
    seconds: number,
  ): { resume: ResumeView | null; suggestion: 'in_progress' | null } {
    const it = this.item(itemId);
    if (it.type !== 'movie') throw appError('VALIDATION', 'Resume points are for movies.');
    if (!Number.isInteger(seconds) || seconds < 0 || seconds > 86_400)
      throw appError('VALIDATION', 'A resume point can be at most 24 hours.', {
        fieldErrors: { position: 'Use 0:00:00 – 24:00:00.' },
      });
    const now = this.nowIso();
    this.db.transaction(() => {
      insertProgressEvent(this.db, {
        itemId,
        kind: 'position',
        value: seconds,
        text: null,
        totalAtTime: this.runtime(itemId),
        milestoneId: null,
        milestoneTitle: null,
        episodeId: null,
        episodeLabel: null,
        watched: null,
        scheme: null,
        pass: it.pass,
        occurredAt: null,
        recordedAt: now,
        note: null,
      });
      this.touch(itemId);
    });
    return { resume: this.resumeFor(it), suggestion: resumeStatusSuggestion(it.status, seconds) };
  }

  /** "Start over": records a cleared position (history keeps the old one). */
  clearResume(itemId: string): null {
    const it = this.item(itemId);
    if (it.type !== 'movie') return null;
    if (!this.resumeFor(it)) return null;
    this.db.transaction(() => {
      insertProgressEvent(this.db, {
        itemId,
        kind: 'position',
        value: null,
        text: 'Start over',
        totalAtTime: null,
        milestoneId: null,
        milestoneTitle: null,
        episodeId: null,
        episodeLabel: null,
        watched: null,
        scheme: null,
        pass: it.pass,
        occurredAt: null,
        recordedAt: this.nowIso(),
        note: null,
      });
      this.touch(itemId);
    });
    return null;
  }

  /** Remaining minutes for partly watched movies (Pick for Me, Pile Time); id → minutes. */
  remainingMinutes(ids: readonly string[]): Map<string, number> {
    const out = new Map<string, number>();
    for (const r of this.resumeMap(ids))
      if (r[1].remainingSeconds !== null) out.set(r[0], Math.ceil(r[1].remainingSeconds / 60));
    return out;
  }

  /** Resume points for many items (cards, Continue rows). Only movies with a point are returned. */
  resumeMap(ids: readonly string[]): Map<string, ResumeView> {
    const out = new Map<string, ResumeView>();
    if (ids.length === 0) return out;
    const movies = this.db.all<ItemBasics>(
      `SELECT id, type, status, pass, title FROM items WHERE type = 'movie' AND status <> 'completed' AND deleted_at IS NULL
         AND id IN (SELECT value FROM json_each(?))
         AND EXISTS (SELECT 1 FROM progress_events p WHERE p.item_id = items.id AND p.kind = 'position' AND p.deleted_at IS NULL)`,
      [JSON.stringify(ids)],
    );
    for (const m of movies) {
      const r = this.resumeFor(m);
      if (r) out.set(m.id, r);
    }
    return out;
  }

  /* ============================================================ §5 gaps */

  private seasonsFor(itemId: string): (GapSeason & { ids: Map<number, string> })[] {
    const rows = this.db.all<{
      season: number;
      episode: number;
      id: string;
      title: string | null;
      air_date: string | null;
      watched: number;
      skipped: number;
    }>(
      `SELECT s.season_number AS season, e.episode_number AS episode, e.id, e.title, e.air_date, e.watched, e.skipped
       FROM episodes e JOIN seasons s ON s.id = e.season_id WHERE e.item_id = ? ORDER BY s.season_number, e.episode_number`,
      [itemId],
    );
    const by = new Map<number, GapSeason & { ids: Map<number, string> }>();
    for (const r of rows) {
      let s = by.get(r.season);
      if (!s) by.set(r.season, (s = { number: r.season, episodes: [], ids: new Map() }));
      s.episodes.push({
        number: r.episode,
        title: r.title,
        airDate: r.air_date,
        watched: r.watched === 1,
        skipped: r.skipped === 1,
        id: r.id,
      });
      s.ids.set(r.episode, r.id);
    }
    return [...by.values()];
  }

  private dismissedKeys(itemId: string, runId: string | null): Set<string> {
    return new Set(
      this.db
        .all<{ gap_key: string }>(
          `SELECT gap_key FROM dismissed_gaps WHERE item_id = ? AND (run_id IS NULL OR run_id = ?)`,
          [itemId, runId ?? ''],
        )
        .map((r) => r.gap_key),
    );
  }

  private seriesEntries(
    itemId: string,
  ): { entries: { itemId: string; title: string; position: number | null; finished: boolean }[] }[] {
    const groups: {
      entries: { itemId: string; title: string; position: number | null; finished: boolean }[];
    }[] = [];
    const finishedSql = `(i.status = 'completed' OR EXISTS (SELECT 1 FROM item_runs r WHERE r.item_id = i.id AND r.status = 'completed'))`;
    for (const s of this.db.all<{ series_id: string }>(
      'SELECT series_id FROM series_members WHERE item_id = ?',
      [itemId],
    ))
      groups.push({
        entries: this.db
          .all<{ id: string; title: string; position: number | null; finished: number }>(
            `SELECT i.id, i.title, m.position, ${finishedSql} AS finished FROM series_members m JOIN items i ON i.id = m.item_id
             WHERE m.series_id = ? AND i.deleted_at IS NULL`,
            [s.series_id],
          )
          .map((r) => ({ itemId: r.id, title: r.title, position: r.position, finished: r.finished === 1 })),
      });
    for (const f of this.db.all<{ franchise_id: string }>(
      `SELECT fi.franchise_id FROM franchise_items fi JOIN franchises f ON f.id = fi.franchise_id
       WHERE fi.item_id = ? AND fi.mainline = 1 AND f.respect_order = 1`,
      [itemId],
    ))
      groups.push({
        entries: this.db
          .all<{ id: string; title: string; position: number; finished: number }>(
            `SELECT i.id, i.title, fi.position, ${finishedSql} AS finished FROM franchise_items fi JOIN items i ON i.id = fi.item_id
             WHERE fi.franchise_id = ? AND fi.mainline = 1 AND i.deleted_at IS NULL`,
            [f.franchise_id],
          )
          .map((r) => ({ itemId: r.id, title: r.title, position: r.position, finished: r.finished === 1 })),
      });
    return groups;
  }

  private includeSpecials(): boolean {
    return readSettings(this.db).settings.tracking.gapsIncludeSpecials;
  }

  gaps(itemId: string): ItemGapsView {
    const it = this.item(itemId);
    const run = this.runId(it, null);
    const dismissedSet = this.dismissedKeys(itemId, run.id);
    const out: GapView[] = [];
    let noData = true;
    if (it.type === 'tv' || it.type === 'anime') {
      const seasons = this.seasonsFor(itemId);
      noData = seasons.every((s) => s.episodes.length === 0);
      const all = findEpisodeGaps(seasons, { today: this.today(), includeSpecials: this.includeSpecials() });
      for (const g of all) {
        const s = seasons.find((x) => x.number === g.season);
        const ids =
          g.kind === 'missing-season'
            ? (s?.episodes.filter((e) => !e.watched && !e.skipped).map((e) => e.id as string) ?? [])
            : g.episode !== null && s?.ids.get(g.episode)
              ? [s.ids.get(g.episode) as string]
              : [];
        out.push({ ...g, itemId, episodeIds: ids });
      }
    }
    // Series / franchise order gaps (dismissals are stored on the unfinished entry).
    for (const group of this.seriesEntries(itemId)) {
      noData = false;
      const seriesDismissed = new Set<string>();
      for (const e of group.entries)
        for (const k of this.dismissedKeys(e.itemId, null))
          if (k.startsWith('series:')) seriesDismissed.add(k);
      for (const g of findSeriesGaps(group.entries))
        if (!out.some((x) => x.key === g.key))
          out.push({
            ...g,
            itemId: g.key.slice('series:'.length),
            episodeIds: [],
            ...(seriesDismissed.has(g.key) ? { dismissed: true } : {}),
          } as GapView);
    }
    const seriesDismissedAll = new Set<string>();
    for (const g of out)
      if (g.kind === 'series' && this.dismissedKeys(g.itemId, null).has(g.key)) seriesDismissedAll.add(g.key);
    const visible = out.filter((g) => !dismissedSet.has(g.key) && !seriesDismissedAll.has(g.key));
    const dismissed = out
      .filter((g) => dismissedSet.has(g.key) || seriesDismissedAll.has(g.key))
      .map((g) => ({ key: g.key, label: g.label }));
    return { gaps: visible, dismissed, noData };
  }

  dismissGap(itemId: string, key: string, dismissed: boolean): ItemGapsView {
    const it = this.item(itemId);
    const series = key.startsWith('series:');
    const owner = series ? key.slice('series:'.length) : itemId;
    if (series) this.item(owner);
    const runId = series ? null : this.runId(it, null).id;
    if (dismissed)
      this.db.run(
        `INSERT INTO dismissed_gaps (item_id, run_id, gap_key, created_at) VALUES (?, ?, ?, ?)
         ON CONFLICT (item_id, COALESCE(run_id, ''), gap_key) DO NOTHING`,
        [owner, runId, key, this.nowIso()],
      );
    else
      this.db.run(
        `DELETE FROM dismissed_gaps WHERE item_id = ? AND gap_key = ? AND (run_id IS ? OR run_id = ?)`,
        [owner, key, runId, runId ?? ''],
      );
    return this.gaps(itemId);
  }

  /** One-click resolution: mark the gap's episodes watched or skipped. */
  resolveGap(itemId: string, key: string, action: 'watched' | 'skipped'): ItemGapsView {
    const g = this.gaps(itemId).gaps.find((x) => x.key === key);
    if (!g) throw appError('NOT_FOUND', 'That gap is already resolved.');
    if (g.episodeIds.length === 0) throw appError('VALIDATION', 'Open that item to update it.');
    if (action === 'watched')
      this.hooks.markWatched(itemId, g.episodeIds, g.kind === 'missing-season' ? 'season' : 'episode');
    else this.hooks.markSkipped(itemId, g.episodeIds);
    return this.gaps(itemId);
  }

  /** Gap counts for many items (cards). Only TV/anime items with watched episodes can have episode gaps. */
  gapCounts(ids: readonly string[]): Map<string, number> {
    const out = new Map<string, number>();
    if (ids.length === 0) return out;
    const candidates = this.db.all<{ id: string }>(
      `SELECT i.id FROM items i WHERE i.id IN (SELECT value FROM json_each(?)) AND i.deleted_at IS NULL
         AND ((i.type IN ('tv', 'anime') AND EXISTS (SELECT 1 FROM episodes e WHERE e.item_id = i.id AND e.watched = 1))
           OR EXISTS (SELECT 1 FROM series_members m WHERE m.item_id = i.id)
           OR EXISTS (SELECT 1 FROM franchise_items f WHERE f.item_id = i.id AND f.mainline = 1))`,
      [JSON.stringify(ids)],
    );
    for (const c of candidates) {
      const n = this.gaps(c.id).gaps.length;
      if (n > 0) out.set(c.id, n);
    }
    return out;
  }

  /** Items that currently have gaps (Library filter "Has gaps", Review gaps flow). */
  itemsWithGaps(limit = 2000): string[] {
    const candidates = this.db.all<{ id: string }>(
      `SELECT i.id FROM items i WHERE i.deleted_at IS NULL
         AND ((i.type IN ('tv', 'anime') AND EXISTS (SELECT 1 FROM episodes e WHERE e.item_id = i.id AND e.watched = 1))
           OR EXISTS (SELECT 1 FROM series_members m WHERE m.item_id = i.id)
           OR EXISTS (SELECT 1 FROM franchise_items f WHERE f.item_id = i.id AND f.mainline = 1))
       ORDER BY i.updated_at DESC`,
    );
    const out: string[] = [];
    for (const c of candidates) {
      if (out.length >= limit) break;
      if (this.gaps(c.id).gaps.some((g) => g.itemId === c.id || g.kind !== 'series')) out.push(c.id);
    }
    return out;
  }

  gapReviewList(): ItemSummary[] {
    const ids = this.itemsWithGaps(500);
    if (ids.length === 0) return [];
    return summariesWhere(
      this.db,
      'i.id IN (SELECT value FROM json_each(?))',
      [JSON.stringify(ids)],
      'ORDER BY i.updated_at DESC LIMIT 500',
    );
  }
}

/* ------------------------------------------------------------------ rows */

interface HlRow {
  id: string;
  item_id: string;
  run_number: number | null;
  text: string;
  location_kind: LocationKind | null;
  location_value: string | null;
  note: string | null;
  favorite: number;
  spoiler: number;
  created_at: string;
  updated_at: string;
}

const HL_SELECT = `SELECT h.id, h.item_id, (SELECT r.run_number FROM item_runs r WHERE r.id = h.run_id) AS run_number,
  h.text, h.location_kind, h.location_value, h.note, h.favorite, h.spoiler, h.created_at, h.updated_at FROM highlights h`;

export function locationText(kind: LocationKind, value: string): string {
  switch (kind) {
    case 'page':
      return `p. ${value}`;
    case 'chapter':
      return `ch. ${value}`;
    case 'timestamp':
      return `at ${value}`;
    case 'episode':
      return value;
    default:
      return value;
  }
}

const mdEscape = (s: string) => s.replace(/([\\*_[\]`])/g, '\\$1');

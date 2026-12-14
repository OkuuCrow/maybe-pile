/**
 * §7 Tag manager — list with counts, rename (collision → merge offer), multi-merge with
 * preview, delete, unused cleanup, autocomplete and bulk tagging.
 *
 * Every write runs in one transaction and returns an undo token. Undo restores the exact
 * tag rows and item links captured just before the change (kept for the session, at most
 * 20 operations). When the change log is on, item tag changes are also logged as one batch
 * (source 'bulk') so they show in Recent changes.
 */
import { randomUUID } from 'node:crypto';
import type { Db } from '../../db/connection';
import { tagKey } from '../../domain/normalize';
import {
  TAGS_PER_ITEM,
  checkTagName,
  planRename,
  previewMerge,
  rankSuggestions,
  type MergePreview,
  type RenamePlan,
  type Suggestion,
} from '../../domain/tag-manager';
import { appError } from '../../shared/result';
import type { ServiceContext } from './context';
import type { TagOpResult, TagView } from '../../shared/views-24';

export type { TagOpResult, TagView };

interface Snapshot {
  tags: { id: number; name: string; name_key: string; created_at: string | null }[];
  links: { item_id: string; tag_id: number; added_at: string | null }[];
  /** Tags created by the operation (removed on undo). */
  createdIds: number[];
}

export interface TagLogHook {
  logged<T>(ids: readonly string[], source: 'bulk', fn: () => T): T;
}

export class TagsService {
  private readonly undo = new Map<string, Snapshot>();

  constructor(
    private readonly ctx: ServiceContext,
    private readonly log: TagLogHook | null = null,
  ) {}

  private get db(): Db {
    return this.ctx.db();
  }

  private nowIso(): string {
    return this.ctx.clock.now().toISOString();
  }

  list(sort: 'name' | 'count' | 'recent' = 'name', query = ''): TagView[] {
    const order =
      sort === 'count'
        ? 'n DESC, t.name_key'
        : sort === 'recent'
          ? 'last_used IS NULL, last_used DESC, t.name_key'
          : 't.name_key';
    const k = tagKey(query);
    return this.db
      .all<{ id: number; name: string; n: number; last_used: string | null; created_at: string | null }>(
        `SELECT t.id, t.name, t.created_at,
           (SELECT count(*) FROM item_tags it JOIN items i ON i.id = it.item_id WHERE it.tag_id = t.id AND i.deleted_at IS NULL) AS n,
           (SELECT max(added_at) FROM item_tags it WHERE it.tag_id = t.id) AS last_used
         FROM tags t ${k ? 'WHERE instr(t.name_key, ?) > 0' : ''} ORDER BY ${order} LIMIT 20000`,
        k ? [k] : [],
      )
      .map((r) => ({ id: r.id, name: r.name, count: r.n, lastUsedAt: r.last_used, createdAt: r.created_at }));
  }

  suggest(query: string, exclude: readonly string[], limit = 8): Suggestion[] {
    return rankSuggestions(this.list('count'), query, exclude, limit);
  }

  private capture(tagIds: readonly number[]): Snapshot {
    const ph = tagIds.map(() => '?').join(',') || 'NULL';
    return {
      tags: this.db.all(`SELECT id, name, name_key, created_at FROM tags WHERE id IN (${ph})`, [...tagIds]),
      links: this.db.all(`SELECT item_id, tag_id, added_at FROM item_tags WHERE tag_id IN (${ph})`, [
        ...tagIds,
      ]),
      createdIds: [],
    };
  }

  private itemsOf(tagIds: readonly number[]): string[] {
    const ph = tagIds.map(() => '?').join(',') || 'NULL';
    return this.db
      .all<{ item_id: string }>(`SELECT DISTINCT item_id FROM item_tags WHERE tag_id IN (${ph})`, [...tagIds])
      .map((r) => r.item_id);
  }

  private remember(s: Snapshot): string {
    const token = randomUUID();
    this.undo.set(token, s);
    while (this.undo.size > 20) {
      const first = this.undo.keys().next().value;
      if (first === undefined) break;
      this.undo.delete(first);
    }
    return token;
  }

  private run(itemIds: readonly string[], fn: () => void): void {
    const touch = () => {
      const now = this.nowIso();
      this.db.transaction(() => {
        fn();
        for (const id of itemIds) this.db.run('UPDATE items SET updated_at = ? WHERE id = ?', [now, id]);
      });
    };
    if (this.log && itemIds.length > 0 && itemIds.length <= 20_000) this.log.logged(itemIds, 'bulk', touch);
    else touch();
  }

  private exists(id: number): TagView {
    const t = this.list().find((x) => x.id === id);
    if (!t) throw appError('NOT_FOUND', 'That tag no longer exists.');
    return t;
  }

  planRename(id: number, name: string): RenamePlan {
    return planRename(this.list(), id, name);
  }

  rename(id: number, name: string): TagOpResult {
    const plan = this.planRename(id, name);
    if (plan.kind === 'invalid')
      throw appError('VALIDATION', plan.message, { fieldErrors: { name: plan.message } });
    if (plan.kind === 'merge')
      throw appError('CONFLICT', `“${plan.intoName}” already exists. Merge the tags instead.`, {
        recovery: 'Choose “Merge into existing”.',
      });
    if (plan.kind === 'unchanged')
      return { undoToken: this.remember(this.capture([id])), itemsChanged: 0, tags: this.list() };
    const snap = this.capture([id]);
    const items = this.itemsOf([id]);
    this.run(items, () => {
      this.db.run('UPDATE tags SET name = ?, name_key = ? WHERE id = ?', [plan.name, tagKey(plan.name), id]);
    });
    return { undoToken: this.remember(snap), itemsChanged: items.length, tags: this.list() };
  }

  mergePreview(ids: readonly number[], survivorId: number): MergePreview {
    if (!ids.includes(survivorId)) throw appError('VALIDATION', 'Choose which tag to keep.');
    const pairs = this.db
      .all<{ tag_id: number; item_id: string }>(
        `SELECT it.tag_id, it.item_id FROM item_tags it JOIN items i ON i.id = it.item_id
         WHERE i.deleted_at IS NULL AND it.tag_id IN (${ids.map(() => '?').join(',')})`,
        [...ids],
      )
      .map((r) => ({ tagId: r.tag_id, itemId: r.item_id }));
    return previewMerge(pairs, ids, survivorId);
  }

  /** Merges `ids` into `survivorId`, optionally renaming the survivor (rename-collision flow). */
  merge(ids: readonly number[], survivorId: number, newName: string | null = null): TagOpResult {
    const unique = [...new Set(ids)];
    if (unique.length < 2) throw appError('VALIDATION', 'Choose at least two tags to merge.');
    if (!unique.includes(survivorId)) throw appError('VALIDATION', 'Choose which tag to keep.');
    for (const id of unique) this.exists(id);
    let finalName: string | null = null;
    if (newName !== null) {
      const c = checkTagName(newName);
      if (!c.ok) throw appError('VALIDATION', c.message, { fieldErrors: { name: c.message } });
      const clash = this.list().find((t) => !unique.includes(t.id) && tagKey(t.name) === c.key);
      if (clash) throw appError('CONFLICT', `“${clash.name}” already exists. Include it in the merge.`);
      finalName = c.name;
    }
    const snap = this.capture(unique);
    const items = this.itemsOf(unique);
    const others = unique.filter((x) => x !== survivorId);
    const ph = others.map(() => '?').join(',');
    this.run(items, () => {
      this.db.run(
        `INSERT OR IGNORE INTO item_tags (item_id, tag_id, added_at)
         SELECT item_id, ?, max(added_at) FROM item_tags WHERE tag_id IN (${ph}) GROUP BY item_id`,
        [survivorId, ...others],
      );
      this.db.run(`DELETE FROM item_tags WHERE tag_id IN (${ph})`, others);
      this.db.run(`DELETE FROM tags WHERE id IN (${ph})`, others);
      if (finalName !== null)
        this.db.run('UPDATE tags SET name = ?, name_key = ? WHERE id = ?', [
          finalName,
          tagKey(finalName),
          survivorId,
        ]);
    });
    this.ctx.log.info('tags.merge', { tags: unique.length, items: items.length });
    return { undoToken: this.remember(snap), itemsChanged: items.length, tags: this.list() };
  }

  /** Removes the tag from every item (the tag row goes too). */
  delete(id: number): TagOpResult {
    this.exists(id);
    const snap = this.capture([id]);
    const items = this.itemsOf([id]);
    this.run(items, () => {
      this.db.run('DELETE FROM item_tags WHERE tag_id = ?', [id]);
      this.db.run('DELETE FROM tags WHERE id = ?', [id]);
    });
    return { undoToken: this.remember(snap), itemsChanged: items.length, tags: this.list() };
  }

  /** Tags no item uses (deleted items do not count as using a tag). */
  unused(): TagView[] {
    return this.list().filter((t) => t.count === 0);
  }

  cleanupUnused(): TagOpResult & { removed: number } {
    const ids = this.unused().map((t) => t.id);
    const snap = this.capture(ids);
    if (ids.length > 0)
      this.db.transaction(() => {
        // Links from Recently-deleted items are removed too; undo restores them.
        this.db.run(`DELETE FROM item_tags WHERE tag_id IN (${ids.map(() => '?').join(',')})`, ids);
        this.db.run(`DELETE FROM tags WHERE id IN (${ids.map(() => '?').join(',')})`, ids);
      });
    return { undoToken: this.remember(snap), itemsChanged: 0, tags: this.list(), removed: ids.length };
  }

  /** Adds and/or removes tags on a selection. New tag names keep the first-created display case. */
  bulk(itemIds: readonly string[], add: readonly string[], remove: readonly string[]): TagOpResult {
    if (itemIds.length === 0) throw appError('VALIDATION', 'Select at least one item.');
    const existing = this.list();
    const addNames: string[] = [];
    for (const raw of add) {
      const c = checkTagName(raw);
      if (!c.ok) throw appError('VALIDATION', c.message);
      addNames.push(existing.find((t) => tagKey(t.name) === c.key)?.name ?? c.name);
    }
    const removeKeys = remove.map(tagKey).filter((k) => k !== '');
    const touchedIds = existing
      .filter(
        (t) => removeKeys.includes(tagKey(t.name)) || addNames.some((n) => tagKey(n) === tagKey(t.name)),
      )
      .map((t) => t.id);
    const snap = this.capture(touchedIds);
    const created: number[] = [];
    const now = this.nowIso();
    const live = this.db
      .all<{ id: string }>(
        `SELECT id FROM items WHERE deleted_at IS NULL AND id IN (SELECT value FROM json_each(?))`,
        [JSON.stringify(itemIds)],
      )
      .map((r) => r.id);
    let tooMany = 0;
    this.run(live, () => {
      for (const name of addNames) {
        const key = tagKey(name);
        let row = this.db.get<{ id: number }>('SELECT id FROM tags WHERE name_key = ?', [key]);
        if (!row) {
          this.db.run('INSERT INTO tags (name, name_key, created_at) VALUES (?, ?, ?)', [name, key, now]);
          row = this.db.get<{ id: number }>('SELECT id FROM tags WHERE name_key = ?', [key]);
          if (row) created.push(row.id);
        }
        if (!row) continue;
        for (const id of live) {
          const n =
            this.db.get<{ n: number }>('SELECT count(*) AS n FROM item_tags WHERE item_id = ?', [id])?.n ?? 0;
          if (n >= TAGS_PER_ITEM) {
            tooMany++;
            continue;
          }
          this.db.run('INSERT OR IGNORE INTO item_tags (item_id, tag_id, added_at) VALUES (?, ?, ?)', [
            id,
            row.id,
            now,
          ]);
        }
      }
      for (const key of removeKeys)
        this.db.run(
          `DELETE FROM item_tags WHERE tag_id IN (SELECT id FROM tags WHERE name_key = ?) AND item_id IN (SELECT value FROM json_each(?))`,
          [key, JSON.stringify(live)],
        );
    });
    snap.createdIds = created;
    if (tooMany > 0) this.ctx.log.info('tags.bulkCapped', { skipped: tooMany });
    return { undoToken: this.remember(snap), itemsChanged: live.length, tags: this.list() };
  }

  /** Restores the exact state before the operation with this token. */
  undoOp(token: string): { restored: boolean; tags: TagView[] } {
    const s = this.undo.get(token);
    if (!s) throw appError('NOT_FOUND', 'That change can no longer be undone.');
    const ids = [...new Set([...s.tags.map((t) => t.id), ...s.createdIds])];
    const items = [...new Set([...s.links.map((l) => l.item_id), ...this.itemsOf(ids)])];
    this.run(items, () => {
      const ph = ids.map(() => '?').join(',') || 'NULL';
      this.db.run(`DELETE FROM item_tags WHERE tag_id IN (${ph})`, ids);
      this.db.run(`DELETE FROM tags WHERE id IN (${ph})`, ids);
      for (const t of s.tags) {
        // Another tag may have taken the key meanwhile: fold into it rather than fail.
        const clash = this.db.get<{ id: number }>('SELECT id FROM tags WHERE name_key = ?', [t.name_key]);
        if (clash) {
          for (const l of s.links.filter((x) => x.tag_id === t.id))
            this.db.run('INSERT OR IGNORE INTO item_tags (item_id, tag_id, added_at) VALUES (?, ?, ?)', [
              l.item_id,
              clash.id,
              l.added_at,
            ]);
          continue;
        }
        this.db.run('INSERT INTO tags (id, name, name_key, created_at) VALUES (?, ?, ?, ?)', [
          t.id,
          t.name,
          t.name_key,
          t.created_at,
        ]);
        for (const l of s.links.filter((x) => x.tag_id === t.id))
          this.db.run('INSERT OR IGNORE INTO item_tags (item_id, tag_id, added_at) VALUES (?, ?, ?)', [
            l.item_id,
            l.tag_id,
            l.added_at,
          ]);
      }
    });
    this.undo.delete(token);
    return { restored: true, tags: this.list() };
  }
}

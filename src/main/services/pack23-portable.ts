/**
 * formatVersion 5 ("pack23") section of the JSON export: Polish Pack data stored outside
 * the item record — favorites, drop reasons (+ notes) and "waiting for more" flags — plus
 * the `polish` setting. Recent searches are NOT included (they live only in the window's
 * local storage) and neither is the What's new "last seen" state.
 *
 * Import merge semantics (same as pack2/pack21): rows of items not in the import are
 * dropped; existing rows win; drop reasons merge by label; the `polish` setting is applied
 * only if the target library never stored one.
 */
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { Db } from '../../db/connection';
import { tagKey } from '../../domain/normalize';
import { WAITING_KINDS } from '../../domain/polish';
import { AppSettingsSchema, IdSchema } from '../../shared/schemas';

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const ts = z.string().max(40);
const N = 200_000;

export const Pack23SectionSchema = z.object({
  favorites: z.array(z.object({ itemId: IdSchema, at: ts })).max(N),
  dropReasons: z
    .array(
      z.object({
        id: IdSchema,
        key: z.enum(['too-long', 'lost-interest', 'didnt-run-well', 'not-for-me', 'other']).nullable(),
        label: z.string().min(1).max(40),
        position: z.number().int().min(0).max(10_000),
        archived: z.boolean(),
      }),
    )
    .max(500),
  itemDropReasons: z.array(z.object({ itemId: IdSchema, reasonId: IdSchema })).max(N),
  dropNotes: z.array(z.object({ itemId: IdSchema, note: z.string().min(1).max(140) })).max(N),
  waiting: z
    .array(
      z.object({
        itemId: IdSchema,
        kind: z.enum(WAITING_KINDS),
        expectedDate: date.nullable(),
        baseline: z.string().max(400),
        newContentAt: ts.nullable(),
        newContentSummary: z.string().max(200).nullable(),
      }),
    )
    .max(N),
  settings: z.object({ polish: z.unknown().optional() }),
});
export type Pack23Section = z.infer<typeof Pack23SectionSchema>;

export function exportPack23(db: Db): Pack23Section {
  const polish = db.get<{ value: string }>("SELECT value FROM settings WHERE key = 'polish'");
  let polishValue: unknown;
  try {
    polishValue = polish ? JSON.parse(polish.value) : undefined;
  } catch {
    polishValue = undefined;
  }
  return {
    favorites: db
      .all<{ id: string; at: string }>(
        'SELECT id, favorited_at AS at FROM items WHERE favorited_at IS NOT NULL',
      )
      .map((r) => ({ itemId: r.id, at: r.at })),
    dropReasons: db
      .all<{
        id: string;
        key: Pack23Section['dropReasons'][number]['key'];
        label: string;
        position: number;
        archived_at: string | null;
      }>('SELECT id, key, label, position, archived_at FROM drop_reasons ORDER BY position')
      .map((r) => ({
        id: r.id,
        key: r.key,
        label: r.label,
        position: r.position,
        archived: r.archived_at !== null,
      })),
    itemDropReasons: db
      .all<{ item_id: string; reason_id: string }>('SELECT item_id, reason_id FROM item_drop_reasons')
      .map((r) => ({ itemId: r.item_id, reasonId: r.reason_id })),
    dropNotes: db
      .all<{ item_id: string; note: string }>('SELECT item_id, note FROM item_drop_notes')
      .map((r) => ({ itemId: r.item_id, note: r.note })),
    waiting: db
      .all<{
        item_id: string;
        kind: (typeof WAITING_KINDS)[number];
        expected_date: string | null;
        baseline: string;
        new_content_at: string | null;
        new_content_summary: string | null;
      }>(
        'SELECT item_id, kind, expected_date, baseline, new_content_at, new_content_summary FROM waiting_flags',
      )
      .map((r) => ({
        itemId: r.item_id,
        kind: r.kind,
        expectedDate: r.expected_date,
        baseline: r.baseline,
        newContentAt: r.new_content_at,
        newContentSummary: r.new_content_summary,
      })),
    settings: polishValue === undefined ? {} : { polish: polishValue },
  };
}

export function importPack23(db: Db, s: Pack23Section, idMap: Map<string, string>, now: string): number {
  const item = (id: string) => idMap.get(id) ?? null;
  let n = 0;
  const run = (sql: string, params: (string | number | null)[]) => (n += db.run(sql, params).changes);
  for (const f of s.favorites) {
    const id = item(f.itemId);
    if (id) run('UPDATE items SET favorited_at = ? WHERE id = ? AND favorited_at IS NULL', [f.at, id]);
  }
  const reasonMap = new Map<string, string>();
  let pos = db.get<{ p: number | null }>('SELECT max(position) AS p FROM drop_reasons')?.p ?? -1;
  for (const r of s.dropReasons) {
    const key = tagKey(r.label);
    const existing = db.get<{ id: string }>(
      'SELECT id FROM drop_reasons WHERE label_key = ? ORDER BY archived_at IS NOT NULL LIMIT 1',
      [key],
    );
    if (existing) {
      reasonMap.set(r.id, existing.id);
      continue;
    }
    const id = randomUUID();
    run(
      'INSERT INTO drop_reasons (id, key, label, label_key, position, archived_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      [id, r.key, r.label, key, ++pos, r.archived ? now : null, now, now],
    );
    reasonMap.set(r.id, id);
  }
  for (const x of s.itemDropReasons) {
    const id = item(x.itemId);
    const reason = reasonMap.get(x.reasonId);
    if (id && reason)
      run('INSERT OR IGNORE INTO item_drop_reasons (item_id, reason_id, set_at) VALUES (?, ?, ?)', [
        id,
        reason,
        now,
      ]);
  }
  for (const x of s.dropNotes) {
    const id = item(x.itemId);
    if (id)
      run('INSERT OR IGNORE INTO item_drop_notes (item_id, note, set_at) VALUES (?, ?, ?)', [
        id,
        x.note,
        now,
      ]);
  }
  for (const w of s.waiting) {
    const id = item(w.itemId);
    let baselineOk = false;
    try {
      baselineOk = typeof JSON.parse(w.baseline) === 'object';
    } catch {
      baselineOk = false;
    }
    if (!id || !baselineOk) continue;
    run(
      `INSERT OR IGNORE INTO waiting_flags (item_id, kind, expected_date, baseline, new_content_at, new_content_summary, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, w.kind, w.expectedDate, w.baseline, w.newContentAt, w.newContentSummary, now, now],
    );
  }
  if (s.settings.polish !== undefined && !db.get("SELECT 1 AS x FROM settings WHERE key = 'polish'")) {
    const parsed = AppSettingsSchema.shape.polish.safeParse(s.settings.polish);
    if (parsed.success)
      run("INSERT INTO settings (key, value) VALUES ('polish', ?)", [JSON.stringify(parsed.data)]);
  }
  return n;
}

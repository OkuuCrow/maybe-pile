/**
 * formatVersion 6 ("pack24") section of the JSON export: Expansion Pack 3 data stored
 * outside the item record — sub-rating aspects and values, highlights, platform/format
 * options and per-run experiences, dismissed gaps — plus the `tracking` and `shortcuts`
 * settings. Run-attached rows carry the run *number* (ids differ between libraries).
 * Resume points travel inside each item's progress events (kind "position").
 *
 * NOT exported: the airing schedule cache (regenerable from the sources) and in-memory
 * tag-manager undo state.
 *
 * Import merge semantics (same as earlier packs): rows of items not in the import are
 * dropped; existing rows win; aspects and options merge by type + name; settings are
 * applied only if the target library never stored them.
 */
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { Db } from '../../db/connection';
import { DEFAULT_SETTINGS, mergeOverDefault } from '../../db/repositories/config-repo';
import { syncRuns } from '../../db/repositories/runs-repo';
import { MAX_ACTIVE_ASPECTS, aspectNameKey } from '../../domain/aspects';
import { MEDIA_TYPES } from '../../shared/enums';
import { AppSettingsSchema, IdSchema } from '../../shared/schemas';

const ts = z.string().max(40);
const N = 200_000;
const runNumber = z.number().int().min(1).max(1000).nullable();
const type = z.enum(MEDIA_TYPES);

export const Pack24SectionSchema = z.object({
  aspects: z
    .array(
      z.object({
        id: IdSchema,
        type,
        name: z.string().min(1).max(40),
        position: z.number().int().min(0).max(10_000),
        archived: z.boolean(),
      }),
    )
    .max(1000),
  aspectRatings: z
    .array(
      z.object({ itemId: IdSchema, runNumber, aspectId: IdSchema, value: z.number().int().min(1).max(10) }),
    )
    .max(N),
  highlights: z
    .array(
      z.object({
        id: IdSchema,
        itemId: IdSchema,
        runNumber,
        text: z.string().min(1).max(2000),
        locationKind: z.enum(['page', 'chapter', 'timestamp', 'episode', 'other']).nullable(),
        locationValue: z.string().min(1).max(80).nullable(),
        note: z.string().min(1).max(2000).nullable(),
        favorite: z.boolean(),
        spoiler: z.boolean(),
        createdAt: ts,
        updatedAt: ts,
      }),
    )
    .max(N),
  experienceOptions: z
    .array(
      z.object({
        id: IdSchema,
        type,
        kind: z.enum(['platform', 'format']),
        name: z.string().min(1).max(40),
        position: z.number().int().min(0).max(10_000),
        builtinKey: z.enum(['cinema', 'steam-deck']).nullable(),
        archived: z.boolean(),
      }),
    )
    .max(2000),
  experiences: z
    .array(
      z.object({
        itemId: IdSchema,
        runNumber,
        platformId: IdSchema.nullable(),
        formatId: IdSchema.nullable(),
        venueNote: z.string().min(1).max(120).nullable(),
      }),
    )
    .max(N),
  dismissedGaps: z.array(z.object({ itemId: IdSchema, runNumber, key: z.string().min(1).max(80) })).max(N),
  settings: z.object({ tracking: z.unknown().optional(), shortcuts: z.unknown().optional() }),
});
export type Pack24Section = z.infer<typeof Pack24SectionSchema>;

function setting(db: Db, key: string): unknown {
  const r = db.get<{ value: string }>('SELECT value FROM settings WHERE key = ?', [key]);
  if (!r) return undefined;
  try {
    return JSON.parse(r.value);
  } catch {
    return undefined;
  }
}

export function exportPack24(db: Db): Pack24Section {
  const tracking = setting(db, 'tracking');
  const shortcuts = setting(db, 'shortcuts');
  const live = 'JOIN items i ON i.id = x.item_id LEFT JOIN item_runs r ON r.id = x.run_id';
  return {
    aspects: db
      .all<{
        id: string;
        media_type: Pack24Section['aspects'][number]['type'];
        name: string;
        position: number;
        archived_at: string | null;
      }>(
        'SELECT id, media_type, name, position, archived_at FROM rating_aspects ORDER BY media_type, position',
      )
      .map((r) => ({
        id: r.id,
        type: r.media_type,
        name: r.name,
        position: r.position,
        archived: r.archived_at !== null,
      })),
    aspectRatings: db
      .all<{ item_id: string; run_number: number | null; aspect_id: string; value: number }>(
        `SELECT x.item_id, r.run_number, x.aspect_id, x.value FROM item_aspect_ratings x ${live}`,
      )
      .map((r) => ({ itemId: r.item_id, runNumber: r.run_number, aspectId: r.aspect_id, value: r.value })),
    highlights: db
      .all<{
        id: string;
        item_id: string;
        run_number: number | null;
        text: string;
        location_kind: Pack24Section['highlights'][number]['locationKind'];
        location_value: string | null;
        note: string | null;
        favorite: number;
        spoiler: number;
        created_at: string;
        updated_at: string;
      }>(
        `SELECT x.id, x.item_id, r.run_number, x.text, x.location_kind, x.location_value, x.note, x.favorite, x.spoiler,
           x.created_at, x.updated_at FROM highlights x ${live} ORDER BY x.rid`,
      )
      .map((r) => ({
        id: r.id,
        itemId: r.item_id,
        runNumber: r.run_number,
        text: r.text,
        locationKind: r.location_kind,
        locationValue: r.location_value,
        note: r.note,
        favorite: r.favorite === 1,
        spoiler: r.spoiler === 1,
        createdAt: r.created_at,
        updatedAt: r.updated_at,
      })),
    experienceOptions: db
      .all<{
        id: string;
        media_type: Pack24Section['experienceOptions'][number]['type'];
        kind: 'platform' | 'format';
        name: string;
        position: number;
        builtin_key: 'cinema' | 'steam-deck' | null;
        archived_at: string | null;
      }>(
        'SELECT id, media_type, kind, name, position, builtin_key, archived_at FROM experience_options ORDER BY media_type, kind, position',
      )
      .map((r) => ({
        id: r.id,
        type: r.media_type,
        kind: r.kind,
        name: r.name,
        position: r.position,
        builtinKey: r.builtin_key,
        archived: r.archived_at !== null,
      })),
    experiences: db
      .all<{
        item_id: string;
        run_number: number | null;
        platform_id: string | null;
        format_id: string | null;
        venue_note: string | null;
      }>(
        `SELECT x.item_id, r.run_number, x.platform_id, x.format_id, x.venue_note FROM run_experiences x ${live}`,
      )
      .map((r) => ({
        itemId: r.item_id,
        runNumber: r.run_number,
        platformId: r.platform_id,
        formatId: r.format_id,
        venueNote: r.venue_note,
      })),
    dismissedGaps: db
      .all<{ item_id: string; run_number: number | null; gap_key: string }>(
        `SELECT x.item_id, r.run_number, x.gap_key FROM dismissed_gaps x ${live}`,
      )
      .map((r) => ({ itemId: r.item_id, runNumber: r.run_number, key: r.gap_key })),
    settings: {
      ...(tracking === undefined ? {} : { tracking }),
      ...(shortcuts === undefined ? {} : { shortcuts }),
    },
  };
}

/** Counts shown in the import preview. */
export function pack24Counts(s: Pack24Section | undefined): {
  highlights: number;
  aspectRatings: number;
  experiences: number;
  dismissedGaps: number;
} {
  return {
    highlights: s?.highlights.length ?? 0,
    aspectRatings: s?.aspectRatings.length ?? 0,
    experiences: s?.experiences.length ?? 0,
    dismissedGaps: s?.dismissedGaps.length ?? 0,
  };
}

export function importPack24(db: Db, s: Pack24Section, idMap: Map<string, string>, now: string): number {
  const item = (id: string) => idMap.get(id) ?? null;
  let n = 0;
  const run = (sql: string, params: (string | number | null)[]) => (n += db.run(sql, params).changes);

  /** Run id for (item, run number); a missing number falls back to the current run. */
  const runId = (itemId: string, num: number | null): string | null => {
    const pass = db.get<{ pass: number }>('SELECT pass FROM items WHERE id = ?', [itemId])?.pass;
    if (pass === undefined) return null;
    const want = num !== null && num <= pass ? num : pass;
    const find = () =>
      db.get<{ id: string }>('SELECT id FROM item_runs WHERE item_id = ? AND run_number = ?', [itemId, want])
        ?.id ?? null;
    let id = find();
    if (!id) {
      syncRuns(db, itemId, now);
      id = find();
    }
    return id;
  };

  // Aspects: merge by (type, name). New ones beyond the active cap arrive archived.
  const aspectMap = new Map<string, string>();
  for (const a of s.aspects) {
    const key = aspectNameKey(a.name);
    const existing = db.get<{ id: string }>(
      'SELECT id FROM rating_aspects WHERE media_type = ? AND name_key = ? ORDER BY archived_at IS NOT NULL LIMIT 1',
      [a.type, key],
    );
    if (existing) {
      aspectMap.set(a.id, existing.id);
      continue;
    }
    const active =
      db.get<{ c: number }>(
        'SELECT count(*) AS c FROM rating_aspects WHERE media_type = ? AND archived_at IS NULL',
        [a.type],
      )?.c ?? 0;
    const pos =
      (db.get<{ p: number | null }>('SELECT max(position) AS p FROM rating_aspects WHERE media_type = ?', [
        a.type,
      ])?.p ?? -1) + 1;
    const id = db.get('SELECT 1 AS x FROM rating_aspects WHERE id = ?', [a.id]) ? randomUUID() : a.id;
    run(
      'INSERT INTO rating_aspects (id, media_type, name, name_key, position, archived_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      [id, a.type, a.name, key, pos, a.archived || active >= MAX_ACTIVE_ASPECTS ? now : null, now, now],
    );
    aspectMap.set(a.id, id);
  }
  for (const r of s.aspectRatings) {
    const id = item(r.itemId);
    const aspect = aspectMap.get(r.aspectId);
    if (!id || !aspect) continue;
    const rid = runId(id, r.runNumber);
    run(
      `INSERT INTO item_aspect_ratings (item_id, run_id, aspect_id, value, updated_at) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (item_id, COALESCE(run_id, ''), aspect_id) DO NOTHING`,
      [id, rid, aspect, r.value, now],
    );
  }

  for (const h of s.highlights) {
    const id = item(h.itemId);
    if (!id) continue;
    if ((h.locationKind === null) !== (h.locationValue === null)) continue;
    const hid = db.get('SELECT 1 AS x FROM highlights WHERE id = ?', [h.id]) ? randomUUID() : h.id;
    run(
      `INSERT INTO highlights (id, item_id, run_id, text, location_kind, location_value, note, favorite, spoiler, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        hid,
        id,
        runId(id, h.runNumber),
        h.text,
        h.locationKind,
        h.locationValue,
        h.note,
        h.favorite ? 1 : 0,
        h.spoiler ? 1 : 0,
        h.createdAt,
        h.updatedAt,
      ],
    );
  }

  // Options: merge by built-in key, else by (type, kind, name).
  const optionMap = new Map<string, string>();
  for (const o of s.experienceOptions) {
    const key = aspectNameKey(o.name);
    const existing =
      (o.builtinKey
        ? db.get<{ id: string }>(
            'SELECT id FROM experience_options WHERE media_type = ? AND builtin_key = ?',
            [o.type, o.builtinKey],
          )
        : undefined) ??
      db.get<{ id: string }>(
        'SELECT id FROM experience_options WHERE media_type = ? AND kind = ? AND name_key = ? ORDER BY archived_at IS NOT NULL LIMIT 1',
        [o.type, o.kind, key],
      );
    if (existing) {
      optionMap.set(o.id, existing.id);
      continue;
    }
    const pos =
      (db.get<{ p: number | null }>(
        'SELECT max(position) AS p FROM experience_options WHERE media_type = ? AND kind = ?',
        [o.type, o.kind],
      )?.p ?? -1) + 1;
    const id = db.get('SELECT 1 AS x FROM experience_options WHERE id = ?', [o.id]) ? randomUUID() : o.id;
    run(
      `INSERT INTO experience_options (id, media_type, kind, name, name_key, position, builtin_key, archived_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, NULL, ?, ?)`,
      [id, o.type, o.kind, o.name, key, pos, o.archived ? now : null, now],
    );
    optionMap.set(o.id, id);
  }
  for (const x of s.experiences) {
    const id = item(x.itemId);
    if (!id) continue;
    const platform = x.platformId ? (optionMap.get(x.platformId) ?? null) : null;
    const format = x.formatId ? (optionMap.get(x.formatId) ?? null) : null;
    if (platform === null && format === null && x.venueNote === null) continue;
    run(
      `INSERT INTO run_experiences (item_id, run_id, platform_id, format_id, venue_note, updated_at) VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT (item_id, COALESCE(run_id, '')) DO NOTHING`,
      [id, runId(id, x.runNumber), platform, format, x.venueNote, now],
    );
  }

  for (const g of s.dismissedGaps) {
    const id = item(g.itemId);
    if (!id) continue;
    let key = g.key;
    if (key.startsWith('series:')) {
      const target = item(key.slice('series:'.length));
      if (!target) continue;
      key = `series:${target}`;
    }
    // Series dismissals are stored without a run (see TrackingService.dismissGap).
    const rid = key.startsWith('series:') ? null : runId(id, g.runNumber);
    run(
      `INSERT INTO dismissed_gaps (item_id, run_id, gap_key, created_at) VALUES (?, ?, ?, ?)
       ON CONFLICT (item_id, COALESCE(run_id, ''), gap_key) DO NOTHING`,
      [id, rid, key, now],
    );
  }

  for (const k of ['tracking', 'shortcuts'] as const) {
    const v = s.settings[k];
    if (v === undefined || db.get('SELECT 1 AS x FROM settings WHERE key = ?', [k])) continue;
    // Stored values may be partial (readSettings fills newer fields from the defaults).
    const parsed = AppSettingsSchema.shape[k].safeParse(mergeOverDefault(DEFAULT_SETTINGS[k], v));
    if (parsed.success)
      run('INSERT INTO settings (key, value) VALUES (?, ?)', [k, JSON.stringify(parsed.data)]);
  }
  return n;
}

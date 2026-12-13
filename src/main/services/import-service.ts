/**
 * JSON and CSV import with preview, conflict detection and merge.
 *
 * Nothing is written until `apply` is called with the preview token. The whole
 * apply runs in a single transaction: any failure leaves the library exactly as
 * it was. Validation errors block the import (all-or-nothing) so a library is
 * never partially imported from a damaged file.
 */
import { importPack2 } from './pack2-portable';
import { importPack21 } from './pack21-portable';
import { importPack23 } from './pack23-portable';
import { importPack24, pack24Counts } from './pack24-portable';
import { importAppearance } from './pack25-portable';
import { randomBytes, randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import {
  CREATOR_ROLES,
  MEDIA_TYPES,
  ROLE_LABELS,
  STATUSES,
  type CreatorRole,
  type MediaType,
} from '../../shared/enums';
import { appError } from '../../shared/result';
import {
  IdSchema,
  MetadataFieldsSchema,
  PersonalFieldsSchema,
  type ImportApplyInput,
  type MetadataFields,
  type PersonalFields,
} from '../../shared/schemas';
import type {
  ImportConflictView,
  ImportPreviewView,
  ImportResultView,
  ValidationMessage,
} from '../../shared/types';
import { CsvParseError, parseCsv, restoreFormula, splitList } from '../../domain/csv';
import { localDate } from '../../domain/dates';
import { checkExternalUrl } from '../../domain/links';
import { defaultPersonal, emptyMeta, pruneMetaForType } from '../../domain/metadata';
import { starsToRating } from '../../domain/rating';
import { formatZodIssues } from '../../domain/themes';
import { ARTWORK_HOSTS } from '../../providers/registry';
import {
  customFieldTypes,
  findCustomFieldByName,
  setSeriesMembership,
  upsertCustomFieldDef,
  upsertSeries,
} from '../../db/repositories/catalog-repo';
import { listThemes, upsertTheme } from '../../db/repositories/config-repo';
import * as items from '../../db/repositories/items-repo';
import { insertProgressEvent } from '../../db/repositories/progress-repo';
import { b2i } from '../../db/connection';
import type { ServiceContext } from './context';
import { emptyCounts, libraryCounts } from './export-service';
import type { LibraryService } from './library-service';
import { CsvMappingSchema } from '../../domain/tracker-csv';
import { tagKey } from '../../domain/normalize';

/** CSV-only data carried alongside an item until apply. */
type CsvExtras = ExportItem & { listNames?: string[] };
import type { BatchKind, ImportBatchService } from './import-batch-service';
import { ARTWORK_FILE_RE } from './artwork-service';
import {
  CSV_COLUMNS,
  EXPORT_FORMAT,
  EXPORT_FORMAT_VERSION,
  ExportEnvelopeSchema,
  ExportItemSchema,
  MAX_IMPORT_BYTES,
  type ExportEnvelope,
  type ExportItem,
} from './portable-format';

interface Pending {
  kind: 'json' | 'csv';
  items: ExportItem[];
  conflicts: (ImportConflictView & { index: number })[];
  envelope: ExportEnvelope | null;
  at: number;
  /** Tracker imports are recorded as undoable batches. */
  batch: { kind: BatchKind; label: string } | null;
  /** Conflict resolutions this import allows (trackers never replace existing items). */
  allowed: ('skip' | 'duplicate' | 'update')[];
}

export interface StoreOptions {
  batch?: { kind: BatchKind; label: string };
  allowed?: ('skip' | 'duplicate' | 'update')[];
  formatLabel?: string;
}

const MAX_MESSAGES = 100;

export class ImportService {
  private readonly pending = new Map<string, Pending>();

  constructor(
    private readonly ctx: ServiceContext,
    private readonly library: LibraryService,
    private readonly batches: ImportBatchService | null = null,
  ) {}

  private get db() {
    return this.ctx.db();
  }

  /* ---------------------------------------------------------------- JSON */

  previewJson(textContent: string, fileLabel: string): ImportPreviewView {
    const messages: ValidationMessage[] = [];
    const fail = (message: string, path = '$'): ImportPreviewView =>
      this.failedPreview('json', fileLabel, [{ severity: 'error', path, message }]);
    if (textContent.length > MAX_IMPORT_BYTES) return fail('File is larger than the 200 MB import limit.');
    let json: unknown;
    try {
      json = JSON.parse(textContent.charCodeAt(0) === 0xfeff ? textContent.slice(1) : textContent);
    } catch {
      return fail('File is not valid JSON. It may be truncated or not a Maybe Pile export.');
    }
    const fmt = (json as { format?: unknown } | null)?.format;
    if (fmt !== EXPORT_FORMAT)
      return fail('This is not a Maybe Pile export file (missing "format": "maybepile-export").', '$.format');
    const ver = (json as { formatVersion?: unknown }).formatVersion;
    if (typeof ver === 'number' && ver > EXPORT_FORMAT_VERSION) {
      return fail(
        `This export uses format version ${ver}; this app supports up to ${EXPORT_FORMAT_VERSION}. Update Maybe Pile to import it.`,
        '$.formatVersion',
      );
    }
    const env = ExportEnvelopeSchema.safeParse(json);
    if (!env.success) {
      return this.failedPreview(
        'json',
        fileLabel,
        formatZodIssues(env.error).map((i) => ({
          severity: 'error' as const,
          path: i.path,
          message: i.message,
        })),
      );
    }
    const parsedItems: ExportItem[] = [];
    env.data.data.items.forEach((raw, i) => {
      const r = ExportItemSchema.safeParse(raw);
      if (r.success) parsedItems.push(r.data);
      else if (messages.length < MAX_MESSAGES) {
        for (const iss of formatZodIssues(r.error).slice(0, 3)) {
          messages.push({
            severity: 'error',
            path: `$.data.items[${i}]${iss.path.replace(/^\$/, '')}`,
            message: iss.message,
          });
        }
      }
    });
    const ids = new Set<string>();
    parsedItems.forEach((it, i) => {
      if (ids.has(it.id))
        messages.push({
          severity: 'error',
          path: `$.data.items[${i}].id`,
          message: 'Duplicate item id within the file.',
        });
      ids.add(it.id);
      if (
        it.artwork &&
        it.artwork.source !== 'remote' &&
        it.artwork.file &&
        !existsSync(join(this.ctx.paths.artwork, it.artwork.file))
      ) {
        if (messages.filter((m) => m.path === '$artwork').length === 0) {
          messages.push({
            severity: 'warning',
            path: '$artwork',
            message:
              'Some cached artwork is not included in JSON exports and is not on this computer; those items will have no image. Use a full backup to move artwork.',
          });
        }
      }
    });
    return this.storePreview('json', fileLabel, parsedItems, env.data, messages);
  }

  /* ---------------------------------------------------------------- CSV */

  previewCsv(textContent: string, fileLabel: string): ImportPreviewView {
    if (textContent.length > MAX_IMPORT_BYTES) {
      return this.failedPreview('csv', fileLabel, [
        { severity: 'error', path: '$', message: 'File is larger than the 200 MB import limit.' },
      ]);
    }
    let rows: string[][];
    try {
      rows = parseCsv(textContent);
    } catch (e) {
      const line = e instanceof CsvParseError ? e.line : 0;
      return this.failedPreview('csv', fileLabel, [
        { severity: 'error', path: `line ${line}`, message: e instanceof Error ? e.message : 'Invalid CSV.' },
      ]);
    }
    const header = (rows[0] ?? []).map((h) => h.trim().toLowerCase());
    if (!header.includes('type') || !header.includes('title')) {
      return this.failedPreview('csv', fileLabel, [
        {
          severity: 'error',
          path: 'header',
          message: 'The first row must contain at least "type" and "title" columns.',
        },
      ]);
    }
    const messages: ValidationMessage[] = [];
    // 2.4: "aspect: …" columns from our own CSV export are export-only and skipped silently.
    const unknown = header.filter(
      (h) => h !== '' && !(CSV_COLUMNS as readonly string[]).includes(h) && !h.startsWith('aspect: '),
    );
    if (unknown.length > 0)
      messages.push({
        severity: 'warning',
        path: 'header',
        message: `Ignored unknown column(s): ${unknown.slice(0, 10).join(', ')}.`,
      });
    const today = localDate(this.ctx.clock.now());
    const out: ExportItem[] = [];
    const seenIds = new Set<string>();
    rows.slice(1).forEach((cells, idx) => {
      const rowNo = idx + 2;
      const get = (c: string): string => {
        const i = header.indexOf(c);
        return i === -1 ? '' : restoreFormula((cells[i] ?? '').trim());
      };
      const err = (col: string, message: string) => {
        if (messages.length < MAX_MESSAGES)
          messages.push({ severity: 'error', path: `row ${rowNo}, ${col}`, message });
      };
      const r = this.csvRowToItem(get, today, err);
      if (!r) return;
      if (seenIds.has(r.id)) {
        err('id', 'Duplicate id within the file.');
        return;
      }
      seenIds.add(r.id);
      out.push(r);
    });
    if (rows.length <= 1)
      messages.push({ severity: 'warning', path: '$', message: 'The file has no data rows.' });
    return this.storePreview('csv', fileLabel, out, null, messages);
  }

  private csvRowToItem(
    get: (c: string) => string,
    today: string,
    err: (col: string, msg: string) => void,
  ): ExportItem | null {
    const type = get('type').toLowerCase() as MediaType;
    if (!(MEDIA_TYPES as readonly string[]).includes(type)) {
      err('type', `Type must be one of: ${MEDIA_TYPES.join(', ')}.`);
      return null;
    }
    const creators = splitList(get('creators')).map((c) => {
      const m = /^(.*)\(([^)]+)\)\s*$/.exec(c);
      const roleLabel = m?.[2]?.trim().toLowerCase() ?? '';
      const role = (CREATOR_ROLES as readonly string[]).find(
        (r) => r === roleLabel || ROLE_LABELS[r as CreatorRole].toLowerCase() === roleLabel,
      ) as CreatorRole | undefined;
      const fallback: CreatorRole =
        type === 'book'
          ? 'author'
          : type === 'game'
            ? 'developer'
            : type === 'tv'
              ? 'creator'
              : type === 'anime'
                ? 'studio'
                : 'director';
      return { name: (m ? (m[1] ?? '') : c).trim(), role: role ?? fallback };
    });
    const ext: { kind: string; value: string }[] = [];
    const add = (kind: string, col: string) => {
      const v = get(col);
      if (v) ext.push({ kind, value: v });
    };
    add('imdb', 'imdb_id');
    add('tmdb', 'tmdb_id');
    add('tvmaze', 'tvmaze_id');
    add('igdb', 'igdb_id');
    add('openlibrary', 'openlibrary_id');
    add('isbn13', 'isbn13');
    add('isbn10', 'isbn10');
    add('steam', 'steam');
    add('xbox', 'xbox');
    add('playstation', 'playstation');
    add('anilist', 'anilist_id');
    add('mal', 'mal_id');
    add('kitsu', 'kitsu_id');
    const num = (col: string): number | null => {
      const v = get(col);
      if (!v) return null;
      const n = Number(v);
      if (!Number.isFinite(n)) {
        err(col, 'Must be a number.');
        return null;
      }
      return n;
    };
    const metaRaw: MetadataFields = {
      ...emptyMeta(get('title')),
      altTitles: splitList(get('alt_titles')),
      releaseDate: get('release_date') || null,
      genres: splitList(get('genres')),
      creators,
      externalIds: ext as MetadataFields['externalIds'],
      runtimeMinutes: type === 'movie' ? num('runtime_minutes') : null,
      episodeRuntime: type === 'tv' || type === 'anime' ? num('runtime_minutes') : null,
      network: get('network') || null,
      showStatus: (get('show_status') || null) as MetadataFields['showStatus'],
      pageCount: num('page_count'),
      publisher: get('publisher') || null,
      isbn13: get('isbn13') || null,
      isbn10: get('isbn10') || null,
    };
    const meta = MetadataFieldsSchema.safeParse(pruneMetaForType(type, metaRaw));
    if (!meta.success) {
      for (const i of formatZodIssues(meta.error).slice(0, 3)) err(i.path.replace('$.', ''), i.message);
      return null;
    }
    const status = (get('status')
      .toLowerCase()
      .replace(/[\s-]+/g, '_') || 'planned') as PersonalFields['status'];
    if (!(STATUSES as readonly string[]).includes(status)) {
      err('status', `Status must be one of: ${STATUSES.join(', ')}.`);
      return null;
    }
    const stars = num('rating_stars');
    const rating = stars === null ? null : starsToRating(stars);
    if (stars !== null && rating === null)
      err('rating_stars', 'Rating must be between 0.5 and 5 in half-star steps.');
    const personalRaw: PersonalFields = {
      ...defaultPersonal(type, today),
      status,
      rating,
      notes: get('notes'),
      dateAdded: get('date_added') || today,
      dateStarted: get('date_started') || null,
      dateCompleted: get('date_completed') || null,
      tags: splitList(get('tags')),
      platforms:
        type === 'game'
          ? splitList(get('platforms')).map((name) => ({ name, owned: true, played: false }))
          : [],
      gameScheme:
        type === 'game' ? ((get('game_progress_scheme') || 'percent') as PersonalFields['gameScheme']) : null,
      bookFormat: type === 'book' ? ((get('book_format') || 'print') as PersonalFields['bookFormat']) : null,
    };
    const personal = PersonalFieldsSchema.safeParse(personalRaw);
    if (!personal.success) {
      for (const i of formatZodIssues(personal.error).slice(0, 3)) err(i.path.replace('$.', ''), i.message);
      return null;
    }
    const upNextCell = get('up_next_position');
    const upNext =
      upNextCell && /^\d{1,3}$/.test(upNextCell) && Number(upNextCell) >= 1 ? Number(upNextCell) - 1 : null;
    const listNames = splitList(get('lists')).map((n) => n.slice(0, 80));
    const idCell = get('id');
    const id = idCell && IdSchema.safeParse(idCell).success ? idCell.toLowerCase() : randomUUID();
    const now = this.ctx.clock.now().toISOString();
    return {
      id,
      type,
      meta: meta.data,
      personal: personal.data,
      pass: 1,
      createdAt: now,
      updatedAt: now,
      provenance: {},
      sources: [],
      seasons: [],
      milestones: [],
      progress: [],
      viewings: [],
      artwork: null,
      audit: [],
      customFieldsByName: {},
      upNextPosition: upNext,
      ...(listNames.length > 0 ? { listNames } : {}),
    } as ExportItem;
  }

  /* ---------------------------------------------------------------- shared preview */

  private failedPreview(
    kind: 'json' | 'csv',
    fileLabel: string,
    messages: ValidationMessage[],
  ): ImportPreviewView {
    return {
      token: '',
      kind,
      fileLabel,
      formatVersion: '—',
      mode: 'merge',
      incoming: emptyCounts(),
      current: libraryCounts(this.db),
      messages,
      conflicts: [],
      canApply: false,
      summary: 'Nothing will be imported because the file has errors.',
      confirmationWord: null,
    };
  }

  storePreview(
    kind: 'json' | 'csv',
    fileLabel: string,
    list: ExportItem[],
    envelope: ExportEnvelope | null,
    messages: ValidationMessage[],
    opts: StoreOptions = {},
  ): ImportPreviewView {
    const conflicts: (ImportConflictView & { index: number })[] = [];
    list.forEach((it, index) => {
      const existing = items.getItemRow(this.db, it.id);
      if (existing) {
        conflicts.push({
          id: `c${index}`,
          index,
          reason: 'local-id',
          importedTitle: it.meta.title,
          existingTitle: existing.title,
          existingId: existing.id,
          importIsNewer: kind === 'csv' ? null : it.updatedAt > existing.updated_at,
        });
        return;
      }
      const dup = items.findDuplicates(this.db, {
        type: it.type,
        title: it.meta.title,
        releaseDate: it.meta.releaseDate,
        externalIds: it.meta.externalIds,
        excludeId: null,
      })[0];
      if (dup) {
        const ex = items.getItemRow(this.db, dup.id);
        conflicts.push({
          id: `c${index}`,
          index,
          reason: dup.reason,
          importedTitle: it.meta.title,
          existingTitle: dup.title,
          existingId: dup.id,
          importIsNewer: kind === 'csv' || !ex ? null : it.updatedAt > ex.updated_at,
        });
      }
    });
    const incoming = emptyCounts();
    for (const it of list) {
      incoming.items[it.type]++;
      incoming.episodes += it.seasons.reduce((n, s) => n + s.episodes.length, 0);
      incoming.progressEntries += it.progress.length;
      incoming.viewings += it.viewings.length;
    }
    incoming.tags = new Set(list.flatMap((i) => i.personal.tags.map((t) => t.toLowerCase()))).size;
    incoming.themes = envelope?.data.themes.length ?? 0;
    incoming.layouts = envelope?.data.layouts ? 2 : 0;
    const d = envelope?.data;
    incoming.lists = d?.lists?.length ?? new Set(list.flatMap((i) => (i as CsvExtras).listNames ?? [])).size;
    incoming.upNext = list.filter((i) => i.upNextPosition !== undefined && i.upNextPosition !== null).length;
    incoming.snoozes = d?.snoozes?.length ?? 0;
    incoming.goals = d?.goals?.length ?? 0;
    incoming.librarySources = d?.librarySources?.length ?? 0;
    incoming.sourceEntries = d?.librarySources?.reduce((n, x) => n + x.entries.length, 0) ?? 0;
    incoming.importBatches = d?.importBatches?.length ?? 0;
    incoming.mappingProfiles = d?.mappingProfiles?.length ?? 0;
    Object.assign(incoming, pack24Counts(d?.pack24));
    // Resume points travel as "position" progress events; count movies whose latest one is set.
    incoming.resumePoints = list.filter((i) => {
      if (i.type !== 'movie' || i.personal.status === 'completed') return false;
      const last = i.progress.filter((e) => e.kind === 'position' && e.pass === i.pass).at(-1);
      return last !== undefined && last.value !== null;
    }).length;
    const hasErrors = messages.some((m) => m.severity === 'error');
    const token = hasErrors ? '' : randomBytes(16).toString('hex');
    if (token) {
      this.pending.set(token, {
        kind,
        items: list,
        conflicts,
        envelope,
        at: Date.now(),
        batch: opts.batch ?? null,
        allowed: opts.allowed ?? ['skip', 'duplicate', 'update'],
      });
      while (this.pending.size > 5) {
        const k = this.pending.keys().next().value;
        if (k === undefined) break;
        this.pending.delete(k);
      }
    }
    const newCount = list.length - conflicts.length;
    return {
      token,
      kind,
      fileLabel,
      formatVersion:
        opts.formatLabel ??
        (envelope ? `${envelope.format} v${envelope.formatVersion} (app ${envelope.appVersion})` : 'CSV'),
      mode: 'merge',
      incoming,
      current: libraryCounts(this.db),
      messages,
      conflicts: conflicts.map(({ index: _index, ...c }) => c),
      canApply: !hasErrors && list.length > 0,
      summary: hasErrors
        ? 'Nothing will be imported because the file has errors. Fix them and try again.'
        : `Merge: ${newCount} new item(s) will be added. ${conflicts.length} conflict(s) will be handled as you choose below. Your existing items are never deleted.${envelope?.data.themes.length ? ` ${envelope.data.themes.length} custom theme(s) will be added.` : ''}`,
      confirmationWord: null,
      allowedResolutions: opts.allowed ?? ['skip', 'duplicate', 'update'],
    };
  }

  /** Drops a pending preview (e.g. when a mapping changes and a new preview replaces it). */
  forget(token: string): void {
    this.pending.delete(token);
  }

  /* ---------------------------------------------------------------- apply */

  apply(input: ImportApplyInput, opts: { failAfterItems?: number } = {}): ImportResultView {
    const p = this.pending.get(input.token);
    if (!p)
      throw appError('NOT_FOUND', 'This import preview has expired.', { recovery: 'Choose the file again.' });
    const db = this.db;
    const now = this.ctx.clock.now().toISOString();
    const result: ImportResultView = {
      added: 0,
      updated: 0,
      skipped: 0,
      duplicated: 0,
      snapshotLabel: null,
      batchId: null,
    };
    const conflictByIndex = new Map(p.conflicts.map((c) => [c.index, c]));
    const allowed = (r: 'skip' | 'duplicate' | 'update') => (p.allowed.includes(r) ? r : 'skip');
    const recorded: string[] = [];
    db.transaction(() => {
      const defIds = this.ensureCustomFieldDefs(p, now);
      const idMap = new Map<string, string>();
      p.items.forEach((it, index) => {
        if (opts.failAfterItems !== undefined && index >= opts.failAfterItems)
          throw new Error('Injected import failure');
        const c = conflictByIndex.get(index);
        if (!c) {
          // A soft-deleted item with the same id is permanently replaced.
          const ghost = items.getItemRow(db, it.id, true);
          if (ghost?.deleted_at) {
            db.run('DELETE FROM items_fts WHERE rowid = ?', [ghost.rid]);
            db.run('DELETE FROM items WHERE id = ?', [it.id]);
          }
          this.insertFull(it, it.id, defIds, now);
          idMap.set(it.id, it.id);
          recorded.push(it.id);
          result.added++;
          return;
        }
        const resolution = allowed(input.resolutions[c.id] ?? input.defaultResolution);
        if (resolution === 'skip') {
          result.skipped++;
        } else if (resolution === 'duplicate') {
          const newId = randomUUID();
          this.insertFull(it, newId, defIds, now);
          idMap.set(it.id, newId);
          recorded.push(newId);
          result.duplicated++;
        } else if (c.importIsNewer === false) {
          // Never overwrite a newer local edit.
          result.skipped++;
        } else {
          const ex = items.getItemRow(db, c.existingId, true);
          if (ex) {
            db.run('DELETE FROM items_fts WHERE rowid = ?', [ex.rid]);
            db.run('DELETE FROM items WHERE id = ?', [ex.id]);
          }
          this.insertFull(it, c.existingId, defIds, now);
          idMap.set(it.id, c.existingId);
          result.updated++;
        }
      });
      this.applyQueue(p.items, idMap, now);
      this.applyCsvLists(p.items, idMap, now);
      if (p.envelope) this.applyExtras(p.envelope, idMap, now);
      items.pruneOrphans(db);
      if (p.batch && this.batches && recorded.length > 0) {
        const batchId = this.batches.begin(p.batch.kind, p.batch.label, null);
        for (const id of recorded) this.batches.record(batchId, id);
        result.batchId = batchId;
      }
    });
    this.pending.delete(input.token);
    this.ctx.log.info('import.applied', { kind: p.kind, ...result });
    return result;
  }

  private ensureCustomFieldDefs(p: Pending, now: string): Map<string, string> {
    const map = new Map<string, string>();
    const local = customFieldTypes(this.db);
    for (const d of p.envelope?.data.customFieldDefs ?? []) {
      const existing = findCustomFieldByName(this.db, d.name);
      if (existing) {
        if (local.get(existing.id) === d.type) map.set(d.name, existing.id);
        continue;
      }
      map.set(
        d.name,
        upsertCustomFieldDef(this.db, { id: null, name: d.name, type: d.type, options: d.options }, now),
      );
    }
    return map;
  }

  private insertFull(it: ExportItem, id: string, defIds: Map<string, string>, now: string): void {
    const db = this.db;
    const types = customFieldTypes(db);
    const customFields = Object.entries(it.customFieldsByName)
      .map(([name, value]) => ({ defId: defIds.get(name) ?? '', value }))
      .filter((c) => {
        const t = types.get(c.defId);
        if (!t) return false;
        return t === 'number'
          ? typeof c.value === 'number'
          : t === 'boolean'
            ? typeof c.value === 'boolean'
            : typeof c.value === 'string';
      });
    const personal = { ...it.personal, customFields };
    this.library.insertItem(
      id,
      it.type,
      pruneMetaForType(it.type, it.meta),
      personal,
      [],
      [],
      { kind: 'import' },
      now,
    );

    db.run('UPDATE items SET created_at = ?, updated_at = ?, pass = ? WHERE id = ?', [
      it.createdAt,
      it.updatedAt,
      it.pass,
      id,
    ]);
    if (Object.keys(it.provenance).length > 0) {
      db.run('DELETE FROM field_provenance WHERE item_id = ?', [id]);
      for (const [field, v] of Object.entries(it.provenance)) {
        items.setProvenance(
          db,
          id,
          field as keyof MetadataFields,
          v.origin,
          v.providerId,
          v.providerValue,
          v.updatedAt,
        );
      }
    }
    for (const s of it.sources) items.setSource(db, id, s.providerId, s.providerRef, s.url, s.fetchedAt);
    for (const s of it.seasons) {
      const sid = randomUUID();
      db.run(
        'INSERT INTO seasons (id, item_id, season_number, title, episode_count_known) VALUES (?, ?, ?, ?, ?)',
        [sid, id, s.number, s.title, s.episodeCountKnown],
      );
      const seen = new Set<number>();
      for (const e of s.episodes) {
        if (seen.has(e.number)) continue;
        seen.add(e.number);
        db.run(
          `INSERT INTO episodes (id, season_id, item_id, episode_number, title, air_date, runtime, watched, watched_at, source)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            randomUUID(),
            sid,
            id,
            e.number,
            e.title,
            e.airDate,
            e.runtime,
            b2i(e.watched),
            e.watchedAt,
            e.source,
          ],
        );
      }
    }
    const milestoneMap = new Map<string, string>();
    for (const m of it.milestones) {
      const mid = db.get('SELECT 1 FROM game_milestones WHERE id = ?', [m.id]) ? randomUUID() : m.id;
      milestoneMap.set(m.id, mid);
      db.run('INSERT INTO game_milestones (id, item_id, position, title) VALUES (?, ?, ?, ?)', [
        mid,
        id,
        m.position,
        m.title,
      ]);
    }
    for (const e of it.progress) {
      insertProgressEvent(db, {
        id: db.get('SELECT 1 FROM progress_events WHERE id = ?', [e.id]) ? randomUUID() : e.id,
        itemId: id,
        kind: e.kind,
        value:
          e.value === null
            ? null
            : e.kind === 'percent'
              ? Math.max(0, Math.min(100, e.value))
              : e.kind === 'position'
                ? Math.round(Math.max(0, Math.min(86_400, e.value)))
                : e.value,
        text: e.text,
        totalAtTime: e.totalAtTime,
        milestoneId: e.milestoneId ? (milestoneMap.get(e.milestoneId) ?? null) : null,
        milestoneTitle: e.milestoneTitle,
        episodeId: null,
        episodeLabel: e.episodeLabel,
        watched: e.watched,
        scheme: e.scheme,
        pass: e.pass,
        occurredAt: e.occurredAt,
        recordedAt: e.recordedAt,
        note: e.note,
      });
    }
    for (const v of it.viewings) {
      db.run(
        'INSERT INTO viewing_events (id, item_id, watched_at, note, pass, created_at) VALUES (?, ?, ?, ?, ?, ?)',
        [randomUUID(), id, v.watchedAt, v.note, v.pass, v.createdAt],
      );
    }
    for (const a of it.audit) {
      const aid = randomUUID();
      db.run('INSERT INTO audit_entries (id, item_id, at, action, provider_id) VALUES (?, ?, ?, ?, ?)', [
        aid,
        id,
        a.at,
        a.action,
        a.providerId,
      ]);
      for (const ch of a.changes) {
        db.run(
          'INSERT OR REPLACE INTO audit_changes (audit_id, field, old_value, new_value) VALUES (?, ?, ?, ?)',
          [aid, ch.field, ch.oldValue, ch.newValue],
        );
      }
    }

    if (it.artwork) this.attachArtwork(id, it.artwork, now);
    items.reindexItem(db, id);
    items.recomputeProgress(db, id);
  }

  /** Artwork references: remote URLs re-validated; cached files reused only if already present locally. */
  private attachArtwork(itemId: string, a: NonNullable<ExportItem['artwork']>, now: string): void {
    const db = this.db;
    let artId: string | null = null;
    if (
      a.source !== 'remote' &&
      a.file &&
      ARTWORK_FILE_RE.test(a.file) &&
      existsSync(join(this.ctx.paths.artwork, a.file))
    ) {
      const thumb = a.file.replace(/\.(jpg|png)$/, '.thumb.jpg');
      artId = randomUUID();
      db.run(
        'INSERT INTO artwork (id, source, file_name, thumb_name, remote_url, provider_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [
          artId,
          a.source,
          a.file,
          existsSync(join(this.ctx.paths.artwork, thumb)) ? thumb : null,
          a.remoteUrl && checkExternalUrl(a.remoteUrl, ARTWORK_HOSTS).ok ? a.remoteUrl : null,
          a.providerId,
          now,
        ],
      );
    } else if (a.remoteUrl) {
      const check = checkExternalUrl(a.remoteUrl, ARTWORK_HOSTS);
      if (check.ok) {
        artId = randomUUID();
        db.run(
          "INSERT INTO artwork (id, source, remote_url, provider_id, created_at) VALUES (?, 'remote', ?, ?, ?)",
          [artId, check.url, a.providerId, now],
        );
      }
    }
    if (artId) db.run('UPDATE items SET artwork_id = ? WHERE id = ?', [artId, itemId]);
  }

  /** Imported queue entries go after the existing queue in their original order, while there is room. */
  private applyQueue(list: readonly ExportItem[], idMap: Map<string, string>, now: string): void {
    const queued = list
      .filter(
        (it) =>
          it.upNextPosition !== undefined &&
          it.upNextPosition !== null &&
          !['completed', 'dropped'].includes(it.personal.status),
      )
      .sort((a, b) => (a.upNextPosition ?? 0) - (b.upNextPosition ?? 0));
    for (const it of queued) {
      const id = idMap.get(it.id);
      if (id) this.library.enqueue(id, now);
    }
  }

  /** CSV `lists` column: lists are matched by name (case-insensitive) and created when missing. */
  private applyCsvLists(list: readonly ExportItem[], idMap: Map<string, string>, now: string): void {
    for (const it of list) {
      const names = (it as CsvExtras).listNames ?? [];
      const id = idMap.get(it.id);
      if (!id || names.length === 0) continue;
      for (const name of names) this.addToList(this.ensureList(name, null, null, null, now), id, now);
    }
  }

  private ensureList(
    name: string,
    description: string | null,
    color: string | null,
    icon: string | null,
    now: string,
  ): string {
    const db = this.db;
    const key = tagKey(name);
    const existing = db.get<{ id: string }>('SELECT id FROM lists WHERE name_key = ?', [key]);
    if (existing) return existing.id;
    const id = randomUUID();
    const pos = (db.get<{ p: number | null }>('SELECT max(position) AS p FROM lists')?.p ?? -1) + 1;
    db.run(
      'INSERT INTO lists (id, name, name_key, description, color, icon, position, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [id, name, key, description, color, icon, pos, now, now],
    );
    return id;
  }

  private addToList(listId: string, itemId: string, now: string): void {
    const pos =
      (this.db.get<{ p: number | null }>('SELECT max(position) AS p FROM list_items WHERE list_id = ?', [
        listId,
      ])?.p ?? -1) + 1;
    this.db.run(
      'INSERT INTO list_items (list_id, item_id, position, added_at) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING',
      [listId, itemId, pos, now],
    );
  }

  /**
   * formatVersion 2 sections. Merge semantics: lists merge by name; goals,
   * sources and batches are added when their id is new; snoozes follow their
   * items; mapping profiles are added when the name is free. Nothing existing
   * is overwritten or deleted.
   */
  private applyFeatureData(env: ExportEnvelope, idMap: Map<string, string>, now: string): void {
    const db = this.db;
    const d = env.data;
    const listIdMap = new Map<string, string>();
    for (const l of [...(d.lists ?? [])].sort((a, b) => a.position - b.position)) {
      const lid = this.ensureList(l.name, l.description, l.color, l.icon, now);
      listIdMap.set(l.id, lid);
      for (const m of [...l.items].sort((a, b) => a.position - b.position)) {
        const target = idMap.get(m.itemId);
        if (target) this.addToList(lid, target, now);
      }
    }
    for (const g of d.goals ?? []) {
      if (db.get('SELECT 1 FROM goals WHERE id = ?', [g.id])) continue;
      db.run(
        `INSERT INTO goals (id, title, media_type, metric, period, start_date, end_date, target, list_id, tag, archived_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          g.id,
          g.title,
          g.mediaType,
          g.metric,
          g.period,
          g.startDate,
          g.endDate <= g.startDate ? g.startDate : g.endDate,
          g.target,
          g.listId ? (listIdMap.get(g.listId) ?? null) : null,
          g.tag,
          g.archivedAt,
          g.createdAt,
        ],
      );
    }
    for (const z of d.snoozes ?? []) {
      const target = idMap.get(z.itemId);
      if (!target) continue;
      db.run(
        `INSERT INTO item_snoozes (item_id, until, reason, created_at) VALUES (?, ?, ?, ?)
         ON CONFLICT(item_id) DO UPDATE SET until = max(item_snoozes.until, excluded.until)`,
        [target, z.until, z.reason, z.createdAt],
      );
    }
    for (const src of d.librarySources ?? []) {
      if (db.get('SELECT 1 FROM library_sources WHERE id = ?', [src.id])) continue;
      db.run(
        'INSERT INTO library_sources (id, kind, label, account_ref, account_input, last_synced_at, last_sync_status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        [
          src.id,
          src.kind,
          src.label,
          src.accountRef,
          src.accountInput,
          src.lastSyncedAt,
          src.lastSyncStatus,
          src.createdAt,
        ],
      );
      for (const e of src.entries) {
        db.run(
          `INSERT OR IGNORE INTO library_source_entries
             (source_id, external_id, name, platform, playtime_minutes, prev_playtime_minutes, last_played_at, non_game_reason, first_seen_at, seen_at, removed_at, ignored, item_id)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            src.id,
            e.externalId,
            e.name,
            e.platform,
            e.playtimeMinutes,
            e.prevPlaytimeMinutes,
            e.lastPlayedAt,
            e.nonGameReason,
            e.firstSeenAt,
            e.seenAt,
            e.removedAt,
            e.ignored ? 1 : 0,
            e.itemId ? (idMap.get(e.itemId) ?? null) : null,
          ],
        );
      }
    }
    for (const b of d.importBatches ?? []) {
      if (db.get('SELECT 1 FROM import_batches WHERE id = ?', [b.id])) continue;
      const mapped = b.items.filter((i) => idMap.has(i.itemId));
      db.run(
        'INSERT INTO import_batches (id, kind, source_id, label, created_at, undone_at, item_count) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [
          b.id,
          b.kind,
          b.sourceId && db.get('SELECT 1 FROM library_sources WHERE id = ?', [b.sourceId])
            ? b.sourceId
            : null,
          b.label,
          b.createdAt,
          b.undoneAt,
          mapped.length,
        ],
      );
      for (const i of mapped)
        db.run(
          'INSERT OR IGNORE INTO import_batch_items (batch_id, item_id, title, baseline_updated_at, baseline_events) VALUES (?, ?, ?, ?, ?)',
          [b.id, idMap.get(i.itemId) ?? i.itemId, i.title, i.baselineUpdatedAt, i.baselineEvents],
        );
    }
    for (const m of d.mappingProfiles ?? []) {
      const parsed = CsvMappingSchema.safeParse(m.mapping);
      if (!parsed.success) continue;
      db.run(
        `INSERT INTO csv_mapping_profiles (id, name, name_key, mapping, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(name_key) DO NOTHING`,
        [randomUUID(), m.name, tagKey(m.name), JSON.stringify(parsed.data), now, now],
      );
    }
  }

  private applyExtras(env: ExportEnvelope, idMap: Map<string, string>, now: string): void {
    this.applyFeatureData(env, idMap, now);
    if (env.data.pack2) importPack2(this.db, env.data.pack2, idMap, now);
    if (env.data.pack21) importPack21(this.db, env.data.pack21, idMap, now);
    if (env.data.pack23) importPack23(this.db, env.data.pack23, idMap, now);
    if (env.data.pack24) importPack24(this.db, env.data.pack24, idMap, now);
    if (env.data.appearance) importAppearance(this.db, env.data.appearance);
    const db = this.db;
    const existingThemes = listThemes(db);
    const takenNames = new Set(existingThemes.map((t) => t.name.toLowerCase()));
    for (const t of env.data.themes) {
      if (existingThemes.some((x) => x.id === t.id)) continue;
      let name = t.name;
      for (let n = 2; takenNames.has(name.toLowerCase()); n++) name = `${t.name} (${n})`;
      takenNames.add(name.toLowerCase());
      upsertTheme(
        db,
        IdSchema.safeParse(t.id).success ? t.id : randomUUID(),
        name.slice(0, 60),
        t.tokens,
        now,
      );
    }
    for (const s of env.data.series) {
      const exists = db.get('SELECT 1 FROM book_series WHERE id = ?', [s.id]);
      const sid = exists
        ? s.id
        : upsertSeries(
            db,
            { id: s.id, name: s.name, description: s.description, totalKnown: s.totalKnown },
            now,
          );
      for (const m of s.members) {
        const target = idMap.get(m.itemId);
        if (!target) continue;
        const row = items.getItemRow(db, target);
        if (row?.type === 'book') setSeriesMembership(db, sid, target, m.position);
      }
    }
  }
}

export const ImportKindSchema = z.enum(['json', 'csv']);

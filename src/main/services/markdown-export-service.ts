/**
 * §3.10 Export to Markdown — collects items, builds files with the pure builder
 * (src/domain/markdown-export.ts) and writes them into a folder the user chose with the
 * native dialog. Existing files are never overwritten: preview() lists every name that is
 * already taken and the name the new file gets instead; write() creates each file with
 * O_EXCL ('wx'), so even a file created between preview and write is not replaced.
 * Provider artwork is never copied (share-card rights rules); only covers the user chose.
 */
import { copyFileSync, constants, existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import type { Db } from '../../db/connection';
import {
  buildMarkdownExport,
  sanitizeFileName,
  TYPE_FOLDERS,
  type MdItem,
  type MdOptions,
} from '../../domain/markdown-export';
import { STATUS_LABELS } from '../../shared/enums';
import { appError } from '../../shared/result';
import type { ArtworkService } from './artwork-service';
import type { ServiceContext } from './context';

export interface MdExportInput extends MdOptions {
  /** null = whole library (Recently deleted excluded). */
  ids: string[] | null;
  copyArtwork: boolean;
}

export interface MdPreview {
  files: number;
  bytes: number;
  /** Names that already exist; the new file gets `savedAs` instead (nothing is overwritten). */
  conflicts: { wanted: string; savedAs: string }[];
  sample: string | null;
}

const MAX_ITEMS = 50_000;
const LOCATION_WORDS: Record<string, string> = {
  page: 'Page ',
  chapter: 'Chapter ',
  timestamp: 'At ',
  episode: 'Episode ',
  other: '',
};

export class MarkdownExportService {
  constructor(
    private readonly ctx: ServiceContext,
    private readonly artwork: ArtworkService,
  ) {}

  private get db(): Db {
    return this.ctx.db();
  }

  collect(ids: string[] | null): (MdItem & { artFile: string | null })[] {
    const db = this.db;
    const rows = db.all<{
      id: string;
      type: string;
      title: string;
      status: keyof typeof STATUS_LABELS;
      rating: number | null;
      date_added: string;
      date_started: string | null;
      date_completed: string | null;
      release_date: string | null;
      notes: string;
      progress_label: string;
      favorited_at: string | null;
      notes_spoiler: number | null;
      art_source: string | null;
      art_file: string | null;
    }>(
      `SELECT i.id, i.type, i.title, i.status, i.rating, i.date_added, i.date_started, i.date_completed, i.release_date,
              i.notes, i.progress_label, i.favorited_at, p.notes_spoiler, a.source AS art_source, a.file_name AS art_file
       FROM items i LEFT JOIN item_prefs p ON p.item_id = i.id LEFT JOIN artwork a ON a.id = i.artwork_id
       WHERE i.deleted_at IS NULL ${ids ? `AND i.id IN (${ids.map(() => '?').join(',') || "''"})` : ''}
       ORDER BY i.type, i.sort_title LIMIT ${MAX_ITEMS}`,
      ids ?? [],
    );
    const many = (sql: string) => {
      const m = new Map<string, string[]>();
      for (const r of db.all<{ item_id: string; v: string }>(sql))
        m.set(r.item_id, [...(m.get(r.item_id) ?? []), r.v]);
      return m;
    };
    const tags = many(
      'SELECT it.item_id, t.name AS v FROM item_tags it JOIN tags t ON t.id = it.tag_id ORDER BY t.name_key',
    );
    const moods = many(
      'SELECT im.item_id, m.name AS v FROM item_moods im JOIN moods m ON m.id = im.mood_id ORDER BY m.name_key',
    );
    const lists = many(
      'SELECT li.item_id, l.name AS v FROM list_items li JOIN lists l ON l.id = li.list_id ORDER BY l.position',
    );
    const ext = new Map<string, { kind: string; value: string }[]>();
    for (const r of db.all<{ item_id: string; kind: string; value: string }>(
      'SELECT item_id, kind, value FROM external_ids ORDER BY kind',
    ))
      ext.set(r.item_id, [...(ext.get(r.item_id) ?? []), { kind: r.kind, value: r.value }]);
    const journal = new Map<string, MdItem['journal']>();
    for (const r of db.all<{ item_id: string; entry_date: string; body: string; spoiler: number }>(
      'SELECT item_id, entry_date, body, spoiler FROM journal_entries ORDER BY entry_date, created_at',
    ))
      journal.set(r.item_id, [
        ...(journal.get(r.item_id) ?? []),
        { date: r.entry_date, body: r.body, spoiler: r.spoiler === 1 },
      ]);
    const highlights = new Map<string, NonNullable<MdItem['highlights']>>();
    for (const r of db.all<{
      item_id: string;
      text: string;
      location_kind: string | null;
      location_value: string | null;
      spoiler: number;
    }>(
      'SELECT item_id, text, location_kind, location_value, spoiler FROM highlights ORDER BY created_at, id',
    ))
      highlights.set(r.item_id, [
        ...(highlights.get(r.item_id) ?? []),
        {
          text: r.text,
          location: r.location_value
            ? `${LOCATION_WORDS[r.location_kind ?? 'other'] ?? ''}${r.location_value}`
            : null,
          spoiler: r.spoiler === 1,
        },
      ]);
    const loans = many(
      `SELECT l.item_id, (CASE l.direction WHEN 'lent' THEN 'Lent to ' ELSE 'Borrowed from ' END) || COALESCE(p.name, 'someone') ||
              ' on ' || l.loaned_on || COALESCE(' (returned ' || l.returned_on || ')', '') AS v
       FROM loans l LEFT JOIN people p ON p.id = l.person_id ORDER BY l.loaned_on`,
    );
    const price = many(
      `SELECT item_id, printf('%.2f %s', amount_minor / 100.0, currency) AS v FROM purchases ORDER BY purchased_on`,
    );
    const recs = many(
      'SELECT r.item_id, p.name AS v FROM item_recommenders r JOIN people p ON p.id = r.person_id',
    );
    return rows.map((r) => ({
      id: r.id,
      type: r.type,
      title: r.title,
      status: STATUS_LABELS[r.status] ?? r.status,
      rating: r.rating,
      dateAdded: r.date_added,
      dateStarted: r.date_started,
      dateCompleted: r.date_completed,
      releaseDate: r.release_date,
      tags: tags.get(r.id) ?? [],
      moods: moods.get(r.id) ?? [],
      lists: lists.get(r.id) ?? [],
      externalIds: ext.get(r.id) ?? [],
      progress: r.progress_label,
      favorite: r.favorited_at !== null,
      notes: r.notes,
      notesSpoiler: r.notes_spoiler === 1,
      journal: journal.get(r.id) ?? [],
      highlights: highlights.get(r.id) ?? [],
      loans: loans.get(r.id) ?? [],
      pricePaid: price.get(r.id)?.join(', ') ?? null,
      recommendedBy: recs.get(r.id) ?? [],
      coverFile: null,
      // Only artwork the user chose themselves (source 'user'); provider artwork is excluded.
      artFile: r.art_source === 'user' && r.art_file ? r.art_file : null,
    }));
  }

  private existing(folder: string, sub: string): string[] {
    const dir = sub ? join(folder, sub) : folder;
    try {
      return existsSync(dir) ? readdirSync(dir) : [];
    } catch {
      return [];
    }
  }

  private plan(folder: string, input: MdExportInput) {
    const items = this.collect(input.ids);
    if (items.length === 0) throw appError('VALIDATION', 'There is nothing to export.');
    // Covers: <Type folder>/covers/<title>.<ext> (or covers/ for the combined file).
    const coverNames = new Map<string, string>();
    if (input.copyArtwork) {
      const usedByFolder = new Map<string, Set<string>>();
      for (const it of items) {
        if (!it.artFile) continue;
        const folderName = input.layout === 'combined' ? '' : (TYPE_FOLDERS[it.type] ?? it.type);
        const taken =
          usedByFolder.get(folderName) ??
          new Set(this.existing(folder, join(folderName, 'covers')).map((n) => n.toLowerCase()));
        usedByFolder.set(folderName, taken);
        const ext = extname(it.artFile).toLowerCase() || '.jpg';
        const base = sanitizeFileName(it.title);
        let name = `${base}${ext}`;
        for (let n = 2; taken.has(name.toLowerCase()); n++) name = `${base} (${n})${ext}`;
        taken.add(name.toLowerCase());
        coverNames.set(it.id, name);
        it.coverFile = `covers/${name}`;
      }
    }
    const taken = new Map<string, string[]>();
    if (input.layout === 'combined') taken.set('', this.existing(folder, ''));
    else
      for (const f of new Set(items.map((i) => TYPE_FOLDERS[i.type] ?? i.type)))
        taken.set(f, this.existing(folder, f));
    const files = buildMarkdownExport(items, input, taken);
    const conflicts: MdPreview['conflicts'] = [];
    if (input.layout === 'per-item') {
      for (const f of files) {
        const [sub, name] = f.path.split('/') as [string, string];
        const base = name.replace(/ \(\d+\)\.md$/, '.md');
        if (name !== base && (taken.get(sub) ?? []).some((t) => t.toLowerCase() === base.toLowerCase()))
          conflicts.push({ wanted: `${sub}/${base}`, savedAs: f.path });
      }
    } else {
      const f = files[0];
      if (f && /\(\d+\)\.md$/.test(f.path))
        conflicts.push({ wanted: 'Maybe Pile export.md', savedAs: f.path });
    }
    return { items, files, conflicts, coverNames };
  }

  preview(folder: string, input: MdExportInput): MdPreview {
    const p = this.plan(folder, input);
    return {
      files: p.files.length,
      bytes: p.files.reduce((n, f) => n + Buffer.byteLength(f.content), 0),
      conflicts: p.conflicts.slice(0, 200),
      sample: p.files[0]?.content.slice(0, 1200) ?? null,
    };
  }

  write(folder: string, input: MdExportInput): { written: number; covers: number; skipped: string[] } {
    const p = this.plan(folder, input);
    const skipped: string[] = [];
    let written = 0;
    for (const f of p.files) {
      const parts = f.path.split('/');
      const dir = join(folder, ...parts.slice(0, -1));
      mkdirSync(dir, { recursive: true });
      try {
        writeFileSync(join(folder, ...parts), f.content, { encoding: 'utf8', flag: 'wx' });
        written++;
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code === 'EEXIST') skipped.push(f.path);
        else throw e;
      }
    }
    let covers = 0;
    if (input.copyArtwork) {
      for (const it of p.items) {
        const name = p.coverNames.get(it.id);
        const src = it.artFile ? this.artwork.resolveFile(it.artFile) : null;
        if (!name || !src) continue;
        const sub = input.layout === 'combined' ? '' : (TYPE_FOLDERS[it.type] ?? it.type);
        const dir = join(folder, sub, 'covers');
        mkdirSync(dir, { recursive: true });
        try {
          copyFileSync(src, join(dir, name), constants.COPYFILE_EXCL);
          covers++;
        } catch (e) {
          if ((e as NodeJS.ErrnoException).code === 'EEXIST') skipped.push(`${sub}/covers/${name}`);
          else throw e;
        }
      }
    }
    this.ctx.log.info('markdown.export', { written, covers, skipped: skipped.length });
    return { written, covers, skipped };
  }
}

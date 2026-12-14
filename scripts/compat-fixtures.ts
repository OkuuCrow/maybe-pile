/**
 * Golden database fixtures for the Rust ↔ TypeScript compatibility test (Part 3).
 *
 *   make        builds target/compat/{empty,typical,large}.sqlite with the real TypeScript
 *               services and writes target/compat/manifest.json (schema dump + row counts).
 *               `cargo test -p mp-db --test compat -- --ignored` then opens them with Rust.
 *   check-rust  opens target/compat/rust-created.sqlite (written by that Rust test) with the
 *               TypeScript migrator and services: no pending migrations, checksums accepted,
 *               integrity ok, and an item can be created and read back.
 *
 * Usage: node scripts/run-ts.mjs scripts/compat-fixtures.ts make|check-rust
 */
import { copyFileSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { Db } from '../src/db/connection';
import { migrate } from '../src/db/migrate';
import { pathsFor, type Clock, type ServiceContext } from '../src/main/services/context';
import { MemoryLogger } from '../src/main/services/logger';
import { LibraryService } from '../src/main/services/library-service';
import { ProgressService } from '../src/main/services/progress-service';
import { defaultPersonal, emptyMeta } from '../src/domain/metadata';
import type { MediaType, Status } from '../src/shared/enums';
import type { ItemCreateInput, SeasonInput } from '../src/shared/schemas';
import { NotifyState } from '../src/notifications/state/notify-state';
import type { PlannedNotification } from '../src/notifications/engine/types';

const args = process.argv.slice(process.argv.findIndex((a) => a.endsWith('compat-fixtures.ts')) + 1);
const mode = args[0] ?? 'make';
const OUT = resolve('target/compat');

const clock: Clock = { now: () => new Date('2026-12-13T12:00:00.000Z') };

function services(dir: string) {
  const paths = pathsFor(dir);
  for (const d of [paths.artwork, paths.backups, paths.logs]) mkdirSync(d, { recursive: true });
  const db = new Db(paths.database);
  const m = migrate(db, { now: () => '2026-12-13T12:00:00.000Z' });
  const ctx: ServiceContext = {
    db: () => db,
    clock,
    log: new MemoryLogger(),
    paths,
    appVersion: '3.0.0-compat',
  };
  const library = new LibraryService(ctx);
  return { db, paths, library, progress: new ProgressService(ctx, library), migrated: m };
}

const TYPES: MediaType[] = ['movie', 'tv', 'anime', 'game', 'book'];
const STATUSES: Status[] = ['planned', 'in_progress', 'completed', 'on_hold', 'dropped'];

function season(number: number, episodes: number): SeasonInput {
  return {
    number,
    title: null,
    episodeCountKnown: episodes,
    episodes: Array.from({ length: episodes }, (_, i) => ({
      number: i + 1,
      title: `Episode ${i + 1}`,
      airDate: `2024-0${(i % 9) + 1}-15`,
      runtime: 42,
    })),
  };
}

function input(i: number, rich: boolean): ItemCreateInput {
  const type = TYPES[i % TYPES.length] as MediaType;
  const status = STATUSES[(i * 7) % STATUSES.length] as Status;
  return {
    type,
    meta: {
      ...emptyMeta(`${['Arrival', 'Severance', 'Frieren', 'Hades', 'Piranesi'][i % 5]} ${i}`),
      ...(rich
        ? { year: 1990 + (i % 35), description: `Plot summary ${i} — with “quotes” & ünïcode 😀` }
        : {}),
    },
    personal: {
      ...defaultPersonal(type, '2026-01-01'),
      status,
      ...(rich
        ? {
            rating: (i % 10) + 1,
            tags: [`tag-${i % 7}`, i % 3 === 0 ? 'Sci-fi' : 'Cozy'],
            notes: `Private note ${i}`,
          }
        : {}),
    },
    seasons: rich && (type === 'tv' || type === 'anime') ? [season(1, 8), season(2, 6)] : [],
    milestones: [],
    allowDuplicate: true,
  };
}

const NOW = new Date('2026-12-13T09:00:00.000Z');
function planned(key: string): PlannedNotification {
  return {
    key,
    category: 'custom',
    kind: 'single',
    title: 'Compat',
    body: 'Compat',
    itemId: null,
    urgency: 'normal',
    scheduledFor: NOW.toISOString(),
    actions: [],
    memberKeys: [key],
    members: [],
    openUrl: 'maybepile://open',
  };
}

function dump(db: Db) {
  const schema = db
    .all<{ type: string; name: string; sql: string }>(
      "SELECT type, name, coalesce(sql, '') AS sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY type, name",
    )
    .map((r) => [r.type, r.name, r.sql.replace(/\r\n/g, '\n')]);
  const tables = db.all<{ name: string }>(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND sql NOT LIKE 'CREATE VIRTUAL TABLE%' ORDER BY name",
  );
  const counts: Record<string, number> = {};
  for (const t of tables)
    counts[t.name] = db.get<{ n: number }>(`SELECT count(*) AS n FROM "${t.name}"`)?.n ?? 0;
  return { schema, counts };
}

function build(name: string, n: number, rich: boolean) {
  const dir = join(OUT, `${name}-work`);
  rmSync(dir, { recursive: true, force: true });
  const s = services(dir);
  for (let i = 0; i < n; i++) {
    const r = s.library.create(input(i, rich));
    if (r.kind !== 'created') throw new Error(`fixture ${name}: item ${i} not created`);
  }
  const d = dump(s.db);
  s.db.checkpoint();
  s.db.close();
  copyFileSync(s.paths.database, join(OUT, `${name}.sqlite`));
  rmSync(dir, { recursive: true, force: true });
  return { file: `${name}.sqlite`, items: n, ...d };
}

if (mode === 'make') {
  mkdirSync(OUT, { recursive: true });
  const t0 = Date.now();
  const fixtures = [build('empty', 0, false), build('typical', 60, true), build('large', 10_000, false)];
  // notify-state.sqlite with a key claimed by TypeScript (Rust must not claim it again).
  for (const f of ['notify-state.sqlite', 'notify-state.sqlite-wal', 'notify-state.sqlite-shm'])
    rmSync(join(OUT, f), { force: true });
  const ns = NotifyState.open(join(OUT, 'notify-state.sqlite'));
  if (!ns.claim('default', planned('ts:claimed'), { mode: 'app', now: NOW }))
    throw new Error('TS claim failed');
  ns.db.checkpoint();
  ns.close();
  writeFileSync(
    join(OUT, 'manifest.json'),
    `${JSON.stringify({ createdBy: 'typescript', fixtures }, null, 1)}\n`,
  );
  console.log(
    `wrote ${fixtures.map((f) => `${f.file} (${f.items} items)`).join(', ')} to target/compat in ${Date.now() - t0} ms`,
  );
} else if (mode === 'check-rust') {
  const file = join(OUT, 'rust-created.sqlite');
  if (!existsSync(file))
    throw new Error('target/compat/rust-created.sqlite is missing: run the Rust compat test first');
  const dir = join(OUT, 'rust-check-work');
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  copyFileSync(file, join(dir, 'library.sqlite'));
  const s = services(dir);
  const problems: string[] = [];
  if (s.migrated.from !== 9 || s.migrated.applied.length !== 0)
    problems.push(`expected schema v9 with nothing pending, got ${JSON.stringify(s.migrated)}`);
  const integrity = s.db.integrityCheck();
  if (integrity.length) problems.push(`integrity: ${integrity.join('; ')}`);
  const before = s.db.get<{ n: number }>('SELECT count(*) AS n FROM items')?.n ?? -1;
  const r = s.library.create(input(1, true));
  if (r.kind !== 'created') problems.push('could not create an item in the Rust-created library');
  const after = s.db.get<{ n: number }>('SELECT count(*) AS n FROM items')?.n ?? -1;
  if (after !== before + 1) problems.push(`item count ${before} → ${after}`);
  const found =
    s.db.get<{ n: number }>("SELECT count(*) AS n FROM items_fts WHERE items_fts MATCH 'Severance'")?.n ?? 0;
  if (found < 1) problems.push('full-text search did not find the new item');
  s.db.close();
  rmSync(dir, { recursive: true, force: true });
  // Exactly-once across implementations: the key Rust claimed is taken for TypeScript too.
  const ns = NotifyState.open(join(OUT, 'notify-state.sqlite'));
  if (ns.claim('default', planned('rust:claimed'), { mode: 'app', now: NOW }))
    problems.push('TypeScript re-claimed a key that Rust had claimed');
  if (ns.claim('default', planned('ts:claimed'), { mode: 'app', now: NOW }))
    problems.push('TypeScript re-claimed its own key');
  ns.close();
  if (problems.length) {
    console.error(`Rust-created library check FAILED:\n- ${problems.join('\n- ')}`);
    process.exit(1);
  }
  console.log(
    `Rust-created library OK: schema v9 accepted by TypeScript, integrity ok, ${before} → ${after} items, FTS ok; Rust's notification claim is honored by TypeScript`,
  );
} else {
  throw new Error(`unknown mode ${mode}`);
}

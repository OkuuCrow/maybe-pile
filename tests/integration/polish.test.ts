/**
 * 2.3 Polish Pack on a real temp library: migration v8 (upgrade path + rollback), theme
 * migration, favorites, drop reasons, waiting-for-more detection, limits, finish-by,
 * on this day, weekend plan, Markdown export (no overwrite), paste-a-link (never fetches
 * the pasted URL), JSON export round-trip (formatVersion 5) and the "New content" category.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Db } from '../../src/db/connection';
import { LATEST_SCHEMA_VERSION, MIGRATIONS, migrate } from '../../src/db/migrate';
import { listThemes, readSettings, writeSettings } from '../../src/db/repositories/config-repo';
import { queryLibrary } from '../../src/db/repositories/items-repo';
import { ArtworkService, passthroughProcessor } from '../../src/main/services/artwork-service';
import { buildJsonExport } from '../../src/main/services/export-service';
import { createPack23Services, type Pack23Services } from '../../src/main/services/pack23-services';
import { exportPack23, importPack23, Pack23SectionSchema } from '../../src/main/services/pack23-portable';
import { EXPORT_FORMAT_VERSION, ExportEnvelopeSchema } from '../../src/main/services/portable-format';
import { buildSnapshot } from '../../src/notifications/snapshot';
import { GENERATORS } from '../../src/notifications/engine/categories';
import { DEFAULT_NOTIFICATION_SETTINGS } from '../../src/shared/notification-settings';
import { DEFAULT_LIBRARY_QUERY } from '../../src/shared/schemas';
import { tempDir } from '../helpers/db';
import { makeFeatureEnv, type FeatureEnv } from '../helpers/features';
import { json } from '../helpers/http';
import { addItem, season } from '../helpers/services';

interface Env extends FeatureEnv {
  p: Pack23Services;
}

function makeEnv(): Env {
  const env = makeFeatureEnv();
  const artwork = new ArtworkService(env.ctx, passthroughProcessor, env.http);
  const p = createPack23Services(env.ctx, {
    providers: env.providers,
    pileTime: env.f.pileTime,
    artwork,
    linux: {
      platform: 'linux',
      appImagePath: null,
      paths: { dataHome: '/x', iconSourceDir: '/x' },
      exec: async () => ({ code: 0, stdout: '', stderr: '' }),
      fs: {
        exists: () => false,
        readText: () => '',
        writeText: () => undefined,
        copy: () => undefined,
        remove: () => undefined,
      },
    },
  });
  return Object.assign(env, { p });
}

const Q = (over: Partial<typeof DEFAULT_LIBRARY_QUERY> = {}) => ({ ...DEFAULT_LIBRARY_QUERY, ...over });

/* ------------------------------------------------------------------ migration v8 */

describe('migration v8', () => {
  it('upgrades a v7 library: themes converted, density mapped, upgrade note on, tables added, FK clean', () => {
    const t = tempDir();
    const db = new Db(join(t.dir, 'library.sqlite'));
    try {
      migrate(db, { migrations: MIGRATIONS.slice(0, 7) });
      const now = '2026-01-02T03:04:05.000Z';
      db.run(
        `INSERT INTO items (id, type, title, sort_title, title_key, status, date_added, created_at, updated_at)
         VALUES ('11111111-1111-4111-8111-111111111111', 'movie', 'Dune', 'dune', 'dune', 'dropped', '2026-01-02', ?, ?)`,
        [now, now],
      );
      const v1 = {
        colorScheme: 'light',
        colors: JSON.parse(readFileSync('examples/ocean.mptheme.json', 'utf8')).tokens.colors,
        radius: 'large',
        density: 'compact',
        fontScale: 1,
        fontFamily: 'system',
      };
      db.run(
        "INSERT INTO themes (id, name, schema_version, tokens, created_at, updated_at) VALUES ('t1', 'Mine', 1, ?, ?, ?)",
        [JSON.stringify(v1), now, now],
      );
      db.run("INSERT INTO settings (key, value) VALUES ('activeThemeId', '\"t1\"')");
      db.run(
        'INSERT INTO settings (key, value) VALUES (\'interface\', \'{"level":"full","density":"comfortable","firstRunDone":true}\')',
      );
      const r = migrate(db);
      expect(r).toMatchObject({ from: 7, to: LATEST_SCHEMA_VERSION });
      expect(r.applied[0]).toBe(8);
      for (const tbl of ['drop_reasons', 'item_drop_reasons', 'item_drop_notes', 'waiting_flags'])
        expect(db.get('SELECT 1 AS x FROM sqlite_master WHERE name = ?', [tbl]), tbl).toBeTruthy();
      expect(db.get<{ n: number }>('SELECT count(*) AS n FROM drop_reasons')?.n).toBe(5);
      const s = readSettings(db).settings;
      // The active custom theme was compact: the user keeps Compact; upgraders see the one-time note.
      expect(s.interface.density).toBe('compact');
      expect(s.interface.cornerStyle).toBe('slight');
      expect(s.interface.appearanceNoteDismissed).toBe(false);
      expect(s.interface.level).toBe('full');
      const th = listThemes(db)[0];
      expect(th?.tokens).toMatchObject({ preferred: { cornerStyle: 'round', density: 'compact' } });
      expect(th?.tokens && 'radius' in th.tokens).toBe(false);
      expect(db.get<{ v: number }>("SELECT schema_version AS v FROM themes WHERE id = 't1'")?.v).toBe(2);
      expect(db.all('PRAGMA foreign_key_check')).toEqual([]);
    } finally {
      db.close();
      t.cleanup();
    }
  });

  it('maps comfortable → normal and keeps spacious; new libraries never see the note', () => {
    const t = tempDir();
    const db = new Db(join(t.dir, 'library.sqlite'));
    try {
      migrate(db, { migrations: MIGRATIONS.slice(0, 7) });
      db.run(
        'INSERT INTO settings (key, value) VALUES (\'interface\', \'{"level":"full","density":"spacious"}\')',
      );
      migrate(db);
      expect(readSettings(db).settings.interface.density).toBe('spacious');
    } finally {
      db.close();
      t.cleanup();
    }
    const fresh = makeEnv();
    try {
      expect(readSettings(fresh.db).settings.interface).toMatchObject({
        density: 'normal',
        appearanceNoteDismissed: true,
      });
    } finally {
      fresh.cleanup();
    }
  });

  it('reads a stored 2.1 "comfortable" interface value even without the migration (forward-compatible)', () => {
    const env = makeEnv();
    try {
      env.db.run(
        "UPDATE settings SET value = json_set(value, '$.density', 'comfortable') WHERE key = 'interface'",
      );
      writeSettings(env.db, { interface: { ...readSettings(env.db).settings.interface } });
      env.db.run(
        "UPDATE settings SET value = json_set(value, '$.density', 'comfortable') WHERE key = 'interface'",
      );
      expect(readSettings(env.db).settings.interface.density).toBe('normal');
    } finally {
      env.cleanup();
    }
  });

  it('rolls back exactly on an injected failure', () => {
    const t = tempDir();
    const db = new Db(join(t.dir, 'library.sqlite'));
    try {
      migrate(db, { migrations: MIGRATIONS.slice(0, 7) });
      db.run('INSERT INTO settings (key, value) VALUES (\'interface\', \'{"density":"comfortable"}\')');
      expect(() => migrate(db, { failAtVersion: 8 })).toThrow();
      expect(db.get<{ v: number }>('SELECT max(version) AS v FROM schema_migrations')?.v).toBe(7);
      expect(db.get("SELECT 1 AS x FROM sqlite_master WHERE name = 'drop_reasons'")).toBeUndefined();
      expect(
        db.get<{ n: number }>(
          "SELECT count(*) AS n FROM pragma_table_info('items') WHERE name = 'favorited_at'",
        )?.n,
      ).toBe(0);
      expect(db.get<{ v: string }>("SELECT value AS v FROM settings WHERE key = 'interface'")?.v).toContain(
        'comfortable',
      );
      migrate(db);
      expect(db.get<{ v: number }>('SELECT max(version) AS v FROM schema_migrations')?.v).toBe(
        LATEST_SCHEMA_VERSION,
      );
    } finally {
      db.close();
      t.cleanup();
    }
  });
});

/* ------------------------------------------------------------------ features */

describe('Polish Pack features', () => {
  let env: Env;
  beforeEach(() => {
    env = makeEnv();
  });
  afterEach(() => env.cleanup());

  it('§3.2 favorites: toggle, filter, sort, bulk, summary and detail', () => {
    const a = addItem(env, 'movie', 'Arrival');
    const b = addItem(env, 'movie', 'Blade Runner');
    const c = addItem(env, 'book', 'Circe');
    expect(env.p.polish.setFavorite([a.id, c.id], true)).toEqual({ changed: 2 });
    expect(env.p.polish.setFavorite([a.id], true)).toEqual({ changed: 0 });
    expect(
      queryLibrary(env.db, Q({ favoritesOnly: true }))
        .items.map((i) => i.title)
        .sort(),
    ).toEqual(['Arrival', 'Circe']);
    const sorted = queryLibrary(env.db, Q({ sort: 'favorite', direction: 'desc' })).items.map((i) => i.title);
    expect(sorted.at(-1)).toBe('Blade Runner');
    expect(queryLibrary(env.db, Q()).items.find((i) => i.id === a.id)?.favorite).toBe(true);
    expect(env.library.get(c.id).favorite).toBe(true);
    expect(
      env.p.polish
        .favorites()
        .map((i) => i.title)
        .sort(),
    ).toEqual(['Arrival', 'Circe']);
    env.p.polish.setFavorite([a.id, b.id, c.id], false);
    expect(queryLibrary(env.db, Q({ favoritesOnly: true })).total).toBe(0);
  });

  it('§3.6 drop reasons: set, filter, rename and archive never lose item data, stats', () => {
    const a = addItem(env, 'game', 'Anthem', { personal: { status: 'dropped' } });
    const b = addItem(env, 'game', 'Bugsnax', { personal: { status: 'dropped' } });
    const reasons = env.p.polish.dropReasons();
    const tooLong = reasons.find((r) => r.key === 'too-long');
    const notForMe = reasons.find((r) => r.key === 'not-for-me');
    if (!tooLong || !notForMe) throw new Error('defaults missing');
    env.p.polish.setItemDrop([a.id], [tooLong.id, notForMe.id], '  far   too  grindy ');
    expect(env.p.polish.itemDrop(a.id)).toEqual({
      reasons: [
        { id: tooLong.id, label: 'Too long', archived: false },
        { id: notForMe.id, label: 'Not for me', archived: false },
      ],
      note: 'far too grindy',
    });
    expect(queryLibrary(env.db, Q({ dropReasonId: tooLong.id })).items.map((i) => i.id)).toEqual([a.id]);
    env.p.polish.saveDropReason(tooLong.id, 'Way too long');
    env.p.polish.archiveDropReason(notForMe.id, true);
    expect(env.p.polish.itemDrop(a.id).reasons.map((r) => [r.label, r.archived])).toEqual([
      ['Way too long', false],
      ['Not for me', true],
    ]);
    expect(env.p.polish.dropReasons().some((r) => r.id === notForMe.id)).toBe(false);
    expect(() => env.p.polish.saveDropReason(null, 'way TOO long')).toThrow(/already/);
    expect(env.p.polish.dropStats()).toEqual([
      { label: 'Not for me', count: 1 },
      { label: 'Way too long', count: 1 },
      { label: 'No reason given', count: 1 },
    ]);
    expect(() => env.p.polish.setItemDrop([b.id], ['00000000-0000-4000-8000-0000000000ff'], null)).toThrow(
      /Unknown/,
    );
  });

  it('§3.6 recommendations: drop reasons are a weak negative signal', () => {
    addItem(env, 'game', 'Liked', {
      meta: { genres: ['RPG'] },
      personal: { status: 'completed', rating: 10 },
    });
    addItem(env, 'game', 'Plain A', { meta: { genres: ['RPG'] } });
    const p2 = addItem(env, 'game', 'Plain B', { meta: { genres: ['RPG', 'Roguelike'] } });
    const dropped = addItem(env, 'game', 'Dropped', {
      meta: { genres: ['Roguelike'] },
      personal: { status: 'dropped' },
    });
    const before = env.f.recommendations.list(10).find((r) => r.itemId === p2.id)?.score;
    const nfm = env.p.polish.dropReasons().find((r) => r.key === 'not-for-me');
    env.p.polish.setItemDrop([dropped.id], [nfm?.id ?? ''], null);
    const after = env.f.recommendations.list(10).find((r) => r.itemId === p2.id);
    expect(before).toBeGreaterThan(0);
    expect(after?.score).toBeLessThan(before ?? 0);
    expect(after?.reasons.some((r) => r.kind === 'dropped')).toBe(true);
    const tech = env.p.polish.dropReasons().find((r) => r.key === 'didnt-run-well');
    env.p.polish.setItemDrop([dropped.id], [tech?.id ?? ''], null);
    expect(env.f.recommendations.list(10).find((r) => r.itemId === p2.id)?.score).toBe(before);
  });

  it('§3.7 waiting for more: only Completed/On Hold, refresh diff sets a badge, never the status', () => {
    const s = addItem(env, 'tv', 'Severance', { personal: { status: 'completed' }, seasons: [season(1, 9)] });
    const planned = addItem(env, 'tv', 'Other', { seasons: [season(1, 2)] });
    expect(() => env.p.polish.setWaiting(planned.id, 'season', null)).toThrow(/Completed or On Hold/);
    env.p.polish.setWaiting(s.id, 'season', '2026-01-17');
    expect(env.p.polish.checkWaiting()).toEqual([]);
    // A user-initiated refresh adds season 2 (fixture: direct rows, as refreshApply would write them).
    env.db.run("INSERT INTO seasons (id, item_id, season_number) VALUES ('s2', ?, 2)", [s.id]);
    env.db.run(
      "INSERT INTO episodes (id, season_id, item_id, episode_number, air_date) VALUES ('s2e1', 's2', ?, 1, '2026-01-17')",
      [s.id],
    );
    expect(env.p.polish.checkWaiting([s.id])).toEqual([s.id]);
    expect(env.p.polish.waiting(s.id)).toMatchObject({
      newContentSummary: '1 new season, next date 2026-01-17',
    });
    expect(env.library.get(s.id).personal.status).toBe('completed');
    expect(queryLibrary(env.db, Q({ waiting: 'new' })).items[0]?.newContent).toContain('new season');
    expect(env.p.polish.checkWaiting()).toEqual([]); // already flagged: no duplicate detection
    env.p.polish.acknowledgeNewContent(s.id);
    expect(env.p.polish.waiting(s.id)?.newContentAt).toBeNull();
    env.db.run(
      "INSERT INTO episodes (id, season_id, item_id, episode_number, air_date) VALUES ('s2e2', 's2', ?, 2, '2026-01-24')",
      [s.id],
    );
    expect(env.p.polish.checkWaiting()).toEqual([s.id]);
    expect(env.p.polish.waiting(s.id)?.newContentSummary).toBe('1 new episode, next date 2026-01-24');
    env.p.polish.clearWaiting(s.id);
    expect(env.p.polish.waitingList()).toEqual([]);
  });

  it('§3.7 notification category "New content": off by default, privacy-aware, one key per detection', () => {
    const s = addItem(env, 'tv', 'Severance', { personal: { status: 'completed' }, seasons: [season(1, 2)] });
    env.p.polish.setWaiting(s.id, 'season', null);
    env.db.run("INSERT INTO seasons (id, item_id, season_number) VALUES ('s2', ?, 2)", [s.id]);
    env.p.polish.checkWaiting();
    expect(DEFAULT_NOTIFICATION_SETTINGS.categories.newContent.enabled).toBe(false);
    const snap = buildSnapshot(env.db, { now: env.clock.now(), timeZone: 'UTC' });
    expect(snap.newContent.map((n) => n.title)).toEqual(['Severance']);
    const state = {
      isClaimed: () => false,
      lastDeliveredFor: () => null,
      deliveredSince: () => ({ total: 0, byCategory: {} }),
      snoozedUntil: () => null,
      isMuted: () => false,
      reminderSnoozes: () => [],
    };
    const gen = (privacy: 'titles' | 'count') =>
      GENERATORS.newContent({
        now: env.clock.now(),
        tz: 'UTC',
        settings: { ...DEFAULT_NOTIFICATION_SETTINGS, privacy },
        snapshot: snap,
        state,
      });
    const [c] = gen('titles');
    expect(c?.body).toBe('Severance: 1 new season');
    expect(c?.key).toMatch(/^newContent:/);
    expect(gen('count')[0]?.body).toBe('Something you were waiting for has new content.');
  });

  it('§3.5 in-progress soft limits', () => {
    writeSettings(env.db, {
      polish: {
        ...readSettings(env.db).settings.polish,
        inProgressLimits: { movie: null, tv: null, anime: null, game: 2, book: null },
      },
    });
    const g1 = addItem(env, 'game', 'G1', { personal: { status: 'in_progress' } });
    addItem(env, 'game', 'G2', { personal: { status: 'in_progress' } });
    const g3 = addItem(env, 'game', 'G3');
    const m = addItem(env, 'movie', 'M');
    expect(env.p.polish.checkStart(g3.id)).toEqual({ type: 'game', limit: 2, current: 2, exceeded: true });
    expect(env.p.polish.checkStart(g1.id)).toMatchObject({ exceeded: false });
    expect(env.p.polish.checkStart(m.id)).toBeNull();
    expect(env.p.polish.limitStatus()).toEqual([{ type: 'game', limit: 2, inProgress: 2 }]);
    expect(env.p.polish.inProgressOfType('game', g1.id).map((i) => i.title)).toEqual(['G2']);
  });

  it('§3.8 finish-by from episode history; unknown totals say "not enough data"', () => {
    const s = addItem(env, 'tv', 'Long Show', {
      personal: { status: 'in_progress' },
      seasons: [season(1, 20)],
    });
    const eps = env.db.all<{ id: string }>(
      'SELECT id FROM episodes WHERE item_id = ? ORDER BY episode_number',
      [s.id],
    );
    eps
      .slice(0, 10)
      .forEach((e, i) =>
        env.db.run('UPDATE episodes SET watched = 1, watched_at = ? WHERE id = ?', [
          `2025-03-${String(1 + i).padStart(2, '0')}T20:00:00.000Z`,
          e.id,
        ]),
      );
    const r = env.p.polish.finishBy(s.id);
    expect(r.kind).toBe('estimate');
    if (r.kind === 'estimate') {
      expect(r.unit).toBe('episodes');
      expect(r.remaining).toBe(10);
      expect(r.earliest <= r.likely && r.likely <= r.latest).toBe(true);
    }
    const book = addItem(env, 'book', 'No pages', { personal: { status: 'in_progress' } });
    expect(env.p.polish.finishBy(book.id).kind).toBe('not-enough-data');
  });

  it('§3.9 on this day, including runs', () => {
    addItem(env, 'movie', 'Old Favorite', {
      personal: { status: 'completed', dateCompleted: '2022-03-10', dateStarted: '2022-03-01' },
    });
    addItem(env, 'book', 'Started Then', { personal: { status: 'in_progress', dateStarted: '2023-03-10' } });
    addItem(env, 'movie', 'Other Day', { personal: { status: 'completed', dateCompleted: '2022-03-11' } });
    const g = env.p.polish.onThisDay();
    expect(g.map((x) => [x.year, x.entries.map((e) => `${e.title}:${e.kind}`)])).toEqual([
      [2023, ['Started Then:started']],
      [2022, ['Old Favorite:finished']],
    ]);
  });

  it('§3.11 weekend plan uses Pile Time estimates and reports items without one', () => {
    const a = addItem(env, 'movie', 'Two hours');
    const b = addItem(env, 'movie', 'One hour');
    addItem(env, 'game', 'Unknown game');
    env.f.pileTime.setManual(a.id, 120);
    env.f.pileTime.setManual(b.id, 60);
    const p = env.p.polish.weekendPlan({
      blocks: [{ label: 'T', minutes: 180 }],
      types: null,
      moodId: null,
      manual: {},
      seed: 1,
    });
    expect(p.usedMinutes).toBe(180);
    expect(p.unknown.map((u) => u.title)).toContain('Unknown game');
    const withManual = env.p.polish.weekendPlan({
      blocks: [{ label: 'T', minutes: 200 }],
      types: ['game'],
      moodId: null,
      manual: Object.fromEntries(p.unknown.map((u) => [u.id, 90])),
      seed: 1,
    });
    expect(withManual.blocks[0]?.items.map((i) => i.title)).toEqual(['Unknown game']);
  });

  it('§3.10 Markdown export never overwrites, handles hostile titles and excludes provider art', () => {
    const dir = join(env.dir, 'md-out');
    mkdirSync(join(dir, 'Movies'), { recursive: true });
    writeFileSync(join(dir, 'Movies', 'Dune.md'), 'mine');
    addItem(env, 'movie', 'Dune', { personal: { notes: 'secret notes' } });
    addItem(env, 'movie', 'CON');
    addItem(env, 'movie', 'Title: with "quotes"\nand newline');
    const opts = {
      ids: null,
      layout: 'per-item' as const,
      includeNotes: false,
      includeJournal: false,
      includeSpoilers: false,
      includePrivate: false,
      copyArtwork: true,
    };
    const pv = env.p.markdown.preview(dir, opts);
    expect(pv.files).toBe(3);
    expect(pv.conflicts).toEqual([{ wanted: 'Movies/Dune.md', savedAs: 'Movies/Dune (2).md' }]);
    const w = env.p.markdown.write(dir, opts);
    expect(w).toMatchObject({ written: 3, covers: 0, skipped: [] });
    expect(readFileSync(join(dir, 'Movies', 'Dune.md'), 'utf8')).toBe('mine');
    const names = readdirSync(join(dir, 'Movies')).sort();
    expect(names).toEqual(['Dune (2).md', 'Dune.md', 'Title- with -quotes-and newline.md', '_CON.md'].sort());
    expect(readFileSync(join(dir, 'Movies', 'Dune (2).md'), 'utf8')).not.toContain('secret notes');
    // Running again adds numbered copies; nothing existing is replaced.
    env.p.markdown.write(dir, opts);
    expect(readFileSync(join(dir, 'Movies', 'Dune.md'), 'utf8')).toBe('mine');
    expect(existsSync(join(dir, 'Movies', 'Dune (3).md'))).toBe(true);
  });

  it('§3.1 paste a link: looks ids up on provider APIs and never requests the pasted URL', async () => {
    env.http
      .on('wikidata.org/w/api.php?action=query', () => json({ query: { search: [{ title: 'Q172241' }] } }))
      .on('action=wbgetentities', () =>
        json({
          entities: {
            Q172241: {
              id: 'Q172241',
              labels: { en: { value: 'The Shawshank Redemption' } },
              descriptions: { en: { value: '1994 film by Frank Darabont' } },
              claims: { P31: [{ mainsnak: { datavalue: { value: { id: 'Q11424' } } } }] },
            },
          },
        }),
      )
      .on('openlibrary.org/isbn/9780140328721.json', () => json({ works: [{ key: '/works/OL45883W' }] }));
    const imdb = await env.p.linkAdd.resolve('https://www.imdb.com/title/tt0111161/?ref_=x', null);
    expect(imdb).toMatchObject({
      status: 'found',
      ref: { providerId: 'wikidata', id: 'Q172241', type: 'movie' },
    });
    const isbn = await env.p.linkAdd.resolve('https://openlibrary.org/isbn/978-0-14-032872-1', null);
    expect(isbn).toMatchObject({
      status: 'found',
      ref: { providerId: 'openlibrary', id: 'OL45883W', type: 'book' },
    });
    expect(
      await env.p.linkAdd.resolve('https://www.themoviedb.org/movie/550-fight-club', null),
    ).toMatchObject({
      status: 'manual',
      externalId: { kind: 'tmdb', value: '550' },
    });
    expect(
      await env.p.linkAdd.resolve('https://www.goodreads.com/book/show/5907.The_Hobbit', null),
    ).toMatchObject({
      status: 'hint',
      titleHint: 'The Hobbit',
    });
    expect(await env.p.linkAdd.resolve('https://imdb.com.evil.example/title/tt0111161/', null)).toMatchObject(
      { status: 'invalid' },
    );
    for (const c of env.http.calls) {
      expect(c.url).not.toContain('www.imdb.com');
      expect(c.url).not.toContain('themoviedb.org/movie');
      expect(c.url).not.toContain('goodreads');
      expect(c.url).not.toContain('evil.example');
    }
  });

  it('JSON export formatVersion 5 round-trips pack23 and still accepts v1 theme tokens', () => {
    const a = addItem(env, 'tv', 'Severance', { personal: { status: 'completed' }, seasons: [season(1, 2)] });
    const d = addItem(env, 'game', 'Anthem', { personal: { status: 'dropped' } });
    env.p.polish.setFavorite([a.id], true);
    env.p.polish.setWaiting(a.id, 'season', '2026-01-17');
    const custom = env.p.polish.saveDropReason(null, 'Too buggy').find((r) => r.label === 'Too buggy');
    env.p.polish.setItemDrop([d.id], [custom?.id ?? ''], 'crashes');
    const envl = buildJsonExport(env.db, '2.3.0', new Date('2025-03-10T00:00:00Z'));
    expect(envl.formatVersion).toBe(EXPORT_FORMAT_VERSION);
    expect(EXPORT_FORMAT_VERSION).toBeGreaterThanOrEqual(5);
    expect(ExportEnvelopeSchema.safeParse(envl).success).toBe(true);
    const sec = Pack23SectionSchema.parse(exportPack23(env.db));
    const target = makeEnv();
    try {
      const na = addItem(target, 'tv', 'Severance', { personal: { status: 'completed' } });
      const nd = addItem(target, 'game', 'Anthem', { personal: { status: 'dropped' } });
      importPack23(
        target.db,
        sec,
        new Map([
          [a.id, na.id],
          [d.id, nd.id],
        ]),
        '2025-03-10T00:00:00.000Z',
      );
      expect(target.library.get(na.id).favorite).toBe(true);
      expect(target.p.polish.waiting(na.id)).toMatchObject({ kind: 'season', expectedDate: '2026-01-17' });
      expect(target.p.polish.itemDrop(nd.id)).toMatchObject({
        reasons: [{ label: 'Too buggy' }],
        note: 'crashes',
      });
    } finally {
      target.cleanup();
    }
    // A formatVersion 4 file with schema-v1 theme tokens still validates (converted on import).
    const old = JSON.parse(JSON.stringify(envl)) as { formatVersion: number; data: { themes: unknown[] } };
    old.formatVersion = 4;
    old.data.themes = [
      {
        id: 't',
        name: 'Old',
        tokens: {
          colorScheme: 'light',
          colors: JSON.parse(readFileSync('examples/ocean.mptheme.json', 'utf8')).tokens.colors,
          radius: 'small',
          density: 'compact',
          fontScale: 1,
          fontFamily: 'system',
        },
      },
    ];
    const parsed = ExportEnvelopeSchema.safeParse(old);
    expect(parsed.success).toBe(true);
    if (parsed.success)
      expect(parsed.data.data.themes[0]?.tokens.preferred).toEqual({
        cornerStyle: 'slight',
        density: 'compact',
      });
  });
});

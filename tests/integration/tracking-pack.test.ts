/**
 * 2.4 Expansion Pack 3 on a real temp library: migration v9 (upgrade with realistic v8
 * data + exact rollback), sub-ratings, highlights, "how I experienced it", movie resume
 * point, gaps finder, airing this week (fake TVmaze over FakeHttp — no live calls), tag
 * manager with undo, library filters/decorations, JSON export formatVersion 6 round trip,
 * CSV aspect columns and backups that never carry the airing cache.
 */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { unzipSync } from 'fflate';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Db } from '../../src/db/connection';
import { LATEST_SCHEMA_VERSION, MIGRATIONS, migrate } from '../../src/db/migrate';
import { writeSettings } from '../../src/db/repositories/config-repo';
import { ArtworkService, passthroughProcessor } from '../../src/main/services/artwork-service';
import { BackupService } from '../../src/main/services/backup-service';
import { buildCsvExport, buildJsonExport } from '../../src/main/services/export-service';
import { ImportService } from '../../src/main/services/import-service';
import { createPack21Services } from '../../src/main/services/pack21-services';
import { createPack24Services, type Pack24Services } from '../../src/main/services/pack24-services';
import { Pack24SectionSchema } from '../../src/main/services/pack24-portable';
import { PileTimeService } from '../../src/main/services/pile-time-service';
import { EXPORT_FORMAT_VERSION, ExportEnvelopeSchema } from '../../src/main/services/portable-format';
import { DEFAULT_LIBRARY_QUERY, type LibraryQuery } from '../../src/shared/schemas';
import { tempDir } from '../helpers/db';
import { makeFeatureEnv, type FeatureEnv } from '../helpers/features';
import { json } from '../helpers/http';
import { addItem, season } from '../helpers/services';

interface Env extends FeatureEnv {
  t: Pack24Services;
  artwork: ArtworkService;
}

function makeEnv(): Env {
  const env = makeFeatureEnv();
  const artwork = new ArtworkService(env.ctx, passthroughProcessor, env.http);
  const pack21 = createPack21Services(env.ctx, {
    library: env.library,
    progress: env.progress,
    providers: env.providers,
    artwork,
    features: env.f,
    decodeImage: () => null,
    root: env.dir,
    activeLibraryId: 'default',
    relaunch: () => undefined,
  });
  const t = createPack24Services(env.ctx, {
    library: env.library,
    progress: env.progress,
    providers: env.providers,
    pack21,
  });
  return Object.assign(env, { t, artwork });
}

const Q = (over: Partial<LibraryQuery> = {}): LibraryQuery => ({
  ...DEFAULT_LIBRARY_QUERY,
  limit: 500,
  ...over,
});

let env: Env;
beforeEach(() => {
  env = makeEnv();
});
afterEach(() => env.cleanup());

/* ------------------------------------------------------------------ migration v9 */

describe('migration v9', () => {
  const ITEM = '11111111-1111-4111-8111-111111111111';
  const now = '2026-01-02T03:04:05.000Z';

  function v8Library(db: Db): void {
    migrate(db, { migrations: MIGRATIONS.slice(0, 8) });
    db.run(
      `INSERT INTO items (id, type, title, sort_title, title_key, status, date_added, created_at, updated_at)
       VALUES (?, 'book', 'Piranesi', 'piranesi', 'piranesi', 'in_progress', '2026-01-02', ?, ?)`,
      [ITEM, now, now],
    );
    db.run(
      "INSERT INTO tags (id, name, name_key) VALUES (1, 'Fantasy', 'fantasy'), (2, 'Re-read', 're-read')",
    );
    db.run('INSERT INTO item_tags (item_id, tag_id) VALUES (?, 1), (?, 2)', [ITEM, ITEM]);
    for (const [i, kind, value] of [
      [1, 'pages', 40],
      [2, 'percent', 30],
      [3, 'text', null],
    ] as const)
      db.run(
        `INSERT INTO progress_events (id, item_id, seq, kind, value, text_value, recorded_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [
          `2222222${i}-2222-4222-8222-222222222222`,
          ITEM,
          i,
          kind,
          value,
          kind === 'text' ? 'Chapter 3' : null,
          now,
        ],
      );
  }

  it('upgrades a v8 library with data: tables added, seeds present, progress kept, tags backfilled, FK clean', () => {
    const t = tempDir();
    const db = new Db(join(t.dir, 'library.sqlite'));
    try {
      v8Library(db);
      const r = migrate(db);
      expect(r).toMatchObject({ from: 8, to: LATEST_SCHEMA_VERSION });
      expect(r.applied[0]).toBe(9);
      for (const table of [
        'rating_aspects',
        'item_aspect_ratings',
        'highlights',
        'highlights_fts',
        'experience_options',
        'run_experiences',
        'dismissed_gaps',
        'airing_episodes',
      ])
        expect(db.get('SELECT 1 AS x FROM sqlite_master WHERE name = ?', [table]), table).toBeDefined();
      expect(db.get<{ n: number }>('SELECT count(*) AS n FROM rating_aspects')?.n).toBe(20);
      expect(
        db.get<{ n: number }>(
          "SELECT count(*) AS n FROM experience_options WHERE builtin_key = 'cinema' AND media_type = 'movie'",
        )?.n,
      ).toBe(1);
      const events = db.all<{ kind: string; value: number | null; text_value: string | null }>(
        'SELECT kind, value, text_value FROM progress_events WHERE item_id = ? ORDER BY seq',
        [ITEM],
      );
      expect(events).toEqual([
        { kind: 'pages', value: 40, text_value: null },
        { kind: 'percent', value: 30, text_value: null },
        { kind: 'text', value: null, text_value: 'Chapter 3' },
      ]);
      expect(db.all('SELECT tag_id FROM item_tags WHERE item_id = ? ORDER BY tag_id', [ITEM])).toHaveLength(
        2,
      );
      expect(db.get<{ n: number }>('SELECT count(*) AS n FROM tags WHERE created_at IS NULL')?.n).toBe(0);
      expect(db.foreignKeyViolations()).toBe(0);
      // The new kind is accepted; out-of-range positions are refused by the CHECK.
      db.run(
        "INSERT INTO progress_events (id, item_id, seq, kind, value, recorded_at) VALUES ('33333333-3333-4333-8333-333333333333', ?, 4, 'position', 4350, ?)",
        [ITEM, now],
      );
      expect(() =>
        db.run(
          "INSERT INTO progress_events (id, item_id, seq, kind, value, recorded_at) VALUES ('44444444-4444-4444-8444-444444444444', ?, 5, 'position', 90000, ?)",
          [ITEM, now],
        ),
      ).toThrow();
    } finally {
      db.close();
      t.cleanup();
    }
  });

  it('rolls back exactly on an injected failure, then upgrades cleanly', () => {
    const t = tempDir();
    const db = new Db(join(t.dir, 'library.sqlite'));
    try {
      v8Library(db);
      expect(() => migrate(db, { failAtVersion: 9 })).toThrow();
      expect(db.get<{ v: number }>('SELECT max(version) AS v FROM schema_migrations')?.v).toBe(8);
      expect(db.get("SELECT 1 AS x FROM sqlite_master WHERE name = 'highlights'")).toBeUndefined();
      expect(db.get("SELECT 1 AS x FROM sqlite_master WHERE name = 'progress_events_v9'")).toBeUndefined();
      expect(
        db.get<{ n: number }>("SELECT count(*) AS n FROM pragma_table_info('tags') WHERE name = 'created_at'")
          ?.n,
      ).toBe(0);
      expect(db.get<{ n: number }>('SELECT count(*) AS n FROM progress_events')?.n).toBe(3);
      migrate(db);
      expect(db.get<{ v: number }>('SELECT max(version) AS v FROM schema_migrations')?.v).toBe(
        LATEST_SCHEMA_VERSION,
      );
      expect(db.get<{ n: number }>('SELECT count(*) AS n FROM progress_events')?.n).toBe(3);
    } finally {
      db.close();
      t.cleanup();
    }
  });
});

/* ------------------------------------------------------------------ §1 sub-ratings */

describe('§1 sub-ratings', () => {
  it('caps active aspects, stores per-run values, suggests, filters and sorts', () => {
    const tr = env.t.tracking;
    const movieAspects = tr.aspects('movie', false);
    expect(movieAspects.length).toBeGreaterThan(0);
    // Fill up to the cap, then one more is refused.
    let list = movieAspects;
    for (let i = 0; list.filter((a) => !a.archived).length < 6; i++)
      list = tr.saveAspect('movie', null, `Extra ${i}`);
    expect(() => tr.saveAspect('movie', null, 'Too many')).toThrow(/6/);
    // A duplicate name (case/accents folded) is refused.
    const first = list[0];
    if (!first) throw new Error('no aspects');
    expect(() => tr.saveAspect('movie', null, first.name.toUpperCase())).toThrow();

    const a = addItem(env, 'movie', 'Arrival');
    const b = addItem(env, 'movie', 'Blade Runner');
    const [x, y] = list;
    if (!x || !y) throw new Error('need two aspects');
    tr.setItemAspect(a.id, null, x.id, 9);
    let view = tr.setItemAspect(a.id, null, y.id, 6);
    expect(view.aspects.find((r) => r.id === x.id)?.value).toBe(9);
    expect(view.suggestion).toBe(8); // (9 + 6) / 2 = 7.5 → rounds half up
    tr.setItemAspect(b.id, null, x.id, 4);
    view = tr.setItemAspect(a.id, null, y.id, null);
    expect(view.aspects.find((r) => r.id === y.id)?.value).toBeNull();

    expect(env.library.query(Q({ aspectId: x.id, aspectMin: 8 })).items.map((i) => i.title)).toEqual([
      'Arrival',
    ]);
    expect(
      env.library
        .query(Q({ aspectId: x.id, sort: 'aspect', direction: 'desc', types: ['movie'] }))
        .items.map((i) => i.title),
    ).toEqual(['Arrival', 'Blade Runner']);
    const stats = tr.aspectStats().find((s) => s.type === 'movie');
    expect(stats?.aspects.find((s) => s.id === x.id)).toMatchObject({ average: 6.5, count: 2 });
    // Archiving keeps values; deleting removes them.
    tr.archiveAspect(x.id, true);
    expect(tr.aspectUsage(x.id)).toEqual({ items: 2, values: 2 });
    tr.deleteAspect(x.id);
    expect(
      env.db.get<{ n: number }>('SELECT count(*) AS n FROM item_aspect_ratings WHERE aspect_id = ?', [x.id])
        ?.n,
    ).toBe(0);
  });

  it('values belong to a run: a rewatch starts empty and the old run keeps its values', () => {
    const tr = env.t.tracking;
    const a = addItem(env, 'movie', 'Heat', { personal: { status: 'completed' } });
    const asp = tr.aspects('movie', false)[0];
    if (!asp) throw new Error('no aspect');
    tr.setItemAspect(a.id, null, asp.id, 7);
    env.library.setStatus({
      id: a.id,
      status: 'in_progress',
      startNewPass: true,
      clearDateCompleted: true,
      fillRemaining: false,
    });
    const now = tr.itemAspects(a.id, null);
    expect(now.runNumber).toBe(2);
    expect(now.aspects.find((r) => r.id === asp.id)?.value).toBeNull();
    expect(tr.itemAspects(a.id, 1).aspects.find((r) => r.id === asp.id)?.value).toBe(7);
  });
});

/* ------------------------------------------------------------------ §2 highlights */

describe('§2 highlights', () => {
  it('saves with spoiler default, searches, deletes with undo, moves and exports text', () => {
    const tr = env.t.tracking;
    const book = addItem(env, 'book', 'Piranesi', { personal: { status: 'in_progress' } });
    const done = addItem(env, 'book', 'Circe', { personal: { status: 'completed' } });
    const h1 = tr.saveHighlight({
      id: null,
      itemId: book.id,
      text: 'The Beauty of the House is immeasurable; its Kindness infinite.',
      locationKind: 'page',
      locationValue: '5',
      note: null,
      favorite: true,
      spoiler: null,
    });
    expect(h1.spoiler).toBe(true); // not completed → spoiler by default
    const h2 = tr.saveHighlight({
      id: null,
      itemId: done.id,
      text: 'Witches are not so delicate.',
      locationKind: null,
      locationValue: null,
      note: 'favorite line',
      favorite: false,
      spoiler: null,
    });
    expect(h2.spoiler).toBe(false);
    expect(() =>
      tr.saveHighlight({
        ...h2,
        id: null,
        text: 'x',
        locationKind: 'page',
        locationValue: null,
        spoiler: null,
      }),
    ).toThrow();
    expect(() => tr.saveHighlight({ ...h2, id: null, text: 'x'.repeat(2001), spoiler: null })).toThrow(
      /2,000/,
    );

    const found = tr.searchHighlights({
      text: 'kindness',
      types: [],
      favoritesOnly: false,
      itemId: null,
      from: null,
      to: null,
      offset: 0,
      limit: 50,
    });
    expect(found.items.map((h) => h.id)).toEqual([h1.id]);
    expect(found.items[0]?.itemTitle).toBe('Piranesi');

    // The random card never shows a spoiler of an unfinished item.
    for (let seed = 0; seed < 5; seed++) expect(tr.randomHighlight(seed)?.id).toBe(h2.id);

    const deleted = tr.deleteHighlight(h1.id);
    expect(tr.highlights(book.id)).toEqual([]);
    expect(tr.restoreHighlight(deleted)).toMatchObject({ id: h1.id, text: h1.text, createdAt: h1.createdAt });

    const md = tr.highlightsText([h1.id, h2.id], 'markdown', false);
    expect(md).toContain('Witches are not so delicate.');
    expect(md).not.toContain('immeasurable'); // spoiler left out unless asked for
    expect(tr.highlightsText([h1.id], 'text', true)).toContain('immeasurable');

    expect(tr.moveHighlights([h2.id], book.id)).toEqual({ moved: 1 });
    expect(tr.highlights(book.id)).toHaveLength(2);
    // Highlight text never reaches the log.
    expect(JSON.stringify(env.log.lines)).not.toContain('immeasurable');
  });
});

/* ------------------------------------------------------------------ §3 experience */

describe('§3 how I experienced it', () => {
  it('stores platform/format per run, derives badges, filters and counts', () => {
    const tr = env.t.tracking;
    const m = addItem(env, 'movie', 'Dune', { personal: { status: 'completed' } });
    const other = addItem(env, 'movie', 'Dune Part Two');
    const cinema = tr.experienceOptions('movie', false).find((o) => o.builtinKey === 'cinema');
    if (!cinema) throw new Error('no cinema option');
    const v = tr.setItemExperience(m.id, null, null, cinema.id, '  IMAX, row F  ');
    expect(v).toMatchObject({ formatId: cinema.id, venueNote: 'IMAX, row F', badges: ['Seen in theaters'] });
    expect(env.library.query(Q({ seenInCinema: true })).items.map((i) => i.title)).toEqual(['Dune']);
    expect(env.library.query(Q({ formatId: cinema.id })).items.map((i) => i.title)).toEqual(['Dune']);
    expect(tr.experienceStats(null).find((s) => s.name === cinema.name)?.count).toBe(1);
    // An option of another type/kind is refused.
    const gamePlatform = tr.experienceOptions('game', false).find((o) => o.kind === 'platform');
    expect(() => tr.setItemExperience(other.id, null, gamePlatform?.id ?? null, null, null)).toThrow();
    // Clearing every field removes the row.
    tr.setItemExperience(m.id, null, null, null, '   ');
    expect(env.db.get<{ n: number }>('SELECT count(*) AS n FROM run_experiences')?.n).toBe(0);
  });
});

/* ------------------------------------------------------------------ §4 resume */

describe('§4 movie resume point', () => {
  it('saves, summarises, suggests In progress, decorates cards and clears on watch / Start over', () => {
    const tr = env.t.tracking;
    const m = addItem(env, 'movie', 'Oppenheimer', { meta: { runtimeMinutes: 180 } });
    const r = tr.setResume(m.id, 5400);
    expect(r.suggestion).toBe('in_progress');
    expect(r.resume).toMatchObject({ seconds: 5400, percent: 50, remainingSeconds: 5400 });
    expect(r.resume?.summary).toMatch(/1:30:00/);
    expect(tr.remainingMinutes([m.id]).get(m.id)).toBe(90);
    // Pile Time (and Pick for Me, which reads Pile Time's backlog) use the remaining time.
    const pileTime = new PileTimeService(env.ctx);
    expect(pileTime.forItem(m.id)).toMatchObject({ totalMinutes: 180, remainingMinutes: 90 });
    expect(pileTime.forItem(m.id).explanation).toMatch(/paused after/);
    const card = env.library.query(Q()).items.find((i) => i.id === m.id);
    expect(card?.resume).toMatchObject({ percent: 50, remainingSeconds: 5400 });
    expect(() => tr.setResume(m.id, 90_000)).toThrow();

    tr.clearResume(m.id);
    expect(tr.resume(m.id)).toBeNull();
    tr.setResume(m.id, 600);
    env.clock.advance(60_000);
    env.progress.addViewing({ itemId: m.id, watchedAt: env.clock.now().toISOString(), note: null });
    expect(tr.resume(m.id)).toBeNull();
    // Only movies.
    const show = addItem(env, 'tv', 'Severance');
    expect(() => tr.setResume(show.id, 60)).toThrow(/movies/);
  });
});

/* ------------------------------------------------------------------ §5 gaps */

describe('§5 gaps finder', () => {
  it('finds holes, filters the library, resolves and dismisses per run', () => {
    const tr = env.t.tracking;
    const show = addItem(env, 'tv', 'Severance', {
      personal: { status: 'in_progress' },
      seasons: [season(1, 4)],
    });
    const eps = env.db.all<{ id: string; n: number }>(
      'SELECT id, episode_number AS n FROM episodes WHERE item_id = ? ORDER BY episode_number',
      [show.id],
    );
    const id = (n: number) => eps.find((e) => e.n === n)?.id ?? '';
    env.progress.toggleEpisodes({
      itemId: show.id,
      episodeIds: [id(1), id(3)],
      watched: true,
      scope: 'episode',
    });
    let g = tr.gaps(show.id);
    expect(g.gaps.map((x) => x.key)).toEqual(['ep:1:2']);
    expect(env.library.query(Q({ hasGaps: true })).items.map((i) => i.title)).toEqual(['Severance']);
    expect(env.library.query(Q()).items.find((i) => i.id === show.id)?.gapCount).toBe(1);
    expect(tr.gapReviewList().map((i) => i.title)).toEqual(['Severance']);

    g = tr.dismissGap(show.id, 'ep:1:2', true);
    expect(g.gaps).toEqual([]);
    expect(g.dismissed).toEqual([{ key: 'ep:1:2', label: expect.any(String) }]);
    g = tr.dismissGap(show.id, 'ep:1:2', false);
    expect(g.gaps).toHaveLength(1);

    g = tr.resolveGap(show.id, 'ep:1:2', 'skipped');
    expect(g.gaps).toEqual([]);
    expect(env.library.query(Q({ hasGaps: true })).total).toBe(0);
    expect(() => tr.resolveGap(show.id, 'ep:1:2', 'watched')).toThrow();
  });
});

/* ------------------------------------------------------------------ §6 airing */

describe('§6 airing this week', () => {
  const SHOW = '82';
  function tvmaze(episodes: unknown[]) {
    env.http.on(`api.tvmaze.com/shows/${SHOW}/episodes`, () => json(episodes));
  }

  it('refreshes from TVmaze, builds the week, marks watched, exports .ics and prunes', async () => {
    const show = addItem(env, 'tv', 'Silo', {
      personal: { status: 'in_progress' },
      meta: { externalIds: [{ kind: 'tvmaze', value: SHOW }] },
    });
    addItem(env, 'tv', 'Not followed', { personal: { status: 'completed' } });
    // Clock: 2025-03-10T12:00Z. One aired, one upcoming exact time, one date-only, one far past.
    tvmaze([
      {
        season: 1,
        number: 1,
        name: 'Freedom Day',
        airdate: '2025-03-07',
        airstamp: '2025-03-07T02:00:00+00:00',
        type: 'regular',
      },
      {
        season: 1,
        number: 2,
        name: 'Holston’s Pick',
        airdate: '2025-03-12',
        airstamp: '2025-03-12T02:00:00+00:00',
        type: 'regular',
      },
      { season: 1, number: 3, name: 'Machines', airdate: '2025-03-14', airstamp: null, type: 'regular' },
      {
        season: 1,
        number: 0,
        name: 'Old',
        airdate: '2024-01-01',
        airstamp: '2024-01-01T00:00:00+00:00',
        type: 'regular',
      },
    ]);
    const res = await env.t.airing.refresh();
    expect(res).toMatchObject({ items: 1, episodes: 3, failures: [], rateLimited: false });
    expect(env.t.airing.lastUpdated()).toBe('2025-03-10T12:00:00.000Z');

    const week = env.t.airing.week('2025-03-10', '2025-03-16', 'UTC', { types: [], inProgressOnly: false });
    expect(week.entries.map((e) => [e.episode, e.precision])).toEqual([
      [2, 'datetime'],
      [3, 'date'],
    ]);
    expect(week.sources.find((s) => s.id === 'tvmaze')).toMatchObject({ usable: true });
    expect(week.sources.find((s) => s.id === 'anilist')).toMatchObject({ usable: false }); // off by default
    expect(env.library.query(Q()).items.find((i) => i.id === show.id)?.nextAiring).toMatchObject({
      season: 1,
      episode: 2,
    });

    // An episode that has not aired cannot be marked watched.
    expect(() => env.t.airing.markWatched(show.id, 1, 2)).toThrow(/not aired/);
    // Marking an aired, not-yet-imported episode watched creates it as a provider episode.
    const { episodeId } = env.t.airing.markWatched(show.id, 1, 1);
    expect(
      env.db.get<{ watched: number; source: string }>('SELECT watched, source FROM episodes WHERE id = ?', [
        episodeId,
      ]),
    ).toEqual({
      watched: 1,
      source: 'provider',
    });

    const ics = env.t.airing.ics('2025-03-10', '2025-03-16', 'UTC');
    expect(ics.count).toBe(2);
    expect(ics.text).toContain('BEGIN:VCALENDAR');
    expect(ics.text).toContain(`UID:airing-${show.id}-s1e2@maybepile.app`);
    expect(ics.text).toContain('DTSTART;VALUE=DATE:20250314');

    // A time zone is validated, never passed through blindly.
    expect(() =>
      env.t.airing.week('2025-03-10', '2025-03-16', 'Mars/Olympus', { types: [], inProgressOnly: false }),
    ).toThrow();

    // 40 days later the March rows are past the keep window.
    env.clock.advance(40 * 86_400_000);
    expect(env.t.airing.prune()).toBe(3);
  });

  it('keeps the cache and reports a failure when the source is down; AniList is used only when enabled', async () => {
    addItem(env, 'tv', 'Silo', {
      personal: { status: 'in_progress' },
      meta: { externalIds: [{ kind: 'tvmaze', value: SHOW }] },
    });
    tvmaze([
      {
        season: 1,
        number: 2,
        name: 'x',
        airdate: '2025-03-12',
        airstamp: '2025-03-12T02:00:00+00:00',
        type: 'regular',
      },
    ]);
    await env.t.airing.refresh();
    env.http.on(`api.tvmaze.com/shows/${SHOW}/episodes`, () => json({ error: 'down' }, 503));
    const r = await env.t.airing.refresh();
    expect(r.failures).toHaveLength(1);
    expect(env.db.get<{ n: number }>('SELECT count(*) AS n FROM airing_episodes')?.n).toBe(1);
    expect(env.http.calls.some((c) => c.url.includes('anilist'))).toBe(false);
  });

  it('backups never contain the airing cache', async () => {
    addItem(env, 'tv', 'Silo', {
      personal: { status: 'in_progress' },
      meta: { externalIds: [{ kind: 'tvmaze', value: SHOW }] },
    });
    tvmaze([
      {
        season: 1,
        number: 2,
        name: 'x',
        airdate: '2025-03-12',
        airstamp: '2025-03-12T02:00:00+00:00',
        type: 'regular',
      },
    ]);
    await env.t.airing.refresh();
    const dbm = { db: env.db } as unknown as ConstructorParameters<typeof BackupService>[1];
    const backup = new BackupService(env.ctx, dbm, env.artwork);
    const { bytes } = backup.buildArchive();
    const files = unzipSync(bytes);
    const t = tempDir();
    try {
      const p = join(t.dir, 'snap.sqlite');
      const dbFile = files['library.sqlite'];
      if (!dbFile) throw new Error('no db in archive');
      writeFileSync(p, dbFile);
      const snap = new Db(p);
      try {
        expect(snap.get<{ n: number }>('SELECT count(*) AS n FROM airing_episodes')?.n).toBe(0);
        expect(snap.get<{ n: number }>("SELECT count(*) AS n FROM items WHERE title = 'Silo'")?.n).toBe(1);
      } finally {
        snap.close();
      }
    } finally {
      t.cleanup();
    }
    // Live cache untouched.
    expect(env.db.get<{ n: number }>('SELECT count(*) AS n FROM airing_episodes')?.n).toBe(1);
  });
});

/* ------------------------------------------------------------------ §7 tags */

describe('§7 tag manager', () => {
  it('renames, offers merge on collision, merges, bulk-tags and undoes exactly', () => {
    const tags = env.t.tags;
    const a = addItem(env, 'book', 'A', { personal: { tags: ['scifi', 'Favourites'] } });
    const b = addItem(env, 'book', 'B', { personal: { tags: ['Sci-Fi'] } });
    const c = addItem(env, 'book', 'C', { personal: { tags: ['SciFi'] } });
    const byName = (n: string) => tags.list().find((t) => t.name === n);
    const scifi = byName('scifi');
    const sciFi = byName('Sci-Fi');
    if (!scifi || !sciFi) throw new Error('tags missing');

    expect(tags.planRename(scifi.id, 'Sci-Fi')).toMatchObject({ kind: 'merge', intoId: sciFi.id });
    expect(tags.planRename(scifi.id, '  ')).toMatchObject({ kind: 'invalid' });
    const before = env.library.get(a.id).personal.tags;
    const ren = tags.rename(scifi.id, 'Science fiction');
    expect(env.library.get(a.id).personal.tags).toContain('Science fiction');
    tags.undoOp(ren.undoToken);
    expect(env.library.get(a.id).personal.tags).toEqual(before);

    const preview = tags.mergePreview([scifi.id, sciFi.id], sciFi.id);
    expect(preview.survivorId).toBe(sciFi.id);
    const merged = tags.merge([scifi.id, sciFi.id], sciFi.id, null);
    expect(merged.itemsChanged).toBeGreaterThanOrEqual(1);
    expect(env.library.get(a.id).personal.tags).toContain('Sci-Fi');
    expect(byName('scifi')).toBeUndefined();
    const undone = tags.undoOp(merged.undoToken);
    expect(undone.restored).toBe(true);
    expect(byName('scifi')).toBeDefined();
    expect(env.library.get(a.id).personal.tags).toEqual(before);
    expect(() => tags.undoOp(merged.undoToken)).toThrow(/no longer/); // one-shot

    const bulk = tags.bulk([a.id, b.id, c.id], ['To discuss'], ['Favourites']);
    expect(env.library.get(c.id).personal.tags).toContain('To discuss');
    expect(env.library.get(a.id).personal.tags).not.toContain('Favourites');
    tags.undoOp(bulk.undoToken);
    expect(env.library.get(a.id).personal.tags).toContain('Favourites');
    expect(env.library.get(c.id).personal.tags).not.toContain('To discuss');

    const del = tags.delete(sciFi.id);
    expect(env.library.get(b.id).personal.tags).toEqual([]);
    tags.undoOp(del.undoToken);
    expect(env.library.get(b.id).personal.tags).toEqual(['Sci-Fi']);

    // Suggestions: prefix first, existing spelling kept.
    expect(tags.suggest('sc', [], 5)[0]?.name).toMatch(/^sci/i);
  });
});

/* ------------------------------------------------------------------ portability */

describe('JSON export formatVersion 6 and CSV aspect columns', () => {
  it('round-trips pack24 data through a real import and clamps positions', () => {
    const tr = env.t.tracking;
    const m = addItem(env, 'movie', 'Arrival', { meta: { runtimeMinutes: 116 } });
    const show = addItem(env, 'tv', 'Severance', {
      personal: { status: 'in_progress' },
      seasons: [season(1, 3)],
    });
    const asp = tr.aspects('movie', false)[0];
    const custom = tr.saveAspect('movie', null, 'Sound design').find((x) => x.name === 'Sound design');
    if (!asp || !custom) throw new Error('aspects');
    tr.setItemAspect(m.id, null, asp.id, 8);
    tr.setItemAspect(m.id, null, custom.id, 10);
    tr.saveHighlight({
      id: null,
      itemId: m.id,
      text: 'Language is the first weapon drawn in a conflict.',
      locationKind: 'timestamp',
      locationValue: '0:42:10',
      note: null,
      favorite: true,
      spoiler: false,
    });
    const cinema = tr.experienceOptions('movie', false).find((o) => o.builtinKey === 'cinema');
    tr.setItemExperience(m.id, null, null, cinema?.id ?? null, 'Opening night');
    tr.setResume(m.id, 2520);
    const eps = env.db.all<{ id: string }>(
      'SELECT id FROM episodes WHERE item_id = ? ORDER BY episode_number',
      [show.id],
    );
    env.progress.toggleEpisodes({
      itemId: show.id,
      episodeIds: [eps[0]?.id ?? '', eps[2]?.id ?? ''],
      watched: true,
      scope: 'episode',
    });
    tr.dismissGap(show.id, 'ep:1:2', true);
    writeSettings(env.db, { tracking: { gapsIncludeSpecials: true } } as never);

    const envl = buildJsonExport(env.db, '2.4.0', new Date('2025-03-10T00:00:00Z'));
    expect(EXPORT_FORMAT_VERSION).toBeGreaterThanOrEqual(6);
    expect(envl.formatVersion).toBe(EXPORT_FORMAT_VERSION);
    expect(ExportEnvelopeSchema.safeParse(envl).success).toBe(true);
    const sec = Pack24SectionSchema.parse(envl.data.pack24);
    expect(sec.highlights).toHaveLength(1);
    expect(JSON.stringify(envl)).not.toContain('airing_episodes');
    // Corrupt one resume position to prove the import clamps it.
    const text = JSON.stringify(envl).replace(
      '"kind":"position","value":2520',
      '"kind":"position","value":999999',
    );

    const target = makeEnv();
    try {
      const importer = new ImportService(target.ctx, target.library);
      const p = importer.previewJson(text, 'lib.json');
      expect(p.messages.filter((x) => x.severity === 'error')).toEqual([]);
      expect(p.incoming).toMatchObject({ highlights: 1, aspectRatings: 2 });
      importer.apply({ token: p.token, defaultResolution: 'skip', resolutions: {}, confirmation: '' });
      const tm = target.library.query(Q({ text: 'arrival' })).items[0];
      const ts = target.library.query(Q({ text: 'severance' })).items[0];
      if (!tm || !ts) throw new Error('not imported');
      const tt = target.t.tracking;
      const values = tt.itemAspects(tm.id, null).aspects.filter((x) => x.value !== null);
      expect(values.map((x) => [x.name, x.value]).sort()).toEqual(
        [
          [asp.name, 8],
          ['Sound design', 10],
        ].sort(),
      );
      expect(tt.highlights(tm.id)[0]).toMatchObject({
        locationKind: 'timestamp',
        locationValue: '0:42:10',
        favorite: true,
      });
      expect(tt.itemExperience(tm.id, null)).toMatchObject({
        venueNote: 'Opening night',
        badges: ['Seen in theaters'],
      });
      expect(tt.resume(tm.id)?.seconds).toBe(86_400);
      expect(tt.gaps(ts.id).dismissed.map((d) => d.key)).toEqual(['ep:1:2']);
      expect(
        target.db.get<{ v: string }>("SELECT value AS v FROM settings WHERE key = 'tracking'")?.v,
      ).toContain('"gapsIncludeSpecials":true');
      // Re-importing does not duplicate aspects (merged by name).
      expect(tt.aspects('movie', true).filter((x) => x.name === 'Sound design')).toHaveLength(1);
    } finally {
      target.cleanup();
    }

    const csv = buildCsvExport(env.db, false);
    const lines = csv.split(/\r?\n/);
    const header = (lines[0] ?? '').split(',');
    expect(header).toContain(`aspect: ${asp.name}`);
    expect(header.at(-1)).toBe('aspect: Sound design');
    const row = (lines.find((l) => l.includes('Arrival')) ?? '').split(',');
    expect(row.at(-1)).toBe('5'); // 10 on the stored scale → 5 stars
  });

  it('a formatVersion 5 file (no pack24) still imports', () => {
    addItem(env, 'book', 'Old');
    const envl = buildJsonExport(env.db, '2.3.0', new Date('2025-03-10T00:00:00Z'));
    const old = JSON.parse(JSON.stringify(envl)) as { formatVersion: number; data: Record<string, unknown> };
    old.formatVersion = 5;
    delete old.data.pack24;
    const target = makeEnv();
    try {
      const importer = new ImportService(target.ctx, target.library);
      const p = importer.previewJson(JSON.stringify(old), 'old.json');
      expect(p.canApply).toBe(true);
      expect(p.incoming).toMatchObject({ highlights: 0, aspectRatings: 0 });
    } finally {
      target.cleanup();
    }
  });
});

/* ------------------------------------------------------------------ IPC handlers (files) */

describe('2.4 handlers: shortcut profile files', () => {
  async function handlersWith(openPath: string | null, savePath: string | null = null) {
    const { buildHandlers24 } = await import('../../src/main/ipc/handlers-24');
    return buildHandlers24({
      pack24: env.t,
      ctx: env.ctx,
      platform: {
        saveDialog: () => Promise.resolve(savePath),
        openDialog: () => Promise.resolve(openPath),
      },
      getExportDir: () => env.dir,
    });
  }

  it('export then import round-trips; cancel returns null', async () => {
    writeSettings(env.ctx.db(), {
      shortcuts: { profile: 'default', singleKeys: false, overrides: { 'new-item': ['Mod+Shift+A'] } },
    });
    const out = join(env.dir, 'keys.mpkeys');
    const exported = await (await handlersWith(null, out))['shortcuts:exportFile'](undefined);
    expect(exported?.fileLabel).toBe('keys.mpkeys');
    const imported = await (await handlersWith(out))['shortcuts:importFile'](undefined);
    expect(imported?.settings).toEqual({
      profile: 'default',
      singleKeys: false,
      overrides: expect.objectContaining({ 'new-item': ['Mod+Shift+A'] }),
    });
    expect(await (await handlersWith(null))['shortcuts:importFile'](undefined)).toBeNull();
  });

  it('refuses hostile or malformed files without applying anything', async () => {
    const cases: [string, string | Buffer][] = [
      ['not-json', '{ nope'],
      ['wrong-format', JSON.stringify({ format: 'other', version: 1, bindings: {} })],
      ['newer', JSON.stringify({ format: 'maybepile-keys', version: 99, bindings: {} })],
      ['array', '[]'],
      ['huge', `{"format":"maybepile-keys","version":1,"bindings":{},"pad":"${'x'.repeat(70 * 1024)}"}`],
    ];
    for (const [name, body] of cases) {
      const p = join(env.dir, `${name}.mpkeys`);
      writeFileSync(p, body);
      await expect((await handlersWith(p))['shortcuts:importFile'](undefined), name).rejects.toMatchObject({
        safe: { code: name === 'huge' ? 'TOO_LARGE' : 'VALIDATION' },
      });
    }
    const before = JSON.stringify(env.ctx.db().all('SELECT * FROM settings'));
    // Prototype keys, unknown commands and reserved keys are dropped with warnings; BOM tolerated.
    const p = join(env.dir, 'mixed.mpkeys');
    writeFileSync(
      p,
      `\uFEFF${JSON.stringify({
        format: 'maybepile-keys',
        version: 1,
        bindings: { __proto__: ['N'], 'no.such': ['Q'], 'new-item': ['Mod+C', 'Mod+Shift+J'] },
      })}`,
    );
    const r = await (await handlersWith(p))['shortcuts:importFile'](undefined);
    expect(r?.settings.overrides['new-item']).toEqual(['Mod+Shift+J']);
    expect(Object.hasOwn(r?.settings.overrides ?? {}, '__proto__')).toBe(false);
    expect(r?.warnings.length).toBeGreaterThanOrEqual(2);
    // Import is preview-only: settings in the database are unchanged.
    expect(JSON.stringify(env.ctx.db().all('SELECT * FROM settings'))).toBe(before);
  });

  it('a missing file is reported, not thrown as an internal error', async () => {
    await expect(
      (await handlersWith(join(env.dir, 'gone.mpkeys')))['shortcuts:importFile'](undefined),
    ).rejects.toMatchObject({ safe: { code: expect.stringMatching(/NOT_FOUND|VALIDATION|IO/) } });
  });
});

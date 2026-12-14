/**
 * Retakes the README screenshots (docs/screenshots/*.png) in the real, built app.
 *
 *   npm run build && node scripts/readme-screenshots.mjs
 *
 * It starts Electron with an empty, throwaway library, fills it through the app's own keyless
 * lookups (TVmaze, Open Library, Kitsu, Wikidata + Wikimedia Commons artwork), sets statuses,
 * progress, ratings and favourites through the normal bridge, then saves the screenshots.
 * Needs a network connection. Your own library is never touched.
 */
/* global window -- used inside page.evaluate callbacks, which run in the app window */
import { _electron as electron, expect } from '@playwright/test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const root = process.cwd();
const out = process.env.MP_SHOTS_OUT ?? join(root, 'docs', 'screenshots');
mkdirSync(out, { recursive: true });
const userData = mkdtempSync(join(tmpdir(), 'mp-readme-shots-'));

/**
 * The demo library. `match` picks the search hit (exact title, and year when given).
 * Progress: tv → episodes watched (counted across seasons from S1E1); book → pages; game → percent.
 */
const LIBRARY = [
  {
    type: 'tv',
    provider: 'tvmaze',
    query: 'Severance',
    year: 2022,
    status: 'in_progress',
    episodes: 12,
    upNext: true,
  },
  { type: 'tv', provider: 'tvmaze', query: 'Doctor Who', year: 2005, status: 'in_progress', episodes: 22 },
  {
    type: 'tv',
    provider: 'tvmaze',
    query: 'Hannibal',
    year: 2013,
    status: 'completed',
    rating: 10,
    favorite: true,
    waiting: 'season',
  },
  {
    type: 'tv',
    provider: 'tvmaze',
    query: 'Arcane',
    year: 2021,
    status: 'completed',
    rating: 9,
    favorite: true,
  },
  { type: 'tv', provider: 'tvmaze', query: 'The Walking Dead', year: 2010, status: 'on_hold', episodes: 40 },
  { type: 'anime', provider: 'kitsu', query: 'Cowboy Bebop', year: 1998, status: 'completed', rating: 10 },
  {
    type: 'anime',
    provider: 'kitsu',
    query: "Frieren: Beyond Journey's End",
    year: 2023,
    status: 'in_progress',
    episodes: 9,
  },
  { type: 'anime', provider: 'kitsu', query: 'Mob Psycho 100', year: 2016, status: 'planned' },
  { type: 'book', provider: 'openlibrary', query: 'The Hobbit', year: 1937, status: 'completed', rating: 8 },
  {
    type: 'book',
    provider: 'openlibrary',
    query: 'Project Hail Mary',
    year: 2021,
    status: 'in_progress',
    pages: 212,
  },
  { type: 'book', provider: 'openlibrary', query: 'Dune', year: 1965, status: 'planned', upNext: true },
  {
    type: 'movie',
    provider: 'wikidata',
    query: 'Casablanca',
    year: 1942,
    status: 'completed',
    rating: 10,
    favorite: true,
  },
  { type: 'movie', provider: 'wikidata', query: 'Metropolis', year: 1927, status: 'completed', rating: 8 },
  { type: 'movie', provider: 'wikidata', query: 'Charade', year: 1963, status: 'planned', upNext: true },
  {
    type: 'movie',
    provider: 'wikidata',
    query: 'The Cabinet of Dr. Caligari',
    year: 1920,
    status: 'planned',
  },
  { type: 'movie', provider: 'wikidata', query: 'Sherlock Jr.', year: 1924, status: 'planned' },
  { type: 'movie', provider: 'wikidata', query: 'The Gold Rush', year: 1925, status: 'planned' },
  // No key-free source has game covers, so these use "Use my own image" with the Steam store art.
  {
    type: 'game',
    provider: 'wikidata',
    query: 'Hollow Knight',
    year: 2017,
    status: 'in_progress',
    percent: 45,
    steam: 367520,
  },
  {
    type: 'game',
    provider: 'wikidata',
    query: 'Celeste',
    year: 2018,
    status: 'completed',
    rating: 9,
    steam: 504230,
  },
  { type: 'game', provider: 'wikidata', query: 'Hades', status: 'on_hold', percent: 30, steam: 1145360 },
  {
    type: 'game',
    provider: 'wikidata',
    query: 'Stardew Valley',
    year: 2016,
    status: 'planned',
    steam: 413150,
  },
];

const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;
env.MAYBEPILE_USER_DATA = userData;

// Game covers: the Steam store's portrait capsule, saved to the throwaway folder.
const covers = {};
for (const it of LIBRARY.filter((x) => x.steam)) {
  const url = `https://shared.cloudflare.steamstatic.com/store_item_assets/steam/apps/${it.steam}/library_600x900.jpg`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  covers[it.query] = join(userData, `cover-${it.steam}.jpg`);
  writeFileSync(covers[it.query], Buffer.from(await res.arrayBuffer()));
}

const app = await electron.launch({ args: [root], cwd: root, env });
try {
  // "Use my own image" opens a file picker; answer it with the next queued path instead.
  await app.evaluate(({ dialog }) => {
    globalThis.__mpPick = [];
    dialog.showOpenDialog = async () => {
      const p = globalThis.__mpPick.shift();
      return { canceled: !p, filePaths: p ? [p] : [] };
    };
  });
  const page = await app.firstWindow();
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.waitForSelector('h1, [role="dialog"]');

  // First run: skip the welcome and switch to Full mode, as a new user would.
  const welcome = page.getByRole('dialog', { name: /Welcome to Maybe Pile/ });
  await welcome.getByRole('button', { name: 'Skip' }).click();
  await page.evaluate(() => (window.location.hash = '#/settings/interface'));
  const full = page.getByRole('radio', { name: /^Full/ });
  await full.click();
  await expect(full).toBeChecked();

  const log = await page.evaluate(async (library) => {
    const api = window.maybePile;
    const must = (r, what) => {
      if (!r || !r.ok) throw new Error(`${what}: ${JSON.stringify(r?.error ?? r)}`);
      return r.value;
    };
    const lines = [];
    const ids = {};
    for (const it of library) {
      const hits = must(
        await api.providers.search({ providerId: it.provider, type: it.type, query: it.query, year: null }),
        `search ${it.query}`,
      );
      const norm = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
      const hit =
        hits.find((h) => norm(h.title) === norm(it.query) && (it.year == null || h.year === it.year)) ??
        hits.find((h) => norm(h.title) === norm(it.query)) ??
        hits[0];
      if (!hit) {
        lines.push(`MISSING ${it.query}`);
        continue;
      }
      const preview = must(await api.providers.preview(hit.ref), `preview ${it.query}`);
      const created = must(
        await api.providers.importPreviewed({
          previewToken: preview.token,
          status: 'planned',
          tags: [],
          allowDuplicate: false,
        }),
        `import ${it.query}`,
      );
      const id = created.item?.id ?? created.id;
      ids[it.query] = id;
      lines.push(`${it.query} (${hit.year}) -> ${hit.ref.id} art=${preview.hasArtwork}`);

      if (it.episodes) {
        const d = must(await api.items.get({ id }), 'get');
        const eps = d.seasons
          .slice()
          .sort((a, b) => a.number - b.number)
          .filter((s) => s.number > 0)
          .flatMap((s) => s.episodes.slice().sort((a, b) => a.number - b.number))
          .slice(0, it.episodes)
          .map((e) => e.id);
        if (eps.length)
          must(
            await api.progress.toggleEpisodes({ itemId: id, episodeIds: eps, watched: true, scope: 'upTo' }),
            'eps',
          );
      }
      if (it.pages)
        must(
          await api.progress.add({
            itemId: id,
            entry: { kind: 'pages', value: it.pages },
            occurredAt: null,
            note: null,
          }),
          'pages',
        );
      if (it.percent)
        must(
          await api.progress.add({
            itemId: id,
            entry: { kind: 'percent', value: it.percent },
            occurredAt: null,
            note: null,
          }),
          'pct',
        );
      const cur = must(await api.items.get({ id }), 'get').status;
      if (it.status !== cur)
        must(
          await api.items.setStatus({
            id,
            status: it.status,
            startNewPass: false,
            clearDateCompleted: false,
            fillRemaining: true,
          }),
          `status ${it.query}`,
        );
      if (it.rating) must(await api.items.setRating({ id, rating: it.rating }), 'rating');
      if (it.favorite) must(await api.favorites.set({ ids: [id], favorite: true }), 'fav');
      if (it.waiting)
        must(await api.waiting.set({ itemId: id, kind: it.waiting, expectedDate: null }), 'waiting');
      if (it.upNext) must(await api.items.setUpNext({ id, queued: true }), 'upnext');
    }
    // Covers for items whose lookup had none (Wikimedia Commons posters for the old films, etc.).
    const all = Object.values(ids);
    const bulk = await api.artwork.bulkAutoPick({ itemIds: all, slots: null });
    lines.push(`bulkAutoPick: ${JSON.stringify(bulk.ok ? bulk.value : bulk.error).slice(0, 400)}`);
    // Commons asks for a slow pace; retry the misses one at a time.
    const steam = new Set(library.filter((x) => x.steam).map((x) => ids[x.query]));
    for (const id of all.filter((x) => !steam.has(x))) {
      for (let attempt = 0; attempt < 3; attempt++) {
        const d = must(await api.items.get({ id }), 'get');
        if (d.artwork) break;
        await new Promise((r) => setTimeout(r, 2500));
        await api.artwork.autoPick({ itemId: id, slots: null });
        if (attempt === 2) lines.push(`no cover: ${d.title}`);
      }
    }
    return { lines, ids };
  }, LIBRARY);
  console.log(log.lines.join('\n'));
  for (const [title, file] of Object.entries(covers)) {
    await app.evaluate((_e, f) => globalThis.__mpPick.push(f), file);
    const r = await page.evaluate(
      (id) => window.maybePile.artwork.chooseLocal({ itemId: id }),
      log.ids[title],
    );
    if (!r.ok) throw new Error(`cover ${title}: ${JSON.stringify(r.error)}`);
  }

  /** Applies settings through the real bridge, then reloads so the app reads them fresh. */
  async function configure(patch) {
    await page.evaluate(async (p) => {
      const api = window.maybePile;
      const cur = await api.settings.get();
      const next = {};
      for (const [k, v] of Object.entries(p))
        next[k] = typeof v === 'object' && v !== null ? { ...cur.value[k], ...v } : v;
      await api.settings.update(next);
    }, patch);
    await page.reload();
    await page.waitForSelector('h1');
  }
  async function go(hash, heading) {
    await page.evaluate((h) => (window.location.hash = h), hash);
    await expect(page.getByRole('heading', { level: 1, name: heading }).first()).toBeVisible();
    await page.waitForTimeout(800); // entrance animations and cover fade-in
  }
  const shot = (name) => page.screenshot({ path: join(out, `${name}.png`) });

  await configure({
    activeThemeId: 'pile-light',
    libraryView: 'grid',
    interface: { density: 'normal', cornerStyle: 'slight', simpleOfferDismissed: true },
  });

  await go('#/dashboard', 'Dashboard');
  await shot('home');

  await go('#/library', 'Library');
  await shot('library-grid');
  await page
    .getByRole('link', { name: /Cowboy Bebop/ })
    .first()
    .focus();
  await page.keyboard.press('Space');
  await expect(page.locator('aside.quick-look')).toBeVisible();
  await page.waitForTimeout(500);
  await shot('quick-look');
  await page.keyboard.press('Escape');

  await page
    .getByRole('link', { name: /Hannibal/ })
    .first()
    .click();
  await expect(page.getByRole('heading', { level: 1, name: 'Hannibal' })).toBeVisible();
  await page.waitForTimeout(800);
  await shot('item');

  await go('#/weekend', /weekend/i);
  await page.getByLabel('Hours in total').fill('8');
  await page.getByRole('button', { name: 'Plan it' }).click();
  await expect(page.locator('section.card[aria-live="polite"] h2')).toBeVisible();
  await page.waitForTimeout(800);
  await shot('weekend');

  await go('#/settings/appearance', 'Settings');
  await shot('appearance');

  await configure({
    activeThemeId: 'pile-dark',
    libraryView: 'list',
    interface: { density: 'compact', cornerStyle: 'square' },
  });
  await go('#/library', 'Library');
  await shot('library-compact-dark');

  console.log(`Saved to ${out}`);
} finally {
  await app.close();
  rmSync(userData, { recursive: true, force: true });
}

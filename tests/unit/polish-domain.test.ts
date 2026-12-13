/** 2.3 Polish Pack — pure domain rules (§3). */
import { describe, expect, it } from 'vitest';
import {
  externalIdForLink,
  isValidIsbn,
  looksLikeUrl,
  parsePastedLink,
  providerForLink,
  slugToTitle,
} from '../../src/domain/paste-link';
import { estimateFinishBy } from '../../src/domain/finish-by';
import { isLeapYear, matchingMonthDays, onThisDay, type DayEntry } from '../../src/domain/on-this-day';
import { planWeekend, type PlanCandidate } from '../../src/domain/weekend-plan';
import {
  checkInProgressLimit,
  compareVersions,
  detectNewContent,
  dropPenalty,
  parseChangelog,
  pushRecentSearch,
  ratingForKey,
  whatsNewToShow,
} from '../../src/domain/polish';
import {
  buildMarkdownExport,
  frontMatter,
  sanitizeFileName,
  uniqueNames,
  yamlString,
  type MdItem,
  type MdOptions,
} from '../../src/domain/markdown-export';

/* ------------------------------------------------------------------ §3.1 */
describe('§3.1 paste a link', () => {
  const ok = (u: string) => {
    const r = parsePastedLink(u);
    if (!r.ok) throw new Error(`expected ok for ${u}: ${r.message}`);
    return r;
  };
  it('recognizes each allowlisted pattern', () => {
    expect(ok('https://www.imdb.com/title/tt0111161/?ref_=fn_al_tt_1')).toMatchObject({
      source: 'imdb',
      id: 'tt0111161',
      type: null,
      canonical: 'https://www.imdb.com/title/tt0111161/',
    });
    expect(ok('https://m.imdb.com/title/tt0903747/reference').id).toBe('tt0903747');
    expect(ok('https://store.steampowered.com/app/620/Portal_2/?utm_source=x')).toMatchObject({
      source: 'steam',
      id: '620',
      type: 'game',
      titleHint: 'Portal 2',
    });
    expect(ok('https://anilist.co/anime/1/Cowboy-Bebop/')).toMatchObject({
      source: 'anilist',
      id: '1',
      type: 'anime',
    });
    expect(ok('https://myanimelist.net/anime/5114/Fullmetal_Alchemist__Brotherhood')).toMatchObject({
      source: 'mal',
      id: '5114',
    });
    expect(ok('https://kitsu.app/anime/1')).toMatchObject({ source: 'kitsu', hintOnly: false });
    expect(ok('https://kitsu.io/anime/cowboy-bebop')).toMatchObject({
      hintOnly: true,
      titleHint: 'cowboy bebop',
    });
    expect(ok('https://openlibrary.org/works/OL45883W/Fantastic_Mr._Fox')).toMatchObject({
      source: 'openlibrary-work',
      id: 'OL45883W',
      type: 'book',
    });
    expect(ok('https://openlibrary.org/books/OL7353617M').source).toBe('openlibrary-edition');
    expect(ok('https://openlibrary.org/isbn/978-0-14-032872-1')).toMatchObject({
      source: 'openlibrary-isbn',
      id: '9780140328721',
    });
    expect(ok('https://www.themoviedb.org/tv/1396-breaking-bad?language=de')).toMatchObject({
      source: 'tmdb',
      id: '1396',
      type: 'tv',
      titleHint: 'breaking bad',
    });
    expect(ok('http://www.themoviedb.org/movie/550').canonical).toBe('https://www.themoviedb.org/movie/550');
    expect(ok('www.imdb.com/title/tt0111161/').id).toBe('tt0111161');
  });
  it('treats Goodreads as a labeled title hint only', () => {
    const r = ok('https://www.goodreads.com/book/show/5907.The_Hobbit');
    expect(r).toMatchObject({ source: 'goodreads', hintOnly: true, titleHint: 'The Hobbit' });
    expect(providerForLink(r).providerId).toBeNull();
    expect(externalIdForLink(r)).toBeNull();
  });
  it('rejects lookalike hosts, other schemes, credentials, ports and overlong input', () => {
    for (const u of [
      'https://imdb.com.evil.example/title/tt0111161/',
      'https://evilimdb.com/title/tt0111161/',
      'https://www.imdb.com@evil.example/title/tt0111161/',
      'javascript:alert(1)',
      'file:///etc/passwd',
      'ftp://www.imdb.com/title/tt0111161/',
      'https://user:pw@www.imdb.com/title/tt0111161/',
      'https://www.imdb.com:8443/title/tt0111161/',
      `https://www.imdb.com/title/tt0111161/?q=${'a'.repeat(3000)}`,
    ]) {
      expect(parsePastedLink(u).ok, u).toBe(false);
    }
    expect(parsePastedLink('https://www.imdb.com@evil.example/x')).toMatchObject({
      ok: false,
      reason: 'credentials',
    });
  });
  it('rejects malformed ids and non-title paths', () => {
    for (const u of [
      'https://www.imdb.com/name/nm0000151/',
      'https://www.imdb.com/title/tt12/',
      'https://store.steampowered.com/bundle/123/',
      'https://anilist.co/manga/30013',
      'https://openlibrary.org/isbn/9780140328722',
      'https://www.themoviedb.org/person/287',
      'https://www.goodreads.com/author/show/656983',
    ])
      expect(parsePastedLink(u).ok, u).toBe(false);
  });
  it('maps ids for duplicate detection', () => {
    expect(externalIdForLink(ok('https://openlibrary.org/isbn/0140328726'))).toEqual({
      kind: 'isbn10',
      value: '0140328726',
    });
    expect(externalIdForLink(ok('https://www.imdb.com/title/tt0111161/'))).toEqual({
      kind: 'imdb',
      value: 'tt0111161',
    });
    expect(providerForLink(ok('https://www.themoviedb.org/movie/550')).needs).toBe('tmdb-key');
  });
  it('has helpers for slugs, ISBNs and URL detection', () => {
    expect(slugToTitle('123-the-matrix')).toBe('the matrix');
    expect(slugToTitle('---')).toBeNull();
    expect(isValidIsbn('0-306-40615-2')).toBe(true);
    expect(isValidIsbn('0306406153')).toBe(false);
    expect(looksLikeUrl('https://x.org/a')).toBe(true);
    expect(looksLikeUrl('the matrix')).toBe(false);
  });
});

/* ------------------------------------------------------------------ §3.8 */
describe('§3.8 finish-by estimate', () => {
  const today = '2026-03-31';
  it('returns a range with a confidence label from a steady pace', () => {
    const points = Array.from({ length: 10 }, (_, i) => ({
      date: `2026-03-${String(10 + i * 2).padStart(2, '0')}`,
      amount: 2,
    }));
    const r = estimateFinishBy({ today, unit: 'episodes', points, remaining: 20 });
    expect(r.kind).toBe('estimate');
    if (r.kind !== 'estimate') return;
    expect(r.confidence).toBe('high');
    expect(r.earliest <= r.likely && r.likely <= r.latest).toBe(true);
    // 20 episodes over 22 days => ~0.91/day => ~22 days
    expect(r.likely).toBe('2026-04-22');
  });
  it('never invents precision', () => {
    expect(estimateFinishBy({ today, unit: 'pages', points: [], remaining: 100 })).toEqual({
      kind: 'not-enough-data',
      reason: 'no-recent-progress',
    });
    expect(
      estimateFinishBy({ today, unit: 'pages', points: [{ date: today, amount: 50 }], remaining: 100 }),
    ).toMatchObject({
      reason: 'too-few-days',
    });
    expect(
      estimateFinishBy({ today, unit: 'pages', points: [{ date: today, amount: 5 }], remaining: null }),
    ).toMatchObject({
      reason: 'unknown-total',
    });
    expect(estimateFinishBy({ today, unit: 'pages', points: [], remaining: 0 })).toEqual({ kind: 'done' });
  });
  it('ignores progress outside the window and zero amounts', () => {
    const r = estimateFinishBy({
      today,
      unit: 'pages',
      points: [
        { date: '2025-12-01', amount: 500 },
        { date: '2026-03-30', amount: 0 },
        { date: '2026-03-31', amount: 10 },
      ],
      remaining: 10,
    });
    expect(r).toMatchObject({ kind: 'not-enough-data', reason: 'too-few-days' });
  });
  it('treats a burst as at least a week of pace (low confidence, wide range)', () => {
    const r = estimateFinishBy({
      today,
      unit: 'hours',
      points: [
        { date: '2026-03-30', amount: 7 },
        { date: '2026-03-31', amount: 7 },
      ],
      remaining: 14,
    });
    expect(r).toMatchObject({ kind: 'estimate', confidence: 'low', pacePerDay: 2, likely: '2026-04-07' });
  });
  it('is calendar-day based across DST changes', () => {
    const r = estimateFinishBy({
      today: '2026-03-07',
      unit: 'episodes',
      points: [
        { date: '2026-03-01', amount: 7 },
        { date: '2026-03-04', amount: 7 },
      ],
      remaining: 7,
    });
    // 14 over the 7-day minimum span = 2/day; 7 left => 3.5 => finishes on day 4
    expect(r.kind === 'estimate' && r.likely).toBe('2026-03-11');
  });
  it('reports glacial paces as not enough data', () => {
    const r = estimateFinishBy({
      today,
      unit: 'pages',
      points: [
        { date: '2026-03-02', amount: 1 },
        { date: '2026-03-31', amount: 1 },
      ],
      remaining: 100_000,
    });
    expect(r.kind).toBe('not-enough-data');
  });
});

/* ------------------------------------------------------------------ §3.9 */
describe('§3.9 on this day', () => {
  const e = (date: string, kind: DayEntry['kind'] = 'finished', itemId = date, runNumber = 1): DayEntry => ({
    itemId,
    title: `T ${itemId}`,
    type: 'movie',
    kind,
    date,
    runNumber,
    thumbUrl: null,
    adult: false,
  });
  it('groups earlier years, newest first, excluding this year', () => {
    const g = onThisDay(
      [e('2024-05-01'), e('2020-05-01', 'started'), e('2026-05-01'), e('2024-05-02')],
      '2026-05-01',
    );
    expect(g.map((x) => [x.year, x.yearsAgo])).toEqual([
      [2024, 2],
      [2020, 6],
    ]);
  });
  it('shows Feb 29 entries on Feb 28 in non-leap years', () => {
    expect(isLeapYear(2028)).toBe(true);
    expect(isLeapYear(2100)).toBe(false);
    expect(matchingMonthDays('2027-02-28')).toEqual(['02-28', '02-29']);
    expect(matchingMonthDays('2028-02-28')).toEqual(['02-28']);
    expect(onThisDay([e('2024-02-29')], '2027-02-28')).toHaveLength(1);
    expect(onThisDay([e('2024-02-29')], '2028-02-29')).toHaveLength(1);
    expect(onThisDay([e('2024-02-29')], '2028-02-28')).toHaveLength(0);
  });
  it('de-duplicates the same date from item and run rows; keeps separate runs on other dates', () => {
    const g = onThisDay(
      [
        e('2022-07-04', 'finished', 'a', 1),
        e('2022-07-04', 'finished', 'a', 1),
        e('2023-07-04', 'finished', 'a', 2),
      ],
      '2026-07-04',
    );
    expect(g.flatMap((x) => x.entries)).toHaveLength(2);
  });
  it('is empty with no history', () => {
    expect(onThisDay([], '2026-01-01')).toEqual([]);
  });
});

/* ------------------------------------------------------------------ §3.11 weekend */
describe('§3.11 plan my weekend', () => {
  const c = (id: string, minutes: number | null, upNextPos: number | null = null): PlanCandidate => ({
    id,
    title: id,
    type: 'movie',
    minutes,
    upNextPos,
  });
  const pool = [c('a', 120), c('b', 90), c('c', 60), c('d', 45), c('e', 200), c('f', null)];
  it('fits within the budget and excludes unknown estimates', () => {
    const p = planWeekend(pool, [{ label: 'Total', minutes: 240 }], 1);
    expect(p.usedMinutes).toBeLessThanOrEqual(240);
    expect(p.usedMinutes).toBeGreaterThanOrEqual(225);
    expect(p.excludedUnknown).toBe(1);
  });
  it('is deterministic per seed and re-rolls can differ', () => {
    const a = planWeekend(pool, [{ label: 'T', minutes: 240 }], 7);
    const b = planWeekend(pool, [{ label: 'T', minutes: 240 }], 7);
    expect(a).toEqual(b);
    const equal = ['p', 'q', 'r', 's', 't'].map((id) => c(id, 60));
    const seen = new Set(
      Array.from({ length: 20 }, (_, s) =>
        planWeekend(equal, [{ label: 'T', minutes: 120 }], s)
          .blocks[0]!.items.map((i) => i.id)
          .sort()
          .join(),
      ),
    );
    expect(seen.size).toBeGreaterThan(1);
  });
  it('never splits an item across per-day blocks', () => {
    const p = planWeekend(
      pool,
      [
        { label: 'Sat', minutes: 100 },
        { label: 'Sun', minutes: 100 },
      ],
      3,
    );
    for (const b of p.blocks) expect(b.usedMinutes).toBeLessThanOrEqual(b.budgetMinutes);
    const ids = p.blocks.flatMap((b) => b.items.map((i) => i.id));
    expect(new Set(ids).size).toBe(ids.length);
    expect(p.tooLong).toBe(2);
  });
  it('handles empty pools and zero budgets', () => {
    expect(planWeekend([], [{ label: 'T', minutes: 120 }], 1).usedMinutes).toBe(0);
    expect(planWeekend(pool, [{ label: 'T', minutes: 0 }], 1).usedMinutes).toBe(0);
  });
});

/* ------------------------------------------------------------------ §3.5 / 3.6 / 3.7 / 3.4 / 3.11 */
describe('§3.5 in-progress soft limits', () => {
  it('warns only beyond the limit and never for already started items', () => {
    expect(checkInProgressLimit({}, 'game', 9, false)).toBeNull();
    expect(checkInProgressLimit({ game: null }, 'game', 9, false)).toBeNull();
    expect(checkInProgressLimit({ game: 3 }, 'game', 2, false)).toMatchObject({
      exceeded: false,
      current: 2,
    });
    expect(checkInProgressLimit({ game: 3 }, 'game', 3, false)).toMatchObject({
      exceeded: true,
      current: 3,
      limit: 3,
    });
    expect(checkInProgressLimit({ game: 3 }, 'game', 4, true)).toMatchObject({ exceeded: false, current: 3 });
  });
});

describe('§3.7 new content detection', () => {
  const base = { seasons: 2, episodes: 20, latestDate: '2025-06-01', releaseDate: '2020' };
  it('finds new seasons, episodes and dates', () => {
    expect(detectNewContent(base, { ...base, seasons: 3, episodes: 30 }, '2026-01-01')).toEqual({
      found: true,
      summary: '1 new season',
    });
    expect(detectNewContent(base, { ...base, episodes: 22 }, '2026-01-01').summary).toBe('2 new episodes');
    expect(detectNewContent(base, { ...base, latestDate: '2026-09-01' }, '2026-01-01').summary).toBe(
      'next date 2026-09-01',
    );
    expect(detectNewContent(base, { ...base, releaseDate: '2027-03' }, '2026-01-01').summary).toBe(
      'release date now 2027-03',
    );
  });
  it('reports nothing when nothing changed or data shrank', () => {
    expect(detectNewContent(base, base, '2026-01-01').found).toBe(false);
    expect(detectNewContent(base, { ...base, seasons: 1, episodes: 10 }, '2026-01-01').found).toBe(false);
  });
});

describe('§3.6 drop-reason recommendation signal', () => {
  it('is a weak, capped penalty that ignores technical reasons', () => {
    const f = ['genre:rpg', 'creator:x'];
    expect(dropPenalty(f, [])).toBe(0);
    expect(dropPenalty(f, [{ features: f, reasonKeys: ['didnt-run-well'] }])).toBe(0);
    expect(dropPenalty(f, [{ features: f, reasonKeys: ['not-for-me'] }])).toBe(0.25);
    expect(
      dropPenalty(
        f,
        Array.from({ length: 5 }, () => ({ features: f, reasonKeys: ['not-for-me'] })),
      ),
    ).toBe(0.3);
    expect(dropPenalty(f, [{ features: f, reasonKeys: [] }])).toBe(0);
  });
});

describe('§3.4 number-key rating', () => {
  it('maps digits to the 5-star scale (stored 1–10) and 0 clears', () => {
    expect(ratingForKey('Digit5', false)).toEqual({ rating: 10 });
    expect(ratingForKey('Numpad1', false)).toEqual({ rating: 2 });
    expect(ratingForKey('Digit3', true)).toEqual({ rating: 5 });
    expect(ratingForKey('Digit0', false)).toEqual({ rating: null });
    expect(ratingForKey('Digit6', false)).toBeNull();
    expect(ratingForKey('KeyA', false)).toBeNull();
  });
});

describe('§3.11 recent searches and What’s new', () => {
  it('caps, de-duplicates case-insensitively and ignores tiny queries', () => {
    let l: string[] = [];
    for (let i = 0; i < 15; i++) l = pushRecentSearch(l, `query ${i}`);
    expect(l).toHaveLength(10);
    expect(l[0]).toBe('query 14');
    expect(pushRecentSearch(['Dune'], 'dune')).toEqual(['dune']);
    expect(pushRecentSearch(['Dune'], 'a')).toEqual(['Dune']);
  });
  const md = `# Changelog\n\n## 2.3.0 — Polish Pack (2026-12-01)\n\n- New\n\n## 2.1.1 (2026-11-26)\n\n- Fix\n\n## 2.1.0 — Notifications\n\n- A\n`;
  it('parses the bundled changelog', () => {
    const s = parseChangelog(md);
    expect(s.map((x) => x.version)).toEqual(['2.3.0', '2.1.1', '2.1.0']);
    expect(s[0]?.title).toBe('Polish Pack (2026-12-01)');
  });
  it('shows only after an update, only newer sections, and respects "Don’t show again"', () => {
    const s = parseChangelog(md);
    expect(whatsNewToShow(s, '2.3.0', null, false)).toEqual([]);
    expect(whatsNewToShow(s, '2.3.0', '2.3.0', false)).toEqual([]);
    expect(whatsNewToShow(s, '2.3.0', '2.1.0', true)).toEqual([]);
    expect(whatsNewToShow(s, '2.3.0', '2.1.0', false).map((x) => x.version)).toEqual(['2.3.0', '2.1.1']);
    expect(compareVersions('2.10.0', '2.9.9')).toBeGreaterThan(0);
  });
});

/* ------------------------------------------------------------------ §3.10 */
describe('§3.10 Markdown export', () => {
  const item = (title: string, extra: Partial<MdItem> = {}): MdItem => ({
    id: `id-${title.length}`,
    type: 'movie',
    title,
    status: 'completed',
    rating: 7,
    dateAdded: '2026-01-01',
    dateStarted: null,
    dateCompleted: '2026-02-01',
    releaseDate: '1999',
    tags: ['a: b', '#tag'],
    moods: [],
    lists: [],
    externalIds: [{ kind: 'imdb', value: 'tt0133093' }],
    progress: 'Done',
    favorite: false,
    notes: '# not a heading\nline',
    notesSpoiler: true,
    journal: [{ date: '2026-02-01', body: 'spoilery', spoiler: true }],
    loans: ['Lent to Sam'],
    pricePaid: '$5',
    recommendedBy: ['Sam'],
    coverFile: null,
    ...extra,
  });
  const opts: MdOptions = {
    layout: 'per-item',
    includeNotes: true,
    includeJournal: true,
    includeSpoilers: false,
    includePrivate: false,
  };

  it('sanitizes hostile and Windows-reserved names', () => {
    expect(sanitizeFileName('CON')).toBe('_CON');
    expect(sanitizeFileName('lpt1.txt')).toBe('_lpt1.txt');
    expect(sanitizeFileName('a<b>c:d"e/f\\g|h?i*j')).toBe('a-b-c-d-e-f-g-h-i-j');
    expect(sanitizeFileName('trailing. . ')).toBe('trailing');
    expect(sanitizeFileName('...')).toBe('untitled');
    expect(sanitizeFileName('line\nbreak\u0000')).toBe('line-break-');
    expect(new TextEncoder().encode(sanitizeFileName('漢'.repeat(200))).length).toBeLessThanOrEqual(120);
    expect(sanitizeFileName('Café')).toBe('Café');
  });
  it('resolves case-insensitive collisions against existing files', () => {
    expect(uniqueNames(['Dune', 'dune', 'DUNE'], '.md', ['dune.md'])).toEqual([
      'Dune (2).md',
      'dune (3).md',
      'DUNE (4).md',
    ]);
  });
  it('escapes YAML so hostile titles round-trip as data', () => {
    const hostile = 'Title: "quoted" \\ back\nnew line # hash & *star !bang - ? \u0007';
    const y = yamlString(hostile);
    // A double-quoted YAML scalar uses JSON-compatible escapes, so JSON.parse is a faithful decoder.
    expect(JSON.parse(y)).toBe(hostile);
    const fm = frontMatter(item(hostile), opts);
    expect(fm.startsWith('---\n') && fm.endsWith('---\n')).toBe(true);
    expect(fm.split('\n').filter((l) => l.startsWith('title: '))).toHaveLength(1);
    const title = fm
      .split('\n')
      .find((l) => l.startsWith('title: '))!
      .slice(7);
    expect(JSON.parse(title)).toBe(hostile);
  });
  it('excludes spoilers and private data unless opted in', () => {
    const [f] = buildMarkdownExport([item('Matrix')], opts);
    expect(f!.path).toBe('Movies/Matrix.md');
    expect(f!.content).not.toContain('spoilery');
    expect(f!.content).not.toContain('not a heading');
    expect(f!.content).not.toContain('Sam');
    const [g] = buildMarkdownExport([item('Matrix')], {
      ...opts,
      includeSpoilers: true,
      includePrivate: true,
    });
    expect(g!.content).toContain('spoilery');
    expect(g!.content).toContain('\\# not a heading');
    expect(g!.content).toContain('recommended_by:');
  });
  it('2.4: highlights are exported only when opted in, and spoiler highlights only with spoilers', () => {
    const it2 = item('Piranesi', {
      highlights: [
        { text: 'The Beauty of the House\nis immeasurable', location: 'Page 5', spoiler: false },
        { text: 'The Other is', location: null, spoiler: true },
      ],
    });
    const [off] = buildMarkdownExport([it2], opts);
    expect(off!.content).not.toContain('Highlights');
    const [on] = buildMarkdownExport([it2], { ...opts, includeHighlights: true });
    expect(on!.content).toContain('## Highlights');
    expect(on!.content).toContain('> The Beauty of the House\n> is immeasurable\n>\n> — Page 5');
    expect(on!.content).not.toContain('The Other is');
    const [all] = buildMarkdownExport([it2], { ...opts, includeHighlights: true, includeSpoilers: true });
    expect(all!.content).toContain('> The Other is');
  });
  it('builds one folder per type, or one combined file, without colliding', () => {
    const files = buildMarkdownExport(
      [item('A'), item('a'), { ...item('Game'), type: 'game' }],
      opts,
      new Map([['Movies', ['A.md']]]),
    );
    expect(files.map((f) => f.path)).toEqual(['Movies/A (2).md', 'Movies/a (3).md', 'Games/Game.md']);
    const combined = buildMarkdownExport([item('A'), item('B')], { ...opts, layout: 'combined' });
    expect(combined).toHaveLength(1);
    expect(combined[0]!.content).toContain('## A');
  });
  it('handles large exports', () => {
    const many = Array.from({ length: 5000 }, (_, i) => item(`Same title`, { id: `x${i}` }));
    const files = buildMarkdownExport(many, opts);
    expect(new Set(files.map((f) => f.path.toLowerCase())).size).toBe(5000);
  });
});

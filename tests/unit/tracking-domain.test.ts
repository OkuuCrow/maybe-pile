/**
 * Expansion Pack 3 pure logic: resume point, sub-ratings, gaps, tags, shortcuts, airing.
 * Golden vectors (tests/golden/*.json) are shared with the Android port.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  adjustResume,
  currentResume,
  formatResume,
  parseResumeInput,
  resumeProgress,
  resumeStatusSuggestion,
  resumeSummary,
  spokenResume,
} from '../../src/domain/resume-point';
import { aspectAverage, aspectAverages, aspectSuggestion, suggestionText } from '../../src/domain/aspects';
import { airedBefore, findEpisodeGaps, findSeriesGaps, type GapSeason } from '../../src/domain/gaps';
import {
  canonicalTag,
  checkTagName,
  cleanTagName,
  planRename,
  previewMerge,
  rankSuggestions,
} from '../../src/domain/tag-manager';
import { tagKey } from '../../src/domain/normalize';
import {
  COMMANDS,
  DEFAULT_SHORTCUT_SETTINGS,
  allConflicts,
  applyBinding,
  buildKeysFile,
  checkBinding,
  chordFromEvent,
  displayBinding,
  findConflicts,
  formatChord,
  isSingleKey,
  normalizeBinding,
  parseKeysFile,
  resetCommand,
  resolveBindings,
  toAccelerator,
} from '../../src/domain/shortcuts';
import {
  airingIcs,
  hasAired,
  inRange,
  localDateOf,
  mergeSources,
  relativeLabel,
  spokenWhen,
  timeLabel,
  toUtcIso,
  weekDates,
  type AiringRow,
} from '../../src/domain/airing';

const golden = <T>(name: string): T =>
  JSON.parse(readFileSync(join(__dirname, '..', 'golden', `${name}.json`), 'utf8')) as T;

/* ------------------------------------------------------------------ §4 resume point */

describe('resume point (golden vectors)', () => {
  const g = golden<{
    parse: { input: string; seconds?: number; error?: boolean }[];
    format: { seconds: number; text: string }[];
    progress: {
      seconds: number;
      runtimeMinutes: number | null;
      percent: number | null;
      remainingSeconds: number | null;
      beyondRuntime: boolean;
    }[];
    suggest: { status: 'planned'; seconds: number; suggested: string | null }[];
  }>('resume-point');

  it.each(g.parse)('parses "$input"', (c) => {
    const r = parseResumeInput(c.input);
    if (c.error) expect(r.ok).toBe(false);
    else expect(r).toEqual({ ok: true, seconds: c.seconds });
  });
  it.each(g.format)('formats $seconds', (c) => expect(formatResume(c.seconds)).toBe(c.text));
  it.each(g.progress)('progress $seconds / $runtimeMinutes min', (c) => {
    const p = resumeProgress(c.seconds, c.runtimeMinutes);
    expect({
      percent: p.percent,
      remainingSeconds: p.remainingSeconds,
      beyondRuntime: p.beyondRuntime,
    }).toEqual({
      percent: c.percent,
      remainingSeconds: c.remainingSeconds,
      beyondRuntime: c.beyondRuntime,
    });
  });
  it.each(g.suggest)('suggests for $status at $seconds', (c) =>
    expect(resumeStatusSuggestion(c.status, c.seconds)).toBe(c.suggested),
  );
});

describe('resume point helpers', () => {
  it('summary text and spoken form', () => {
    expect(resumeSummary(resumeProgress(4350, 125))).toBe('Paused at 1:12:30 — 58%');
    expect(resumeSummary(resumeProgress(4350, null))).toBe('Paused at 1:12:30');
    expect(spokenResume(4350)).toBe('1 hour 12 minutes 30 seconds');
    expect(spokenResume(0)).toBe('0 seconds');
    expect(spokenResume(61)).toBe('1 minute 1 second');
  });
  it('quick adjust clamps to 0 … 24 h', () => {
    expect(adjustResume(60, -5)).toBe(0);
    expect(adjustResume(86_000, 15)).toBe(86_400);
    expect(adjustResume(600, 5)).toBe(900);
  });
  it('current resume: latest wins, null clears, a later viewing clears', () => {
    const ev = [
      { value: 600, at: '2026-01-01T10:00:00Z', seq: 1 },
      { value: 1200, at: '2026-01-02T10:00:00Z', seq: 2 },
    ];
    expect(currentResume(ev, null)).toBe(1200);
    expect(currentResume([...ev, { value: null, at: '2026-01-03T10:00:00Z', seq: 3 }], null)).toBeNull();
    expect(currentResume(ev, '2026-01-05T00:00:00Z')).toBeNull();
    expect(currentResume(ev, '2026-01-01T00:00:00Z')).toBe(1200);
    // Same timestamp: insertion order breaks the tie.
    expect(
      currentResume(
        [
          { value: 5, at: 'x', seq: 2 },
          { value: 9, at: 'x', seq: 1 },
        ],
        null,
      ),
    ).toBe(5);
    expect(currentResume([], null)).toBeNull();
  });
});

/* ------------------------------------------------------------------ §1 sub-ratings */

describe('sub-rating aggregation (golden vectors)', () => {
  const g = golden<{
    cases: { values: (number | null)[]; average: number | null; suggestion: number | null }[];
  }>('aspects');
  it.each(g.cases)('values $values', (c) => {
    const avg = aspectAverage(c.values);
    if (c.average === null) expect(avg).toBeNull();
    else expect(avg).toBeCloseTo(c.average, 10);
    expect(aspectSuggestion(c.values)).toBe(c.suggestion);
  });
  it('suggestion text uses the star scale', () => {
    expect(suggestionText([8, 9])).toBe('Average of your aspects: 4.3 stars');
    expect(suggestionText([8, 8])).toBe('Average of your aspects: 4 stars');
    expect(suggestionText([8])).toBeNull();
  });
  it('per-group averages ignore invalid values and never divide by zero', () => {
    const m = aspectAverages([
      { group: 'movie', aspectId: 'a', value: 8 },
      { group: 'movie', aspectId: 'a', value: 6 },
      { group: 'movie', aspectId: 'b', value: 0 },
      { group: 'game', aspectId: 'a', value: 10 },
    ]);
    expect(m.get('movie')?.get('a')).toEqual({ avg: 7, count: 2 });
    expect(m.get('movie')?.has('b')).toBe(false);
    expect(m.get('game')?.get('a')).toEqual({ avg: 10, count: 1 });
    expect(aspectAverages([]).size).toBe(0);
  });
});

/* ------------------------------------------------------------------ §5 gaps */

type GoldenEp = [number, string | null, 'w' | 's' | 'u'];
const toSeasons = (s: { number: number; episodes: GoldenEp[] }[]): GapSeason[] =>
  s.map((x) => ({
    number: x.number,
    episodes: x.episodes.map(([n, air, st]) => ({
      number: n,
      title: null,
      airDate: air,
      watched: st === 'w',
      skipped: st === 's',
    })),
  }));

describe('gaps finder (golden vectors)', () => {
  const g = golden<{
    cases: {
      name: string;
      today: string;
      includeSpecials: boolean;
      seasons: { number: number; episodes: GoldenEp[] }[];
      expected: string[];
    }[];
    series: { name: string; entries: [string, number | null, boolean][]; expected: string[] }[];
  }>('gaps');
  it.each(g.cases)('$name', (c) => {
    const gaps = findEpisodeGaps(toSeasons(c.seasons), {
      today: c.today,
      includeSpecials: c.includeSpecials,
    });
    expect(gaps.map((x) => x.key)).toEqual(c.expected);
  });
  it.each(g.series)('series: $name', (c) => {
    const gaps = findSeriesGaps(
      c.entries.map(([itemId, position, finished]) => ({ itemId, title: itemId, position, finished })),
    );
    expect(gaps.map((x) => x.key)).toEqual(c.expected);
  });
});

describe('gaps finder behavior', () => {
  const seasons = toSeasons([
    {
      number: 1,
      episodes: [
        [1, null, 'w'],
        [2, null, 'u'],
        [3, null, 'u'],
        [4, null, 'w'],
      ],
    },
  ]);
  it('dismissed keys are filtered out', () => {
    const all = findEpisodeGaps(seasons, { today: '2026-01-01', includeSpecials: false });
    expect(all.map((g) => g.key)).toEqual(['ep:1:2', 'ep:1:3']);
    const left = findEpisodeGaps(seasons, {
      today: '2026-01-01',
      includeSpecials: false,
      dismissed: new Set(['ep:1:2']),
    });
    expect(left.map((g) => g.key)).toEqual(['ep:1:3']);
  });
  it('labels and missing-season counts', () => {
    const gaps = findEpisodeGaps(
      toSeasons([
        { number: 1, episodes: [[1, null, 'w']] },
        {
          number: 2,
          episodes: [
            [1, null, 'u'],
            [2, null, 'u'],
            [3, null, 'u'],
          ],
        },
        { number: 3, episodes: [[1, null, 'w']] },
      ]),
      { today: '2026-01-01', includeSpecials: false },
    );
    expect(gaps).toHaveLength(1);
    expect(gaps[0]).toMatchObject({
      kind: 'missing-season',
      episodeCount: 3,
      label: 'Season 2 not watched (3 episodes)',
    });
  });
  it('a partly skipped season between watched seasons is not "missing"', () => {
    const gaps = findEpisodeGaps(
      toSeasons([
        { number: 1, episodes: [[1, null, 'w']] },
        {
          number: 2,
          episodes: [
            [1, null, 's'],
            [2, null, 'u'],
          ],
        },
        { number: 3, episodes: [[1, null, 'w']] },
      ]),
      { today: '2026-01-01', includeSpecials: false },
    );
    expect(gaps).toEqual([]);
  });
  it('air date comparison', () => {
    expect(airedBefore('2026-01-01', '2026-01-02')).toBe(true);
    expect(airedBefore('2026-01-02', '2026-01-02')).toBe(false);
    expect(airedBefore('2026-01', '2026-02-01')).toBe(true);
    expect(airedBefore('2026-01', '2026-01-31')).toBe(false);
    expect(airedBefore(null, '2026-01-01')).toBe(false);
    expect(airedBefore('garbage', '2026-01-01')).toBe(false);
  });
  it('stays fast on a show with thousands of episodes', () => {
    const big: GapSeason[] = Array.from({ length: 40 }, (_, s) => ({
      number: s + 1,
      episodes: Array.from({ length: 100 }, (_, e) => ({
        number: e + 1,
        title: null,
        airDate: '2020-01-01',
        watched: (s * 100 + e) % 3 !== 0,
        skipped: false,
      })),
    }));
    const t = performance.now();
    const gaps = findEpisodeGaps(big, { today: '2026-01-01', includeSpecials: true });
    expect(performance.now() - t).toBeLessThan(200);
    expect(gaps.length).toBeGreaterThan(1000);
  });
});

/* ------------------------------------------------------------------ §7 tags */

describe('tag normalization (golden vectors)', () => {
  const g = golden<{
    clean: { input: string; name: string }[];
    sameKey: [string, string][];
    differentKey: [string, string][];
  }>('tags');
  it.each(g.clean)('cleans %j', (c) => expect(cleanTagName(c.input)).toBe(c.name));
  it.each(g.sameKey)('same key: %s / %s', (a, b) =>
    expect(tagKey(cleanTagName(a))).toBe(tagKey(cleanTagName(b))),
  );
  it.each(g.differentKey)('different key: %s / %s', (a, b) => expect(tagKey(a)).not.toBe(tagKey(b)));
  it('does not split a surrogate pair at the length cap', () => {
    const s = `${'a'.repeat(63)}😀😀`;
    expect(Array.from(cleanTagName(s))).toHaveLength(64);
    expect(cleanTagName(s).endsWith('😀')).toBe(true);
  });
});

describe('tag manager planning', () => {
  const tags = [
    { id: 1, name: 'Sci-fi', count: 10, lastUsedAt: '2026-01-01' },
    { id: 2, name: 'scifi', count: 2, lastUsedAt: '2026-03-01' },
    { id: 3, name: 'Space opera', count: 4, lastUsedAt: '2026-02-01' },
    { id: 4, name: 'Sports', count: 4, lastUsedAt: '2026-04-01' },
  ];
  it('rename: invalid, unchanged, plain rename, collision → merge offer', () => {
    expect(planRename(tags, 1, '   ')).toEqual({ kind: 'invalid', message: 'Enter a tag name.' });
    expect(planRename(tags, 1, ' Sci-fi ')).toEqual({ kind: 'unchanged' });
    expect(planRename(tags, 1, 'Science fiction')).toEqual({ kind: 'rename', name: 'Science fiction' });
    expect(planRename(tags, 2, 'SCI-FI')).toEqual({
      kind: 'merge',
      name: 'SCI-FI',
      intoId: 1,
      intoName: 'Sci-fi',
    });
    expect(planRename(tags, 99, 'x')).toMatchObject({ kind: 'invalid' });
  });
  it('rename that only changes case of itself is a rename, not a merge', () => {
    expect(planRename(tags, 1, 'SCI-FI')).toEqual({ kind: 'rename', name: 'SCI-FI' });
  });
  it('merge preview counts affected items and items that had several', () => {
    const p = previewMerge(
      [
        { tagId: 1, itemId: 'a' },
        { tagId: 2, itemId: 'a' },
        { tagId: 2, itemId: 'b' },
        { tagId: 3, itemId: 'c' },
      ],
      [1, 2],
      1,
    );
    expect(p).toEqual({ survivorId: 1, removedIds: [2], itemsAffected: 2, itemsWithSeveral: 1 });
  });
  it('autocomplete: prefix first, then frequency, then recency; explicit create entry', () => {
    expect(rankSuggestions(tags, 's').map((s) => s.name)).toEqual([
      'Sci-fi',
      'Sports',
      'Space opera',
      'scifi',
      's',
    ]);
    expect(rankSuggestions(tags, 'opera')).toEqual([
      { name: 'Space opera', create: false },
      { name: 'opera', create: true },
    ]);
    expect(rankSuggestions(tags, 'sci-FI').at(-1)).toEqual({ name: 'Sci-fi', create: false });
    expect(rankSuggestions(tags, 's', ['Sci-fi']).map((s) => s.name)).not.toContain('Sci-fi');
    expect(rankSuggestions(tags, '').every((s) => !s.create)).toBe(true);
  });
  it('canonical tag keeps the first-created spelling', () => {
    expect(canonicalTag(tags, 'SCI-FI')).toBe('Sci-fi');
    expect(canonicalTag(tags, 'New one')).toBe('New one');
    expect(canonicalTag(tags, '  ')).toBeNull();
    expect(checkTagName('\u0007')).toEqual({ ok: false, message: 'Enter a tag name.' });
  });
  it('ranking thousands of tags stays fast', () => {
    const many = Array.from({ length: 5000 }, (_, i) => ({
      id: i,
      name: `tag ${i}`,
      count: i % 50,
      lastUsedAt: null,
    }));
    const t = performance.now();
    expect(rankSuggestions(many, 'tag 1')).toHaveLength(8);
    expect(performance.now() - t).toBeLessThan(200);
  });
});

/* ------------------------------------------------------------------ §8 shortcuts */

describe('shortcuts (golden vectors)', () => {
  const g = golden<{
    normalize: { input: string; binding: string | null }[];
    events: {
      layout: string;
      key: string;
      code: string;
      ctrl: boolean;
      shift: boolean;
      alt: boolean;
      chord: string | null;
    }[];
    conflicts: { command: string; binding: string; expected: string[] }[];
  }>('shortcuts');
  it.each(g.normalize)('normalizes "$input"', (c) => expect(normalizeBinding(c.input)).toBe(c.binding));
  it.each(g.events)('$layout: key $key ($code)', (c) => {
    const chord = chordFromEvent(
      { key: c.key, code: c.code, ctrlKey: c.ctrl, metaKey: false, altKey: c.alt, shiftKey: c.shift },
      false,
    );
    expect(chord ? formatChord(chord) : null).toBe(c.chord);
  });
  it.each(g.conflicts)('$command ← $binding', (c) => {
    const map = resolveBindings(DEFAULT_SHORTCUT_SETTINGS);
    expect(findConflicts(map, c.command, c.binding).map((x) => x.commandId)).toEqual(c.expected);
  });
});

describe('shortcut rules', () => {
  const defaults = resolveBindings(DEFAULT_SHORTCUT_SETTINGS);
  it('the default and "fewer" profiles have no conflicts', () => {
    expect(allConflicts(defaults)).toEqual([]);
    expect(allConflicts(resolveBindings({ ...DEFAULT_SHORTCUT_SETTINGS, profile: 'fewer' }))).toEqual([]);
  });
  it('every command has a visible UI equivalent', () => {
    for (const c of COMMANDS) expect(c.uiEquivalent.length).toBeGreaterThan(3);
  });
  it('mac uses Cmd as Mod and shows symbols', () => {
    const c = chordFromEvent(
      { key: 'k', code: 'KeyK', ctrlKey: false, metaKey: true, altKey: false, shiftKey: false },
      true,
    );
    expect(c && formatChord(c)).toBe('Mod+K');
    expect(displayBinding('Mod+Shift+N', true)).toBe('⌘⇧N');
    expect(displayBinding('Mod+Shift+N', false)).toBe('Ctrl+Shift+N');
    expect(displayBinding('G D', false)).toBe('G then D');
  });
  it('accelerators only for modifier chords', () => {
    expect(toAccelerator('Mod+Shift+N')).toBe('CmdOrCtrl+Shift+N');
    expect(toAccelerator('Mod+,')).toBe('CmdOrCtrl+,');
    expect(toAccelerator('N')).toBeNull();
    expect(toAccelerator('G D')).toBeNull();
  });
  it('reserved editing/OS keys are refused', () => {
    for (const b of ['Mod+C', 'Mod+V', 'Mod+Z', 'Mod+A', 'Tab', 'Escape', 'Mod+Q', 'Alt+F4']) {
      const r = checkBinding(defaults, 'go-airing', b);
      expect(r.ok, b).toBe(false);
    }
    expect(checkBinding(defaults, 'library.quickLook', 'Space').ok).toBe(true);
    expect(checkBinding(defaults, 'fixed.open', 'O')).toEqual({
      ok: false,
      message: 'This shortcut cannot be changed.',
    });
    expect(checkBinding(defaults, 'go-airing', '3').ok).toBe(false);
    expect(checkBinding(defaults, 'nope', 'A').ok).toBe(false);
    expect(checkBinding(defaults, 'go-airing', 'Hyper+A').ok).toBe(false);
  });
  it('single-key detection and the single-key switch', () => {
    expect(isSingleKey('N')).toBe(true);
    expect(isSingleKey('G D')).toBe(true);
    expect(isSingleKey('Shift+N')).toBe(true);
    expect(isSingleKey('Mod+N')).toBe(false);
    expect(isSingleKey('Alt+N')).toBe(false);
    const off = resolveBindings({ ...DEFAULT_SHORTCUT_SETTINGS, singleKeys: false });
    expect(off.get('new-item')).toEqual(['Mod+N']);
    expect(off.get('library.select')).toEqual([]);
    expect(off.get('fixed.open')).toEqual(['Enter']);
  });
  it('replace, swap and reset', () => {
    let s = applyBinding(DEFAULT_SHORTCUT_SETTINGS, 'go-airing', 'Mod+K', 'replace', 0);
    let m = resolveBindings(s);
    expect(m.get('go-airing')).toEqual(['Mod+K']);
    expect(m.get('command-palette')).toEqual([]);
    expect(allConflicts(m)).toEqual([]);
    s = applyBinding(DEFAULT_SHORTCUT_SETTINGS, 'go-library', 'Mod+1', 'swap', 0);
    m = resolveBindings(s);
    expect(m.get('go-library')).toEqual(['Mod+1', 'G L']);
    expect(m.get('go-dashboard')).toEqual(['G D', 'Mod+2']);
    expect(allConflicts(m)).toEqual([]);
    s = resetCommand(s, 'go-library');
    expect(resolveBindings(s).get('go-library')).toEqual(['Mod+2', 'G L']);
  });
  it('.mpkeys.json round-trips and rejects hostile files', () => {
    const s = applyBinding(DEFAULT_SHORTCUT_SETTINGS, 'go-airing', 'Mod+Shift+A', 'add');
    const text = JSON.stringify(buildKeysFile(s));
    const back = parseKeysFile(text);
    expect(back.ok && resolveBindings(back.settings).get('go-airing')).toEqual(['G A', 'Mod+Shift+A']);

    expect(parseKeysFile('{nope').ok).toBe(false);
    expect(parseKeysFile('[]').ok).toBe(false);
    expect(parseKeysFile(JSON.stringify({ format: 'other', version: 1, bindings: {} })).ok).toBe(false);
    const newer = parseKeysFile(JSON.stringify({ format: 'maybepile-keys', version: 99, bindings: {} }));
    expect(newer.ok === false && newer.message).toMatch(/newer version/);
    expect(
      parseKeysFile(`{"format":"maybepile-keys","version":1,"bindings":{},"x":"${'a'.repeat(70_000)}"}`).ok,
    ).toBe(false);
    const hostile = parseKeysFile(
      JSON.stringify({
        format: 'maybepile-keys',
        version: 1,
        bindings: {
          __proto__: ['Mod+K'],
          'evil()': ['Mod+E'],
          'fixed.open': ['O'],
          'go-airing': ['Mod+C', 'javascript:alert(1)', 'Mod+Shift+A'],
          'new-item': 'Mod+N',
        },
      }),
    );
    expect(hostile.ok).toBe(true);
    if (hostile.ok) {
      const m = resolveBindings(hostile.settings);
      expect(m.get('go-airing')).toEqual(['Mod+Shift+A']);
      expect(m.get('new-item')).toEqual(['Mod+N', 'N']);
      expect(hostile.warnings.length).toBeGreaterThanOrEqual(4);
      expect(allConflicts(m)).toEqual([]);
      expect(Object.keys(hostile.settings.overrides)).toEqual(['go-airing']);
    }
  });
  it("an imported binding that takes another command's key removes it from that command", () => {
    const r = parseKeysFile(
      JSON.stringify({ format: 'maybepile-keys', version: 1, bindings: { 'go-airing': ['Mod+K'] } }),
    );
    expect(r.ok).toBe(true);
    if (r.ok) {
      const m = resolveBindings(r.settings);
      expect(m.get('go-airing')).toEqual(['Mod+K']);
      expect(m.get('command-palette')).toEqual([]);
    }
  });
});

/* ------------------------------------------------------------------ §6 airing */

const row = (over: Partial<AiringRow>): AiringRow => ({
  itemId: 'i1',
  season: 1,
  episode: 1,
  episodeTitle: null,
  airsAtUtc: '2026-03-10T01:30:00.000Z',
  precision: 'datetime',
  source: 'tvmaze',
  fetchedAt: '2026-03-01T00:00:00.000Z',
  ...over,
});

describe('airing schedule', () => {
  it('week dates for each week-start setting', () => {
    expect(weekDates('2026-03-11', 1)[0]).toBe('2026-03-09'); // Monday
    expect(weekDates('2026-03-11', 0)[0]).toBe('2026-03-08'); // Sunday
    expect(weekDates('2026-03-11', 6)[0]).toBe('2026-03-07'); // Saturday
    expect(weekDates('2026-03-09', 1)).toHaveLength(7);
    expect(weekDates('2026-03-15', 1)[6]).toBe('2026-03-15');
  });
  it('local date depends on the time zone (an evening US airing is the next day in UTC)', () => {
    const r = row({ airsAtUtc: '2026-03-10T01:30:00.000Z' });
    expect(localDateOf(r, 'America/New_York')).toBe('2026-03-09');
    expect(localDateOf(r, 'Europe/Berlin')).toBe('2026-03-10');
    expect(localDateOf(row({ airsAtUtc: '2026-03-10', precision: 'date' }), 'Pacific/Kiritimati')).toBe(
      '2026-03-10',
    );
  });
  it('DST: the same UTC wall time shifts by an hour locally across the change', () => {
    // US DST started 2026-03-08. 01:30 UTC = 20:30 EST before, 21:30 EDT after.
    expect(timeLabel(row({ airsAtUtc: '2026-03-07T01:30:00.000Z' }), 'America/New_York')).toBe('8:30 PM');
    expect(timeLabel(row({ airsAtUtc: '2026-03-10T01:30:00.000Z' }), 'America/New_York')).toBe('9:30 PM');
    expect(timeLabel(row({ precision: 'date', airsAtUtc: '2026-03-10' }), 'America/New_York')).toBe(
      'time TBD',
    );
  });
  it('spoken times are complete', () => {
    expect(spokenWhen(row({ airsAtUtc: '2026-03-11T01:30:00.000Z' }), 'America/New_York')).toBe(
      'Tuesday 9:30 PM',
    );
    expect(spokenWhen(row({ precision: 'date', airsAtUtc: '2026-03-10' }), 'UTC')).toBe(
      'Tuesday, time to be announced',
    );
  });
  it('aired / relative labels with an injected clock', () => {
    const now = new Date('2026-03-10T12:00:00Z');
    expect(hasAired(row({ airsAtUtc: '2026-03-10T11:00:00Z' }), now, 'UTC')).toBe(true);
    expect(relativeLabel(row({ airsAtUtc: '2026-03-10T11:00:00Z' }), now, 'UTC')).toBe('Aired');
    expect(relativeLabel(row({ airsAtUtc: '2026-03-10T20:00:00Z' }), now, 'UTC')).toBe('Airs today');
    expect(relativeLabel(row({ airsAtUtc: '2026-03-11T20:00:00Z' }), now, 'UTC')).toBe('Airs tomorrow');
    expect(relativeLabel(row({ airsAtUtc: '2026-03-12T20:00:00Z' }), now, 'UTC')).toBe('Airs in 2 days');
    // Date-only: aired only once the local day is over.
    expect(hasAired(row({ precision: 'date', airsAtUtc: '2026-03-10' }), now, 'UTC')).toBe(false);
    expect(hasAired(row({ precision: 'date', airsAtUtc: '2026-03-09' }), now, 'UTC')).toBe(true);
  });
  it('merges sources by the configured order and notes disagreement', () => {
    const merged = mergeSources(
      [
        row({ source: 'anilist', airsAtUtc: '2026-03-11T15:00:00Z' }),
        row({ source: 'tvmaze', airsAtUtc: '2026-03-12T15:00:00Z' }),
        row({ itemId: 'i2', source: 'anilist' }),
      ],
      ['tvmaze', 'anilist'],
    );
    expect(merged).toHaveLength(2);
    const i1 = merged.find((m) => m.itemId === 'i1');
    expect(i1?.source).toBe('tvmaze');
    expect(i1?.alternatives).toEqual(['anilist']);
  });
  it('range filter uses local dates', () => {
    const rows = [
      row({ airsAtUtc: '2026-03-10T01:30:00Z' }),
      row({ episode: 2, airsAtUtc: '2026-03-17T01:30:00Z' }),
    ];
    expect(inRange(rows, '2026-03-09', '2026-03-15', 'America/New_York')).toHaveLength(1);
  });
  it('.ics: stable UIDs, timed and all-day events, escaping and folding', () => {
    const ics = airingIcs(
      [
        { ...row({}), title: 'Show; with, commas', spoilerSafeTitle: null },
        {
          ...row({ episode: 2, precision: 'date', airsAtUtc: '2026-03-17' }),
          title: 'Show',
          spoilerSafeTitle: 'Pilot',
        },
      ],
      new Date('2026-03-01T00:00:00Z'),
    );
    expect(ics).toContain('UID:airing-i1-s1e1@maybepile.app');
    expect(ics).toContain('DTSTART:20260310T013000Z');
    expect(ics).toContain('DTEND:20260310T020000Z');
    expect(ics).toContain('DTSTART;VALUE=DATE:20260317');
    expect(ics).toContain('SUMMARY:Show\\; with\\, commas S1E1');
    expect(ics.split('\r\n').every((l) => new TextEncoder().encode(l).length <= 75)).toBe(true);
    expect(ics.endsWith('END:VCALENDAR\r\n')).toBe(true);
  });
  it('normalizes provider timestamps', () => {
    expect(toUtcIso('2026-03-10T20:30:00-05:00')).toBe('2026-03-11T01:30:00.000Z');
    expect(toUtcIso(1773106200)).toBe('2026-03-10T01:30:00.000Z');
    expect(toUtcIso('nope')).toBeNull();
    expect(toUtcIso(null)).toBeNull();
    expect(toUtcIso('1800-01-01T00:00:00Z')).toBeNull();
  });
});

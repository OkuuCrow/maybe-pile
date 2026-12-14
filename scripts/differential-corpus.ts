/**
 * Differential testing (Part 3): generates a seeded random corpus, runs it through the
 * TypeScript implementations and writes inputs + outputs to target/differential/corpus.json.
 * `cargo test -p mp-core --test differential -- --ignored` replays the same inputs through the
 * Rust port and requires identical results. Run both with `npm run test:differential`.
 *
 * Usage: node scripts/run-ts.mjs scripts/differential-corpus.ts [out.json] [cases-per-area]
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import {
  formatResume,
  parseResumeInput,
  resumeProgress,
  resumeSummary,
  spokenResume,
} from '../src/domain/resume-point';
import { aspectAverage, aspectSuggestion, suggestionText } from '../src/domain/aspects';
import { findEpisodeGaps, findSeriesGaps, type GapSeason } from '../src/domain/gaps';
import { cleanTagName } from '../src/domain/tag-manager';
import { foldText, tagKey } from '../src/domain/normalize';
import {
  COMMANDS,
  DEFAULT_SHORTCUT_SETTINGS,
  chordFromEvent,
  findConflicts,
  formatChord,
  normalizeBinding,
  resolveBindings,
} from '../src/domain/shortcuts';

// scripts/run-ts.mjs keeps its own path and the script path in argv[1..2]; arguments follow.
const args = process.argv.slice(process.argv.findIndex((a) => a.endsWith('differential-corpus.ts')) + 1);
const out = args[0] ?? 'target/differential/corpus.json';
if (!out.endsWith('.json')) throw new Error(`refusing to write the corpus to ${out} (must end in .json)`);
const N = Number(args[1] ?? 4000);

// mulberry32: small, seeded, deterministic.
let seed = 0x5eed_2026;
const rnd = (): number => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = seed;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const int = (lo: number, hi: number) => lo + Math.floor(rnd() * (hi - lo + 1));
const pick = <T>(xs: readonly T[]): T => xs[Math.floor(rnd() * xs.length)] as T;
const str = (alphabet: readonly string[], maxLen: number) =>
  Array.from({ length: int(0, maxLen) }, () => pick(alphabet)).join('');

const WS = [' ', '\t', '\n', ' ', ' ', '　', '﻿', '\u0085', ' ', '᠎'];
const RESUME_ALPHA = [
  ...'0123456789',
  ':',
  ':',
  '.',
  'h',
  'm',
  's',
  'H',
  'M',
  'S',
  'in',
  'our',
  'r',
  'ec',
  'ute',
  'x',
  ...WS,
  '١',
  '٣',
];
const TAG_ALPHA = [
  ...'abcXYZ-_ 019',
  'é',
  'é',
  'İ',
  'ı',
  'ß',
  'Σ',
  'σ',
  'ς',
  'ﬁ',
  '①',
  '😀',
  '👍🏽',
  '\u0000',
  '\u0007',
  '\u001f',
  '\u007f',
  '\u0085',
  '\u009f',
  '​',
  '́',
  '̈',
  'ǅ',
  'Å',
  'Ω',
  'ｱ',
  'ア',
  'ﾞ',
  '가',
  ...WS,
];
const KEY_ALPHA = [
  'Mod',
  'Ctrl',
  'ctrl',
  'Shift',
  'shift',
  'Alt',
  'Option',
  'Cmd',
  'Meta',
  'Hyper',
  '+',
  '+',
  ' ',
  ' ',
  ...'akZ19/?,.;[]-=`!_',
  'Enter',
  'esc',
  'F2',
  'f13',
  'PageUp',
  'up',
  'Space',
  'comma',
  'plus',
  'ß',
  'é',
  '😀',
  ' ',
];
const EVENT_KEYS = [
  'a',
  'A',
  'z',
  'л',
  'Ν',
  'ß',
  '&',
  '?',
  '/',
  ' ',
  '1',
  '!',
  'é',
  'Enter',
  'escape',
  'F5',
  'Shift',
  'Dead',
  'Unidentified',
  'Tab',
  '😀',
  '',
  'ArrowUp',
  'Ü',
];
const EVENT_CODES = [
  'KeyA',
  'KeyK',
  'KeyY',
  'KeyQ',
  'Digit1',
  'Numpad7',
  'Slash',
  'Space',
  'Enter',
  'ShiftLeft',
  'IntlBackslash',
  'Minus',
  'Key',
  'Digit10',
];

/* ------------------------------------------------------------------ resume point */
const resumeParse = Array.from({ length: N }, () => {
  const input = rnd() < 0.15 ? `${int(0, 30)}:${int(0, 70)}:${int(0, 70)}` : str(RESUME_ALPHA, 12);
  const r = parseResumeInput(input);
  return { input, seconds: r.ok ? r.seconds : null };
});
const resumeFormat = Array.from({ length: N }, () => {
  const seconds = rnd() < 0.5 ? int(-100, 90_000) : rnd() * 90_000 - 50;
  const runtimeMinutes = rnd() < 0.2 ? null : rnd() < 0.5 ? int(-5, 300) : rnd() * 300;
  const p = resumeProgress(seconds, runtimeMinutes);
  return {
    seconds,
    runtimeMinutes,
    text: formatResume(seconds),
    spoken: spokenResume(seconds),
    percent: p.percent,
    remainingSeconds: p.remainingSeconds,
    beyondRuntime: p.beyondRuntime,
    summary: resumeSummary(p),
  };
});

/* ------------------------------------------------------------------ aspects */
const aspects = Array.from({ length: N }, () => {
  const values = Array.from({ length: int(0, 7) }, () =>
    rnd() < 0.15 ? null : rnd() < 0.7 ? int(-1, 12) : Math.round(rnd() * 120) / 10,
  );
  return {
    values,
    average: aspectAverage(values),
    suggestion: aspectSuggestion(values),
    text: suggestionText(values),
  };
});

/* ------------------------------------------------------------------ gaps */
const DATES = [
  null,
  '2020',
  '2026',
  '2027',
  '2025-12',
  '2026-01',
  '2026-02',
  '2025-12-31',
  '2026-01-14',
  '2026-01-15',
  '2026-01-16',
  'TBA',
  '2026-1-5',
  '',
];
const gaps = Array.from({ length: N }, () => {
  const seasons: GapSeason[] = Array.from({ length: int(0, 5) }, () => ({
    number: int(0, 6),
    episodes: Array.from({ length: int(0, 8) }, () => {
      const r = rnd();
      return {
        number: int(0, 10),
        title: rnd() < 0.3 ? pick(['Pilot', '', 'Finale · Part 2']) : null,
        airDate: pick(DATES),
        watched: r < 0.45,
        skipped: r >= 0.45 && r < 0.55,
        ...(rnd() < 0.5 ? { id: `e${int(1, 99)}` } : {}),
      };
    }),
  }));
  const includeSpecials = rnd() < 0.5;
  const today = '2026-01-15';
  return { seasons, includeSpecials, today, gaps: findEpisodeGaps(seasons, { today, includeSpecials }) };
});
const series = Array.from({ length: N }, () => {
  const entries = Array.from({ length: int(0, 7) }, (_, i) => ({
    itemId: `i${i}`,
    title: pick(['Dune', 'Book ✨', '']),
    position: rnd() < 0.15 ? null : rnd() < 0.7 ? int(0, 9) : Math.round(rnd() * 900) / 100,
    finished: rnd() < 0.5,
  }));
  return { entries, gaps: findSeriesGaps(entries) };
});

/* ------------------------------------------------------------------ tags */
const tags = Array.from({ length: N }, () => {
  const input = rnd() < 0.05 ? 'x'.repeat(int(60, 70)) + str(TAG_ALPHA, 4) : str(TAG_ALPHA, 14);
  return { input, clean: cleanTagName(input), key: tagKey(input), fold: foldText(input) };
});

/* ------------------------------------------------------------------ shortcuts */
const bindings = Array.from({ length: N }, () => {
  const input = str(KEY_ALPHA, 6);
  return { input, binding: normalizeBinding(input) };
});
const events = Array.from({ length: N }, () => {
  const e = {
    key: pick(EVENT_KEYS),
    code: pick(EVENT_CODES),
    ctrlKey: rnd() < 0.4,
    metaKey: rnd() < 0.2,
    altKey: rnd() < 0.2,
    shiftKey: rnd() < 0.4,
  };
  const mac = rnd() < 0.3;
  const c = chordFromEvent(e, mac);
  return { ...e, mac, chord: c ? formatChord(c) : null };
});
const defaults = resolveBindings(DEFAULT_SHORTCUT_SETTINGS);
const BIND_POOL = [...new Set([...defaults.values()].flat()), 'Mod+J', 'X', 'G', 'G Z', 'Shift+?', 'F9'];
const conflicts = Array.from({ length: N }, () => {
  const command = rnd() < 0.05 ? 'nope' : pick(COMMANDS).id;
  const binding = pick(BIND_POOL);
  return { command, binding, expected: findConflicts(defaults, command, binding).map((c) => c.commandId) };
});

const corpus = {
  generatedBy: 'scripts/differential-corpus.ts',
  seed: 0x5eed_2026,
  perArea: N,
  resumeParse,
  resumeFormat,
  aspects,
  gaps,
  series,
  tags,
  bindings,
  events,
  conflicts,
};
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, JSON.stringify(corpus));
const total = Object.values(corpus).reduce<number>((n, v) => n + (Array.isArray(v) ? v.length : 0), 0);
console.log(`wrote ${out}: ${total} cases`);

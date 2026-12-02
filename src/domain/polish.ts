/**
 * 2.3 Polish Pack — small pure rules: in-progress soft limits (§3.5), "waiting for
 * more" new-content detection (§3.7), drop-reason recommendation signal (§3.6),
 * number-key rating (§3.4), recent searches (§3.11) and What's new gating (§3.11).
 */
import type { MediaType } from '../shared/enums';

/* ------------------------------------------------------------------ §3.5 limits */

export type InProgressLimits = Partial<Record<MediaType, number | null>>;

export interface LimitCheck {
  type: MediaType;
  limit: number;
  /** In-progress count of that type NOT counting the item being started. */
  current: number;
  exceeded: boolean;
}

/** null = no limit configured for the type. Starting an item that is already in progress never warns. */
export function checkInProgressLimit(
  limits: InProgressLimits,
  type: MediaType,
  inProgressOfType: number,
  alreadyInProgress: boolean,
): LimitCheck | null {
  const limit = limits[type];
  if (limit === null || limit === undefined || limit < 1) return null;
  const current = alreadyInProgress ? inProgressOfType - 1 : inProgressOfType;
  return { type, limit, current, exceeded: !alreadyInProgress && current >= limit };
}

/* ------------------------------------------------------------------ §3.7 waiting for more */

export const WAITING_KINDS = ['season', 'sequel', 'next_book', 'dlc', 'other'] as const;
export type WaitingKind = (typeof WAITING_KINDS)[number];

export interface ContentSnapshot {
  seasons: number;
  episodes: number;
  /** Latest known (partial) release/air date of any content, e.g. last episode air date. */
  latestDate: string | null;
  /** Item release date (for sequels/books: the date of the newest related entry if known). */
  releaseDate: string | null;
}

export interface NewContentFinding {
  found: boolean;
  summary: string | null;
}

/** Compares a snapshot taken when the flag was set with a fresh one from a user-initiated refresh. */
export function detectNewContent(
  baseline: ContentSnapshot,
  current: ContentSnapshot,
  today: string,
): NewContentFinding {
  const parts: string[] = [];
  if (current.seasons > baseline.seasons) {
    const n = current.seasons - baseline.seasons;
    parts.push(`${n} new season${n === 1 ? '' : 's'}`);
  } else if (current.episodes > baseline.episodes) {
    const n = current.episodes - baseline.episodes;
    parts.push(`${n} new episode${n === 1 ? '' : 's'}`);
  }
  if (
    current.latestDate &&
    current.latestDate !== baseline.latestDate &&
    (!baseline.latestDate || current.latestDate > baseline.latestDate)
  )
    parts.push(
      current.latestDate > today
        ? `next date ${current.latestDate}`
        : `new content dated ${current.latestDate}`,
    );
  else if (current.releaseDate && current.releaseDate !== baseline.releaseDate)
    parts.push(`release date now ${current.releaseDate}`);
  return parts.length ? { found: true, summary: parts.join(', ') } : { found: false, summary: null };
}

/* ------------------------------------------------------------------ §3.6 drop-reason signal */

/**
 * Weak negative signal for local recommendations. For a candidate, each dropped item
 * with at least one drop reason that shares features (genres/creators/tags, Jaccard
 * similarity s ∈ [0,1]) contributes s × weight(reason); the total penalty is capped.
 *   score' = score × (1 − min(DROP_PENALTY_CAP, Σ s_i × w_i))
 * weights: "Not for me" 0.25, "Lost interest" 0.15, "Too long" 0.10, "Didn't run well" 0
 * (a technical problem says nothing about taste), custom/Other 0.10.
 */
export const DROP_PENALTY_CAP = 0.3;
export const DROP_REASON_WEIGHTS: Record<string, number> = {
  'not-for-me': 0.25,
  'lost-interest': 0.15,
  'too-long': 0.1,
  'didnt-run-well': 0,
  other: 0.1,
};

export function jaccard(a: readonly string[], b: readonly string[]): number {
  if (a.length === 0 || b.length === 0) return 0;
  const A = new Set(a);
  const B = new Set(b);
  let inter = 0;
  for (const x of A) if (B.has(x)) inter++;
  return inter / (A.size + B.size - inter);
}

export function dropPenalty(
  candidateFeatures: readonly string[],
  dropped: readonly { features: readonly string[]; reasonKeys: readonly string[] }[],
): number {
  let total = 0;
  for (const d of dropped) {
    if (d.reasonKeys.length === 0) continue;
    const w = Math.max(...d.reasonKeys.map((k) => DROP_REASON_WEIGHTS[k] ?? 0.1));
    total += jaccard(candidateFeatures, d.features) * w;
  }
  return Math.min(DROP_PENALTY_CAP, total);
}

/* ------------------------------------------------------------------ §3.4 number-key rating */

/**
 * The app's scale is 0.5–5 stars stored as 1–10. Keys: 1–5 set whole stars,
 * Shift+1–5 set the half star below (Shift+3 = 2.5 stars), 0 clears.
 * Uses KeyboardEvent.code (Digit1…/Numpad1…) so it works on every keyboard layout.
 */
export function ratingForKey(code: string, shift: boolean): { rating: number | null } | null {
  const m = /^(?:Digit|Numpad)(\d)$/.exec(code);
  if (!m || m[1] === undefined) return null;
  const n = Number(m[1]);
  if (n === 0) return shift ? null : { rating: null };
  if (n > 5) return null;
  return { rating: shift ? n * 2 - 1 : n * 2 };
}

/* ------------------------------------------------------------------ recent searches */

export const RECENT_SEARCH_CAP = 10;

export function pushRecentSearch(list: readonly string[], q: string, cap = RECENT_SEARCH_CAP): string[] {
  const t = q.trim().replace(/\s+/g, ' ').slice(0, 200);
  if (t.length < 2) return [...list];
  return [t, ...list.filter((x) => x.toLowerCase() !== t.toLowerCase())].slice(0, cap);
}

/* ------------------------------------------------------------------ What's new */

export interface ChangelogSection {
  version: string;
  title: string;
  body: string;
}

/** Splits the bundled CHANGELOG.md into "## <version> …" sections (newest first). */
export function parseChangelog(md: string): ChangelogSection[] {
  const out: ChangelogSection[] = [];
  const re = /^## (\d+\.\d+\.\d+)(.*)$/gm;
  const heads = [...md.matchAll(re)];
  heads.forEach((h, i) => {
    const start = (h.index ?? 0) + h[0].length;
    const end = heads[i + 1]?.index ?? md.length;
    out.push({
      version: h[1] ?? '',
      title: (h[2] ?? '').replace(/^\s*[—-]\s*/, '').trim(),
      body: md.slice(start, end).trim(),
    });
  });
  return out;
}

export function compareVersions(a: string, b: string): number {
  const pa = a.split('.').map((x) => Number.parseInt(x, 10) || 0);
  const pb = b.split('.').map((x) => Number.parseInt(x, 10) || 0);
  for (let i = 0; i < 3; i++) if ((pa[i] ?? 0) !== (pb[i] ?? 0)) return (pa[i] ?? 0) - (pb[i] ?? 0);
  return 0;
}

/**
 * Show after an update only: never on a fresh install (lastSeen null → record silently),
 * never when the user chose "Don't show again", and only when the version went up.
 */
export function whatsNewToShow(
  sections: readonly ChangelogSection[],
  current: string,
  lastSeen: string | null,
  dontShow: boolean,
): ChangelogSection[] {
  if (dontShow || lastSeen === null || compareVersions(current, lastSeen) <= 0) return [];
  return sections.filter(
    (s) => compareVersions(s.version, lastSeen) > 0 && compareVersions(s.version, current) <= 0,
  );
}

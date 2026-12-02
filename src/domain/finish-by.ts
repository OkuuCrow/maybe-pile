/**
 * §3.8 Finish-by estimate. Pure and timezone-safe: every date is a local calendar
 * date (YYYY-MM-DD) computed by the caller with an injected clock + zone; the math
 * below is calendar-day arithmetic in UTC, so DST changes never shift a day.
 *
 * Pace = progress in the window (default 30 days) ÷ days in the window that the
 * item has actually been going (from its first activity in the window, at least
 * MIN_SPAN days — a single binge day is not a daily pace). The result is a RANGE
 * whose width depends on the confidence label, never a single precise date.
 * docs/features/finish-by.md
 */
import { addDays, daysBetween } from './dates';

export type PaceUnit = 'episodes' | 'pages' | 'hours' | 'percent';

export interface PacePoint {
  /** Local calendar date of the activity. */
  date: string;
  /** Amount of progress made (episodes watched, pages read, hours played, percent points). */
  amount: number;
}

export interface FinishByInput {
  today: string;
  unit: PaceUnit;
  points: readonly PacePoint[];
  /** Remaining amount in `unit`; null when the total is unknown. */
  remaining: number | null;
  windowDays?: number;
}

export type FinishByResult =
  | {
      kind: 'estimate';
      unit: PaceUnit;
      pacePerDay: number;
      activeDays: number;
      remaining: number;
      earliest: string;
      likely: string;
      latest: string;
      confidence: 'high' | 'medium' | 'low';
    }
  | { kind: 'done' }
  | { kind: 'not-enough-data'; reason: 'unknown-total' | 'no-recent-progress' | 'too-few-days' };

export const DEFAULT_WINDOW_DAYS = 30;
export const MIN_SPAN_DAYS = 7;
/** Estimates beyond this are reported as "not enough data" (a pace that slow says nothing). */
export const MAX_HORIZON_DAYS = 3 * 365;

/** Range multipliers on the "likely" duration per confidence level. */
const SPREAD = { high: [0.8, 1.3], medium: [0.65, 1.6], low: [0.5, 2.2] } as const;

export function estimateFinishBy(i: FinishByInput): FinishByResult {
  if (i.remaining === null) return { kind: 'not-enough-data', reason: 'unknown-total' };
  if (i.remaining <= 0) return { kind: 'done' };
  const windowDays = Math.max(7, Math.min(365, i.windowDays ?? DEFAULT_WINDOW_DAYS));
  const from = addDays(i.today, -(windowDays - 1));
  const inWindow = i.points.filter((p) => p.amount > 0 && p.date >= from && p.date <= i.today);
  const byDay = new Map<string, number>();
  for (const p of inWindow) byDay.set(p.date, (byDay.get(p.date) ?? 0) + p.amount);
  const activeDays = byDay.size;
  if (activeDays === 0) return { kind: 'not-enough-data', reason: 'no-recent-progress' };
  if (activeDays < 2) return { kind: 'not-enough-data', reason: 'too-few-days' };
  const first = [...byDay.keys()].sort()[0] ?? i.today;
  const span = Math.max(MIN_SPAN_DAYS, daysBetween(first, i.today) + 1);
  const total = [...byDay.values()].reduce((a, b) => a + b, 0);
  const pace = total / span;
  if (!(pace > 0)) return { kind: 'not-enough-data', reason: 'no-recent-progress' };
  const likelyDays = i.remaining / pace;
  if (likelyDays > MAX_HORIZON_DAYS) return { kind: 'not-enough-data', reason: 'no-recent-progress' };
  const confidence = activeDays >= 8 ? 'high' : activeDays >= 4 ? 'medium' : 'low';
  const [lo, hi] = SPREAD[confidence];
  // Ceil: you finish on the day the last bit is done, never before today.
  const day = (d: number) => addDays(i.today, Math.max(0, Math.ceil(d)));
  return {
    kind: 'estimate',
    unit: i.unit,
    pacePerDay: Math.round(pace * 100) / 100,
    activeDays,
    remaining: i.remaining,
    earliest: day(likelyDays * lo),
    likely: day(likelyDays),
    latest: day(likelyDays * hi),
    confidence,
  };
}

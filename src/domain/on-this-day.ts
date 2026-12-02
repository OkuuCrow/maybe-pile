/**
 * §3.9 On this day: what was finished or started on today's month-day in earlier years.
 * Feb 29 entries are shown on Feb 28 in non-leap years (and on Feb 29 in leap years).
 * Pure; `today` is the local calendar date from the injected clock + zone.
 */
export interface DayEntry {
  itemId: string;
  title: string;
  type: string;
  kind: 'started' | 'finished';
  /** YYYY-MM-DD (partial dates are ignored by the caller). */
  date: string;
  runNumber: number;
  thumbUrl: string | null;
  adult: boolean;
}

export interface OnThisDayGroup {
  year: number;
  yearsAgo: number;
  entries: DayEntry[];
}

export const isLeapYear = (y: number) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;

/** Month-days that count as "today" (MM-DD). */
export function matchingMonthDays(today: string): string[] {
  const y = Number(today.slice(0, 4));
  const md = today.slice(5, 10);
  return md === '02-28' && !isLeapYear(y) ? ['02-28', '02-29'] : [md];
}

export function onThisDay(entries: readonly DayEntry[], today: string): OnThisDayGroup[] {
  const year = Number(today.slice(0, 4));
  const mds = new Set(matchingMonthDays(today));
  const byYear = new Map<number, DayEntry[]>();
  const seen = new Set<string>();
  for (const e of entries) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(e.date)) continue;
    const y = Number(e.date.slice(0, 4));
    if (y >= year || !mds.has(e.date.slice(5))) continue;
    const key = `${e.itemId}|${e.kind}|${e.date}`;
    if (seen.has(key)) continue; // the same date from item + run rows
    seen.add(key);
    const list = byYear.get(y) ?? [];
    list.push(e);
    byYear.set(y, list);
  }
  return [...byYear.entries()]
    .sort((a, b) => b[0] - a[0])
    .map(([y, list]) => ({
      year: y,
      yearsAgo: year - y,
      entries: list.sort((a, b) =>
        a.kind === b.kind ? a.title.localeCompare(b.title) : a.kind === 'finished' ? -1 : 1,
      ),
    }));
}

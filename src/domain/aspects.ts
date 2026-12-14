/**
 * §1 Sub-ratings — pure rules. Aspect values use the same scale as the overall rating:
 * an integer 1–10 stored, shown as 0.5–5 stars (src/domain/rating.ts). The app has one
 * rating scale, so there is nothing to convert; if a second scale is ever added, aspect
 * values follow the overall rating's conversion rule.
 *
 * The overall rating is never computed from aspects. `aspectSuggestion` only offers the
 * rounded average, which the user may accept.
 */
import { foldText } from './normalize';

export const MAX_ACTIVE_ASPECTS = 6;
export const ASPECT_NAME_MAX = 40;

export function aspectNameKey(name: string): string {
  return foldText(name.normalize('NFC').trim().replace(/\s+/g, ' '));
}

export function cleanAspectName(name: string): string {
  return (
    name
      .normalize('NFC')
      // eslint-disable-next-line no-control-regex
      .replace(/[\u0000-\u001f\u007f]/g, '')
      .trim()
      .replace(/\s+/g, ' ')
  );
}

/** Mean of the present values (null when none); missing values are ignored, never zero. */
export function aspectAverage(values: readonly (number | null | undefined)[]): number | null {
  const v = values.filter((x): x is number => typeof x === 'number' && x >= 1 && x <= 10);
  if (v.length === 0) return null;
  return v.reduce((a, b) => a + b, 0) / v.length;
}

/**
 * Suggested overall rating (stored scale, integer 1–10) from the aspect values, or null when
 * there are fewer than two values (a single aspect is not a meaningful "average").
 * Rounds half up so 7.5 → 8 (= 4 stars).
 */
export function aspectSuggestion(values: readonly (number | null | undefined)[]): number | null {
  const present = values.filter((x): x is number => typeof x === 'number' && x >= 1 && x <= 10);
  if (present.length < 2) return null;
  const avg = aspectAverage(present);
  if (avg === null) return null;
  return Math.min(10, Math.max(1, Math.floor(avg + 0.5)));
}

/** "Average of your aspects: 4 stars". Average is shown on the star scale with one decimal. */
export function suggestionText(values: readonly (number | null | undefined)[]): string | null {
  const s = aspectSuggestion(values);
  const avg = aspectAverage(values);
  if (s === null || avg === null) return null;
  const stars = avg / 2;
  return `Average of your aspects: ${stars % 1 === 0 ? stars.toFixed(0) : stars.toFixed(1)} stars`;
}

export interface AspectGroupRow {
  group: string;
  aspectId: string;
  value: number;
}

/** Per-group, per-aspect averages for Stats (missing values ignored; no divide-by-zero). */
export function aspectAverages(
  rows: readonly AspectGroupRow[],
): Map<string, Map<string, { avg: number; count: number }>> {
  const acc = new Map<string, Map<string, { sum: number; count: number }>>();
  for (const r of rows) {
    if (!(r.value >= 1 && r.value <= 10)) continue;
    let g = acc.get(r.group);
    if (!g) acc.set(r.group, (g = new Map()));
    const a = g.get(r.aspectId) ?? { sum: 0, count: 0 };
    a.sum += r.value;
    a.count += 1;
    g.set(r.aspectId, a);
  }
  const out = new Map<string, Map<string, { avg: number; count: number }>>();
  for (const [group, m] of acc) {
    const gm = new Map<string, { avg: number; count: number }>();
    for (const [id, a] of m) gm.set(id, { avg: a.sum / a.count, count: a.count });
    out.set(group, gm);
  }
  return out;
}

/** CSV column name for an aspect: "aspect: Story" (documented in docs/backup-and-transfer.md). */
export function aspectCsvColumn(name: string): string {
  return `aspect: ${name}`;
}

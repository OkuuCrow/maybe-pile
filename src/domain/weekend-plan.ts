/**
 * §3.11 Plan my weekend. Picks Up Next / Planned items whose remaining-time
 * estimates (Pile Time) fit the time the user has. Deterministic for a given
 * seed: a 0/1 knapsack over 5-minute units whose value is the minutes used plus
 * a small seeded bonus (re-roll = new seed → a different near-optimal mix) and a
 * bonus for Up Next order. Per-day blocks are filled one after another from the
 * remaining pool (an item never spans two blocks). Items with unknown estimates
 * are excluded unless the caller supplies a manual estimate.
 */
export interface PlanCandidate {
  id: string;
  title: string;
  type: string;
  minutes: number | null;
  /** 0-based Up Next position, null when not in Up Next. */
  upNextPos: number | null;
}

export interface PlannedBlock {
  label: string;
  budgetMinutes: number;
  items: { id: string; title: string; type: string; minutes: number }[];
  usedMinutes: number;
}

export interface WeekendPlan {
  blocks: PlannedBlock[];
  usedMinutes: number;
  budgetMinutes: number;
  excludedUnknown: number;
  /** Pool items that could never fit (longer than the largest block). */
  tooLong: number;
}

const UNIT = 5;
export const MAX_POOL = 400;

/** Mulberry32: small, deterministic PRNG. */
export function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function knapsack(pool: { idx: number; w: number; v: number }[], cap: number): number[] {
  const best = new Float64Array(cap + 1);
  const take: Uint8Array[] = [];
  for (const it of pool) {
    const row = new Uint8Array(cap + 1);
    for (let c = cap; c >= it.w; c--) {
      const cand = (best[c - it.w] ?? 0) + it.v;
      if (cand > (best[c] ?? 0) + 1e-9) {
        best[c] = cand;
        row[c] = 1;
      }
    }
    take.push(row);
  }
  const out: number[] = [];
  let c = cap;
  for (let i = pool.length - 1; i >= 0; i--) {
    const it = pool[i];
    if (it && take[i]?.[c]) {
      out.push(it.idx);
      c -= it.w;
    }
  }
  return out.reverse();
}

export function planWeekend(
  candidates: readonly PlanCandidate[],
  blocks: readonly { label: string; minutes: number }[],
  seed: number,
): WeekendPlan {
  const rnd = seeded(seed);
  const known = candidates.filter((c) => c.minutes !== null && c.minutes > 0).slice(0, MAX_POOL);
  const excludedUnknown =
    candidates.length - candidates.filter((c) => c.minutes !== null && c.minutes > 0).length;
  const maxBlock = Math.max(0, ...blocks.map((b) => b.minutes));
  const tooLong = known.filter((c) => (c.minutes ?? 0) > maxBlock).length;
  // Seeded jitter makes re-rolls differ among near-equal choices; Up Next order is preferred.
  const weighted = known.map((c, idx) => {
    const m = c.minutes ?? 0;
    const upNext = c.upNextPos === null ? 0 : Math.max(0, 0.15 - c.upNextPos * 0.01);
    return { idx, w: Math.max(1, Math.ceil(m / UNIT)), v: m * (1 + upNext + rnd() * 0.12) };
  });
  const used = new Set<number>();
  const out: PlannedBlock[] = [];
  for (const b of blocks) {
    const cap = Math.max(0, Math.floor(b.minutes / UNIT));
    const pool = weighted.filter((w) => !used.has(w.idx) && w.w <= cap);
    const picked = cap > 0 ? knapsack(pool, cap) : [];
    const items = picked.flatMap((i) => {
      used.add(i);
      const c = known[i];
      return c ? [{ id: c.id, title: c.title, type: c.type, minutes: c.minutes ?? 0 }] : [];
    });
    out.push({
      label: b.label,
      budgetMinutes: b.minutes,
      items,
      usedMinutes: items.reduce((a, x) => a + x.minutes, 0),
    });
  }
  return {
    blocks: out,
    usedMinutes: out.reduce((a, b) => a + b.usedMinutes, 0),
    budgetMinutes: blocks.reduce((a, b) => a + b.minutes, 0),
    excludedUnknown,
    tooLong,
  };
}

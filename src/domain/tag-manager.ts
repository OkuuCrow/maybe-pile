/**
 * §7 Tag manager — pure normalization, merge planning and autocomplete ranking.
 *
 * Normalization (shared with Android via tests/golden/tags.json):
 *  - display: Unicode NFC, control characters removed, trimmed, inner whitespace collapsed,
 *    at most TAG_MAX_LENGTH characters (code points, never splitting a surrogate pair);
 *  - key: the existing `tagKey` (case- AND accent-insensitive: NFKD fold + lowercase), so
 *    "Café" and "cafe" are one tag. This is stricter than case-only uniqueness and matches
 *    every library created since 1.0 (documented in docs/product-decisions.md);
 *  - the display case of the first-created tag is kept: adding "SCI-FI" to a library that
 *    has "Sci-fi" reuses "Sci-fi";
 *  - at most TAGS_PER_ITEM tags per item.
 */
import { tagKey } from './normalize';

export const TAG_MAX_LENGTH = 64;
export const TAGS_PER_ITEM = 100;

/** C0/C1 controls plus the Unicode line/paragraph separators (U+2028, U+2029). */
const CONTROL_CHARS = new RegExp(`[\x00-\x1f\x7f-\x9f${String.fromCharCode(0x2028, 0x2029)}]`, 'g');

export function cleanTagName(raw: string): string {
  const s = raw
    .normalize('NFC')
    .replace(CONTROL_CHARS, ' ')
    .trim()
    .replace(/\s+/g, ' ');
  const cps = Array.from(s);
  return cps.length > TAG_MAX_LENGTH ? cps.slice(0, TAG_MAX_LENGTH).join('').trimEnd() : s;
}

export type TagNameCheck = { ok: true; name: string; key: string } | { ok: false; message: string };

export function checkTagName(raw: string): TagNameCheck {
  const name = cleanTagName(raw);
  if (name === '') return { ok: false, message: 'Enter a tag name.' };
  const key = tagKey(name);
  if (key === '') return { ok: false, message: 'Enter a tag name.' };
  return { ok: true, name, key };
}

export interface TagRow {
  id: number;
  name: string;
  count: number;
  /** ISO timestamp of the latest use (item_tags.added_at), or null. */
  lastUsedAt: string | null;
}

export type RenamePlan =
  | { kind: 'invalid'; message: string }
  | { kind: 'unchanged' }
  | { kind: 'rename'; name: string }
  | { kind: 'merge'; name: string; intoId: number; intoName: string };

/** Renaming onto another tag's key becomes a merge offer instead of an error. */
export function planRename(tags: readonly TagRow[], id: number, newName: string): RenamePlan {
  const c = checkTagName(newName);
  if (!c.ok) return { kind: 'invalid', message: c.message };
  const self = tags.find((t) => t.id === id);
  if (!self) return { kind: 'invalid', message: 'That tag no longer exists.' };
  const other = tags.find((t) => t.id !== id && tagKey(t.name) === c.key);
  if (other) return { kind: 'merge', name: c.name, intoId: other.id, intoName: other.name };
  if (self.name === c.name) return { kind: 'unchanged' };
  return { kind: 'rename', name: c.name };
}

export interface MergePreview {
  survivorId: number;
  removedIds: number[];
  /** Distinct items that end up tagged with the survivor. */
  itemsAffected: number;
  /** Items that already carried two or more of the merged tags. */
  itemsWithSeveral: number;
}

/** Preview from (tagId, itemId) pairs of the tags being merged. */
export function previewMerge(
  pairs: readonly { tagId: number; itemId: string }[],
  tagIds: readonly number[],
  survivorId: number,
): MergePreview {
  const set = new Set(tagIds);
  const per = new Map<string, number>();
  for (const p of pairs) if (set.has(p.tagId)) per.set(p.itemId, (per.get(p.itemId) ?? 0) + 1);
  let several = 0;
  for (const n of per.values()) if (n > 1) several += 1;
  return {
    survivorId,
    removedIds: tagIds.filter((t) => t !== survivorId),
    itemsAffected: per.size,
    itemsWithSeveral: several,
  };
}

export interface Suggestion {
  name: string;
  /** True for the explicit "Create '…'" entry. */
  create: boolean;
}

/**
 * Autocomplete ranking: prefix matches before substring matches; within each, frequency then
 * recency (newer first) then name. Already-chosen tags are excluded. "Create '…'" is offered
 * last and only when nothing has the same key.
 */
export function rankSuggestions(
  tags: readonly TagRow[],
  query: string,
  exclude: readonly string[] = [],
  limit = 8,
): Suggestion[] {
  const q = cleanTagName(query);
  const qk = tagKey(q);
  const ex = new Set(exclude.map(tagKey));
  const scored = tags
    .filter((t) => !ex.has(tagKey(t.name)))
    .map((t) => {
      const k = tagKey(t.name);
      const pos = qk === '' ? 0 : k.startsWith(qk) ? 0 : k.includes(qk) ? 1 : -1;
      return { t, pos };
    })
    .filter((x) => x.pos >= 0)
    .sort(
      (a, b) =>
        a.pos - b.pos ||
        b.t.count - a.t.count ||
        (b.t.lastUsedAt ?? '').localeCompare(a.t.lastUsedAt ?? '') ||
        a.t.name.localeCompare(b.t.name),
    )
    .slice(0, limit)
    .map((x) => ({ name: x.t.name, create: false }));
  if (qk !== '' && !tags.some((t) => tagKey(t.name) === qk) && !ex.has(qk))
    scored.push({ name: q, create: true });
  return scored;
}

/** Resolves a typed tag to the stored display spelling (first-created wins). */
export function canonicalTag(tags: readonly { name: string }[], raw: string): string | null {
  const c = checkTagName(raw);
  if (!c.ok) return null;
  return tags.find((t) => tagKey(t.name) === c.key)?.name ?? c.name;
}

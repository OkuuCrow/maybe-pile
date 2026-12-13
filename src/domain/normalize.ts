/**
 * Normalization rules used for uniqueness, duplicate detection and sorting.
 * They are deliberately locale-independent so results are identical on every OS.
 */

/** Removes diacritics and case: "Pokémon" → "pokemon". */
export function foldText(s: string): string {
  return s
    .normalize('NFKD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase();
}

/** C0/C1 controls plus U+2028/U+2029 (built from char codes so no raw separators sit in the source). */
const TAG_CONTROL_CHARS = new RegExp(`[\x00-\x1f\x7f-\x9f${String.fromCharCode(0x2028, 0x2029)}]`, 'g');

/**
 * Tag normalization: Unicode NFC, control characters → space, trimmed, inner whitespace
 * collapsed; uniqueness (`tagKey`) is case- and accent-insensitive. 2.4 added NFC and the
 * control-character rule (docs/features/tag-manager.md); keys are unchanged.
 */
export function normalizeTagDisplay(tag: string): string {
  return tag.normalize('NFC').replace(TAG_CONTROL_CHARS, ' ').trim().replace(/\s+/g, ' ');
}

export function tagKey(tag: string): string {
  return foldText(normalizeTagDisplay(tag));
}

/** De-duplicates tags by key, keeping the first spelling the user typed. */
export function uniqueTags(tags: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of tags) {
    const display = normalizeTagDisplay(raw);
    const key = tagKey(display);
    if (key === '' || seen.has(key)) continue;
    seen.add(key);
    out.push(display);
  }
  return out;
}

/**
 * Title key for duplicate detection: folded, leading English articles removed,
 * punctuation and whitespace collapsed. "The Witcher 3: Wild Hunt" → "witcher 3 wild hunt".
 */
export function titleKey(title: string): string {
  return foldText(title)
    .replace(/&/g, ' and ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .replace(/^(the|a|an) /, '');
}

/** Sort key: like the title key but keeps digits padded so "Part 2" sorts before "Part 10". */
export function sortTitle(title: string): string {
  return titleKey(title).replace(/\d+/g, (d) => d.padStart(8, '0'));
}

/** Strips HTML tags/entities from provider text (e.g. TVmaze summaries) into plain text. */
export function htmlToPlainText(input: string): string {
  const withBreaks = input.replace(/<\s*(br|\/p|\/div|\/li)\s*\/?>/gi, '\n');
  // Strip tags repeatedly so nested/overlapping fragments (e.g. "<scr<b>ipt>") cannot survive.
  let stripped = withBreaks;
  for (let prev = ''; prev !== stripped;) {
    prev = stripped;
    stripped = stripped.replace(/<[^>]*>/g, '');
  }
  // Decode entities in a single pass so "&amp;lt;" becomes "&lt;", not "<".
  const named: Record<string, string> = {
    nbsp: ' ',
    amp: '&',
    lt: '<',
    gt: '>',
    quot: '"',
    apos: "'",
  };
  const decoded = stripped.replace(
    /&(?:#(\d{1,7})|#x([0-9a-f]{1,6})|([a-z]+));/gi,
    (m, dec?: string, hex?: string, name?: string) => {
      if (dec !== undefined || hex !== undefined) {
        const code = dec !== undefined ? Number(dec) : parseInt(hex ?? '', 16);
        return code > 0 && code < 0x110000 ? String.fromCodePoint(code) : '';
      }
      return named[(name ?? '').toLowerCase()] ?? m;
    },
  );
  return decoded
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function truncate(s: string, max: number): string {
  if (s.length <= max) return s;
  let end = Math.max(0, max - 1);
  // Don't split a surrogate pair (emoji etc.): a lone high surrogate renders as a broken glyph.
  const last = s.charCodeAt(end - 1);
  if (end > 0 && last >= 0xd800 && last <= 0xdbff) end -= 1;
  return `${s.slice(0, end).trimEnd()}…`;
}

/** Normalizes an ISBN by removing hyphens/spaces; returns null if invalid. */
export function normalizeIsbn(raw: string | null | undefined): {
  isbn10: string | null;
  isbn13: string | null;
} {
  const s = (raw ?? '').replace(/[\s-]/g, '').toUpperCase();
  if (/^\d{9}[\dX]$/.test(s) && isbn10Valid(s)) return { isbn10: s, isbn13: null };
  if (/^\d{13}$/.test(s) && isbn13Valid(s)) return { isbn10: null, isbn13: s };
  return { isbn10: null, isbn13: null };
}

export function isbn10Valid(s: string): boolean {
  if (!/^\d{9}[\dX]$/.test(s)) return false;
  let sum = 0;
  for (let i = 0; i < 10; i++) {
    const c = s[i] ?? '0';
    sum += (c === 'X' ? 10 : Number(c)) * (10 - i);
  }
  return sum % 11 === 0;
}

export function isbn13Valid(s: string): boolean {
  if (!/^\d{13}$/.test(s)) return false;
  let sum = 0;
  for (let i = 0; i < 13; i++) sum += Number(s[i]) * (i % 2 === 0 ? 1 : 3);
  return sum % 10 === 0;
}

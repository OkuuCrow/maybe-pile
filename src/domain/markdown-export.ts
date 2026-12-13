/**
 * §3.10 Export to Markdown (export only — JSON export and full backups are the restore
 * formats). Pure: builds file names and file contents; the main process writes them
 * after an overwrite check.
 *
 * Safety:
 *  - Cross-platform file names: Windows-reserved names (CON, PRN, AUX, NUL, COM1–9,
 *    LPT1–9, with or without an extension), reserved characters <>:"/\|?* and control
 *    characters, trailing dots/spaces, NFC normalization, a byte-length cap, and
 *    case-insensitive collision handling (" (2)", " (3)" …).
 *  - YAML front matter: every string is emitted as a double-quoted scalar with full
 *    escaping, so titles with colons, quotes, newlines, '#', '&', '*', '!', '-', '?'
 *    or leading/trailing spaces stay plain data.
 */

export interface MdItem {
  id: string;
  type: string;
  title: string;
  status: string;
  rating: number | null;
  dateAdded: string;
  dateStarted: string | null;
  dateCompleted: string | null;
  releaseDate: string | null;
  tags: string[];
  moods: string[];
  lists: string[];
  externalIds: { kind: string; value: string }[];
  progress: string;
  favorite: boolean;
  notes: string;
  notesSpoiler: boolean;
  journal: { date: string; body: string; spoiler: boolean }[];
  /** 2.4 §2 highlights (location already formatted as text). */
  highlights?: { text: string; location: string | null; spoiler: boolean }[];
  /** Private data (opt-in only). */
  loans: string[];
  pricePaid: string | null;
  recommendedBy: string[];
  /** Relative path of a copied user-selected cover, when artwork copying is on. */
  coverFile: string | null;
}

export interface MdOptions {
  layout: 'per-item' | 'combined';
  includeNotes: boolean;
  includeJournal: boolean;
  /** 2.4 §2: highlights are exported only when the user opts in. */
  includeHighlights?: boolean;
  includeSpoilers: boolean;
  includePrivate: boolean;
}

/* ------------------------------------------------------------------ file names */

const WIN_RESERVED = /^(con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(\..*)?$/i;
const MAX_NAME_BYTES = 120;

export function sanitizeFileName(input: string, fallback = 'untitled'): string {
  let s = input.normalize('NFC');
  // eslint-disable-next-line no-control-regex
  s = s.replace(/[\u0000-\u001F\u007F<>:"/\\|?*]/g, '-');
  s = s.replace(/\s+/g, ' ').replace(/-{2,}/g, '-').trim();
  s = s.replace(/[. ]+$/g, '').replace(/^[. ]+/g, '');
  // Byte cap (UTF-8), never splitting a code point.
  const enc = new TextEncoder();
  if (enc.encode(s).length > MAX_NAME_BYTES) {
    let out = '';
    for (const ch of s) {
      if (enc.encode(out + ch).length > MAX_NAME_BYTES) break;
      out += ch;
    }
    s = out.replace(/[. ]+$/g, '');
  }
  if (!s) s = fallback;
  if (WIN_RESERVED.test(s)) s = `_${s}`;
  return s;
}

/** Assigns unique names (case-insensitive, NFC) given names already taken in the folder. */
export function uniqueNames(bases: readonly string[], ext: string, taken: Iterable<string> = []): string[] {
  const used = new Set([...taken].map((t) => t.normalize('NFC').toLowerCase()));
  return bases.map((b) => {
    let name = `${b}${ext}`;
    for (let n = 2; used.has(name.toLowerCase()); n++) name = `${b} (${n})${ext}`;
    used.add(name.toLowerCase());
    return name;
  });
}

/* ------------------------------------------------------------------ YAML */

export function yamlString(s: string): string {
  let out = '"';
  for (const ch of s) {
    const c = ch.codePointAt(0) ?? 0;
    if (ch === '"') out += '\\"';
    else if (ch === '\\') out += '\\\\';
    else if (ch === '\n') out += '\\n';
    else if (ch === '\r') out += '\\r';
    else if (ch === '\t') out += '\\t';
    else if (
      c < 0x20 ||
      c === 0x7f ||
      (c >= 0x80 && c <= 0x9f) ||
      c === 0x2028 ||
      c === 0x2029 ||
      c === 0xfeff
    )
      out += `\\u${c.toString(16).padStart(4, '0')}`;
    else out += ch;
  }
  return `${out}"`;
}

type YamlValue =
  string | number | boolean | null | readonly string[] | readonly { kind: string; value: string }[];

function yamlLine(key: string, v: YamlValue): string {
  if (v === null) return `${key}: null`;
  if (typeof v === 'number' || typeof v === 'boolean') return `${key}: ${String(v)}`;
  if (typeof v === 'string') return `${key}: ${yamlString(v)}`;
  if (v.length === 0) return `${key}: []`;
  if (typeof v[0] === 'string')
    return `${key}:\n${(v as readonly string[]).map((x) => `  - ${yamlString(x)}`).join('\n')}`;
  return `${key}:\n${(v as readonly { kind: string; value: string }[])
    .map((x) => `  - kind: ${yamlString(x.kind)}\n    value: ${yamlString(x.value)}`)
    .join('\n')}`;
}

export function frontMatter(it: MdItem, o: MdOptions): string {
  const lines: [string, YamlValue][] = [
    ['id', it.id],
    ['type', it.type],
    ['title', it.title],
    ['status', it.status],
    ['rating', it.rating === null ? null : it.rating / 2],
    ['favorite', it.favorite],
    ['date_added', it.dateAdded],
    ['date_started', it.dateStarted],
    ['date_completed', it.dateCompleted],
    ['release_date', it.releaseDate],
    ['tags', it.tags],
    ['moods', it.moods],
    ['lists', it.lists],
    ['external_ids', it.externalIds],
    ['progress', it.progress],
  ];
  if (it.coverFile) lines.push(['cover', it.coverFile]);
  if (o.includePrivate) {
    lines.push(['price_paid', it.pricePaid]);
    lines.push(['recommended_by', it.recommendedBy]);
    lines.push(['loans', it.loans]);
  }
  return `---\n${lines.map(([k, v]) => yamlLine(k, v)).join('\n')}\n---\n`;
}

/** Markdown body text is escaped only where it could become structure (a leading '#', '---', etc.). */
function mdText(s: string): string {
  return s
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((l) => (/^(#|---|===|>|\d+\.\s|[-*+]\s)/.test(l) ? `\\${l}` : l))
    .join('\n');
}

export function itemBody(it: MdItem, o: MdOptions, headingLevel = 1): string {
  const h = '#'.repeat(headingLevel);
  const parts = [`${h} ${it.title.replace(/[\r\n]+/g, ' ')}`];
  if (it.coverFile) parts.push(`![Cover](<${it.coverFile.replace(/>/g, '%3E')}>)`);
  if (o.includeNotes && it.notes.trim() && (o.includeSpoilers || !it.notesSpoiler))
    parts.push(`${h}# Notes\n\n${mdText(it.notes.trim())}`);
  if (o.includeJournal) {
    const j = it.journal.filter((e) => o.includeSpoilers || !e.spoiler);
    if (j.length)
      parts.push(
        `${h}# Journal\n\n${j.map((e) => `**${e.date}**\n\n${mdText(e.body.trim())}`).join('\n\n')}`,
      );
  }
  if (o.includeHighlights) {
    const hs = (it.highlights ?? []).filter((x) => o.includeSpoilers || !x.spoiler);
    if (hs.length)
      parts.push(
        `${h}# Highlights\n\n${hs
          .map((x) => {
            const quote = mdText(x.text.trim())
              .split('\n')
              .map((l) => `> ${l}`)
              .join('\n');
            return x.location ? `${quote}\n>\n> — ${mdText(x.location)}` : quote;
          })
          .join('\n\n')}`,
      );
  }
  return `${parts.join('\n\n')}\n`;
}

export function itemFile(it: MdItem, o: MdOptions): string {
  return `${frontMatter(it, o)}\n${itemBody(it, o)}`;
}

export const TYPE_FOLDERS: Record<string, string> = {
  movie: 'Movies',
  tv: 'TV',
  anime: 'Anime',
  game: 'Games',
  book: 'Books',
};

export interface MdFile {
  /** Relative path inside the chosen folder, using '/' separators. */
  path: string;
  content: string;
}

/**
 * Builds the files. `taken` maps a relative folder ('' or 'Movies') to the names already
 * present there so collisions with existing files get new names (nothing is overwritten
 * silently; the caller also re-checks before writing).
 */
export function buildMarkdownExport(
  items: readonly MdItem[],
  o: MdOptions,
  taken: ReadonlyMap<string, readonly string[]> = new Map(),
  combinedName = 'Maybe Pile export',
): MdFile[] {
  if (o.layout === 'combined') {
    const [name] = uniqueNames([sanitizeFileName(combinedName)], '.md', taken.get('') ?? []);
    const body = items
      .map(
        (it) =>
          `${'```yaml'}\n${frontMatter(it, o).replace(/^---\n|---\n$/g, '')}${'```'}\n\n${itemBody(it, o, 2)}`,
      )
      .join('\n---\n\n');
    return [{ path: name ?? 'export.md', content: `# ${combinedName}\n\n${body}` }];
  }
  const out: MdFile[] = [];
  const byType = new Map<string, MdItem[]>();
  for (const it of items) byType.set(it.type, [...(byType.get(it.type) ?? []), it]);
  for (const [type, list] of byType) {
    const folder = TYPE_FOLDERS[type] ?? sanitizeFileName(type);
    const names = uniqueNames(
      list.map((it) => sanitizeFileName(it.title)),
      '.md',
      taken.get(folder) ?? [],
    );
    list.forEach((it, i) =>
      out.push({ path: `${folder}/${names[i] ?? `${it.id}.md`}`, content: itemFile(it, o) }),
    );
  }
  return out;
}

/**
 * iCalendar (RFC 5545) export for Release Radar. All-day events only.
 *
 * - TEXT values escape backslash, semicolon, comma and newlines (§3.3.11).
 * - Lines are folded at 75 octets (UTF-8 bytes, never splitting a character)
 *   with CRLF + one space (§3.1).
 * - UIDs are stable per item (`release-<itemId>@maybe-pile`), so re-importing
 *   an updated file moves the event instead of duplicating it.
 */

export interface IcsEvent {
  itemId: string;
  /** Full-precision local date YYYY-MM-DD. */
  date: string;
  summary: string;
  description?: string;
}

export function escapeText(s: string): string {
  return s
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r\n|\r|\n/g, '\\n');
}

export function foldLine(line: string): string {
  const enc = new TextEncoder();
  if (enc.encode(line).length <= 75) return line;
  const parts: string[] = [];
  let cur = '';
  let curBytes = 0;
  let limit = 75;
  for (const ch of line) {
    const b = enc.encode(ch).length;
    if (curBytes + b > limit) {
      parts.push(cur);
      cur = '';
      curBytes = 0;
      limit = 74; // continuation lines start with a space
    }
    cur += ch;
    curBytes += b;
  }
  parts.push(cur);
  return parts.join('\r\n ');
}

const compactDate = (d: string) => d.replace(/-/g, '');

function nextDay(d: string): string {
  const t = new Date(`${d}T00:00:00Z`);
  t.setUTCDate(t.getUTCDate() + 1);
  return t.toISOString().slice(0, 10);
}

export function buildIcs(events: readonly IcsEvent[], now: Date): string {
  const stamp = now
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d{3}/, '');
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Maybe Pile//Release Radar//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
  ];
  for (const e of events) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(e.date)) continue;
    lines.push(
      'BEGIN:VEVENT',
      `UID:release-${e.itemId}@maybe-pile`,
      `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${compactDate(e.date)}`,
      `DTEND;VALUE=DATE:${compactDate(nextDay(e.date))}`,
      `SUMMARY:${escapeText(e.summary)}`,
      ...(e.description ? [`DESCRIPTION:${escapeText(e.description)}`] : []),
      'TRANSP:TRANSPARENT',
      'END:VEVENT',
    );
  }
  lines.push('END:VCALENDAR');
  return `${lines.map(foldLine).join('\r\n')}\r\n`;
}

/** 2.4: a general event (explicit UID; all-day or timed in UTC) used by the airing schedule. */
export interface IcsEventFull {
  uid: string;
  /** Local/air date YYYY-MM-DD (used for all-day events). */
  date: string;
  /** UTC instant for timed events; null for all-day. */
  startUtc: string | null;
  durationMinutes: number | null;
  summary: string;
  description?: string;
}

const compactUtc = (iso: string) =>
  new Date(iso)
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d{3}/, '');

export function buildEventIcs(events: readonly IcsEventFull[], now: Date, prodId = 'Airing'): string {
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    `PRODID:-//Maybe Pile//${prodId}//EN`,
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
  ];
  for (const e of events) {
    if (!/^[A-Za-z0-9@._-]{1,200}$/.test(e.uid)) continue;
    const timed = e.startUtc !== null && Number.isFinite(Date.parse(e.startUtc));
    if (!timed && !/^\d{4}-\d{2}-\d{2}$/.test(e.date)) continue;
    lines.push('BEGIN:VEVENT', `UID:${e.uid}`, `DTSTAMP:${compactUtc(now.toISOString())}`);
    if (timed) {
      const start = e.startUtc as string;
      const end = new Date(Date.parse(start) + (e.durationMinutes ?? 30) * 60_000).toISOString();
      lines.push(`DTSTART:${compactUtc(start)}`, `DTEND:${compactUtc(end)}`);
    } else {
      lines.push(
        `DTSTART;VALUE=DATE:${compactDate(e.date)}`,
        `DTEND;VALUE=DATE:${compactDate(nextDay(e.date))}`,
      );
    }
    lines.push(
      `SUMMARY:${escapeText(e.summary)}`,
      ...(e.description ? [`DESCRIPTION:${escapeText(e.description)}`] : []),
      'TRANSP:TRANSPARENT',
      'END:VEVENT',
    );
  }
  lines.push('END:VCALENDAR');
  return `${lines.map(foldLine).join('\r\n')}\r\n`;
}

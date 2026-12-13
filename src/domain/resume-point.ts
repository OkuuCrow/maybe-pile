/**
 * §4 Movie resume point — pure parsing, formatting and progress math.
 *
 * Grammar (case-insensitive, surrounding whitespace ignored):
 *   h:mm:ss      "1:12:30"   minutes and seconds must be 0–59
 *   m:ss         "72:30"     minutes may exceed 59; seconds 0–59
 *   unit form    "1h12m", "1h 12m 30s", "72m", "4350s", "1.5h", "90 min"
 *   plain number "72"        read as minutes (what people type for movies)
 * Values are whole seconds, 0 – 24 h. Shared with the Android port through
 * tests/golden/resume-point.json.
 */
export const RESUME_MAX_SECONDS = 24 * 60 * 60;

export type ParseResult = { ok: true; seconds: number } | { ok: false; message: string };

const UNIT_RE =
  /^(?:(\d+(?:\.\d+)?)\s*h(?:ours?|rs?)?)?\s*(?:(\d+(?:\.\d+)?)\s*m(?:in(?:utes?|s)?)?)?\s*(?:(\d+)\s*s(?:ec(?:onds?|s)?)?)?$/;

export function parseResumeInput(raw: string): ParseResult {
  const s = raw.trim().toLowerCase();
  if (s === '') return { ok: false, message: 'Enter a time, for example 1:12:30 or 72m.' };
  if (s.length > 20) return { ok: false, message: 'That time is too long to read.' };
  let seconds: number | null = null;

  const colon = s.split(':');
  if (colon.length >= 2 && colon.length <= 3 && colon.every((p) => /^\d+$/.test(p))) {
    const nums = colon.map(Number);
    if (nums.length === 3) {
      const [h, m, sec] = nums as [number, number, number];
      if (m > 59 || sec > 59) return { ok: false, message: 'Minutes and seconds must be 0–59 in h:mm:ss.' };
      seconds = h * 3600 + m * 60 + sec;
    } else {
      const [m, sec] = nums as [number, number];
      if (sec > 59) return { ok: false, message: 'Seconds must be 0–59.' };
      seconds = m * 60 + sec;
    }
  } else if (/^\d+$/.test(s)) {
    seconds = Number(s) * 60;
  } else {
    const m = UNIT_RE.exec(s);
    if (m && (m[1] !== undefined || m[2] !== undefined || m[3] !== undefined)) {
      const h = m[1] !== undefined ? Number(m[1]) : 0;
      const min = m[2] !== undefined ? Number(m[2]) : 0;
      const sec = m[3] !== undefined ? Number(m[3]) : 0;
      seconds = Math.round(h * 3600 + min * 60 + sec);
    }
  }
  if (seconds === null || !Number.isFinite(seconds))
    return { ok: false, message: 'Use a time like 1:12:30, 72:30, 1h12m, 72m or 4350s.' };
  if (seconds > RESUME_MAX_SECONDS) return { ok: false, message: 'A resume point can be at most 24 hours.' };
  return { ok: true, seconds };
}

/** Always h:mm:ss ("0:05:00", "1:12:30"). */
export function formatResume(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
}

/** Spoken form for screen readers: "1 hour 12 minutes 30 seconds". */
export function spokenResume(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const parts: string[] = [];
  if (h) parts.push(`${h} hour${h === 1 ? '' : 's'}`);
  if (m) parts.push(`${m} minute${m === 1 ? '' : 's'}`);
  if (sec || parts.length === 0) parts.push(`${sec} second${sec === 1 ? '' : 's'}`);
  return parts.join(' ');
}

export interface ResumeProgress {
  seconds: number;
  label: string;
  /** null when the runtime is unknown. Clamped to 0–100 for display. */
  percent: number | null;
  /** Remaining seconds (null when the runtime is unknown). Never negative. */
  remainingSeconds: number | null;
  /** The stored position is past the (new) runtime: show a notice; stored data is not changed. */
  beyondRuntime: boolean;
}

export function resumeProgress(seconds: number, runtimeMinutes: number | null): ResumeProgress {
  const runtime = runtimeMinutes && runtimeMinutes > 0 ? runtimeMinutes * 60 : null;
  if (runtime === null)
    return {
      seconds,
      label: formatResume(seconds),
      percent: null,
      remainingSeconds: null,
      beyondRuntime: false,
    };
  const beyond = seconds > runtime;
  const pct = Math.min(100, Math.round((seconds / runtime) * 100));
  return {
    seconds,
    label: formatResume(seconds),
    percent: pct,
    remainingSeconds: Math.max(0, runtime - seconds),
    beyondRuntime: beyond,
  };
}

/** "Paused at 1:12:30 — 58%" / "Paused at 1:12:30". */
export function resumeSummary(p: ResumeProgress): string {
  return p.percent === null ? `Paused at ${p.label}` : `Paused at ${p.label} — ${p.percent}%`;
}

/**
 * Status suggestion after setting a resume point. Never forced: Planned (and On hold)
 * movies get a suggestion to move to In Progress; other statuses get none.
 */
export function resumeStatusSuggestion(
  status: 'planned' | 'in_progress' | 'completed' | 'on_hold' | 'dropped',
  seconds: number,
): 'in_progress' | null {
  if (seconds <= 0) return null;
  return status === 'planned' || status === 'on_hold' ? 'in_progress' : null;
}

/** Current resume point from position events of one pass (latest wins; null value = cleared). */
export function currentResume(
  events: readonly { value: number | null; at: string; seq: number }[],
  lastViewingAt: string | null,
): number | null {
  let best: { value: number | null; at: string; seq: number } | null = null;
  for (const e of events) {
    if (!best || e.at > best.at || (e.at === best.at && e.seq > best.seq)) best = e;
  }
  if (!best || best.value === null) return null;
  // A viewing logged after the latest position means the movie was finished since.
  if (lastViewingAt !== null && lastViewingAt > best.at) return null;
  return best.value;
}

/** Quick-adjust helper (+/- minutes), clamped to 0 … 24 h. */
export function adjustResume(seconds: number, deltaMinutes: number): number {
  return Math.max(0, Math.min(RESUME_MAX_SECONDS, seconds + deltaMinutes * 60));
}

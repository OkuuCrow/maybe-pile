/**
 * 2.5 visual pass: "the look" — accent palettes, the motion system and the decorative
 * switches (celebrations, illustrations, paper texture, greeting).
 *
 * Pure and framework-free so it is unit-testable and portable (the Tauri port reuses it).
 * Values here are the *only* source of accent colors and motion timings; CSS reads them
 * through custom properties set by the renderer (styles/tokens.css mirrors the defaults).
 */
import type { ThemeTokens } from './themes';

/* ------------------------------------------------------------------ accents */

export const ACCENTS = ['plum', 'teal', 'marigold', 'ink', 'berry'] as const;
export type Accent = (typeof ACCENTS)[number];
export const ACCENT_LABELS: Record<Accent, string> = {
  plum: 'Plum',
  teal: 'Teal',
  marigold: 'Marigold',
  ink: 'Ink',
  berry: 'Berry-red',
};

/** The colors an accent palette replaces. Every set is contrast-tested in both schemes. */
export interface AccentSet {
  accent: string;
  onAccent: string;
  accentHover: string;
  accentSubtle: string;
  focus: string;
}

export const ACCENT_PALETTES: Record<Accent, Record<'light' | 'dark', AccentSet>> = {
  plum: {
    light: {
      accent: '#7A3E6D',
      onAccent: '#FFFFFF',
      accentHover: '#64305A',
      accentSubtle: '#F1E4EE',
      focus: '#7A3E6D',
    },
    dark: {
      accent: '#D49AC6',
      onAccent: '#1E1B19',
      accentHover: '#E2B4D6',
      accentSubtle: '#3D2C38',
      focus: '#E2B4D6',
    },
  },
  teal: {
    light: {
      accent: '#1D6767',
      onAccent: '#FFFFFF',
      accentHover: '#155353',
      accentSubtle: '#DCEDEB',
      focus: '#1D6767',
    },
    dark: {
      accent: '#6CCBC4',
      onAccent: '#10201F',
      accentHover: '#8ADAD4',
      accentSubtle: '#1E3533',
      focus: '#8ADAD4',
    },
  },
  marigold: {
    light: {
      accent: '#875700',
      onAccent: '#FFFFFF',
      accentHover: '#704800',
      accentSubtle: '#F7E9C6',
      focus: '#875700',
    },
    dark: {
      accent: '#F0B93A',
      onAccent: '#1E1B19',
      accentHover: '#F5CB66',
      accentSubtle: '#3A3020',
      focus: '#F5CB66',
    },
  },
  ink: {
    light: {
      accent: '#2E2925',
      onAccent: '#FCFAF7',
      accentHover: '#171411',
      accentSubtle: '#E6E0D8',
      focus: '#2E2925',
    },
    dark: {
      accent: '#E6DFD6',
      onAccent: '#1E1B19',
      accentHover: '#FFFFFF',
      accentSubtle: '#38322D',
      focus: '#FFFFFF',
    },
  },
  berry: {
    light: {
      accent: '#A22339',
      onAccent: '#FFFFFF',
      accentHover: '#871C2F',
      accentSubtle: '#F6E0E3',
      focus: '#A22339',
    },
    dark: {
      accent: '#F2899A',
      onAccent: '#1E1B19',
      accentHover: '#F7A9B5',
      accentSubtle: '#3D2529',
      focus: '#F7A9B5',
    },
  },
};

/**
 * Applies an accent palette to a *built-in* Pile theme. Custom themes and the High
 * Contrast themes keep their own accent (they were tuned/checked as a whole).
 */
export function withAccent(tokens: ThemeTokens, accent: Accent): ThemeTokens {
  const set = ACCENT_PALETTES[accent][tokens.colorScheme];
  return { ...tokens, colors: { ...tokens.colors, ...set } };
}

/* ------------------------------------------------------------------ motion */

/** User preference. 'system' follows the OS `prefers-reduced-motion` (Reduced when set, else Full). */
export const MOTION_PREFS = ['system', 'full', 'reduced', 'off'] as const;
export type MotionPref = (typeof MOTION_PREFS)[number];
export type MotionLevel = 'full' | 'reduced' | 'off';

/** Duration tokens in ms (docs/design-language.md §Motion). `celebrate` is the only long one. */
export const DURATIONS = {
  instant: 90,
  quick: 150,
  base: 220,
  slow: 320,
  celebrate: 900,
} as const;
export type DurationToken = keyof typeof DURATIONS;

/** Easing tokens (CSS cubic-bezier strings). */
export const EASINGS = {
  standard: 'cubic-bezier(0.2, 0, 0, 1)',
  enter: 'cubic-bezier(0, 0, 0.2, 1)',
  exit: 'cubic-bezier(0.4, 0, 1, 1)',
  springSoft: 'cubic-bezier(0.34, 1.4, 0.64, 1)',
} as const;
export type EasingToken = keyof typeof EASINGS;

/** Reduced motion replaces movement with fades no longer than this. */
export const REDUCED_FADE_MAX_MS = 120;
/** Compact density shortens durations by ~25%. */
export const COMPACT_FACTOR = 0.75;

export interface MotionInputs {
  pref: MotionPref;
  osReduced: boolean;
  /** Settings → Appearance → Reduce effects. */
  reduceEffects: boolean;
  /** A High Contrast theme is active (or the OS asks for more contrast). */
  highContrast: boolean;
  density: 'compact' | 'normal' | 'spacious';
  /** Settings → Appearance → Celebrations. */
  celebrations: boolean;
}

export interface ResolvedMotion {
  level: MotionLevel;
  /** Multiplier applied to every duration token (0 when Off). */
  scale: number;
  /** Movement (transform) animations allowed. */
  movement: boolean;
  /** Purely decorative motion (wiggles, shimmer, staggered entrances). */
  decorative: boolean;
  /** Paper-confetti "done" flourish and the Pick for Me shuffle. */
  celebrate: boolean;
}

/** One place that decides what may animate. CSS mirrors it via <html data-motion>. */
export function resolveMotion(i: MotionInputs): ResolvedMotion {
  let level: MotionLevel = i.pref === 'system' ? (i.osReduced ? 'reduced' : 'full') : i.pref;
  // Reduce effects and High Contrast never get decorative motion; movement becomes fades.
  if (level === 'full' && (i.reduceEffects || i.highContrast)) level = 'reduced';
  if (level === 'off') return { level, scale: 0, movement: false, decorative: false, celebrate: false };
  if (level === 'reduced')
    return { level, scale: 1, movement: false, decorative: false, celebrate: false };
  const compact = i.density === 'compact';
  return {
    level,
    scale: compact ? COMPACT_FACTOR : 1,
    movement: true,
    decorative: !compact,
    celebrate: i.celebrations,
  };
}

/** Resolved duration (ms) for a token under a motion state; Reduced caps at a short fade. */
export function durationMs(token: DurationToken, m: ResolvedMotion): number {
  if (m.level === 'off') return 0;
  if (m.level === 'reduced') return Math.min(REDUCED_FADE_MAX_MS, DURATIONS[token]);
  return Math.round(DURATIONS[token] * m.scale);
}

/** Stagger for list entrances: ≤30 ms apart, only the first 8 items animate. */
export const STAGGER_MS = 30;
export const STAGGER_MAX_ITEMS = 8;
export function staggerDelay(index: number, m: ResolvedMotion): number {
  if (!m.decorative || index >= STAGGER_MAX_ITEMS || index < 0) return 0;
  return Math.round(index * STAGGER_MS * m.scale);
}

/* ------------------------------------------------------------------ greeting */

export type DayPart = 'morning' | 'afternoon' | 'evening' | 'night';
export function dayPart(hour: number): DayPart {
  if (hour >= 5 && hour < 12) return 'morning';
  if (hour >= 12 && hour < 17) return 'afternoon';
  if (hour >= 17 && hour < 22) return 'evening';
  return 'night';
}
export const GREETINGS: Record<DayPart, string> = {
  morning: 'Good morning',
  afternoon: 'Good afternoon',
  evening: 'Good evening',
  night: 'Up late?',
};

/** "3 in progress · 12 planned" — the one useful line under the greeting. */
export function pileSummaryLine(counts: { inProgress: number; planned: number }): string {
  if (counts.inProgress === 0 && counts.planned === 0) return 'Your pile is empty — for now.';
  const parts: string[] = [];
  if (counts.inProgress > 0) parts.push(`${counts.inProgress} in progress`);
  if (counts.planned > 0) parts.push(`${counts.planned} planned`);
  return parts.join(' · ');
}

/* ------------------------------------------------------------------ confetti */

/**
 * Deterministic paper-confetti layout (a handful of pieces, never a loop). Positions are
 * returned as unitless offsets the renderer maps to CSS custom properties.
 */
export interface ConfettiPiece {
  dx: number;
  dy: number;
  rot: number;
  tone: 0 | 1 | 2;
  delay: number;
}
export function confettiPieces(count = 10, seed = 7): ConfettiPiece[] {
  let s = seed >>> 0 || 1;
  const rnd = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0x100000000;
  };
  const n = Math.max(0, Math.min(14, count));
  return Array.from({ length: n }, (_, i) => {
    const angle = (i / n) * Math.PI * 2 + rnd() * 0.5;
    const dist = 26 + rnd() * 22;
    return {
      dx: Math.round(Math.cos(angle) * dist),
      dy: Math.round(Math.sin(angle) * dist - 12),
      rot: Math.round(rnd() * 360),
      tone: (i % 3) as 0 | 1 | 2,
      delay: Math.round(rnd() * 80),
    };
  });
}

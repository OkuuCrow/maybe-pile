/**
 * Theme format, validation and token mapping.
 *
 * Security: theme files are untrusted. Values are restricted to strict hex
 * colors, bounded numbers and enums. Nothing from a theme is ever concatenated
 * into CSS text; the renderer applies each validated value with
 * `style.setProperty(name, value)` where `name` comes from the fixed TOKEN_VARS
 * table below, never from the file.
 *
 * Unknown keys are *rejected* (not ignored) so typos are surfaced to the user.
 */
import { z } from 'zod';
import { contrastRatio, HEX_COLOR_RE } from './contrast';

export const THEME_FORMAT = 'maybepile-theme';
/**
 * v2 (2.3): corner shape and density are no longer theme presets (they are the user's
 * Appearance settings: Corner style + Density). A theme may instead *tune* the token
 * scale within validated ranges (`tuning`) and *suggest* presets (`preferred`), which
 * the user can choose to apply when importing. v1 files are converted with warnings.
 * v3 (2.5 visual pass): optional EXTRA_TOKENS (accent hover/subtle, marigold highlight, info,
 * divider, media-type accents). Missing ones are derived from the closest v2 tokens
 * (deriveExtra), so every v2 theme keeps working unchanged.
 */
export const THEME_SCHEMA_VERSION = 3;
/** Versions accepted on import (v1 is converted; v2 files are valid v3 files without the 2.5 tokens). */
export const THEME_SCHEMA_ACCEPTED = [1, 2, 3] as const;
export const THEME_MAX_BYTES = 64 * 1024;

export const COLOR_TOKENS = [
  'bg',
  'surface',
  'surfaceAlt',
  'text',
  'textMuted',
  'accent',
  'onAccent',
  'border',
  'focus',
  'planned',
  'inProgress',
  'completed',
  'onHold',
  'dropped',
  'success',
  'warning',
  'danger',
] as const;
export type ColorToken = (typeof COLOR_TOKENS)[number];

/**
 * State badge colors added in 1.2 ("Snoozed", "Ignored", "In pile", "New").
 * Optional in theme files so older themes stay valid; missing values fall back
 * to STATE_DEFAULTS for the theme's color scheme. Badges always carry text and
 * an icon too, so color is never the only signal.
 */
export const STATE_TOKENS = ['snoozed', 'ignored', 'inPile', 'newItem'] as const;
export type StateToken = (typeof STATE_TOKENS)[number];
/**
 * 2.5 tokens (theme schema v3). Optional so older themes stay valid; missing values are
 * derived (deriveExtra). Media-type accents are decorative (spine stripes, chip icons,
 * heatmap) and always paired with an icon and a text label.
 */
export const EXTRA_TOKENS = [
  'accentHover',
  'accentSubtle',
  'highlight',
  'onHighlight',
  'info',
  'divider',
  'movie',
  'tv',
  'anime',
  'game',
  'book',
] as const;
export type ExtraToken = (typeof EXTRA_TOKENS)[number];
export const MEDIA_ACCENT_TOKENS = ['movie', 'tv', 'anime', 'game', 'book'] as const;
export type AnyColorToken = ColorToken | StateToken | ExtraToken;
export const ALL_COLOR_TOKENS: readonly AnyColorToken[] = [...COLOR_TOKENS, ...STATE_TOKENS, ...EXTRA_TOKENS];

/** Scheme defaults for the v3 tokens that are not derived from another token. */
export const EXTRA_DEFAULTS: Record<
  'light' | 'dark',
  Pick<Record<ExtraToken, string>, 'highlight' | 'onHighlight' | (typeof MEDIA_ACCENT_TOKENS)[number]>
> = {
  light: {
    highlight: '#E0A100',
    onHighlight: '#26211D',
    movie: '#A63A57',
    tv: '#2A688B',
    anime: '#7A4BAE',
    game: '#3A7536',
    book: '#946000',
  },
  dark: {
    highlight: '#F0B93A',
    onHighlight: '#1E1B19',
    movie: '#F08FA8',
    tv: '#7FC1E6',
    anime: '#C3A3EE',
    game: '#93CF8A',
    book: '#E6B860',
  },
};

export const STATE_DEFAULTS: Record<'light' | 'dark', Record<StateToken, string>> = {
  light: { snoozed: '#5B4B8A', ignored: '#57534B', inPile: '#276B2B', newItem: '#1F5FA6' },
  dark: { snoozed: '#C4B5FD', ignored: '#ABA79F', inPile: '#7BD389', newItem: '#7DB9F0' },
};

/** v1 only (converted on import / by migration v8). */
export const V1_RADIUS_OPTIONS = ['none', 'small', 'medium', 'large'] as const;
export const V1_DENSITY_OPTIONS = ['compact', 'comfortable'] as const;

/** 2.3 appearance presets (Settings -> Appearance). */
export const CORNER_STYLES = ['square', 'slight', 'round'] as const;
export type CornerStyle = (typeof CORNER_STYLES)[number];
export const DENSITIES = ['compact', 'normal', 'spacious'] as const;
export type Density = (typeof DENSITIES)[number];

/**
 * Shape tokens per corner style, in CSS px: [xs badges/chips, sm controls, md cards, lg overlays].
 * `round` is the pre-2.3 look. --radius-round (9999px) is separate and reserved for
 * toggles, radio buttons and circular avatars/spinners.
 */
export const CORNER_RADII: Record<CornerStyle, readonly [number, number, number, number]> = {
  square: [0, 1, 2, 2],
  slight: [2, 3, 4, 6],
  round: [12, 8, 12, 16],
};

/** Density metrics in CSS px at 100% text size (docs/customization.md). Mirrored in styles/tokens.css. */
export const DENSITY_METRICS = {
  normal: {
    font: 14,
    line: 1.4,
    control: 32,
    row: 34,
    icon: 16,
    header: 44,
    sidebar: 208,
    coverMin: 140,
    gap: 8,
    cardPad: 12,
    dialogPad: 20,
    toastPad: 12,
  },
  compact: {
    font: 12.5,
    line: 1.3,
    control: 24,
    row: 26,
    icon: 14,
    header: 32,
    sidebar: 156,
    coverMin: 92,
    gap: 4,
    cardPad: 8,
    dialogPad: 12,
    toastPad: 7,
  },
  spacious: {
    font: 15,
    line: 1.5,
    control: 44,
    row: 48,
    icon: 18,
    header: 52,
    sidebar: 220,
    coverMin: 160,
    gap: 10,
    cardPad: 16,
    dialogPad: 24,
    toastPad: 14,
  },
} as const satisfies Record<Density, Record<string, number>>;

/** Accessibility floors (hard): 24px targets (WCAG 2.2 2.5.8), 12px text. */
export const MIN_TARGET_PX = 24;
export const MIN_FONT_PX = 12;
/** 'pile' (2.5 default): bundled Figtree for UI + Fraunces for headings. The rest are system fonts. */
export const FONT_FAMILY_OPTIONS = ['pile', 'system', 'humanist', 'serif', 'mono'] as const;
export const FONT_SCALE_MIN = 0.85;
export const FONT_SCALE_MAX = 1.5;

/** Font stacks are a fixed allowlist of bundled or locally installed fonts — no URLs. */
export const FONT_STACKS: Record<(typeof FONT_FAMILY_OPTIONS)[number], string> = {
  pile: '"MP Figtree", system-ui, -apple-system, "Segoe UI", Roboto, "Noto Sans", "Helvetica Neue", Arial, sans-serif',
  system: 'system-ui, -apple-system, "Segoe UI", Roboto, "Noto Sans", "Helvetica Neue", Arial, sans-serif',
  humanist: '"Seravek", "Gill Sans Nova", Ubuntu, Calibri, "DejaVu Sans", source-sans-pro, sans-serif',
  serif: '"Iowan Old Style", "Palatino Linotype", "URW Palladio L", P052, Georgia, serif',
  mono: 'ui-monospace, "Cascadia Code", "Source Code Pro", Menlo, Consolas, "DejaVu Sans Mono", monospace',
};

/** Heading/display stack: Fraunces only with the 'pile' pairing; other choices use their body stack. */
export const DISPLAY_STACK_PILE =
  '"MP Fraunces", "Iowan Old Style", "Palatino Linotype", "URW Palladio L", P052, Georgia, serif';
export function displayStack(f: (typeof FONT_FAMILY_OPTIONS)[number]): string {
  return f === 'pile' ? DISPLAY_STACK_PILE : FONT_STACKS[f];
}

const hexColor = z.string().regex(HEX_COLOR_RE, 'Colors must be hex values like #1A2B3C or #1A2B3CFF.');

const colorsShape = {
  ...(Object.fromEntries(COLOR_TOKENS.map((k) => [k, hexColor])) as Record<ColorToken, typeof hexColor>),
  ...(Object.fromEntries(STATE_TOKENS.map((k) => [k, hexColor.optional()])) as Record<
    StateToken,
    z.ZodOptional<typeof hexColor>
  >),
  ...(Object.fromEntries(EXTRA_TOKENS.map((k) => [k, hexColor.optional()])) as Record<
    ExtraToken,
    z.ZodOptional<typeof hexColor>
  >),
};

/** Theme names are shown as plain text, but files are untrusted: no markup, links or control characters. */
const themeName = z
  .string()
  .trim()
  .min(1, 'Theme name is required.')
  .max(60, 'Theme name must be at most 60 characters.')
  .refine(
    (v) =>
      !/[<>]|url\(|:\/\//i.test(v) &&
      ![...v].some((ch) => {
        const c = ch.charCodeAt(0);
        return c < 0x20 || c === 0x7f;
      }),
    'Theme names cannot contain markup, links or control characters.',
  );

/** Optional token tuning (strict ranges; accessibility floors are enforced again when applied). */
export const ThemeTuningSchema = z.strictObject({
  /** Multiplies the corner-style radii; each radius is clamped to 0-16 px. */
  radiusScale: z.number().min(0).max(2).optional(),
  /** Multiplies spacing (gaps, padding). */
  spaceScale: z.number().min(0.75).max(1.25).optional(),
  /** Control height (px) in Normal / Compact density. */
  controlHeight: z.number().int().min(22).max(48).optional(),
  compactControlHeight: z.number().int().min(22).max(48).optional(),
  /** Base font size (px) in Normal / Compact density. */
  baseFontSize: z.number().min(12).max(20).optional(),
  compactBaseFontSize: z.number().min(12).max(20).optional(),
});
export type ThemeTuning = z.infer<typeof ThemeTuningSchema>;

export const ThemeTokensSchema = z.strictObject({
  colorScheme: z.enum(['light', 'dark']),
  colors: z.strictObject(colorsShape),
  fontScale: z.number().min(FONT_SCALE_MIN).max(FONT_SCALE_MAX),
  fontFamily: z.enum(FONT_FAMILY_OPTIONS),
  tuning: ThemeTuningSchema.optional(),
  /** Presets the theme suggests; applied only if the user chooses to when importing. */
  preferred: z
    .strictObject({
      cornerStyle: z.enum(CORNER_STYLES).optional(),
      density: z.enum(['normal', 'compact']).optional(),
    })
    .optional(),
});
export type ThemeTokens = z.infer<typeof ThemeTokensSchema>;

/** v1 token shape (radius + density presets), accepted on import and converted. */
export const ThemeTokensV1Schema = z.strictObject({
  colorScheme: z.enum(['light', 'dark']),
  colors: z.strictObject(colorsShape),
  radius: z.enum(V1_RADIUS_OPTIONS),
  density: z.enum(V1_DENSITY_OPTIONS),
  fontScale: z.number().min(FONT_SCALE_MIN).max(FONT_SCALE_MAX),
  fontFamily: z.enum(FONT_FAMILY_OPTIONS),
});
export type ThemeTokensV1 = z.infer<typeof ThemeTokensV1Schema>;

/** v1 -> v2: radius none->square, small/medium->slight, large->round; comfortable->normal. */
export function convertV1Tokens(t: ThemeTokensV1): { tokens: ThemeTokens; warnings: string[] } {
  const cornerStyle: CornerStyle = t.radius === 'none' ? 'square' : t.radius === 'large' ? 'round' : 'slight';
  const density = t.density === 'compact' ? 'compact' : 'normal';
  return {
    tokens: {
      colorScheme: t.colorScheme,
      colors: t.colors,
      fontScale: t.fontScale,
      fontFamily: t.fontFamily,
      preferred: { cornerStyle, density },
    },
    warnings: [
      'This theme uses the older format (version 1) and was converted automatically.',
      `Corner shape "${t.radius}" and density "${t.density}" are now Appearance settings; the theme suggests Corner style "${cornerStyle}" and Density "${density}".`,
    ],
  };
}

/** Accepts stored/imported tokens of either version (used for DB rows and JSON exports). */
export function normalizeTokens(raw: unknown): ThemeTokens | null {
  const v2 = ThemeTokensSchema.safeParse(raw);
  if (v2.success) return v2.data;
  const v1 = ThemeTokensV1Schema.safeParse(raw);
  return v1.success ? convertV1Tokens(v1.data).tokens : null;
}

export const ThemeFileSchema = z.strictObject({
  format: z.literal(THEME_FORMAT),
  schemaVersion: z.union([z.literal(2), z.literal(THEME_SCHEMA_VERSION)]),
  name: themeName,
  tokens: ThemeTokensSchema,
});
export const ThemeFileV1Schema = z.strictObject({
  format: z.literal(THEME_FORMAT),
  schemaVersion: z.literal(1),
  name: themeName,
  tokens: ThemeTokensV1Schema,
});
export type ThemeFile = z.infer<typeof ThemeFileSchema>;

/**
 * 2.5 "paper and ink" palettes. Pile Light: oat/linen neutrals, plum accent, marigold
 * highlight. Pile Dark: cocoa-charcoal neutrals. The accent colors here are the Plum
 * palette; Settings -> Appearance -> Accent swaps them (domain/look.ts withAccent).
 * Every pairing is checked by contrastWarnings in tests (docs/design-language.md lists ratios).
 */
export const PILE_LIGHT: ThemeTokens = {
  colorScheme: 'light',
  colors: {
    bg: '#F6F3EE',
    surface: '#FCFAF7',
    surfaceAlt: '#EDE8E0',
    text: '#26211D',
    textMuted: '#62584F',
    accent: '#7A3E6D',
    onAccent: '#FFFFFF',
    border: '#8C8175',
    focus: '#7A3E6D',
    planned: '#585566',
    inProgress: '#275B87',
    completed: '#2E6A33',
    onHold: '#875400',
    dropped: '#A33224',
    success: '#2E6A33',
    warning: '#875400',
    danger: '#A33224',
    ...STATE_DEFAULTS.light,
    accentHover: '#64305A',
    accentSubtle: '#F1E4EE',
    info: '#275B87',
    divider: '#DDD5C9',
    ...EXTRA_DEFAULTS.light,
  },
  fontScale: 1,
  fontFamily: 'pile',
};

export const PILE_DARK: ThemeTokens = {
  colorScheme: 'dark',
  colors: {
    bg: '#1E1B19',
    surface: '#2A2623',
    surfaceAlt: '#171513',
    text: '#EFE9E1',
    textMuted: '#B4AA9F',
    accent: '#D49AC6',
    onAccent: '#1E1B19',
    border: '#8A7F75',
    focus: '#E2B4D6',
    planned: '#BDB8C6',
    inProgress: '#8CC0EA',
    completed: '#8FD49A',
    onHold: '#F0B93A',
    dropped: '#FF9C8C',
    success: '#8FD49A',
    warning: '#F0B93A',
    danger: '#FF9C8C',
    ...STATE_DEFAULTS.dark,
    accentHover: '#E2B4D6',
    accentSubtle: '#3D2C38',
    info: '#8CC0EA',
    divider: '#3A3430',
    ...EXTRA_DEFAULTS.dark,
  },
  fontScale: 1,
  fontFamily: 'pile',
};

/**
 * High Contrast (2.5 update): near-black/white neutrals, solid borders, a strong focus
 * ring. Paper texture, card shadows and decorative motion are off while one is active.
 */
export const PILE_CONTRAST_LIGHT: ThemeTokens = {
  colorScheme: 'light',
  colors: {
    bg: '#FFFFFF',
    surface: '#FFFFFF',
    surfaceAlt: '#F0F0F0',
    text: '#000000',
    textMuted: '#333333',
    accent: '#5C1A50',
    onAccent: '#FFFFFF',
    border: '#000000',
    focus: '#000000',
    planned: '#2E2E3A',
    inProgress: '#003E73',
    completed: '#0B4D12',
    onHold: '#5C3700',
    dropped: '#8A0F00',
    success: '#0B4D12',
    warning: '#5C3700',
    danger: '#8A0F00',
    snoozed: '#3B2A70',
    ignored: '#333333',
    inPile: '#0B4D12',
    newItem: '#003E73',
    accentHover: '#3F0F37',
    accentSubtle: '#F3E3EF',
    highlight: '#FFD24A',
    onHighlight: '#000000',
    info: '#003E73',
    divider: '#000000',
    movie: '#8A1F3D',
    tv: '#00507A',
    anime: '#5A2A99',
    game: '#1F5A1C',
    book: '#6B4300',
  },
  fontScale: 1,
  fontFamily: 'pile',
};

export const PILE_CONTRAST_DARK: ThemeTokens = {
  colorScheme: 'dark',
  colors: {
    bg: '#000000',
    surface: '#000000',
    surfaceAlt: '#141414',
    text: '#FFFFFF',
    textMuted: '#DDDDDD',
    accent: '#F7C6EC',
    onAccent: '#000000',
    border: '#FFFFFF',
    focus: '#FFD24A',
    planned: '#E2E2EA',
    inProgress: '#A8D4FF',
    completed: '#A6F0B0',
    onHold: '#FFD24A',
    dropped: '#FFB4A8',
    success: '#A6F0B0',
    warning: '#FFD24A',
    danger: '#FFB4A8',
    snoozed: '#D9CCFF',
    ignored: '#DDDDDD',
    inPile: '#A6F0B0',
    newItem: '#A8D4FF',
    accentHover: '#FFFFFF',
    accentSubtle: '#3A2335',
    highlight: '#FFD24A',
    onHighlight: '#000000',
    info: '#A8D4FF',
    divider: '#FFFFFF',
    movie: '#FFA8C0',
    tv: '#A8D8F5',
    anime: '#D7C2FA',
    game: '#B0E8A8',
    book: '#F5D08A',
  },
  fontScale: 1,
  fontFamily: 'pile',
};

export const BUILTIN_THEMES = [
  { id: 'pile-light', name: 'Pile Light', tokens: PILE_LIGHT },
  { id: 'pile-dark', name: 'Pile Dark', tokens: PILE_DARK },
  { id: 'pile-contrast-light', name: 'High Contrast Light', tokens: PILE_CONTRAST_LIGHT },
  { id: 'pile-contrast-dark', name: 'High Contrast Dark', tokens: PILE_CONTRAST_DARK },
] as const;
/** Built-in themes the Accent setting applies to (System resolves to one of these). */
export const ACCENTABLE_THEME_IDS: ReadonlySet<string> = new Set(['system', 'pile-light', 'pile-dark']);
export const HIGH_CONTRAST_THEME_IDS: ReadonlySet<string> = new Set([
  'pile-contrast-light',
  'pile-contrast-dark',
]);
export const SYSTEM_THEME_ID = 'system';
export const FALLBACK_THEME_ID = 'pile-light';
export const BUILTIN_THEME_IDS: ReadonlySet<string> = new Set([
  'system',
  'pile-light',
  'pile-dark',
  'pile-contrast-light',
  'pile-contrast-dark',
]);

/** Fixed mapping from token → CSS custom property. The only source of property names. */
export const TOKEN_VARS: Record<ColorToken, string> = {
  bg: '--mp-bg',
  surface: '--mp-surface',
  surfaceAlt: '--mp-surface-alt',
  text: '--mp-text',
  textMuted: '--mp-text-muted',
  accent: '--mp-accent',
  onAccent: '--mp-on-accent',
  border: '--mp-border',
  focus: '--mp-focus',
  planned: '--mp-status-planned',
  inProgress: '--mp-status-in-progress',
  completed: '--mp-status-completed',
  onHold: '--mp-status-on-hold',
  dropped: '--mp-status-dropped',
  success: '--mp-success',
  warning: '--mp-warning',
  danger: '--mp-danger',
};

export const STATE_TOKEN_VARS: Record<StateToken, string> = {
  snoozed: '--mp-state-snoozed',
  ignored: '--mp-state-ignored',
  inPile: '--mp-state-in-pile',
  newItem: '--mp-state-new',
};

export const EXTRA_TOKEN_VARS: Record<ExtraToken, string> = {
  accentHover: '--mp-accent-hover',
  accentSubtle: '--mp-accent-subtle',
  highlight: '--mp-highlight',
  onHighlight: '--mp-on-highlight',
  info: '--mp-info',
  divider: '--mp-divider',
  movie: '--mp-media-movie',
  tv: '--mp-media-tv',
  anime: '--mp-media-anime',
  game: '--mp-media-game',
  book: '--mp-media-book',
};

/** Mixes two opaque hex colors: t = 0 -> a, t = 1 -> b. Returns #RRGGBB. */
export function mixHex(a: string, b: string, t: number): string {
  const p = (h: string, i: number) => parseInt(h.slice(i, i + 2), 16);
  const k = Math.min(1, Math.max(0, t));
  const ch = (i: number) =>
    Math.round(p(a, i) * (1 - k) + p(b, i) * k)
      .toString(16)
      .padStart(2, '0');
  return `#${ch(1)}${ch(3)}${ch(5)}`.toUpperCase();
}

/** Derived default for a v3 token missing from an older theme (closest v2 token). */
export function deriveExtra(t: ThemeTokens, k: ExtraToken): string {
  const c = t.colors;
  const dark = t.colorScheme === 'dark';
  switch (k) {
    case 'accentHover':
      return mixHex(c.accent, dark ? '#FFFFFF' : '#000000', 0.18);
    case 'accentSubtle':
      return mixHex(c.surface, c.accent, dark ? 0.2 : 0.12);
    case 'info':
      return c.inProgress;
    case 'divider':
      return mixHex(c.border, c.surface, 0.55);
    default:
      return EXTRA_DEFAULTS[t.colorScheme][k];
  }
}

/** A token's value, falling back to scheme defaults (state tokens) or derivation (v3 tokens). */
export function colorOf(t: ThemeTokens, k: AnyColorToken): string {
  const v = t.colors[k as keyof ThemeTokens['colors']];
  if (v) return v;
  if ((EXTRA_TOKENS as readonly string[]).includes(k)) return deriveExtra(t, k as ExtraToken);
  return STATE_DEFAULTS[t.colorScheme][k as StateToken];
}

/**
 * Converts validated tokens to [property, value] pairs. Inputs must already be validated.
 * Shape and density come from the user's Appearance settings (data attributes on <html>);
 * a theme only contributes clamped tuning variables that the CSS multiplies in.
 */
export function themeToCssVars(t: ThemeTokens): [string, string][] {
  const vars: [string, string][] = COLOR_TOKENS.map((k) => [TOKEN_VARS[k], t.colors[k]]);
  for (const k of STATE_TOKENS) vars.push([STATE_TOKEN_VARS[k], colorOf(t, k)]);
  for (const k of EXTRA_TOKENS) vars.push([EXTRA_TOKEN_VARS[k], colorOf(t, k)]);
  vars.push(['--mp-font-scale', String(t.fontScale)]);
  vars.push(['--mp-font-family', FONT_STACKS[t.fontFamily]]);
  vars.push(['--mp-font-display', displayStack(t.fontFamily)]);
  vars.push(['color-scheme', t.colorScheme]);
  const u = t.tuning ?? {};
  const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
  vars.push(['--mp-radius-scale', String(clamp(u.radiusScale ?? 1, 0, 2))]);
  vars.push(['--mp-space-scale', String(clamp(u.spaceScale ?? 1, 0.75, 1.25))]);
  // Accessibility floors: never below a 24px target or 12px text, whatever a theme says.
  vars.push(['--mp-tune-control-h', u.controlHeight ? `${clamp(u.controlHeight, 28, 48)}px` : 'initial']);
  vars.push([
    '--mp-tune-control-h-compact',
    u.compactControlHeight ? `${clamp(u.compactControlHeight, MIN_TARGET_PX, 48)}px` : 'initial',
  ]);
  vars.push(['--mp-tune-font', u.baseFontSize ? `${clamp(u.baseFontSize, MIN_FONT_PX, 20)}px` : 'initial']);
  vars.push([
    '--mp-tune-font-compact',
    u.compactBaseFontSize ? `${clamp(u.compactBaseFontSize, MIN_FONT_PX, 20)}px` : 'initial',
  ]);
  return vars;
}

/** Resolved radii (px) for a corner style and theme radius scale; each clamped to 0-16. */
export function resolvedRadii(style: CornerStyle, radiusScale = 1): [number, number, number, number] {
  const k = Math.min(2, Math.max(0, radiusScale));
  const [a, b, c, d] = CORNER_RADII[style];
  const f = (v: number) => Math.min(16, Math.max(0, Math.round(v * k * 100) / 100));
  return [f(a), f(b), f(c), f(d)];
}

export interface ContrastWarning {
  pair: string;
  ratio: number;
  required: number;
}

/** Pairs checked against WCAG 2.2 AA (4.5:1 text, 3:1 UI components/focus indicators). */
export const CONTRAST_PAIRS: { fg: AnyColorToken; bg: AnyColorToken; min: number; label: string }[] = [
  { fg: 'snoozed', bg: 'surface', min: 4.5, label: 'Snoozed badge on surface' },
  { fg: 'ignored', bg: 'surface', min: 4.5, label: 'Ignored badge on surface' },
  { fg: 'inPile', bg: 'surface', min: 4.5, label: 'In-pile badge on surface' },
  { fg: 'newItem', bg: 'surface', min: 4.5, label: 'New badge on surface' },
  { fg: 'text', bg: 'bg', min: 4.5, label: 'Text on background' },
  { fg: 'text', bg: 'surface', min: 4.5, label: 'Text on surface' },
  { fg: 'text', bg: 'surfaceAlt', min: 4.5, label: 'Text on alternate surface' },
  { fg: 'textMuted', bg: 'bg', min: 4.5, label: 'Muted text on background' },
  { fg: 'textMuted', bg: 'surface', min: 4.5, label: 'Muted text on surface' },
  { fg: 'onAccent', bg: 'accent', min: 4.5, label: 'Button text on accent' },
  { fg: 'accent', bg: 'surface', min: 4.5, label: 'Accent (links) on surface' },
  { fg: 'focus', bg: 'bg', min: 3, label: 'Focus ring on background' },
  { fg: 'focus', bg: 'surface', min: 3, label: 'Focus ring on surface' },
  { fg: 'border', bg: 'surface', min: 3, label: 'Control borders on surface' },
  { fg: 'planned', bg: 'surface', min: 4.5, label: 'Planned status on surface' },
  { fg: 'inProgress', bg: 'surface', min: 4.5, label: 'In Progress status on surface' },
  { fg: 'completed', bg: 'surface', min: 4.5, label: 'Completed status on surface' },
  { fg: 'onHold', bg: 'surface', min: 4.5, label: 'On Hold status on surface' },
  { fg: 'dropped', bg: 'surface', min: 4.5, label: 'Dropped status on surface' },
  { fg: 'success', bg: 'surface', min: 4.5, label: 'Success text on surface' },
  { fg: 'warning', bg: 'surface', min: 4.5, label: 'Warning text on surface' },
  { fg: 'danger', bg: 'surface', min: 4.5, label: 'Error text on surface' },
  /* 2.5 tokens */
  { fg: 'text', bg: 'accentSubtle', min: 4.5, label: 'Text on accent tint (active nav)' },
  { fg: 'accent', bg: 'accentSubtle', min: 3, label: 'Accent marker on accent tint' },
  { fg: 'onAccent', bg: 'accentHover', min: 4.5, label: 'Button text on hovered accent' },
  { fg: 'accentHover', bg: 'surface', min: 4.5, label: 'Hovered links on surface' },
  { fg: 'accent', bg: 'bg', min: 4.5, label: 'Accent (links) on background' },
  { fg: 'focus', bg: 'surfaceAlt', min: 3, label: 'Focus ring on alternate surface' },
  { fg: 'border', bg: 'bg', min: 3, label: 'Control borders on background' },
  { fg: 'textMuted', bg: 'surfaceAlt', min: 4.5, label: 'Muted text on alternate surface' },
  { fg: 'onHighlight', bg: 'highlight', min: 4.5, label: 'Text on marigold highlight' },
  { fg: 'info', bg: 'surface', min: 4.5, label: 'Info text on surface' },
  { fg: 'movie', bg: 'surface', min: 3, label: 'Movie accent on surface' },
  { fg: 'tv', bg: 'surface', min: 3, label: 'TV accent on surface' },
  { fg: 'anime', bg: 'surface', min: 3, label: 'Anime accent on surface' },
  { fg: 'game', bg: 'surface', min: 3, label: 'Game accent on surface' },
  { fg: 'book', bg: 'surface', min: 3, label: 'Book accent on surface' },
];

export function contrastWarnings(t: ThemeTokens): ContrastWarning[] {
  const out: ContrastWarning[] = [];
  for (const p of CONTRAST_PAIRS) {
    const ratio = contrastRatio(colorOf(t, p.fg), colorOf(t, p.bg), t.colors.bg);
    if (ratio !== null && ratio < p.min) out.push({ pair: p.label, ratio, required: p.min });
  }
  return out;
}

export interface FormatIssue {
  path: string;
  message: string;
}

/** Converts Zod issues into "$.tokens.colors.bg: message" style messages. */
export function formatZodIssues(error: z.ZodError): FormatIssue[] {
  return error.issues.slice(0, 50).map((i) => {
    const path = ['$', ...i.path.map((p) => (typeof p === 'number' ? `[${p}]` : String(p)))]
      .join('.')
      .replace(/\.\[/g, '[');
    let message = i.message;
    if (i.code === 'unrecognized_keys') message = `Unknown key(s): ${i.keys.join(', ')}. Remove them.`;
    if (i.code === 'invalid_value' && 'values' in i) {
      message = `Invalid value. Allowed: ${i.values.map((v) => JSON.stringify(v)).join(', ')}.`;
    }
    return { path, message };
  });
}

export type ParseOutcome<T> = { ok: true; value: T } | { ok: false; issues: FormatIssue[] };

export interface ParsedTheme {
  file: ThemeFile;
  /** Non-fatal notes (e.g. "converted from version 1"). */
  warnings: string[];
}

/** Parses untrusted JSON text into a validated theme file. Never evaluates anything. */
export function parseThemeFile(textContent: string): ParseOutcome<ParsedTheme> {
  if (new TextEncoder().encode(textContent).byteLength > THEME_MAX_BYTES) {
    return {
      ok: false,
      issues: [{ path: '$', message: `File is larger than ${THEME_MAX_BYTES / 1024} KB.` }],
    };
  }
  let json: unknown;
  try {
    json = JSON.parse(textContent);
  } catch {
    return { ok: false, issues: [{ path: '$', message: 'File is not valid JSON.' }] };
  }
  if (typeof json === 'object' && json !== null && 'schemaVersion' in json) {
    const v = (json as { schemaVersion: unknown }).schemaVersion;
    if (typeof v === 'number' && v > THEME_SCHEMA_VERSION) {
      return {
        ok: false,
        issues: [
          {
            path: '$.schemaVersion',
            message: `This theme uses format version ${v}, but this app supports up to ${THEME_SCHEMA_VERSION}. Update Maybe Pile to import it.`,
          },
        ],
      };
    }
    if (v === 1) {
      const old = ThemeFileV1Schema.safeParse(json);
      if (!old.success) return { ok: false, issues: formatZodIssues(old.error) };
      const c = convertV1Tokens(old.data.tokens);
      return {
        ok: true,
        value: {
          file: {
            format: THEME_FORMAT,
            schemaVersion: THEME_SCHEMA_VERSION,
            name: old.data.name,
            tokens: c.tokens,
          },
          warnings: c.warnings,
        },
      };
    }
  }
  const r = ThemeFileSchema.safeParse(json);
  if (!r.success) return { ok: false, issues: formatZodIssues(r.error) };
  const warnings =
    r.data.schemaVersion === 2
      ? ['This theme uses format version 2; the newer 2.5 colors were filled in from its existing colors.']
      : [];
  return { ok: true, value: { file: { ...r.data, schemaVersion: THEME_SCHEMA_VERSION }, warnings } };
}

/** Either token version; v1 is converted (used by JSON export envelopes, formatVersion ≤ 4 files). */
export const ThemeTokensAnySchema = z.unknown().transform((v, ctx) => {
  const t = normalizeTokens(v);
  if (!t) {
    ctx.addIssue({ code: 'custom', message: 'Invalid theme tokens.' });
    return z.NEVER;
  }
  return t;
});

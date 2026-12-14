/**
 * 2.5 visual pass: motion resolution, token integrity (every semantic token in every theme ×
 * accent, CSS mirrors the TS tokens), the contrast floor for every theme × accent, color-vision
 * simulation for status/media/heatmap, offline fonts within budget, and the illustrations.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  ACCENT_PALETTES,
  ACCENTS,
  COMPACT_FACTOR,
  DURATIONS,
  EASINGS,
  MOTION_PREFS,
  REDUCED_FADE_MAX_MS,
  STAGGER_MAX_ITEMS,
  confettiPieces,
  dayPart,
  durationMs,
  pileSummaryLine,
  resolveMotion,
  staggerDelay,
  withAccent,
  type MotionInputs,
} from '../../src/domain/look';
import {
  ACCENTABLE_THEME_IDS,
  ALL_COLOR_TOKENS,
  BUILTIN_THEMES,
  CONTRAST_PAIRS,
  EXTRA_TOKENS,
  MEDIA_ACCENT_TOKENS,
  PILE_LIGHT,
  colorOf,
  contrastWarnings,
  mixHex,
  themeToCssVars,
  type ThemeTokens,
} from '../../src/domain/themes';
import { parseHex, relativeLuminance } from '../../src/domain/contrast';

const base: MotionInputs = {
  pref: 'system',
  osReduced: false,
  reduceEffects: false,
  highContrast: false,
  density: 'normal',
  celebrations: true,
};

describe('motion setting resolution', () => {
  it('follows the OS by default and honors Full / Reduced / Off', () => {
    expect(resolveMotion(base).level).toBe('full');
    expect(resolveMotion({ ...base, osReduced: true }).level).toBe('reduced');
    expect(resolveMotion({ ...base, pref: 'full', osReduced: true }).level).toBe('full');
    expect(resolveMotion({ ...base, pref: 'reduced' }).level).toBe('reduced');
    expect(resolveMotion({ ...base, pref: 'off' })).toEqual({
      level: 'off',
      scale: 0,
      movement: false,
      decorative: false,
      celebrate: false,
    });
    for (const pref of MOTION_PREFS) expect(resolveMotion({ ...base, pref }).level).toBeTruthy();
  });
  it('Reduce effects and High Contrast never get movement, decoration or celebrations', () => {
    for (const k of ['reduceEffects', 'highContrast'] as const) {
      const m = resolveMotion({ ...base, pref: 'full', [k]: true });
      expect(m).toMatchObject({ level: 'reduced', movement: false, decorative: false, celebrate: false });
    }
  });
  it('Compact shortens durations by ~25% and drops decorative motion; Celebrations toggle', () => {
    const m = resolveMotion({ ...base, density: 'compact' });
    expect(m.scale).toBe(COMPACT_FACTOR);
    expect(m.decorative).toBe(false);
    expect(durationMs('base', m)).toBe(Math.round(DURATIONS.base * 0.75));
    expect(resolveMotion({ ...base, celebrations: false }).celebrate).toBe(false);
    expect(resolveMotion(base).celebrate).toBe(true);
  });
  it('resolved durations: Reduced caps at a short fade, Off is instant, celebrate ≤ 900 ms', () => {
    const reduced = resolveMotion({ ...base, pref: 'reduced' });
    const off = resolveMotion({ ...base, pref: 'off' });
    const full = resolveMotion(base);
    for (const t of Object.keys(DURATIONS) as (keyof typeof DURATIONS)[]) {
      expect(durationMs(t, reduced)).toBeLessThanOrEqual(REDUCED_FADE_MAX_MS);
      expect(durationMs(t, off)).toBe(0);
      expect(durationMs(t, full)).toBeLessThanOrEqual(900);
    }
    expect(DURATIONS).toEqual({ instant: 90, quick: 150, base: 220, slow: 320, celebrate: 900 });
  });
  it('list stagger is ≤ 30 ms apart and only the first 8 items animate', () => {
    const full = resolveMotion(base);
    expect(staggerDelay(1, full)).toBe(30);
    expect(staggerDelay(STAGGER_MAX_ITEMS, full)).toBe(0);
    expect(staggerDelay(3, resolveMotion({ ...base, pref: 'reduced' }))).toBe(0);
  });
  it('confetti is a handful of deterministic pieces in three token tones', () => {
    const p = confettiPieces(10, 3);
    expect(p).toHaveLength(10);
    expect(confettiPieces(10, 3)).toEqual(p);
    expect(new Set(p.map((x) => x.tone))).toEqual(new Set([0, 1, 2]));
    expect(confettiPieces(99)).toHaveLength(14);
  });
  it('greeting helpers', () => {
    expect(dayPart(8)).toBe('morning');
    expect(dayPart(13)).toBe('afternoon');
    expect(dayPart(19)).toBe('evening');
    expect(dayPart(2)).toBe('night');
    expect(pileSummaryLine({ inProgress: 3, planned: 12 })).toBe('3 in progress · 12 planned');
    expect(pileSummaryLine({ inProgress: 0, planned: 0 })).toBe('Your pile is empty — for now.');
  });
});

const tokensCss = readFileSync('src/renderer/styles/tokens.css', 'utf8');
const allCss = readdirSync('src/renderer/styles')
  .filter((f) => f.endsWith('.css'))
  .map((f) => readFileSync(join('src/renderer/styles', f), 'utf8'))
  .join('\n');

describe('token integrity', () => {
  it('tokens.css motion tokens mirror domain/look.ts', () => {
    for (const [k, v] of Object.entries(DURATIONS)) expect(tokensCss).toContain(`--dur-${k}: calc(${v}ms`);
    expect(tokensCss).toContain(`--ease-standard: ${EASINGS.standard};`);
    expect(tokensCss).toContain(`--ease-enter: ${EASINGS.enter};`);
    expect(tokensCss).toContain(`--ease-exit: ${EASINGS.exit};`);
    expect(tokensCss).toContain(`--ease-spring-soft: ${EASINGS.springSoft};`);
    expect(tokensCss).toMatch(/html\[data-motion='reduced'\] \{[^}]*--dur-base: 120ms/);
    expect(tokensCss).toMatch(/html\[data-motion='off'\] \{[^}]*--dur-base: 0ms/);
  });
  it('every semantic token exists in every built-in theme and accent', () => {
    for (const t of BUILTIN_THEMES) {
      for (const k of ALL_COLOR_TOKENS) expect(t.tokens.colors[k], `${t.id}.${k}`).toMatch(/^#/);
      for (const a of ACCENTS) {
        const vars = Object.fromEntries(themeToCssVars(withAccent(t.tokens, a)));
        expect(vars['--mp-accent-subtle']).toBe(ACCENT_PALETTES[a][t.tokens.colorScheme].accentSubtle);
      }
    }
  });
  it('first-paint defaults in tokens.css equal Pile Light', () => {
    const vars = themeToCssVars(PILE_LIGHT).filter(
      ([k]) => k.startsWith('--mp-') && k !== '--mp-font-family',
    );
    for (const [k, v] of vars) {
      if (!v.startsWith('#')) continue;
      expect(tokensCss.toLowerCase(), k).toContain(`${k}: ${v.toLowerCase()};`);
    }
  });
  it('every --mp-* variable used by the styles is provided by the theme engine or tokens.css', () => {
    const provided = new Set(themeToCssVars(PILE_LIGHT).map(([k]) => k));
    for (const m of tokensCss.matchAll(/(--[\w-]+):/g)) provided.add(m[1] ?? '');
    const used = new Set([...allCss.matchAll(/var\((--mp-[\w-]+)/g)].map((m) => m[1] ?? ''));
    const missing = [...used].filter((v) => !provided.has(v));
    expect(missing).toEqual([]);
  });
  it('older (v2) themes get derived values for every new token', () => {
    const { colors } = PILE_LIGHT;
    const old: ThemeTokens = {
      ...PILE_LIGHT,
      colors: Object.fromEntries(
        Object.entries(colors).filter(([k]) => !(EXTRA_TOKENS as readonly string[]).includes(k)),
      ) as ThemeTokens['colors'],
    };
    for (const k of EXTRA_TOKENS) expect(colorOf(old, k)).toMatch(/^#[0-9A-F]{6}$/i);
    expect(colorOf(old, 'info')).toBe(colors.inProgress);
    expect(mixHex('#000000', '#FFFFFF', 0.5)).toBe('#808080');
  });
});

describe('contrast floor (every theme × accent × density)', () => {
  // Density changes sizes only, never colors, so one check per theme × accent covers every density.
  it('built-in themes pass every pair; accents apply to the Pile themes', () => {
    for (const t of BUILTIN_THEMES) {
      const accents = ACCENTABLE_THEME_IDS.has(t.id) ? ACCENTS : (['plum'] as const);
      for (const a of accents) {
        const tok = ACCENTABLE_THEME_IDS.has(t.id) ? withAccent(t.tokens, a) : t.tokens;
        expect(contrastWarnings(tok), `${t.id} × ${a}`).toEqual([]);
      }
    }
  });
  it('checks text 4.5:1 and UI/focus 3:1 including the 2.5 tokens', () => {
    const labels = CONTRAST_PAIRS.map((p) => p.label);
    expect(labels).toContain('Text on accent tint (active nav)');
    expect(labels).toContain('Text on marigold highlight');
    for (const k of MEDIA_ACCENT_TOKENS)
      expect(CONTRAST_PAIRS.some((p) => p.fg === k && p.min === 3)).toBe(true);
    expect(CONTRAST_PAIRS.filter((p) => p.fg === 'focus').every((p) => p.min >= 3)).toBe(true);
  });
});

/* ---- color-vision deficiency simulation (Machado, Oliveira & Fernandes 2009, severity 1.0) ---- */
const CVD: Record<string, number[][]> = {
  protanopia: [
    [0.152286, 1.052583, -0.204868],
    [0.114503, 0.786281, 0.099216],
    [-0.003882, -0.048116, 1.051998],
  ],
  deuteranopia: [
    [0.367322, 0.860646, -0.227968],
    [0.280085, 0.672501, 0.047413],
    [-0.01182, 0.04294, 0.968881],
  ],
  tritanopia: [
    [1.255528, -0.076749, -0.178779],
    [-0.078411, 0.930809, 0.147602],
    [0.004733, 0.691367, 0.3039],
  ],
};
const lin = (c: number) => (c / 255 <= 0.04045 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4);
const unlin = (v: number) => {
  const x = Math.min(1, Math.max(0, v));
  return Math.round((x <= 0.0031308 ? x * 12.92 : 1.055 * x ** (1 / 2.4) - 0.055) * 255);
};
function simulate(hex: string, m: number[][]): string {
  const c = parseHex(hex);
  if (!c) throw new Error(hex);
  const v = [lin(c.r), lin(c.g), lin(c.b)];
  const out = m.map((row) => unlin(row.reduce((s, k, i) => s + k * (v[i] ?? 0), 0)));
  return `#${out.map((n) => n.toString(16).padStart(2, '0')).join('')}`;
}
const lum = (hex: string) => {
  const c = parseHex(hex);
  return c ? relativeLuminance(c) : 0;
};

describe('color-vision checks', () => {
  const iconsSrc = readFileSync('src/renderer/components/Icons.tsx', 'utf8');
  it('status and media chips never rely on color: each has its own icon and text label', () => {
    // StatusBadge/TypeBadge render <StatusIcon>/<TypeIcon> + the label (components/Bits.tsx).
    const bits = readFileSync('src/renderer/components/Bits.tsx', 'utf8');
    expect(bits).toMatch(/<StatusIcon status=\{status\} \/>\s*<span>\{statusLabel\(status\)\}<\/span>/);
    expect(bits).toMatch(/<TypeIcon type=\{type\} \/>\s*<span>\{typeLabel\(type\)\}<\/span>/);
    expect(iconsSrc).toContain('export const StatusIcon');
    expect(iconsSrc).toContain('export const TypeIcon');
  });
  it('the heatmap scale stays monotonic (lighter → darker or reverse) under every simulation', () => {
    for (const t of BUILTIN_THEMES) {
      const accents = ACCENTABLE_THEME_IDS.has(t.id) ? ACCENTS : (['plum'] as const);
      for (const a of accents) {
        const tok = ACCENTABLE_THEME_IDS.has(t.id) ? withAccent(t.tokens, a) : t.tokens;
        const c = tok.colors;
        // Mirrors .heatmap-l0..l3 in app.css.
        const steps = [
          c.surfaceAlt,
          mixHex(c.surface, c.accent, 0.4),
          mixHex(c.surface, c.accent, 0.7),
          c.accent,
        ];
        for (const [name, m] of Object.entries(CVD)) {
          const l = steps.map((h) => lum(simulate(h, m)));
          const up = l.every((v, i) => i === 0 || v >= (l[i - 1] ?? 0));
          const down = l.every((v, i) => i === 0 || v <= (l[i - 1] ?? 1));
          expect(up || down, `${t.id} × ${a} under ${name}: ${l.map((x) => x.toFixed(3)).join(' ')}`).toBe(
            true,
          );
        }
      }
    }
  });
  it('status colors still read as text on the surface under every simulation (≥ 3:1)', () => {
    // Informational: the label carries meaning; this guards against colors collapsing into the surface.
    const keys = ['planned', 'inProgress', 'completed', 'onHold', 'dropped'] as const;
    for (const t of BUILTIN_THEMES)
      for (const [name, m] of Object.entries(CVD))
        for (const k of keys) {
          const fg = lum(simulate(colorOf(t.tokens, k), m));
          const bg = lum(simulate(t.tokens.colors.surface, m));
          const ratio = (Math.max(fg, bg) + 0.05) / (Math.min(fg, bg) + 0.05);
          expect(ratio, `${t.id} ${k} ${name}`).toBeGreaterThanOrEqual(3);
        }
  });
});

describe('offline fonts and assets', () => {
  const dir = 'src/renderer/assets/fonts';
  const fontsCss = readFileSync('src/renderer/styles/fonts.css', 'utf8');
  it('stays within the 350 KB font budget', () => {
    const files = readdirSync(dir).filter((f) => f.endsWith('.woff2'));
    const total = files.reduce((n, f) => n + statSync(join(dir, f)).size, 0);
    expect(files.length).toBeGreaterThan(0);
    expect(total).toBeLessThanOrEqual(350 * 1024);
  });
  it('every @font-face is local, WOFF2 and font-display: swap; licenses are bundled', () => {
    const faces = fontsCss.split('@font-face').slice(1);
    expect(faces.length).toBe(6);
    for (const f of faces) {
      expect(f).toContain('font-display: swap');
      expect(f).toMatch(/src: url\('\.\.\/assets\/fonts\/[\w-]+\.woff2'\) format\('woff2'\)/);
    }
    for (const m of fontsCss.matchAll(/url\('\.\.\/assets\/fonts\/([\w-]+\.woff2)'\)/g))
      expect(statSync(join(dir, m[1] ?? '')).isFile()).toBe(true);
    for (const l of ['OFL-Fraunces.txt', 'OFL-Figtree.txt'])
      expect(readFileSync(join(dir, l), 'utf8')).toContain('SIL OPEN FONT LICENSE Version 1.1');
  });
  it('no stylesheet or the page loads anything from the network', () => {
    for (const m of allCss.matchAll(/url\(([^)]+)\)/g)) expect(m[1]).not.toMatch(/^['"]?(https?:)?\/\//);
    expect(allCss).not.toMatch(/@import\s+url\(\s*['"]?https?:/);
    const html = readFileSync('src/renderer/index.html', 'utf8');
    expect(html).not.toMatch(/(href|src)="(https?:)?\/\//);
  });
  it('paper grain is tiny and decorative', () => {
    expect(statSync('src/renderer/assets/paper-grain.svg').size).toBeLessThan(10 * 1024);
    expect(tokensCss).toMatch(/--grain-opacity: 0\.03;/);
  });
});

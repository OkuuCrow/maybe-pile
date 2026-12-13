/** 2.3 visual refresh: design tokens, theme schema v2 ranges/migration, and the stylelint guard. */
import { readFileSync } from 'node:fs';
import stylelint from 'stylelint';
import { describe, expect, it } from 'vitest';
import {
  CORNER_RADII,
  CORNER_STYLES,
  DENSITY_METRICS,
  MIN_FONT_PX,
  MIN_TARGET_PX,
  PILE_LIGHT,
  ThemeTokensSchema,
  ThemeTuningSchema,
  normalizeTokens,
  parseThemeFile,
  resolvedRadii,
  THEME_SCHEMA_VERSION,
  themeToCssVars,
} from '../../src/domain/themes';

const css = readFileSync('src/renderer/styles/tokens.css', 'utf8');
/** Custom properties declared in every top-level block with exactly this selector (merged in order). */
function block(selector: string): Record<string, string> {
  const out: Record<string, string> = {};
  const head = `\n${selector} {`;
  let i = css.indexOf(head);
  expect(i, selector).toBeGreaterThanOrEqual(0);
  while (i >= 0) {
    const body = css.slice(i, css.indexOf('}', i));
    for (const m of body.matchAll(/(--[\w-]+):\s*([^;]+);/g)) out[m[1] ?? ''] = (m[2] ?? '').trim();
    i = css.indexOf(head, i + 1);
  }
  return out;
}

describe('shape tokens', () => {
  it('resolve per corner style (Slight is the default) and stay within 0–16px', () => {
    expect(resolvedRadii('slight')).toEqual([2, 3, 4, 6]);
    expect(resolvedRadii('square')).toEqual([0, 1, 2, 2]);
    expect(resolvedRadii('round')).toEqual([12, 8, 12, 16]);
    expect(resolvedRadii('round', 2)).toEqual([16, 16, 16, 16]);
    expect(resolvedRadii('slight', 0)).toEqual([0, 0, 0, 0]);
    for (const s of CORNER_STYLES) for (const r of resolvedRadii(s, 1.5)) expect(r).toBeLessThanOrEqual(16);
  });
  it('tokens.css matches the TypeScript presets', () => {
    const root = block(':root');
    expect([
      root['--radius-xs-base'],
      root['--radius-sm-base'],
      root['--radius-md-base'],
      root['--radius-lg-base'],
    ]).toEqual(CORNER_RADII.slight.map((v) => `${v}px`));
    const sq = block("html[data-corners='square']");
    expect(sq['--radius-xs-base']).toBe('0px');
    const rd = block("html[data-corners='round']");
    expect(rd['--radius-md-base']).toBe(`${CORNER_RADII.round[2]}px`);
    expect(root['--radius-round']).toBe('9999px');
    expect(css).toMatch(/--radius-md: min\(16px,/);
  });
});

describe('density tokens', () => {
  it('Normal and Compact values match the spec table', () => {
    const n = block(':root');
    const c = block("html[data-density='compact']");
    expect(n['--control-h-raw']).toBe(`var(--mp-tune-control-h, ${DENSITY_METRICS.normal.control}px)`);
    expect(c['--control-h-raw']).toBe(
      `var(--mp-tune-control-h-compact, ${DENSITY_METRICS.compact.control}px)`,
    );
    expect(n['--row-h']).toBe('34px');
    expect(c['--row-h']).toBe('26px');
    expect(c['--header-h']).toBe('32px');
    expect(c['--cover-min']).toBe('92px');
    expect(c['--icon-size']).toBe('14px');
    // 87.5% / 78.125% of the default 16px = 14px / 12.5px
    expect(n['--font-base']).toBe('var(--mp-tune-font, 87.5%)');
    expect(c['--font-base']).toBe('var(--mp-tune-font-compact, 78.125%)');
    expect(16 * 0.78125).toBe(DENSITY_METRICS.compact.font);
  });
  it('enforces the 24px target and 12px text floors in CSS', () => {
    expect(css).toMatch(/--control-h: max\(24px, var\(--control-h-raw\)\)/);
    expect(css).toMatch(/--control-h-xs: 24px/);
    expect(css).toMatch(/font-size: max\(12px,/);
    expect(MIN_TARGET_PX).toBe(24);
    expect(MIN_FONT_PX).toBe(12);
  });
});

describe('theme schema v2', () => {
  it('accepts tuning within ranges and rejects values outside them', () => {
    expect(
      ThemeTuningSchema.safeParse({
        radiusScale: 1.5,
        spaceScale: 0.8,
        controlHeight: 30,
        compactControlHeight: 24,
        baseFontSize: 15,
      }).success,
    ).toBe(true);
    for (const bad of [
      { radiusScale: 2.5 },
      { spaceScale: 0.5 },
      { controlHeight: 50 },
      { compactControlHeight: 20 },
      { baseFontSize: 11 },
      { baseFontSize: 21 },
      { extra: 1 },
    ])
      expect(ThemeTuningSchema.safeParse(bad).success, JSON.stringify(bad)).toBe(false);
    expect(ThemeTokensSchema.safeParse({ ...PILE_LIGHT, radius: 'large' }).success).toBe(false);
  });
  it('clamps applied values to the accessibility floors and never emits CSS from the file', () => {
    const vars = Object.fromEntries(
      themeToCssVars({
        ...PILE_LIGHT,
        tuning: {
          compactControlHeight: 22,
          controlHeight: 22,
          baseFontSize: 12,
          compactBaseFontSize: 12,
          radiusScale: 2,
        },
      }),
    );
    expect(vars['--mp-tune-control-h-compact']).toBe('24px');
    expect(vars['--mp-tune-control-h']).toBe('28px');
    expect(vars['--mp-tune-font']).toBe('12px');
    expect(vars['--mp-radius-scale']).toBe('2');
    expect(Object.fromEntries(themeToCssVars(PILE_LIGHT))['--mp-tune-font']).toBe('initial');
    expect(Object.keys(vars).every((k) => /^(--mp-[a-z-]+|color-scheme)$/.test(k))).toBe(true);
  });
  it('converts version-1 files with a warning (comfortable → normal, large → round)', () => {
    const colors = PILE_LIGHT.colors;
    const v1 = JSON.stringify({
      format: 'maybepile-theme',
      schemaVersion: 1,
      name: 'Old',
      tokens: {
        colorScheme: 'light',
        colors,
        radius: 'large',
        density: 'comfortable',
        fontScale: 1,
        fontFamily: 'system',
      },
    });
    const r = parseThemeFile(v1);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.file.schemaVersion).toBe(THEME_SCHEMA_VERSION);
    expect(r.value.file.tokens.preferred).toEqual({ cornerStyle: 'round', density: 'normal' });
    expect(r.value.warnings[0]).toMatch(/older format/);
    expect(
      normalizeTokens({
        colorScheme: 'light',
        colors,
        radius: 'none',
        density: 'compact',
        fontScale: 1,
        fontFamily: 'system',
      })?.preferred,
    ).toEqual({
      cornerStyle: 'square',
      density: 'compact',
    });
    expect(normalizeTokens({ nope: true })).toBeNull();
  });
  it('built-in and example themes validate', () => {
    expect(ThemeTokensSchema.safeParse(PILE_LIGHT).success).toBe(true);
    for (const f of ['examples/ocean.mptheme.json', 'examples/compact-slate.mptheme.json']) {
      const r = parseThemeFile(readFileSync(f, 'utf8'));
      expect(r.ok && r.value.warnings, f).toEqual([]);
    }
  });
});

describe('stylelint token guard', () => {
  it('passes on the shipped styles', async () => {
    const r = await stylelint.lint({ files: 'src/renderer/styles/**/*.css' });
    const problems = r.results.flatMap((x) => x.warnings.map((w) => `${x.source}: ${w.text}`));
    expect(problems).toEqual([]);
  });
  it('rejects raw radii, pill shapes, heavy shadows and px-sized controls', async () => {
    const code = `.card { border-radius: 12px; }
.chip { border-radius: 999px; }
.panel { box-shadow: 0 10px 40px rgb(0 0 0 / 30%); }
.button { min-height: 36px; padding: 6px 14px; }
.ok { border-radius: var(--radius-md); box-shadow: var(--elevation-overlay); }
.button-ok { min-height: var(--control-h); }`;
    const r = await stylelint.lint({ code, codeFilename: 'x.css' });
    const texts = r.results[0]?.warnings.map((w) => w.text) ?? [];
    expect(texts.filter((t) => t.includes('maybe-pile/use-tokens'))).toHaveLength(5);
  });
});

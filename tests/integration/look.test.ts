/**
 * 2.5 visual pass (integration): the `look` setting (defaults, JSON export formatVersion 7
 * round trip, older files without it), the Accent applied to built-in Pile themes only, the
 * High Contrast flag, and theme files: v3 export, v2 import with derived tokens, hostile files.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { readSettings, writeSettings } from '../../src/db/repositories/config-repo';
import { ACCENT_PALETTES } from '../../src/domain/look';
import { PILE_DARK, PILE_LIGHT, THEME_MAX_BYTES, THEME_SCHEMA_VERSION } from '../../src/domain/themes';
import { CustomizationService } from '../../src/main/services/customization-service';
import { buildJsonExport } from '../../src/main/services/export-service';
import { ImportService } from '../../src/main/services/import-service';
import { EXPORT_FORMAT_VERSION } from '../../src/main/services/portable-format';
import { makeEnv, type TestEnv } from '../helpers/services';

let env: TestEnv;
let custom: CustomizationService;
beforeEach(() => {
  env = makeEnv();
  custom = new CustomizationService(env.ctx);
});
afterEach(() => env.cleanup());

const file = (over: Record<string, unknown> = {}, tokens: unknown = PILE_LIGHT) =>
  JSON.stringify({ format: 'maybepile-theme', schemaVersion: 3, name: 'Mine', tokens, ...over });

describe('look setting', () => {
  it('has friendly defaults and validates patches', () => {
    expect(custom.getSettings().look).toEqual({
      accent: 'plum',
      motion: 'system',
      celebrations: true,
      illustrations: true,
      paperTexture: true,
      greeting: true,
    });
    const s = custom.patchSettings({ look: { ...custom.getSettings().look, accent: 'teal', motion: 'off' } });
    expect(s.look).toMatchObject({ accent: 'teal', motion: 'off' });
  });
  it('fills fields added later from the defaults (forward-compatible read)', () => {
    env.db.run("INSERT INTO settings (key, value) VALUES ('look', ?)", [JSON.stringify({ accent: 'ink' })]);
    expect(readSettings(env.db).settings.look).toMatchObject({
      accent: 'ink',
      greeting: true,
      motion: 'system',
    });
  });
  it('round-trips through JSON export (formatVersion 7); older files import without it', () => {
    writeSettings(env.db, {
      look: {
        accent: 'berry',
        motion: 'reduced',
        celebrations: false,
        illustrations: false,
        paperTexture: false,
        greeting: false,
      },
    });
    const envl = buildJsonExport(env.db, '2.5.0', new Date('2026-12-13T00:00:00Z'));
    expect(EXPORT_FORMAT_VERSION).toBe(7);
    expect(envl.data.appearance?.settings.look).toMatchObject({ accent: 'berry', motion: 'reduced' });
    const target = makeEnv();
    try {
      const importer = new ImportService(target.ctx, target.library);
      const p = importer.previewJson(JSON.stringify(envl), 'lib.json');
      importer.apply({ token: p.token, defaultResolution: 'skip', resolutions: {}, confirmation: '' });
      expect(readSettings(target.db).settings.look).toMatchObject({ accent: 'berry', greeting: false });
      // A version-6 file (no appearance section) still imports and keeps the defaults.
      const old = { ...envl, formatVersion: 6, data: { ...envl.data, appearance: undefined } };
      const t2 = makeEnv();
      try {
        const imp2 = new ImportService(t2.ctx, t2.library);
        const p2 = imp2.previewJson(JSON.stringify(old), 'old.json');
        expect(p2.messages.filter((m) => m.severity === 'error')).toEqual([]);
        imp2.apply({ token: p2.token, defaultResolution: 'skip', resolutions: {}, confirmation: '' });
        expect(readSettings(t2.db).settings.look.accent).toBe('plum');
      } finally {
        t2.cleanup();
      }
      // A newer format is refused with a clear message.
      const newer = importer.previewJson(JSON.stringify({ ...envl, formatVersion: 8 }), 'new.json');
      expect(newer.messages.find((m) => m.severity === 'error')?.message).toMatch(/format version 8/);
    } finally {
      target.cleanup();
    }
  });
  it('an invalid look value in a file is ignored, not applied', () => {
    const envl = buildJsonExport(env.db, '2.5.0', new Date());
    const bad = { ...envl, data: { ...envl.data, appearance: { settings: { look: { accent: 'neon' } } } } };
    const target = makeEnv();
    try {
      const importer = new ImportService(target.ctx, target.library);
      const p = importer.previewJson(JSON.stringify(bad), 'x.json');
      importer.apply({ token: p.token, defaultResolution: 'skip', resolutions: {}, confirmation: '' });
      expect(readSettings(target.db).settings.look.accent).toBe('plum');
    } finally {
      target.cleanup();
    }
  });
});

describe('accent and High Contrast', () => {
  it('the accent applies to System / Pile Light / Pile Dark only', () => {
    custom.patchSettings({ look: { ...custom.getSettings().look, accent: 'marigold' } });
    const sys = custom.activeTheme();
    expect(sys.light.colors.accent).toBe(ACCENT_PALETTES.marigold.light.accent);
    expect(sys.dark.colors.accent).toBe(ACCENT_PALETTES.marigold.dark.accent);
    expect(sys.highContrast).toBe(false);
    custom.patchSettings({ activeThemeId: 'pile-contrast-dark' });
    const hc = custom.activeTheme();
    expect(hc.highContrast).toBe(true);
    expect(hc.light.colors.accent).not.toBe(ACCENT_PALETTES.marigold.dark.accent);
    const mine = custom.saveTheme({ id: null, name: 'Night', tokens: PILE_DARK });
    custom.patchSettings({ activeThemeId: mine.id });
    expect(custom.activeTheme().light.colors.accent).toBe(PILE_DARK.colors.accent);
    // Duplicating a built-in copies what you see (the accent included).
    expect(custom.duplicateTheme('pile-light').tokens.colors.accent).toBe(
      ACCENT_PALETTES.marigold.light.accent,
    );
  });
});

describe('theme files (schema v3)', () => {
  it('exports v3 with every 2.5 token and re-imports it', () => {
    const t = custom.saveTheme({ id: null, name: 'Linen', tokens: PILE_LIGHT });
    const out = JSON.parse(custom.exportTheme(t.id).text) as {
      schemaVersion: number;
      tokens: typeof PILE_LIGHT;
    };
    expect(out.schemaVersion).toBe(THEME_SCHEMA_VERSION);
    expect(out.tokens.colors.highlight).toBe('#E0A100');
    const back = custom.importTheme(JSON.stringify(out));
    expect(back.tokens.colors.accentSubtle).toBe(PILE_LIGHT.colors.accentSubtle);
  });
  it('v2 themes keep working: new tokens are derived and a note is shown', () => {
    const {
      accentHover,
      accentSubtle,
      highlight,
      onHighlight,
      info,
      divider,
      movie,
      tv,
      anime,
      game,
      book,
      ...v2
    } = PILE_LIGHT.colors;
    void [accentHover, accentSubtle, highlight, onHighlight, info, divider, movie, tv, anime, game, book];
    const r = custom.importTheme(file({ schemaVersion: 2 }, { ...PILE_LIGHT, colors: v2 }));
    expect(r.importNotes?.[0]).toMatch(/format version 2/);
    expect(r.tokens.colors.highlight).toBeUndefined();
    expect(r.warnings).toEqual([]);
  });
  it('a theme that fails the contrast floor imports with warnings (never refused for warnings)', () => {
    const r = custom.importTheme(
      file({}, { ...PILE_LIGHT, colors: { ...PILE_LIGHT.colors, textMuted: '#CCCCCC' } }),
    );
    expect(r.warnings.length).toBeGreaterThan(0);
  });
  it.each([
    ['oversized', ' '.repeat(THEME_MAX_BYTES + 1)],
    [
      'url() in a color',
      file({}, { ...PILE_LIGHT, colors: { ...PILE_LIGHT.colors, highlight: 'url(x.png)' } }),
    ],
    ['invalid color', file({}, { ...PILE_LIGHT, colors: { ...PILE_LIGHT.colors, movie: '#12' } })],
    ['script-like name', file({ name: '<script>alert(1)</script>' })],
    ['link in the name', file({ name: 'see https://example.com' })],
    ['url( in the name', file({ name: 'url(evil)' })],
    ['unknown token', file({}, { ...PILE_LIGHT, colors: { ...PILE_LIGHT.colors, glow: '#FFFFFF' } })],
    ['newer version', file({ schemaVersion: 4 })],
  ])('rejects %s', (_label, text) => {
    expect(() => custom.importTheme(text)).toThrow();
  });
});

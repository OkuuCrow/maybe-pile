/** 2.4 §8 renderer key matcher: single keys vs typing targets, sequences with a timeout, remaps. */
import { describe, expect, it } from 'vitest';
import { ariaKeys, createMatcher } from '../../src/renderer/app/keymap';
import { DEFAULT_SHORTCUT_SETTINGS, resolveBindings } from '../../src/domain/shortcuts';

const key = (
  k: string,
  over: Partial<{
    ctrlKey: boolean;
    metaKey: boolean;
    shiftKey: boolean;
    altKey: boolean;
    code: string;
  }> = {},
) => ({
  key: k,
  code: over.code ?? (k.length === 1 && /[a-z]/i.test(k) ? `Key${k.toUpperCase()}` : k),
  ctrlKey: false,
  metaKey: false,
  shiftKey: false,
  altKey: false,
  target: null as EventTarget | null,
  ...over,
});

describe('key matcher', () => {
  const ids = ['new-item', 'command-palette', 'go-dashboard', 'go-library'];

  it('formats bindings for aria-keyshortcuts without identity replacements', () => {
    const bindings = resolveBindings({
      ...DEFAULT_SHORTCUT_SETTINGS,
      overrides: { 'library.quickLook': ['Space'] },
    });
    expect(ariaKeys(bindings, 'library.quickLook')).toBe('Space');
  });

  it('matches chords and single keys from the resolved bindings', () => {
    const b = resolveBindings(DEFAULT_SHORTCUT_SETTINGS);
    const m = createMatcher(b, ids, { mac: false });
    expect(m.feed(key('k', { ctrlKey: true }))).toBe('command-palette');
    expect(m.feed(key('n'))).toBe('new-item');
    expect(m.feed(key('n', { ctrlKey: true }))).toBe('new-item');
  });

  it('uses Cmd as Mod on macOS', () => {
    const m = createMatcher(resolveBindings(DEFAULT_SHORTCUT_SETTINGS), ids, { mac: true });
    expect(m.feed(key('k', { metaKey: true }))).toBe('command-palette');
    expect(m.feed(key('k', { ctrlKey: true }))).toBeNull();
  });

  it('two-step sequences wait 1.2 s for the second key', () => {
    let t = 0;
    const b = resolveBindings(DEFAULT_SHORTCUT_SETTINGS);
    const seq = [...(b.get('go-dashboard') ?? [])].find((x) => x.includes(' '));
    expect(seq).toBeTruthy();
    const [first, second] = (seq as string).split(' ').map((s) => s.toLowerCase()) as [string, string];
    const m = createMatcher(b, ids, { mac: false, now: () => t });
    expect(m.feed(key(first))).toBe('pending');
    t = 500;
    expect(m.feed(key(second))).toBe('go-dashboard');
    expect(m.feed(key(first))).toBe('pending');
    t = 5000;
    expect(m.feed(key(second))).not.toBe('go-dashboard');
  });

  it('single keys never fire in a text field; modifier chords still do', () => {
    const input = document.createElement('input');
    const m = createMatcher(resolveBindings(DEFAULT_SHORTCUT_SETTINGS), ids, { mac: false });
    expect(m.feed({ ...key('n'), target: input })).toBeNull();
    expect(m.feed({ ...key('k', { ctrlKey: true }), target: input })).toBe('command-palette');
  });

  it('respects remaps and the single-key switch', () => {
    const remapped = resolveBindings({
      ...DEFAULT_SHORTCUT_SETTINGS,
      overrides: { 'new-item': ['Mod+Shift+A'] },
    });
    const m = createMatcher(remapped, ids, { mac: false });
    expect(m.feed(key('n'))).toBeNull();
    expect(m.feed(key('A', { ctrlKey: true, shiftKey: true, code: 'KeyA' }))).toBe('new-item');
    const off = createMatcher(resolveBindings({ ...DEFAULT_SHORTCUT_SETTINGS, singleKeys: false }), ids, {
      mac: false,
    });
    expect(off.feed(key('n'))).toBeNull();
    expect(off.feed(key('n', { ctrlKey: true }))).toBe('new-item');
  });
});

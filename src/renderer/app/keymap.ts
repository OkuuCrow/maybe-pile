/**
 * 2.4 §8 — the renderer side of custom keyboard shortcuts. Every remappable shortcut is
 * resolved from `settings.shortcuts` through the shared command registry
 * (src/domain/shortcuts.ts), so the `?` overlay, Settings → Keyboard and the handlers all
 * read the same bindings.
 *
 * Rules (WCAG 2.1.4):
 *  - single-key bindings never fire while focus is in a text field, and not at all when
 *    single-key shortcuts are turned off (resolveBindings drops them);
 *  - page/app scopes are suspended while a modal dialog is open (dialog scope only);
 *  - two-step sequences ("G D") wait up to 1.2 s for the second key.
 * Matching uses the produced Latin character when there is one and the physical key
 * otherwise (chordFromEvent), so layouts like AZERTY and Cyrillic still work.
 */
import { useEffect, useMemo, useRef } from 'react';
import {
  DEFAULT_SHORTCUT_SETTINGS,
  chordEquals,
  chordFromEvent,
  isSingleKey,
  parseChord,
  resolveBindings,
  type Chord,
  type KeyEventLike,
  type Scope,
} from '../../domain/shortcuts';
import { useApp } from './context';
import { isTypingTarget } from './shortcuts';

export const IS_MAC = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);

/** Effective bindings for every command (commandId → bindings). */
export function useBindings(): Map<string, string[]> {
  const app = useApp();
  const s = app.settings?.shortcuts ?? DEFAULT_SHORTCUT_SETTINGS;
  return useMemo(() => resolveBindings(s), [s]);
}

/** First binding of a command, for aria-keyshortcuts / hints ('' when none). */
export function ariaKeys(bindings: ReadonlyMap<string, readonly string[]>, id: string): string | undefined {
  const b = bindings.get(id) ?? [];
  if (b.length === 0) return undefined;
  return b
    .map((x) =>
      x
        .split(' ')
        .map((step) => step.replace(/^Mod\+/, IS_MAC ? 'Meta+' : 'Control+').replace(/\bSpace\b/, 'Space'))
        .join(' '),
    )
    .join(' ');
}

function steps(binding: string): Chord[] | null {
  const out: Chord[] = [];
  for (const s of binding.split(' ')) {
    const c = parseChord(s);
    if (!c) return null;
    out.push(c);
  }
  return out;
}

export interface KeyMatcher {
  /** Feed a keydown; returns the matched command id, 'pending' while a sequence is open, or null. */
  feed(e: KeyEventLike & { target: EventTarget | null }): string | 'pending' | null;
  reset(): void;
}

/** Pure matcher (unit-testable): bindings for the active commands → command id. */
export function createMatcher(
  bindings: ReadonlyMap<string, readonly string[]>,
  commandIds: readonly string[],
  opts: { mac: boolean; now?: () => number; timeoutMs?: number } = { mac: IS_MAC },
): KeyMatcher {
  const now = opts.now ?? (() => Date.now());
  const timeout = opts.timeoutMs ?? 1200;
  const table: { id: string; seq: Chord[]; single: boolean }[] = [];
  for (const id of commandIds)
    for (const b of bindings.get(id) ?? []) {
      const seq = steps(b);
      if (seq) table.push({ id, seq, single: isSingleKey(b) });
    }
  let pending: { first: Chord; at: number } | null = null;
  return {
    reset() {
      pending = null;
    },
    feed(e) {
      const c = chordFromEvent(e, opts.mac);
      if (!c) return null;
      const typing = isTypingTarget(e.target);
      const usable = table.filter((t) => !(typing && t.single));
      if (pending && now() - pending.at <= timeout) {
        const first = pending.first;
        pending = null;
        const hit = usable.find(
          (t) =>
            t.seq.length === 2 && chordEquals(t.seq[0] as Chord, first) && chordEquals(t.seq[1] as Chord, c),
        );
        if (hit) return hit.id;
      }
      pending = null;
      const direct = usable.find((t) => t.seq.length === 1 && chordEquals(t.seq[0] as Chord, c));
      if (direct) return direct.id;
      if (usable.some((t) => t.seq.length === 2 && chordEquals(t.seq[0] as Chord, c))) {
        pending = { first: c, at: now() };
        return 'pending';
      }
      return null;
    },
  };
}

const modalOpen = () => !!document.querySelector('[aria-modal="true"]');

/**
 * Installs a window keydown listener for the given commands of one scope. Handlers are
 * read through a ref so callers can pass inline functions.
 */
export function useCommandKeys(
  scope: Scope,
  handlers: Partial<Record<string, () => void>>,
  enabled = true,
): void {
  const bindings = useBindings();
  const ref = useRef(handlers);
  ref.current = handlers;
  const ids = Object.keys(handlers).sort().join('|');
  useEffect(() => {
    if (!enabled) return;
    const matcher = createMatcher(bindings, ids.split('|').filter(Boolean), { mac: IS_MAC });
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.repeat) return;
      if (scope !== 'dialog' && modalOpen()) return;
      const r = matcher.feed(e);
      if (r === 'pending') return;
      if (!r) return;
      const fn = ref.current[r];
      if (!fn) return;
      e.preventDefault();
      fn();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [bindings, ids, scope, enabled]);
}

/** Does this keydown match one of a command's bindings (single-step only; used by list rows)? */
export function eventMatches(
  bindings: ReadonlyMap<string, readonly string[]>,
  id: string,
  e: KeyEventLike,
): boolean {
  const c = chordFromEvent(e, IS_MAC);
  if (!c) return false;
  return (bindings.get(id) ?? []).some((b) => {
    const s = steps(b);
    return !!s && s.length === 1 && chordEquals(s[0] as Chord, c);
  });
}

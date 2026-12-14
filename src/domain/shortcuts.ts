/**
 * §8 Custom keyboard shortcuts — the command registry and pure chord logic.
 * Dependency-free (used by main for menu accelerators and by the renderer).
 *
 * Chord syntax (canonical): modifiers in the order Mod, Alt, Shift, then one key token,
 * joined by "+": "Mod+K", "Mod+Shift+N", "Shift+N", "N", "/", "Space", "F2". A binding may be
 * a two-step sequence separated by one space: "G D". `Mod` is Ctrl on Windows/Linux and
 * Cmd on macOS (CmdOrCtrl).
 *
 * Key tokens (layout handling, docs/features/custom-shortcuts.md):
 *  - letters A–Z and digits 0–9: the CHARACTER the key produces when it is a Latin letter
 *    or digit (so AZERTY/QWERTZ users press the key labelled with that letter); when the
 *    layout produces something else (Cyrillic, Greek, AZERTY's unshifted digit row), the
 *    physical key code (KeyX / DigitN / NumpadN) is used instead, so every shortcut stays
 *    reachable on non-Latin layouts;
 *  - other printable characters ("/", "?", ",", "."): the produced character, and Shift is
 *    implied by the character (never part of the chord) — "?" works wherever "?" can be typed;
 *  - named keys: Enter, Escape, Space, Tab, Backspace, Delete, Home, End, PageUp, PageDown,
 *    ArrowUp/Down/Left/Right, F1–F12.
 */
export type Scope = 'app' | 'library' | 'item' | 'dialog';
export const SCOPES: readonly Scope[] = ['app', 'library', 'item', 'dialog'];
export const SCOPE_LABELS: Record<Scope, string> = {
  app: 'Everywhere',
  library: 'Library list',
  item: 'Item details',
  dialog: 'Dialogs',
};

export interface CommandDef {
  id: string;
  label: string;
  scope: Scope;
  /** Default bindings (Default profile). */
  defaults: readonly string[];
  /** Bindings kept by the "Fewer shortcuts" preset (subset of defaults). */
  fewer: readonly string[];
  /** Fixed: shown read-only (navigation/editing keys that must not move). */
  fixed?: boolean;
  /** Where the visible UI equivalent lives (WCAG: never keyboard-only). */
  uiEquivalent: string;
  /** Sent to main's native menu (Mod chords become accelerators). */
  menu?: boolean;
}

export const COMMANDS: readonly CommandDef[] = [
  {
    id: 'new-item',
    label: 'Add a new item',
    scope: 'app',
    defaults: ['Mod+N', 'N'],
    fewer: ['Mod+N'],
    uiEquivalent: 'The Add button in the sidebar',
    menu: true,
  },
  {
    id: 'command-palette',
    label: 'Open the command palette',
    scope: 'app',
    defaults: ['Mod+K'],
    fewer: ['Mod+K'],
    uiEquivalent: 'The search box at the top of the sidebar',
    menu: true,
  },
  {
    id: 'quick-capture',
    label: 'Quick Capture (add a Planned item fast)',
    scope: 'app',
    defaults: ['Mod+Shift+N'],
    fewer: ['Mod+Shift+N'],
    uiEquivalent: 'File → Quick Capture…',
    menu: true,
  },
  {
    id: 'pick-for-me',
    label: 'Pick for Me',
    scope: 'app',
    defaults: ['Mod+Shift+P'],
    fewer: [],
    uiEquivalent: 'Pick for Me in the sidebar',
    menu: true,
  },
  {
    id: 'focus-search',
    label: 'Focus library search',
    scope: 'app',
    defaults: ['Mod+F', '/'],
    fewer: ['Mod+F'],
    uiEquivalent: 'The Library search field',
    menu: true,
  },
  {
    id: 'go-dashboard',
    label: 'Go to Home',
    scope: 'app',
    defaults: ['Mod+1', 'G D'],
    fewer: ['Mod+1'],
    uiEquivalent: 'Home in the sidebar',
    menu: true,
  },
  {
    id: 'go-library',
    label: 'Go to Library',
    scope: 'app',
    defaults: ['Mod+2', 'G L'],
    fewer: ['Mod+2'],
    uiEquivalent: 'Library in the sidebar',
    menu: true,
  },
  {
    id: 'go-settings',
    label: 'Go to Settings',
    scope: 'app',
    defaults: ['Mod+,', 'G S'],
    fewer: ['Mod+,'],
    uiEquivalent: 'Settings in the sidebar',
    menu: true,
  },
  {
    id: 'go-airing',
    label: 'Go to Airing this week',
    scope: 'app',
    defaults: ['G A'],
    fewer: [],
    uiEquivalent: 'Upcoming → Airing',
  },
  {
    id: 'go-highlights',
    label: 'Go to Highlights',
    scope: 'app',
    defaults: ['G H'],
    fewer: [],
    uiEquivalent: 'Highlights in the sidebar (Full mode)',
  },
  {
    id: 'show-shortcuts',
    label: 'Show keyboard shortcuts',
    scope: 'app',
    defaults: ['?'],
    fewer: ['?'],
    uiEquivalent: 'Help → Keyboard Shortcuts',
    menu: true,
  },
  {
    id: 'library.select',
    label: 'Select / deselect the focused item',
    scope: 'library',
    defaults: ['X'],
    fewer: [],
    uiEquivalent: 'The checkbox on each card or row',
  },
  {
    id: 'library.quickLook',
    label: 'Quick look at the focused item',
    scope: 'library',
    defaults: ['Space'],
    fewer: [],
    uiEquivalent: 'Right-click → Quick look',
  },
  {
    id: 'library.favorite',
    label: 'Add / remove the focused item from Favorites',
    scope: 'library',
    defaults: ['F'],
    fewer: [],
    uiEquivalent: 'The heart button on the item page',
  },
  {
    id: 'item.favorite',
    label: 'Add / remove this item from Favorites',
    scope: 'item',
    defaults: ['F'],
    fewer: [],
    uiEquivalent: 'The heart button next to the title',
  },
  {
    id: 'item.addHighlight',
    label: 'Add a highlight',
    scope: 'item',
    defaults: ['H'],
    fewer: [],
    uiEquivalent: 'Highlights → Add highlight',
  },
  {
    id: 'item.resumePoint',
    label: 'Set the resume point (movies)',
    scope: 'item',
    defaults: ['R'],
    fewer: [],
    uiEquivalent: 'Progress → Resume point…',
  },
  {
    id: 'dialog.save',
    label: 'Save the form you are editing',
    scope: 'dialog',
    defaults: ['Mod+S'],
    fewer: ['Mod+S'],
    uiEquivalent: 'The Save button in the form',
  },
  /* Fixed navigation/editing keys (listed so the overlay is complete; not remappable). */
  {
    id: 'fixed.cancel',
    label: 'Cancel / close the current dialog',
    scope: 'dialog',
    defaults: ['Escape'],
    fewer: ['Escape'],
    fixed: true,
    uiEquivalent: 'The Cancel or Close button',
  },
  {
    id: 'fixed.move',
    label: 'Move between library items',
    scope: 'library',
    defaults: ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'],
    fewer: ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'],
    fixed: true,
    uiEquivalent: 'Tab through the list',
  },
  {
    id: 'fixed.open',
    label: 'Open the focused library item',
    scope: 'library',
    defaults: ['Enter'],
    fewer: ['Enter'],
    fixed: true,
    uiEquivalent: 'Click the item',
  },
  {
    id: 'fixed.rate',
    label: 'Rate the focused item 1–5 stars (Shift: half star less; 0 clears)',
    scope: 'library',
    defaults: ['1', '2', '3', '4', '5', '0'],
    fewer: [],
    fixed: true,
    uiEquivalent: 'The star control on the item page (turn off in Settings → Interface)',
  },
];

const BY_ID = new Map(COMMANDS.map((c) => [c.id, c]));
export const commandById = (id: string): CommandDef | undefined => BY_ID.get(id);
export const REMAPPABLE_IDS = COMMANDS.filter((c) => !c.fixed).map((c) => c.id);

/* ------------------------------------------------------------------ chord parsing */

const NAMED = [
  'Enter',
  'Escape',
  'Space',
  'Tab',
  'Backspace',
  'Delete',
  'Home',
  'End',
  'PageUp',
  'PageDown',
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  ...Array.from({ length: 12 }, (_, i) => `F${i + 1}`),
] as const;
const NAMED_SET = new Set<string>(NAMED);
const NAMED_LOWER = new Map(NAMED.map((n) => [n.toLowerCase(), n]));
const ALIASES: Record<string, string> = {
  esc: 'Escape',
  return: 'Enter',
  del: 'Delete',
  up: 'ArrowUp',
  down: 'ArrowDown',
  left: 'ArrowLeft',
  right: 'ArrowRight',
  spacebar: 'Space',
  comma: ',',
  slash: '/',
  period: '.',
  plus: '+',
};
const PUNCT = new Set([...'/?,.;\'[]\\-=`!@#$%^&*()_+{}|:"<>~']);

export interface Chord {
  mod: boolean;
  alt: boolean;
  shift: boolean;
  key: string;
}

export const isPrintableSymbol = (k: string) => PUNCT.has(k);
const isLetter = (k: string) => /^[A-Z]$/.test(k);
const isDigit = (k: string) => /^[0-9]$/.test(k);

function normKey(token: string): string | null {
  if (token.length === 1) {
    const up = token.toUpperCase();
    if (isLetter(up) || isDigit(up)) return up;
    if (PUNCT.has(token)) return token;
    return null;
  }
  const lower = token.toLowerCase();
  return NAMED_LOWER.get(lower) ?? ALIASES[lower] ?? null;
}

/** Parses one chord ("mod+shift+k", "Ctrl+K", "CmdOrCtrl+K", "?"). Null when invalid. */
export function parseChord(raw: string): Chord | null {
  const s = raw.trim();
  if (s === '' || s.length > 40) return null;
  // "+" as the key itself: "Mod++" / "+"
  const parts = s === '+' ? ['+'] : s.endsWith('++') ? [...s.slice(0, -2).split('+'), '+'] : s.split('+');
  if (parts.some((p) => p === '')) return null;
  const c: Chord = { mod: false, alt: false, shift: false, key: '' };
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i] as string;
    const lower = p.toLowerCase();
    const last = i === parts.length - 1;
    if (!last) {
      if (
        ['mod', 'ctrl', 'control', 'cmd', 'command', 'cmdorctrl', 'commandorcontrol', 'meta'].includes(lower)
      ) {
        if (c.mod) return null;
        c.mod = true;
      } else if (lower === 'alt' || lower === 'option') {
        if (c.alt) return null;
        c.alt = true;
      } else if (lower === 'shift') {
        if (c.shift) return null;
        c.shift = true;
      } else return null;
      continue;
    }
    const k = normKey(p);
    if (!k) return null;
    c.key = k;
  }
  if (!c.key) return null;
  if (isPrintableSymbol(c.key)) c.shift = false; // the character implies Shift
  return c;
}

export function formatChord(c: Chord): string {
  return [c.mod && 'Mod', c.alt && 'Alt', c.shift && 'Shift', c.key].filter(Boolean).join('+');
}

/** Canonical form of a binding (chord or two-step sequence), or null when invalid. */
export function normalizeBinding(raw: string): string | null {
  const steps = raw.trim().split(/\s+/);
  if (steps.length === 0 || steps.length > 2) return null;
  const parsed: Chord[] = [];
  for (const step of steps) {
    const c = parseChord(step);
    if (!c) return null;
    parsed.push(c);
  }
  // Sequences are single keys only ("G D"), never modifier chords.
  if (parsed.length === 2 && parsed.some((p) => p.mod || p.alt)) return null;
  return parsed.map(formatChord).join(' ');
}

/** Single-key = no Mod/Alt in any step (WCAG 2.1.4 "character key shortcut"). */
export function isSingleKey(binding: string): boolean {
  return binding.split(' ').every((s) => {
    const c = parseChord(s);
    return c !== null && !c.mod && !c.alt;
  });
}

/** Human label for the current platform: "Ctrl+Shift+N", "⌘⇧N", "G then D". */
export function displayBinding(binding: string, mac: boolean): string {
  return binding
    .split(' ')
    .map((step) => {
      const c = parseChord(step);
      if (!c) return step;
      const key = c.key === 'Space' ? 'Space' : c.key.startsWith('Arrow') ? arrow(c.key) : c.key;
      if (mac) return `${c.mod ? '⌘' : ''}${c.alt ? '⌥' : ''}${c.shift ? '⇧' : ''}${key}`;
      return [c.mod && 'Ctrl', c.alt && 'Alt', c.shift && 'Shift', key].filter(Boolean).join('+');
    })
    .join(' then ');
}

const arrow = (k: string) => ({ ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→' })[k] ?? k;

/** Electron accelerator for a Mod chord ("CmdOrCtrl+Shift+N"), or null for single keys/sequences. */
export function toAccelerator(binding: string): string | null {
  if (binding.includes(' ')) return null;
  const c = parseChord(binding);
  if (!c || !(c.mod || c.alt)) return null;
  const key = c.key === ',' ? ',' : c.key === '+' ? 'Plus' : c.key;
  return [c.mod && 'CmdOrCtrl', c.alt && 'Alt', c.shift && 'Shift', key].filter(Boolean).join('+');
}

/* ------------------------------------------------------------------ keyboard events */

export interface KeyEventLike {
  key: string;
  code: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
}

/** Chord for a keyboard event (null for bare modifier presses / dead keys). */
export function chordFromEvent(e: KeyEventLike, mac: boolean): Chord | null {
  if (
    ['Control', 'Meta', 'Alt', 'Shift', 'AltGraph', 'CapsLock', 'Dead', 'Process', 'Unidentified'].includes(
      e.key,
    )
  )
    return null;
  const mod = mac ? e.metaKey : e.ctrlKey;
  let key: string | null = null;
  if (e.key === ' ' || e.code === 'Space') key = 'Space';
  else if (e.key.length === 1) {
    const up = e.key.toUpperCase();
    if (/^[A-Z]$/.test(up) || /^[0-9]$/.test(up)) key = up;
    else if (PUNCT.has(e.key) && !/^(Digit|Numpad)\d$/.test(e.code)) key = e.key;
    else {
      // Non-Latin character or a symbol on a digit key (AZERTY): use the physical key.
      const m = /^Key([A-Z])$/.exec(e.code) ?? /^(?:Digit|Numpad)(\d)$/.exec(e.code);
      key = m ? (m[1] as string) : PUNCT.has(e.key) ? e.key : null;
    }
  } else key = NAMED_SET.has(e.key) ? e.key : (NAMED_LOWER.get(e.key.toLowerCase()) ?? null);
  if (!key) return null;
  const shift = isPrintableSymbol(key) ? false : e.shiftKey;
  return { mod, alt: e.altKey, shift, key };
}

export function chordEquals(a: Chord, b: Chord): boolean {
  return a.mod === b.mod && a.alt === b.alt && a.shift === b.shift && a.key === b.key;
}

/* ------------------------------------------------------------------ reserved keys */

/** Text-editing and OS/window shortcuts that may never be bound (with the reason shown). */
export const RESERVED: readonly { binding: string; reason: string }[] = [
  { binding: 'Mod+C', reason: 'Copy' },
  { binding: 'Mod+V', reason: 'Paste' },
  { binding: 'Mod+X', reason: 'Cut' },
  { binding: 'Mod+A', reason: 'Select all' },
  { binding: 'Mod+Z', reason: 'Undo' },
  { binding: 'Mod+Shift+Z', reason: 'Redo' },
  { binding: 'Mod+Y', reason: 'Redo' },
  { binding: 'Mod+Q', reason: 'Quit (macOS) — reserved by the system' },
  { binding: 'Mod+W', reason: 'Close window — reserved by the system' },
  { binding: 'Mod+H', reason: 'Hide app (macOS) — reserved by the system' },
  { binding: 'Mod+M', reason: 'Minimize (macOS) — reserved by the system' },
  { binding: 'Alt+F4', reason: 'Close window (Windows/Linux) — reserved by the system' },
  { binding: 'Mod+0', reason: 'Reset zoom' },
  { binding: 'Mod+=', reason: 'Zoom in' },
  { binding: 'Mod+-', reason: 'Zoom out' },
  { binding: 'F11', reason: 'Full screen' },
  { binding: 'Tab', reason: 'Moves keyboard focus' },
  { binding: 'Shift+Tab', reason: 'Moves keyboard focus' },
  { binding: 'Escape', reason: 'Cancels and closes dialogs' },
  { binding: 'Enter', reason: 'Activates the focused control' },
  { binding: 'Space', reason: 'Activates the focused control' },
];
const RESERVED_MAP = new Map(RESERVED.map((r) => [r.binding, r.reason]));

/** Space is reserved app-wide but is the established Quick look key inside the library list. */
export function reservedReason(binding: string, commandId: string): string | null {
  if (binding === 'Space' && commandId === 'library.quickLook') return null;
  return RESERVED_MAP.get(binding) ?? null;
}

/* ------------------------------------------------------------------ settings + resolution */

export type ShortcutProfile = 'default' | 'fewer';

export interface ShortcutSettings {
  profile: ShortcutProfile;
  /** When false, single-key shortcuts never fire (and are shown as off). */
  singleKeys: boolean;
  /** commandId → bindings that replace the profile's (empty array = no shortcut). */
  overrides: Record<string, string[]>;
}

export const DEFAULT_SHORTCUT_SETTINGS: ShortcutSettings = {
  profile: 'default',
  singleKeys: true,
  overrides: {},
};

/** Effective bindings per command (profile, then overrides, then the single-key switch). */
export function resolveBindings(s: ShortcutSettings): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const c of COMMANDS) {
    let b = c.fixed ? [...c.defaults] : [...(s.profile === 'fewer' ? c.fewer : c.defaults)];
    if (!c.fixed && Object.hasOwn(s.overrides, c.id)) b = [...(s.overrides[c.id] ?? [])];
    if (!s.singleKeys && !c.fixed) b = b.filter((x) => !isSingleKey(x));
    out.set(c.id, b);
  }
  return out;
}

/** Scopes that are active at the same time (app-wide shortcuts work in every page scope). */
export function scopesOverlap(a: Scope, b: Scope): boolean {
  if (a === b) return true;
  if (a === 'dialog' || b === 'dialog') return false; // app shortcuts are suspended while a dialog is open
  return a === 'app' || b === 'app';
}

export interface Conflict {
  commandId: string;
  label: string;
  binding: string;
}

/** Commands in overlapping scopes already using `binding` (or a sequence it prefixes). */
export function findConflicts(
  bindings: ReadonlyMap<string, readonly string[]>,
  commandId: string,
  binding: string,
): Conflict[] {
  const me = commandById(commandId);
  if (!me) return [];
  const out: Conflict[] = [];
  for (const c of COMMANDS) {
    if (c.id === commandId || !scopesOverlap(me.scope, c.scope)) continue;
    for (const b of bindings.get(c.id) ?? []) {
      const clash = b === binding || b.startsWith(`${binding} `) || binding.startsWith(`${b} `);
      if (clash) out.push({ commandId: c.id, label: c.label, binding: b });
    }
  }
  return out;
}

export type BindCheck = { ok: true; binding: string; conflicts: Conflict[] } | { ok: false; message: string };

/** Validates a proposed binding for a command (syntax, reserved keys, fixed commands, conflicts). */
export function checkBinding(
  bindings: ReadonlyMap<string, readonly string[]>,
  commandId: string,
  raw: string,
): BindCheck {
  const cmd = commandById(commandId);
  if (!cmd) return { ok: false, message: 'Unknown command.' };
  if (cmd.fixed) return { ok: false, message: 'This shortcut cannot be changed.' };
  const b = normalizeBinding(raw);
  if (!b) return { ok: false, message: 'That key combination is not supported.' };
  const first = b.split(' ')[0] as string;
  const reason = reservedReason(b, commandId) ?? reservedReason(first, commandId);
  if (reason) return { ok: false, message: `${displayBinding(b, false)} is reserved (${reason}).` };
  if (
    b.split(' ').some((s) => /^(?:Shift\+)?[0-5]$/.test(s)) &&
    cmd.scope !== 'item' &&
    cmd.scope !== 'dialog'
  )
    return { ok: false, message: 'Number keys 0–5 are used for rating in the library.' };
  return { ok: true, binding: b, conflicts: findConflicts(bindings, commandId, b) };
}

/** Applies a "replace" or "swap" resolution and returns new overrides. */
export function applyBinding(
  s: ShortcutSettings,
  commandId: string,
  binding: string,
  resolution: 'replace' | 'swap' | 'add',
  replaceIndex: number | null = null,
): ShortcutSettings {
  const current = resolveBindings({ ...s, singleKeys: true });
  const overrides: Record<string, string[]> = { ...s.overrides };
  const mine = [...(current.get(commandId) ?? [])];
  const previous = replaceIndex !== null ? (mine[replaceIndex] ?? null) : null;
  const conflicts = findConflicts(current, commandId, binding);
  for (const c of conflicts) {
    const theirs = (current.get(c.commandId) ?? []).filter((x) => x !== c.binding);
    if (resolution === 'swap' && previous) theirs.push(previous);
    overrides[c.commandId] = theirs;
  }
  if (replaceIndex !== null && replaceIndex < mine.length) mine[replaceIndex] = binding;
  else if (!mine.includes(binding)) mine.push(binding);
  overrides[commandId] = mine.slice(0, 4);
  return { ...s, overrides };
}

export function resetCommand(s: ShortcutSettings, commandId: string): ShortcutSettings {
  const overrides = Object.fromEntries(Object.entries(s.overrides).filter(([k]) => k !== commandId));
  return { ...s, overrides };
}

/* ------------------------------------------------------------------ .mpkeys.json */

export const KEYS_FORMAT = 'maybepile-keys';
export const KEYS_VERSION = 1;
export const KEYS_MAX_BYTES = 64 * 1024;

export interface KeysFile {
  format: typeof KEYS_FORMAT;
  version: number;
  profile: ShortcutProfile;
  singleKeys: boolean;
  bindings: Record<string, string[]>;
}

export function buildKeysFile(s: ShortcutSettings): KeysFile {
  const bindings: Record<string, string[]> = {};
  for (const [k, v] of Object.entries(s.overrides))
    if (commandById(k) && !commandById(k)?.fixed) bindings[k] = v;
  return {
    format: KEYS_FORMAT,
    version: KEYS_VERSION,
    profile: s.profile,
    singleKeys: s.singleKeys,
    bindings,
  };
}

export type KeysParse =
  { ok: true; settings: ShortcutSettings; warnings: string[] } | { ok: false; message: string };

/**
 * Strict parser for an imported shortcut profile. Never evaluates anything; only whitelisted
 * command ids and valid chords survive; unknown commands are ignored with a warning; a
 * conflicting or reserved binding is dropped with a warning.
 */
export function parseKeysFile(text: string): KeysParse {
  if (new TextEncoder().encode(text).length > KEYS_MAX_BYTES)
    return { ok: false, message: 'This file is too large to be a shortcut profile.' };
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return { ok: false, message: 'This is not a valid shortcut profile (it is not JSON).' };
  }
  if (typeof data !== 'object' || data === null || Array.isArray(data))
    return { ok: false, message: 'This is not a Maybe Pile shortcut profile.' };
  const o = data as Record<string, unknown>;
  if (o.format !== KEYS_FORMAT) return { ok: false, message: 'This is not a Maybe Pile shortcut profile.' };
  if (typeof o.version !== 'number' || !Number.isInteger(o.version) || o.version < 1)
    return { ok: false, message: 'The shortcut profile has no valid version.' };
  if (o.version > KEYS_VERSION)
    return {
      ok: false,
      message:
        'This shortcut profile was made by a newer version of Maybe Pile. Update the app to import it.',
    };
  const warnings: string[] = [];
  const profile: ShortcutProfile = o.profile === 'fewer' ? 'fewer' : 'default';
  const singleKeys = typeof o.singleKeys === 'boolean' ? o.singleKeys : true;
  const raw = o.bindings;
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw))
    return { ok: false, message: 'The shortcut profile has no bindings.' };
  const entries = Object.entries(raw as Record<string, unknown>);
  if (entries.length > 200) return { ok: false, message: 'The shortcut profile has too many entries.' };
  let settings: ShortcutSettings = { profile, singleKeys, overrides: {} };
  for (const [id, value] of entries) {
    const cmd = commandById(id);
    if (!cmd || cmd.fixed) {
      warnings.push(`Ignored an unknown command “${id.slice(0, 40)}”.`);
      continue;
    }
    if (!Array.isArray(value) || value.length > 4 || value.some((v) => typeof v !== 'string')) {
      warnings.push(`Ignored invalid bindings for “${cmd.label}”.`);
      continue;
    }
    const kept: string[] = [];
    for (const v of value as string[]) {
      const current = resolveBindings({ ...settings, singleKeys: true });
      const check = checkBinding(current, id, v);
      if (!check.ok) {
        warnings.push(`${cmd.label}: ${check.message}`);
        continue;
      }
      if (check.conflicts.length > 0 && check.conflicts.some((c) => c.commandId !== id)) {
        // Keep the import's own later entries winning only when they don't clash.
        const clashWithImported = check.conflicts.some((c) => Object.hasOwn(settings.overrides, c.commandId));
        if (clashWithImported) {
          warnings.push(
            `${cmd.label}: ${displayBinding(check.binding, false)} is already used by “${check.conflicts[0]?.label}”.`,
          );
          continue;
        }
      }
      kept.push(check.binding);
    }
    settings = { ...settings, overrides: { ...settings.overrides, [id]: kept } };
  }
  // Remove profile bindings that now clash with imported overrides.
  const finalMap = resolveBindings({ ...settings, singleKeys: true });
  const overrides = { ...settings.overrides };
  for (const id of Object.keys(settings.overrides)) {
    for (const b of settings.overrides[id] ?? []) {
      for (const c of findConflicts(finalMap, id, b)) {
        if (Object.hasOwn(overrides, c.commandId)) continue;
        overrides[c.commandId] = (finalMap.get(c.commandId) ?? []).filter((x) => x !== c.binding);
      }
    }
  }
  return { ok: true, settings: { ...settings, overrides }, warnings };
}

/** All conflicts in a configuration (used to verify imports and tests). */
export function allConflicts(bindings: ReadonlyMap<string, readonly string[]>): Conflict[] {
  const out: Conflict[] = [];
  for (const c of COMMANDS)
    for (const b of bindings.get(c.id) ?? [])
      for (const x of findConflicts(bindings, c.id, b)) if (c.id < x.commandId) out.push(x);
  return out;
}

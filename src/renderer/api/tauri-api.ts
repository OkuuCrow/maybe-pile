/**
 * Tauri backend of the renderer `Api` (Part 3, strangler migration). The ONLY module that may
 * import `@tauri-apps/api` (enforced by ESLint): every call goes through one Rust command,
 * `mp_call`, with a channel from the fixed API_SHAPE allowlist; Rust validates the channel
 * and the payload again and answers with the same `Result<T>` shape as Electron.
 */
import { invoke } from '@tauri-apps/api/core';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import type { MaybePileApi } from '../../shared/ipc-contract';
import { buildApi, EVENT_CHANNELS, type MenuCommand } from '../../shared/ipc-channels';
import { asInAppNotification, asItemId, asMenuCommand } from '../../shared/event-guards';

/** True inside a Tauri webview (the runtime injects its internals before page scripts run). */
export function isTauri(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

/** Tauri event names allow only [A-Za-z0-9-/:_]; channel names are already in that set. */
function subscribe<T>(channel: string, guard: (v: unknown) => T | null, cb: (v: T) => void): () => void {
  if (typeof cb !== 'function') return () => undefined;
  let un: UnlistenFn | null = null;
  let closed = false;
  void listen<unknown>(channel, (e) => {
    const v = guard(e.payload);
    if (v !== null) cb(v);
  }).then((u) => {
    if (closed) u();
    else un = u;
  });
  return () => {
    closed = true;
    un?.();
  };
}

export function createTauriApi(): MaybePileApi {
  const api = buildApi((channel, payload) => invoke('mp_call', { channel, payload: payload ?? null }));
  const events = Object.freeze({
    onMenuCommand: (cb: (command: MenuCommand) => void) =>
      subscribe(EVENT_CHANNELS.menuCommand, asMenuCommand, cb),
    onInAppNotification: (cb: (n: { title: string; body: string; itemId: string | null }) => void) =>
      subscribe(EVENT_CHANNELS.inAppNotification, asInAppNotification, cb),
    onOpenItem: (cb: (itemId: string) => void) => subscribe(EVENT_CHANNELS.openItem, asItemId, cb),
  });
  return Object.freeze({ ...api, events }) as unknown as MaybePileApi;
}

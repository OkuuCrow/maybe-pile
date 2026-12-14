/**
 * Sandboxed preload. Exposes exactly the enumerated API in API_SHAPE as
 * `window.maybePile`. No Node built-ins, no ipcRenderer, no generic invoke.
 * Menu events are delivered only for the fixed command names.
 *
 * This is the Electron backend of the renderer `Api` (src/renderer/api/backend.ts); the
 * Tauri backend (src/renderer/api/tauri-api.ts) exposes the same shape.
 */
import { contextBridge, ipcRenderer } from 'electron';
import { buildApi, EVENT_CHANNELS, type MenuCommand } from '../shared/ipc-channels';
import { asInAppNotification, asItemId, asMenuCommand } from '../shared/event-guards';

const api = buildApi((channel, payload) => ipcRenderer.invoke(channel, payload));

function subscribe<T>(channel: string, guard: (v: unknown) => T | null, cb: (v: T) => void): () => void {
  if (typeof cb !== 'function') return () => undefined;
  const listener = (_e: unknown, raw: unknown) => {
    const v = guard(raw);
    if (v !== null) cb(v);
  };
  ipcRenderer.on(channel, listener);
  return () => {
    ipcRenderer.removeListener(channel, listener);
  };
}

const events = Object.freeze({
  onMenuCommand: (cb: (command: MenuCommand) => void) =>
    subscribe(EVENT_CHANNELS.menuCommand, asMenuCommand, cb),
  /** In-app reminder banner; only plain strings (length-capped) and a UUID item id pass through. */
  onInAppNotification: (cb: (n: { title: string; body: string; itemId: string | null }) => void) =>
    subscribe(EVENT_CHANNELS.inAppNotification, asInAppNotification, cb),
  /** Notification click / maybepile://item link: navigate only (never changes data). */
  onOpenItem: (cb: (itemId: string) => void) => subscribe(EVENT_CHANNELS.openItem, asItemId, cb),
});

contextBridge.exposeInMainWorld('maybePile', Object.freeze({ ...api, events }));

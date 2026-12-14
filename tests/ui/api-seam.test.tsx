/**
 * Part 3 strangler seam: the renderer talks to exactly one `Api`, backed by Electron's preload
 * bridge or by Tauri. The Tauri backend sends every call through the single `mp_call` command
 * with a channel from the fixed allowlist, and validates events like the preload does.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { detectBackend, resolveApi } from '../../src/renderer/api/backend';
import { createTauriApi } from '../../src/renderer/api/tauri-api';
import { API_SHAPE, EVENT_CHANNELS } from '../../src/shared/ipc-channels';
import type { MaybePileApi } from '../../src/shared/ipc-contract';

type Invoke = (cmd: string, args?: Record<string, unknown>) => Promise<unknown>;
interface FakeTauri {
  calls: { cmd: string; args: Record<string, unknown> | undefined }[];
  callbacks: Map<number, (payload: unknown) => void>;
}

function installFakeTauri(reply: Invoke): FakeTauri {
  const fake: FakeTauri = { calls: [], callbacks: new Map() };
  let next = 1;
  (window as unknown as Record<string, unknown>)['__TAURI_INTERNALS__'] = {
    invoke: (cmd: string, args?: Record<string, unknown>) => {
      fake.calls.push({ cmd, args });
      if (cmd === 'plugin:event|listen') return Promise.resolve(next);
      if (cmd === 'plugin:event|unlisten') return Promise.resolve(null);
      return reply(cmd, args);
    },
    transformCallback: (cb: (payload: unknown) => void) => {
      const id = next++;
      fake.callbacks.set(id, cb);
      return id;
    },
    unregisterCallback: () => undefined,
  };
  (window as unknown as Record<string, unknown>)['__TAURI_EVENT_PLUGIN_INTERNALS__'] = {
    unregisterListener: () => undefined,
  };
  return fake;
}

function emit(fake: FakeTauri, event: string, payload: unknown) {
  for (const c of fake.calls.filter((x) => x.cmd === 'plugin:event|listen' && x.args?.['event'] === event)) {
    fake.callbacks.get(c.args?.['handler'] as number)?.({ event, id: 1, payload });
  }
}

const tick = () => new Promise((r) => setTimeout(r, 0));

afterEach(() => {
  delete (window as unknown as Record<string, unknown>)['__TAURI_INTERNALS__'];
  delete (window as unknown as Record<string, unknown>)['__TAURI_EVENT_PLUGIN_INTERNALS__'];
  delete window.maybePile;
});

describe('renderer Api seam', () => {
  it('prefers the Electron bridge, then Tauri, else none', () => {
    expect(detectBackend()).toBe('none');
    expect(resolveApi()).toBeUndefined();
    installFakeTauri(() => Promise.resolve(null));
    expect(detectBackend()).toBe('tauri');
    const electron = { events: {} } as unknown as MaybePileApi;
    window.maybePile = electron;
    expect(detectBackend()).toBe('electron');
    expect(resolveApi()).toBe(electron);
  });

  it('Tauri: every method goes through mp_call with its fixed channel and the Result shape', async () => {
    const fake = installFakeTauri((cmd, args) =>
      Promise.resolve(cmd === 'mp_call' ? { ok: true, value: { echo: args?.['channel'] } } : null),
    );
    const api = createTauriApi();
    const r = await api.app.info();
    expect(r).toEqual({ ok: true, value: { echo: 'app:info' } });
    await api.items.get({ id: '00000000-0000-4000-8000-000000000000' });
    expect(fake.calls.filter((c) => c.cmd === 'mp_call').map((c) => c.args)).toEqual([
      { channel: 'app:info', payload: null },
      { channel: 'items:get', payload: { id: '00000000-0000-4000-8000-000000000000' } },
    ]);
    // Same surface as Electron: every namespace and method in API_SHAPE, plus events.
    for (const [ns, methods] of Object.entries(API_SHAPE))
      for (const m of Object.keys(methods))
        expect(typeof (api as unknown as Record<string, Record<string, unknown>>)[ns]?.[m]).toBe('function');
    expect(Object.isFrozen(api)).toBe(true);
  });

  it('Tauri: events are validated exactly like the preload (hostile payloads dropped)', async () => {
    const fake = installFakeTauri(() => Promise.resolve(null));
    const api = createTauriApi();
    const menu: string[] = [];
    const opened: string[] = [];
    const banners: unknown[] = [];
    const offMenu = api.events.onMenuCommand((c) => menu.push(c));
    api.events.onOpenItem((id) => opened.push(id));
    api.events.onInAppNotification((n) => banners.push(n));
    await tick();
    emit(fake, EVENT_CHANNELS.menuCommand, 'new-item');
    emit(fake, EVENT_CHANNELS.menuCommand, 'rm -rf');
    emit(fake, EVENT_CHANNELS.openItem, '../../etc/passwd');
    emit(fake, EVENT_CHANNELS.openItem, '0f8fad5b-d9cb-469f-a165-70867728950e');
    emit(fake, EVENT_CHANNELS.inAppNotification, { title: 'x'.repeat(500), body: 'b', itemId: 'nope' });
    emit(fake, EVENT_CHANNELS.inAppNotification, 'not an object');
    expect(menu).toEqual(['new-item']);
    expect(opened).toEqual(['0f8fad5b-d9cb-469f-a165-70867728950e']);
    expect(banners).toEqual([{ title: 'x'.repeat(200), body: 'b', itemId: null }]);
    offMenu();
    await tick();
    expect(fake.calls.some((c) => c.cmd === 'plugin:event|unlisten')).toBe(true);
  });
});

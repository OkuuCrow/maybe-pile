/**
 * The renderer `Api` seam (Part 3, strangler migration from Electron to Tauri).
 *
 * Every UI call goes through `Api` (= MaybePileApi, typed per channel in
 * src/shared/ipc-contract.ts). Two backends implement it with the same shape and the same
 * `Result<T>` responses:
 *  - Electron: the sandboxed preload bridge `window.maybePile` (src/preload/preload.ts);
 *  - Tauri: `createTauriApi()` (./tauri-api.ts), the only place raw `invoke` is allowed.
 * Tests inject their own implementation through `window.maybePile` (tests/ui/harness.tsx).
 */
import type { MaybePileApi } from '../../shared/ipc-contract';
import { createTauriApi, isTauri } from './tauri-api';

export type Api = MaybePileApi;
export type BackendKind = 'electron' | 'tauri' | 'none';

export function detectBackend(): BackendKind {
  if (typeof window === 'undefined') return 'none';
  if (window.maybePile) return 'electron';
  return isTauri() ? 'tauri' : 'none';
}

let tauri: Api | null = null;

/** The active backend, or undefined when none is available (shown as "bridge unavailable"). */
export function resolveApi(): Api | undefined {
  switch (detectBackend()) {
    case 'electron':
      return window.maybePile;
    case 'tauri':
      return (tauri ??= createTauriApi());
    default:
      return undefined;
  }
}

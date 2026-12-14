/**
 * Renderer access to the preload bridge. `call` unwraps Result<T> and throws
 * an ApiError carrying the user-safe error, so components can use try/catch
 * and still show structured messages / field errors.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { MaybePileApi } from '../../shared/ipc-contract';
import { isResult, type Result, type UserSafeError } from '../../shared/result';
import type { Status } from '../../shared/enums';
import { resolveApi } from '../api/backend';

declare global {
  interface Window {
    maybePile?: MaybePileApi;
  }
}

export class ApiError extends Error {
  constructor(readonly safe: UserSafeError) {
    super(safe.message);
    this.name = 'ApiError';
  }
}

export function getApi(): MaybePileApi {
  const api = resolveApi();
  if (!api)
    throw new ApiError({
      code: 'INTERNAL',
      message: 'The app bridge is unavailable.',
      recovery: 'Restart Maybe Pile.',
    });
  let w = wrapped.get(api);
  if (!w) {
    w = withStatusEvents(api);
    wrapped.set(api, w);
  }
  return w;
}

/* ------------------------------------------------------------------ 2.3 status-change events */

/**
 * Fired after any successful call that changes items' status (single edits, bulk,
 * one-tap progress, triage, Pick for Me). The drop-reason prompt (§3.6) and the
 * in-progress limit notice (§3.5) listen for it, so every path is covered in one place.
 */
export const STATUS_EVENT = 'mp:status-changed';
export interface StatusChangeDetail {
  ids: string[];
  /** null when only "something may have started" is known (one-tap progress, Pick for Me). */
  status: Status | null;
  bulk: boolean;
}

const wrapped = new WeakMap<object, MaybePileApi>();

function emit(detail: StatusChangeDetail): void {
  if (detail.ids.length > 0)
    window.dispatchEvent(new CustomEvent<StatusChangeDetail>(STATUS_EVENT, { detail }));
}

function withStatusEvents(api: MaybePileApi): MaybePileApi {
  type Fn = (p?: unknown) => Promise<Result<unknown>>;
  const tap =
    (fn: Fn, after: (payload: unknown, value: unknown) => void): Fn =>
    async (payload?: unknown) => {
      const r = await fn(payload);
      try {
        if (isResult(r) && r.ok) after(payload, r.value);
      } catch {
        /* events never break the call */
      }
      return r;
    };
  const a = api as unknown as Record<string, Record<string, Fn>>;
  const ns = (name: string, over: Record<string, Fn>) => ({ ...a[name], ...over });
  const items = a['items'] ?? {};
  const quick = a['quick'] ?? {};
  const triage = a['triage'] ?? {};
  const pick = a['pick'] ?? {};
  const out: Record<string, unknown> = { ...a };
  if (items['setStatus'] && items['bulk'])
    out['items'] = ns('items', {
      setStatus: tap(items['setStatus'], (_p, v) => {
        const item = (v as { item?: { id: string; personal?: { status?: Status } } }).item;
        if (item) emit({ ids: [item.id], status: item.personal?.status ?? null, bulk: false });
      }),
      bulk: tap(items['bulk'], (p) => {
        const b = p as { action?: string; ids?: string[]; status?: Status };
        if (b.action === 'setStatus' && b.ids && b.status)
          emit({ ids: b.ids, status: b.status, bulk: b.ids.length > 1 });
      }),
    });
  if (quick['act'])
    out['quick'] = ns('quick', {
      act: tap(quick['act'], (_p, v) => {
        const item = (v as { item?: { id: string; status: Status } }).item;
        if (item) emit({ ids: [item.id], status: item.status, bulk: false });
      }),
    });
  if (triage['act'])
    out['triage'] = ns('triage', {
      act: tap(triage['act'], (p) => {
        const t = p as { itemId: string; action: string };
        if (t.action === 'drop') emit({ ids: [t.itemId], status: 'dropped', bulk: false });
        if (t.action === 'hold') emit({ ids: [t.itemId], status: 'on_hold', bulk: false });
      }),
    });
  if (pick['respond'])
    out['pick'] = ns('pick', {
      respond: tap(pick['respond'], (p, v) => {
        const r = p as { historyId: string; outcome: string };
        if (r.outcome !== 'started') return;
        const h = (v as { id: string; itemId?: string }[]).find((x) => x.id === r.historyId);
        if (h?.itemId) emit({ ids: [h.itemId], status: 'in_progress', bulk: false });
      }),
    });
  return out as unknown as MaybePileApi;
}

/** Unwraps a Result; throws ApiError on failure or on a malformed response. */
export async function call<T>(p: Promise<Result<T>>): Promise<T> {
  let r: unknown;
  try {
    r = await p;
  } catch {
    throw new ApiError({
      code: 'INTERNAL',
      message: 'The request could not be completed.',
      recovery: 'Try again.',
    });
  }
  if (!isResult(r)) throw new ApiError({ code: 'INTERNAL', message: 'Unexpected response from the app.' });
  const res = r as Result<T>;
  if (!res.ok) throw new ApiError(res.error);
  return res.value;
}

export function errorOf(e: unknown): UserSafeError {
  if (e instanceof ApiError) return e.safe;
  return { code: 'INTERNAL', message: 'Something went wrong.', recovery: 'Try again.' };
}

export interface AsyncState<T> {
  data: T | null;
  error: UserSafeError | null;
  loading: boolean;
  reload: () => void;
  setData: (d: T) => void;
}

/** Loads data and re-loads when deps change. Stale responses are ignored. */
export function useAsync<T>(fn: () => Promise<T>, deps: unknown[]): AsyncState<T> {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<UserSafeError | null>(null);
  const [loading, setLoading] = useState(true);
  const [tick, setTick] = useState(0);
  const seq = useRef(0);
  const fnRef = useRef(fn);
  fnRef.current = fn;
  useEffect(() => {
    const mine = ++seq.current;
    setLoading(true);
    fnRef
      .current()
      .then((d) => {
        if (mine !== seq.current) return;
        setData(d);
        setError(null);
      })
      .catch((e: unknown) => {
        if (mine !== seq.current) return;
        setError(errorOf(e));
      })
      .finally(() => {
        if (mine === seq.current) setLoading(false);
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, tick]);
  const reload = useCallback(() => setTick((t) => t + 1), []);
  return { data, error, loading, reload, setData };
}

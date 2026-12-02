// jsdom gaps used by the renderer.
if (!window.matchMedia) {
  window.matchMedia = ((q: string) => ({
    matches: false,
    media: q,
    onchange: null,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    addListener: () => undefined,
    removeListener: () => undefined,
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
}
if (!(globalThis as { CSS?: unknown }).CSS) (globalThis as { CSS?: unknown }).CSS = {};
const css = (globalThis as unknown as { CSS: { escape?: (s: string) => string } }).CSS;
if (!css.escape) css.escape = (s: string) => s.replace(/([^\w-])/g, '\\$1');
Element.prototype.scrollIntoView ??= () => undefined;
// Node ≥ 25 defines a global `localStorage` that is unusable without --localstorage-file and
// shadows jsdom's; give the renderer a working in-memory Storage (2.3 recent searches).
{
  const g = globalThis as { localStorage?: Storage };
  let usable = false;
  try {
    usable = typeof g.localStorage?.getItem === 'function';
  } catch {
    usable = false;
  }
  if (!usable) {
    const m = new Map<string, string>();
    const store: Storage = {
      get length() {
        return m.size;
      },
      clear: () => m.clear(),
      getItem: (k) => m.get(k) ?? null,
      key: (i) => [...m.keys()][i] ?? null,
      removeItem: (k) => void m.delete(k),
      setItem: (k, v) => void m.set(k, String(v)),
    };
    Object.defineProperty(globalThis, 'localStorage', { value: store, configurable: true, writable: true });
  }
}

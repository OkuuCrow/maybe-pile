/**
 * Webview compatibility probe (Part 3 §2.3). Loaded as compat.html by the Tauri shell when
 * MP_COMPAT_OUT is set (never in normal use). It checks the platform features this UI relies
 * on in the REAL webview, then boots the real React app with the Tauri Api and reports
 * everything to Rust (`compat_report`), which writes docs-ready JSON.
 *
 * Results feed docs/migration/webview-compat.md; nothing here changes app behavior.
 */
import { invoke } from '@tauri-apps/api/core';

type Check = { ok: boolean; detail?: string };
const results: Record<string, Check> = {};
const metrics: Record<string, unknown> = {};

const check = (name: string, fn: () => boolean | string) => {
  try {
    const r = fn();
    results[name] = typeof r === 'string' ? { ok: true, detail: r } : { ok: r };
  } catch (e) {
    results[name] = { ok: false, detail: e instanceof Error ? e.message.slice(0, 200) : 'threw' };
  }
};
const checkAsync = async (name: string, fn: () => Promise<boolean | string>) => {
  try {
    const r = await fn();
    results[name] = typeof r === 'string' ? { ok: true, detail: r } : { ok: r };
  } catch (e) {
    results[name] = { ok: false, detail: e instanceof Error ? e.message.slice(0, 200) : 'threw' };
  }
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let rafStalls = 0;
/** One animation frame, or 250 ms if the webview is not producing frames (counted). */
const frame = () =>
  new Promise<number>((resolve) => {
    let done = false;
    const finish = (t: number, stalled: boolean) => {
      if (done) return;
      done = true;
      if (stalled) rafStalls++;
      resolve(t);
    };
    requestAnimationFrame((t) => finish(t, false));
    setTimeout(() => finish(performance.now(), true), 250);
  });
/** Saves what is known so far: a probe that stalls still leaves evidence of where. */
const stage = (name: string) => {
  metrics['stage'] = name;
  return invoke('compat_report', { report: { results, metrics, done: false } }).catch(() => undefined);
};
const pct = (xs: number[], p: number) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? Number((s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))] ?? 0).toFixed(1)) : 0;
};

async function run(): Promise<void> {
  const probe = document.getElementById('probe') as HTMLElement;
  metrics['userAgent'] = navigator.userAgent;
  metrics['domContentLoadedMs'] = Math.round(performance.now());

  await stage('start');
  /* ---------------- CSS features */
  const sup = (d: string) => CSS.supports(d);
  check('css.variables', () => sup('--x: 1'));
  check('css.backdrop-filter', () =>
    sup('backdrop-filter: blur(4px)')
      ? 'backdrop-filter'
      : sup('-webkit-backdrop-filter: blur(4px)')
        ? '-webkit- prefix only'
        : false,
  );
  check('css.container-queries', () => sup('container-type: inline-size'));
  check('css.has', () => sup('selector(:has(a))'));
  check('css.color-mix', () => sup('color: color-mix(in srgb, red 50%, blue)'));
  check('css.aspect-ratio', () => sup('aspect-ratio: 2 / 3'));
  check('css.font-variation-settings', () => sup("font-variation-settings: 'SOFT' 50"));
  check('css.scrollbar-gutter', () => sup('scrollbar-gutter: stable'));
  check('css.text-wrap-balance', () => sup('text-wrap: balance'));
  check('css.view-transition-name', () => sup('view-transition-name: a'));
  check('css.forced-colors-media', () => matchMedia('(forced-colors: active)').media !== 'not all');
  check('css.tokens-applied', () => {
    const v = getComputedStyle(document.documentElement).getPropertyValue('--dur-base').trim();
    return v ? `--dur-base = ${v}` : false;
  });

  /* ---------------- media queries */
  check('media.prefers-reduced-motion', () => {
    const m = matchMedia('(prefers-reduced-motion: reduce)');
    return m.media === 'not all' ? false : `supported (reduce=${m.matches})`;
  });
  check('media.prefers-color-scheme', () => {
    const m = matchMedia('(prefers-color-scheme: dark)');
    return m.media === 'not all' ? false : `supported (dark=${m.matches})`;
  });
  check('media.prefers-contrast', () => matchMedia('(prefers-contrast: more)').media !== 'not all');

  /* ---------------- JS / DOM APIs the bundle uses (Vite target chrome130) */
  check('js.structuredClone', () => typeof structuredClone === 'function');
  check(
    'js.Array.findLast/toSorted',
    () => typeof [].findLast === 'function' && typeof [].toSorted === 'function',
  );
  check(
    'js.Object.groupBy',
    () => typeof (Object as unknown as { groupBy?: unknown }).groupBy === 'function',
  );
  check(
    'js.Promise.withResolvers',
    () => typeof (Promise as unknown as { withResolvers?: unknown }).withResolvers === 'function',
  );
  check('js.Intl.Segmenter', () => typeof Intl.Segmenter === 'function');
  check('dom.ResizeObserver', () => typeof ResizeObserver === 'function');
  check('dom.IntersectionObserver', () => typeof IntersectionObserver === 'function');
  check('dom.ViewTransitions', () => 'startViewTransition' in document);
  check('dom.dialog.showModal', () => {
    const d = document.createElement('dialog');
    const b = document.createElement('button');
    b.textContent = 'Inside';
    d.append(b);
    probe.append(d);
    d.showModal();
    const open = d.open && document.activeElement === b;
    d.close();
    d.remove();
    return open ? 'opens modally and focuses inside' : false;
  });
  check('dom.clipboard', () => {
    const c = navigator.clipboard as Clipboard | undefined;
    if (!c) return false;
    return `writeText=${typeof c.writeText === 'function'} read=${typeof c.read === 'function'} ClipboardItem=${typeof ClipboardItem === 'function'}`;
  });
  check('dom.drag-and-drop-files', () => {
    const dt = new DataTransfer();
    dt.items.add(new File(['x'], 'cover.png', { type: 'image/png' }));
    return dt.files.length === 1 ? 'DataTransfer with File works (synthetic)' : false;
  });

  await stage('apis');
  /* ---------------- fonts (bundled, offline) */
  await checkAsync('fonts.MP Fraunces', async () => {
    await document.fonts.load('600 20px "MP Fraunces"');
    return document.fonts.check('600 20px "MP Fraunces"');
  });
  await checkAsync('fonts.MP Figtree', async () => {
    await document.fonts.load('400 16px "MP Figtree"');
    return document.fonts.check('400 16px "MP Figtree"');
  });
  check('fonts.dyslexia-friendly stack', () => {
    // Not bundled (docs/simple-mode.md): the first installed family of the stack is used.
    for (const f of ['OpenDyslexic', 'Atkinson Hyperlegible', 'Verdana', 'Tahoma', 'Segoe UI'])
      if (document.fonts.check(`16px "${f}"`) && fontAvailable(f)) return `uses ${f}`;
    return 'falls back to the generic sans-serif';
  });

  await stage('fonts');
  /* ---------------- artwork scheme */
  await checkAsync('scheme.maybepile-art', async () => {
    const win = navigator.userAgent.includes('Windows');
    const url = win
      ? 'http://maybepile-art.localhost/file/compat123.png'
      : 'maybepile-art://file/compat123.png';
    const img = new Image();
    const loaded = new Promise<boolean>((r) => {
      img.onload = () => r(true);
      img.onerror = () => r(false);
    });
    img.src = url;
    const ok = await Promise.race([loaded, sleep(3000).then(() => false)]);
    return ok ? `${url} loads (${img.naturalWidth}×${img.naturalHeight})` : false;
  });
  await checkAsync('scheme.maybepile-art traversal blocked', async () => {
    const img = new Image();
    const r = new Promise<boolean>((res) => {
      img.onload = () => res(false);
      img.onerror = () => res(true);
    });
    img.src = 'maybepile-art://file/..%2Flibrary.sqlite';
    return Promise.race([r, sleep(3000).then(() => true)]);
  });

  await stage('scheme');
  /* ---------------- 10,000-row virtualized list: scroll frame times */
  {
    const ROWS = 10_000;
    const ROW_H = 36;
    const box = document.createElement('div');
    box.style.cssText = 'position:fixed;inset:0;overflow:auto;background:var(--mp-bg)';
    const inner = document.createElement('div');
    inner.style.cssText = `position:relative;height:${ROWS * ROW_H}px`;
    box.append(inner);
    probe.append(box);
    const render = () => {
      const first = Math.floor(box.scrollTop / ROW_H);
      const count = Math.ceil(box.clientHeight / ROW_H) + 8;
      inner.replaceChildren(
        ...Array.from({ length: count }, (_, i) => {
          const r = document.createElement('div');
          const n = first + i;
          r.className = 'item-card item-card-list';
          r.style.cssText = `position:absolute;left:0;right:0;top:${n * ROW_H}px;height:${ROW_H}px`;
          r.textContent = `Item ${n} · Movie · Planned`;
          return r;
        }),
      );
    };
    box.addEventListener('scroll', render, { passive: true });
    render();
    const times: number[] = [];
    let last = await frame();
    for (let i = 0; i < 240; i++) {
      box.scrollTop = (i / 240) * ROWS * ROW_H;
      const t = await frame();
      times.push(t - last);
      last = t;
    }
    metrics['virtualList10k'] = {
      frames: times.length,
      p50: pct(times, 50),
      p95: pct(times, 95),
      max: pct(times, 100),
    };
    box.remove();
  }

  await stage('scroll');
  /* ---------------- axe on a sample of real styles */
  {
    const sample = document.createElement('main');
    const h = document.createElement('h1');
    h.textContent = 'Compatibility sample';
    const label = document.createElement('label');
    label.textContent = 'Title';
    const input = document.createElement('input');
    input.className = 'input';
    label.append(input);
    const button = document.createElement('button');
    button.className = 'button button-primary';
    button.textContent = 'Add item';
    sample.append(h, label, button);
    probe.append(sample);
    // Loaded lazily: axe-core's bundled color library writes to frozen built-ins, which
    // Tauri's freezePrototype forbids. A failure here is about the test tool, not the app.
    await checkAsync('a11y.axe-sample', async () => {
      const { default: axe } = await import('axe-core');
      const r = await axe.run(sample, { resultTypes: ['violations'] });
      if (r.violations.length) throw new Error(r.violations.map((v) => v.id).join(', '));
      return 'no violations';
    });
    sample.remove();
  }

  await stage('axe');
  /* ---------------- boot the real app bundle with the Tauri Api */
  const t0 = performance.now();
  await import('../main');
  await stage('app-imported');
  let text = '';
  for (let i = 0; i < 100; i++) {
    await sleep(50);
    text = (document.getElementById('root')?.innerText ?? '').trim();
    if (text.length > 0) break;
  }
  metrics['appFirstRenderMs'] = Math.round(performance.now() - t0);
  results['app.real-bundle-renders'] = {
    ok: text.length > 0,
    detail: text.replace(/\s+/g, ' ').slice(0, 160),
  };
  const info = (await invoke('mp_call', { channel: 'app:info', payload: null })) as {
    ok: boolean;
    value?: { chrome?: string };
  };
  results['ipc.mp_call app:info'] = { ok: info.ok === true, detail: info.value?.chrome ?? '' };
  const denied = (await invoke('mp_call', { channel: 'fs:readAll', payload: null })) as {
    ok: boolean;
    error?: { code?: string };
  };
  results['ipc.unknown channel refused'] = { ok: denied.ok === false && denied.error?.code === 'VALIDATION' };

  metrics['totalMs'] = Math.round(performance.now());
  metrics['rafStalls'] = rafStalls;
  metrics['stage'] = 'done';
  await invoke('compat_report', { report: { results, metrics, done: true } });
}

/** Width comparison against the generic fallback: true when `family` is really installed. */
function fontAvailable(family: string): boolean {
  const c = document.createElement('canvas').getContext('2d');
  if (!c) return false;
  const text = 'mmmmmmmmmmlli1WQ';
  c.font = '32px monospace';
  const base = c.measureText(text).width;
  c.font = `32px "${family}", monospace`;
  return c.measureText(text).width !== base;
}

const SHELL_READY = 'nav[aria-label="Main"]';

/** Startup timing only: boot the app at once and report when the app frame exists. The shell
 * adds msSinceProcessStart; compare with tests/e2e/startup.spec.ts run with
 * MP_STARTUP_SELECTOR='nav[aria-label="Main"]' (launch → the same element). */
async function startup(): Promise<void> {
  await import('../main');
  // The app frame's main navigation: rendered by both backends. (The dashboard's <h1> needs
  // data calls that are not ported to Rust yet, so it is not a fair finish line for Tauri.)
  const t0 = performance.now();
  while (!document.querySelector(SHELL_READY) && performance.now() - t0 < 20_000) await sleep(5);
  results['startup.shell-ready'] = { ok: document.querySelector(SHELL_READY) !== null, detail: SHELL_READY };
  const fcp = performance.getEntriesByName('first-contentful-paint')[0]?.startTime ?? null;
  metrics['fcpMs'] = fcp === null ? null : Math.round(fcp);
  metrics['readySincePageStartMs'] = Math.round(performance.now());
  await invoke('compat_report', { report: { mode: 'startup', results, metrics, done: true } });
}

const mode = await invoke<string | null>('compat_mode').catch(() => null);
void (mode === 'startup' ? startup() : run()).catch((e: unknown) =>
  invoke('compat_report', {
    report: { results, metrics, done: true, fatal: e instanceof Error ? e.message.slice(0, 300) : String(e) },
  }),
);

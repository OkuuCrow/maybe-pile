/**
 * 2.5 visual pass against the built app (Electron):
 *  - screenshots of key screens across Light/Dark × Normal/Compact, Square/Round corners, an
 *    alternate accent and both High Contrast themes (saved for review, not pixel baselines);
 *  - the bundled fonts really load and nothing is requested from the network;
 *  - no animation keeps running when the app is idle;
 *  - frame-time samples for the heaviest animations (page transition, Pick for Me, confetti).
 * Results go to $MP_VISUAL_OUT (default test-results/visual): PNGs + metrics.json.
 */
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { _electron as electron, expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { skipWelcomeAndUseFullMode } from './first-run';

const root = process.cwd();
const userData = mkdtempSync(join(tmpdir(), 'mp-e2e-visual-'));
const out = process.env['MP_VISUAL_OUT'] ?? join(root, 'test-results', 'visual');
mkdirSync(out, { recursive: true });

async function launch(): Promise<{ app: ElectronApplication; page: Page; requests: string[] }> {
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env))
    if (v !== undefined && k !== 'ELECTRON_RUN_AS_NODE') env[k] = v;
  env['MAYBEPILE_USER_DATA'] = userData;
  const app = await electron.launch({ args: [root], cwd: root, env });
  const page = await app.firstWindow();
  const requests: string[] = [];
  page.on('request', (r) => {
    if (/^https?:/i.test(r.url())) requests.push(`${r.resourceType()} ${r.url()}`);
  });
  await page.setViewportSize({ width: 1280, height: 860 });
  await page.waitForSelector('h1');
  return { app, page, requests };
}

async function addManual(page: Page, type: 'Movie' | 'TV show' | 'Game' | 'Book', title: string) {
  await page.getByRole('button', { name: 'Add item' }).first().click();
  const dialog = page.getByRole('dialog', { name: 'Add an item' });
  await dialog.getByRole('tab', { name: 'Enter manually' }).click();
  await dialog.getByRole('radio', { name: type, exact: true }).check();
  await dialog.getByLabel('Title', { exact: false }).first().fill(title);
  await dialog.getByRole('button', { name: 'Add to library' }).click();
  await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();
}

/** Applies settings through the real bridge, then reloads so the app reads them fresh. */
async function configure(page: Page, patch: Record<string, unknown>) {
  await page.evaluate(async (p) => {
    const api = (
      window as unknown as {
        maybePile: {
          settings: {
            get(): Promise<{ ok: boolean; value: Record<string, Record<string, unknown>> }>;
            update(x: unknown): Promise<unknown>;
          };
        };
      }
    ).maybePile;
    const cur = await api.settings.get();
    if (!cur.ok) throw new Error('settings');
    const next: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(p))
      next[k] = typeof v === 'object' && v !== null ? { ...cur.value[k], ...(v as object) } : v;
    await api.settings.update(next);
  }, patch);
  await page.reload();
  await page.waitForSelector('h1');
}

async function go(page: Page, hash: string, heading: RegExp | string) {
  await page.evaluate((h) => (window.location.hash = h), hash);
  await expect(page.getByRole('heading', { level: 1, name: heading }).first()).toBeVisible();
  await page.waitForTimeout(450); // let entrance animations finish before the screenshot
}

/** Samples requestAnimationFrame deltas while `action` runs. */
async function frames(page: Page, action: () => Promise<void>, ms = 1200) {
  await page.evaluate((dur) => {
    const w = window as unknown as { __mpFrames: number[] };
    w.__mpFrames = [];
    let last = performance.now();
    const end = last + dur;
    const tick = (t: number) => {
      w.__mpFrames.push(t - last);
      last = t;
      if (t < end) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }, ms);
  await action();
  await page.waitForTimeout(ms + 100);
  const d = await page.evaluate(() => (window as unknown as { __mpFrames: number[] }).__mpFrames.slice(1));
  const sorted = [...d].sort((a, b) => a - b);
  const pct = (p: number) =>
    Math.round((sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))] ?? 0) * 10) / 10;
  return { frames: d.length, p50: pct(0.5), p95: pct(0.95), max: Math.round((sorted.at(-1) ?? 0) * 10) / 10 };
}

test('2.5 visual pass: screenshots, offline fonts, idle, frame times', async () => {
  const { app, page, requests } = await launch();
  const metrics: Record<string, unknown> = {};
  try {
    await skipWelcomeAndUseFullMode(page);

    // Fonts: bundled faces load and headings use the display serif.
    const fonts = await page.evaluate(async () => {
      await document.fonts.ready;
      await Promise.all([
        document.fonts.load('600 24px "MP Fraunces"'),
        document.fonts.load('400 14px "MP Figtree"'),
      ]);
      const h1 = document.querySelector('h1');
      return {
        fraunces: document.fonts.check('600 24px "MP Fraunces"'),
        figtree: document.fonts.check('400 14px "MP Figtree"'),
        h1Family: h1 ? getComputedStyle(h1).fontFamily : '',
        bodyFamily: getComputedStyle(document.body).fontFamily,
        motion: document.documentElement.dataset['motion'] ?? null,
      };
    });
    metrics['fonts'] = fonts;
    expect(fonts.fraunces).toBe(true);
    expect(fonts.figtree).toBe(true);
    expect(fonts.h1Family).toContain('MP Fraunces');
    expect(fonts.bodyFamily).toContain('MP Figtree');

    // Empty states first (before any data).
    await go(page, '#/library', 'Library');
    await page.screenshot({ path: join(out, 'empty-library.png') });
    await go(page, '#/pick', /Pick for Me/);
    await page.screenshot({ path: join(out, 'pick-idle.png') });

    await go(page, '#/dashboard', 'Dashboard');
    await addManual(page, 'Movie', 'Arrival');
    await addManual(page, 'TV show', 'Severance');
    await addManual(page, 'Game', 'Hades');
    await addManual(page, 'Book', 'Piranesi');

    // Idle: after the last navigation settles, nothing keeps animating.
    await go(page, '#/dashboard', 'Dashboard');
    // Toasts from the adds show a timer line while visible; idle means after they are gone.
    await expect(page.locator('.toast')).toHaveCount(0, { timeout: 20_000 });
    await page.waitForTimeout(1500);
    const idle = await page.evaluate(() =>
      document
        .getAnimations()
        .filter((a) => a.playState === 'running')
        .map((a) => (a as CSSAnimation).animationName ?? a.constructor.name),
    );
    metrics['runningAnimationsWhenIdle'] = idle;
    expect(idle).toEqual([]);

    // Frame times (software-rendered in CI containers; reported, not asserted).
    metrics['frames.pageTransition'] = await frames(page, async () => {
      await page.evaluate(() => (window.location.hash = '#/library'));
    });
    await go(page, '#/pick', /Pick for Me/);
    metrics['frames.pickReveal'] = await frames(page, async () => {
      await page.getByRole('button', { name: 'Pick for me' }).click();
    });
    await go(page, '#/library', 'Library');
    await page
      .getByRole('link', { name: /Piranesi/ })
      .first()
      .click();
    await expect(page.getByRole('heading', { level: 1, name: 'Piranesi' })).toBeVisible();
    let celebrated = 0;
    metrics['frames.statusAndConfetti'] = await frames(page, async () => {
      await page.getByLabel('Status').first().selectOption('completed');
      await page.waitForTimeout(200);
      celebrated = await page.evaluate(() => document.querySelectorAll('.celebration .confetti').length);
    });
    metrics['confettiPiecesSeen'] = celebrated;

    const screens: [string, string, RegExp | string][] = [
      ['home', '#/dashboard', 'Dashboard'],
      ['library', '#/library', 'Library'],
      ['stats', '#/stats', /Stats/],
      ['settings', '#/settings/appearance', 'Settings'],
    ];
    const configs: [string, Record<string, unknown>][] = [
      [
        'light-normal-slight',
        { activeThemeId: 'pile-light', interface: { density: 'normal', cornerStyle: 'slight' } },
      ],
      [
        'light-compact-slight',
        { activeThemeId: 'pile-light', interface: { density: 'compact', cornerStyle: 'slight' } },
      ],
      [
        'dark-normal-slight',
        { activeThemeId: 'pile-dark', interface: { density: 'normal', cornerStyle: 'slight' } },
      ],
      [
        'dark-compact-slight',
        { activeThemeId: 'pile-dark', interface: { density: 'compact', cornerStyle: 'slight' } },
      ],
      [
        'light-normal-square',
        { activeThemeId: 'pile-light', interface: { density: 'normal', cornerStyle: 'square' } },
      ],
      [
        'light-normal-round',
        { activeThemeId: 'pile-light', interface: { density: 'normal', cornerStyle: 'round' } },
      ],
      [
        'light-teal',
        { activeThemeId: 'pile-light', interface: { cornerStyle: 'slight' }, look: { accent: 'teal' } },
      ],
      ['dark-teal', { activeThemeId: 'pile-dark', look: { accent: 'teal' } }],
      ['hc-light', { activeThemeId: 'pile-contrast-light', look: { accent: 'plum' } }],
      ['hc-dark', { activeThemeId: 'pile-contrast-dark' }],
    ];
    for (const [name, patch] of configs) {
      await configure(page, patch);
      for (const [s, hash, heading] of screens) {
        await go(page, hash, heading);
        await page.screenshot({ path: join(out, `${name}-${s}.png`) });
        if (s === 'library') {
          // Grid cards: the cover fills the card and the text block is never clipped.
          const cards = await page.$$eval('.item-card-grid', (els) =>
            els.map((el) => {
              const card = el.getBoundingClientRect();
              const link = el.querySelector('.item-link')?.getBoundingClientRect();
              const cover = el.querySelector('.cover')?.getBoundingClientRect();
              const text = el.querySelector('.item-text') as HTMLElement | null;
              return {
                card: Math.round(card.width),
                link: Math.round(link?.width ?? 0),
                cover: Math.round(cover?.width ?? 0),
                coverH: Math.round(cover?.height ?? 0),
                textClipped: text ? text.getBoundingClientRect().bottom > card.bottom + 0.5 : false,
                textOverBy: text ? Math.round(text.getBoundingClientRect().bottom - card.bottom) : 0,
                textOverflow: text ? text.scrollHeight - text.clientHeight : 0,
              };
            }),
          );
          metrics[`grid.${name}`] = cards;
          for (const c of cards) {
            expect(c.link, `${name}: grid link fills its card`).toBeGreaterThanOrEqual(c.card - 4);
            expect(c.textClipped, `${name}: grid card text is not clipped`).toBe(false);
          }
        }
      }
      if (name === 'light-normal-slight' || name === 'dark-normal-slight') {
        await go(page, '#/library', 'Library');
        await page
          .getByRole('link', { name: /Arrival/ })
          .first()
          .click();
        await expect(page.getByRole('heading', { level: 1, name: 'Arrival' })).toBeVisible();
        await page.waitForTimeout(450);
        await page.screenshot({ path: join(out, `${name}-item.png`) });
        await page.getByRole('button', { name: 'Add item' }).first().click();
        await page.waitForTimeout(300);
        await page.screenshot({ path: join(out, `${name}-dialog.png`) });
        await page.keyboard.press('Escape');
      }
    }
    metrics['networkRequests'] = requests;
    expect(requests).toEqual([]);
  } finally {
    writeFileSync(join(out, 'metrics.json'), `${JSON.stringify(metrics, null, 2)}\n`);
    await app.close();
  }
});

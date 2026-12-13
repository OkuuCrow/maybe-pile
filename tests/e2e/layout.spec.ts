/**
 * 2.3 visual refresh, measured in the real Electron renderer (not jsdom):
 *  - rows visible in the Library list at a 1920×1080 window, Normal vs Compact (targets ≥ 20 / ≥ 30)
 *  - grid columns per row, Normal vs Compact
 *  - every visible interactive element ≥ 24×24 CSS px (inline text links exempt; a checkbox/radio
 *    counts its label as part of the target), text ≥ 12px, visible focus ring
 *  - no horizontal page scroll at the minimum window size (760×520)
 *  - long titles truncate with an ellipsis and keep the full title as the accessible name
 *  - axe-core (WCAG 2.2 AA incl. real color contrast) on key screens in both densities
 *  - screenshots of Normal/Compact × Square/Slight/Round × Light/Dark → test-results/visual/
 * Results are written to test-results/layout-metrics.json (quoted in docs/accessibility.md).
 */
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { _electron as electron, expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { skipWelcomeAndUseFullMode } from './first-run';

const root = process.cwd();
const userData = mkdtempSync(join(tmpdir(), 'mp-e2e-layout-'));
const visualDir = join(root, 'test-results', 'visual');
const AXE = readFileSync(join(root, 'node_modules', 'axe-core', 'axe.min.js'), 'utf8');
const LONG =
  'An extraordinarily long title that keeps going well past any reasonable column width — The Director’s Cut';

async function launch(): Promise<{ app: ElectronApplication; page: Page }> {
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env))
    if (v !== undefined && k !== 'ELECTRON_RUN_AS_NODE') env[k] = v;
  env['MAYBEPILE_USER_DATA'] = userData;
  const app = await electron.launch({ args: [root], cwd: root, env });
  const page = await app.firstWindow();
  await page.waitForSelector('h1');
  return { app, page };
}

async function resize(app: ElectronApplication, page: Page, width: number, height: number) {
  await app.evaluate(
    ({ BrowserWindow }, s) => {
      const w = BrowserWindow.getAllWindows()[0];
      if (!w) return;
      if (w.isMaximized()) w.unmaximize();
      w.setMinimumSize(Math.min(760, s.width), Math.min(520, s.height));
      w.setContentSize(s.width, s.height);
    },
    { width, height },
  );
  await expect
    .poll(() => page.evaluate(() => [window.innerWidth, window.innerHeight]))
    .toEqual([width, height]);
}

/** Uses the real settings channel (same as the Settings screen). */
async function setUi(page: Page, patch: Record<string, unknown>) {
  await page.evaluate(async (p) => {
    const api = (
      window as unknown as {
        maybePile: {
          settings: {
            get(): Promise<{ ok: boolean; value: { interface: object } }>;
            update(x: object): Promise<unknown>;
          };
        };
      }
    ).maybePile;
    const s = await api.settings.get();
    await api.settings.update({ interface: { ...s.value.interface, ...p } });
  }, patch);
  // The running renderer only re-reads settings on load (as after a restart).
  await page.reload();
  await page.waitForSelector('h1');
}
async function setView(page: Page, view: 'list' | 'grid') {
  await page.evaluate(async (v) => {
    await (
      window as unknown as { maybePile: { settings: { update(x: object): Promise<unknown> } } }
    ).maybePile.settings.update({ libraryView: v });
  }, view);
  await page.reload();
  await page.waitForSelector('h1');
}
async function go(page: Page, hash: string) {
  await page.evaluate((h) => (window.location.hash = h), hash);
  await page.waitForTimeout(400);
}

/** Visible interactive elements smaller than 24×24 (WCAG 2.2 SC 2.5.8), excluding inline text links. */
async function smallTargets(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const out: string[] = [];
    const sel =
      'a[href], button, input:not([type=hidden]), select, textarea, summary, [role=button], [role=tab], [role=option], [tabindex="0"]';
    for (const el of document.querySelectorAll<HTMLElement>(sel)) {
      if (el.closest('[hidden], .visually-hidden') || el.getAttribute('aria-hidden') === 'true') continue;
      const cs = getComputedStyle(el);
      if (cs.visibility === 'hidden' || cs.display === 'none') continue;
      let r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      if (r.bottom < 0 || r.top > window.innerHeight) continue;
      // Inline links inside a sentence are exempt (WCAG 2.5.8 "Inline").
      if (
        el.tagName === 'A' &&
        cs.display === 'inline' &&
        el.parentElement &&
        /^(P|LI|SPAN|DD|TD|LABEL)$/.test(el.parentElement.tagName)
      )
        continue;
      if (
        el instanceof HTMLInputElement &&
        (el.type === 'checkbox' || el.type === 'radio') &&
        el.labels?.length
      ) {
        for (const l of el.labels) {
          const lr = l.getBoundingClientRect();
          const left = Math.min(r.left, lr.left);
          const top = Math.min(r.top, lr.top);
          r = new DOMRect(left, top, Math.max(r.right, lr.right) - left, Math.max(r.bottom, lr.bottom) - top);
        }
      }
      if (r.width < 23.5 || r.height < 23.5) {
        const name = (el.getAttribute('aria-label') ?? el.textContent ?? el.tagName).trim().slice(0, 40);
        out.push(
          `${el.tagName.toLowerCase()}${el.className ? `.${String(el.className).split(' ')[0]}` : ''} "${name}" ${Math.round(r.width)}×${Math.round(r.height)}`,
        );
      }
    }
    return out;
  });
}

async function smallText(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const out: string[] = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const el = n.parentElement;
      if (
        !el ||
        !n.textContent?.trim() ||
        el.closest('svg, .visually-hidden, [hidden], [aria-hidden="true"]')
      )
        continue;
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden') continue;
      const px = Number.parseFloat(cs.fontSize);
      if (px < 11.95)
        out.push(
          `${el.tagName.toLowerCase()}.${String(el.className).split(' ')[0]} ${px}px "${n.textContent.trim().slice(0, 30)}"`,
        );
    }
    return [...new Set(out)].slice(0, 20);
  });
}

async function axe(page: Page, label: string): Promise<string[]> {
  // 2.5: entrance animations (≤ 220 ms fades) would make axe measure half-faded colors;
  // contrast is about the settled state, so wait for finite animations to finish first.
  await page.waitForFunction(
    () =>
      document
        .getAnimations()
        .every((a) => a.playState !== 'running' || a.effect?.getComputedTiming().iterations === Infinity),
    undefined,
    { timeout: 5000 },
  );
  await page.evaluate(AXE);
  const v = await page.evaluate(async () => {
    const r = await (
      window as unknown as {
        axe: {
          run(
            n: Element,
            o: object,
          ): Promise<{ violations: { id: string; nodes: { target: string[] }[] }[] }>;
        };
      }
    ).axe.run(document.body, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] },
    });
    return r.violations.map(
      (x) =>
        `${x.id} (${x.nodes.length}): ${x.nodes
          .slice(0, 3)
          .map((n) => n.target.join(' '))
          .join(' | ')}`,
    );
  });
  return v.map((x) => `${label}: ${x}`);
}

async function rowsVisible(page: Page): Promise<number> {
  return page.evaluate(() => {
    const box = document.querySelector('.results')?.getBoundingClientRect();
    if (!box) return 0;
    return [...document.querySelectorAll('.results .result')].filter((li) => {
      const r = li.getBoundingClientRect();
      return r.top >= box.top - 0.5 && r.bottom <= Math.min(box.bottom, window.innerHeight) + 0.5;
    }).length;
  });
}
async function gridColumns(page: Page): Promise<number> {
  return page.evaluate(() => {
    const first = document.querySelector('.results .result')?.getBoundingClientRect();
    if (!first) return 0;
    return [...document.querySelectorAll('.results .result')].filter(
      (li) => Math.abs(li.getBoundingClientRect().top - first.top) < 1,
    ).length;
  });
}

// Measured on Linux (CI: ubuntu + xvfb, locally: Debian container): a known font stack and a virtual
// screen big enough for a 1920×1080 window. Windows/macOS runners have small displays and other fonts.
test.skip(
  process.platform !== 'linux',
  'Layout metrics are calibrated on Linux (xvfb); see docs/accessibility.md',
);

test('2.3 layout: densities, targets, text, focus, overflow, truncation, axe, screenshots', async () => {
  const { app, page } = await launch();
  const metrics: Record<string, unknown> = {};
  const problems: string[] = [];
  try {
    await skipWelcomeAndUseFullMode(page);
    // 150 items, one with a very long title (real Quick Capture channel).
    await page.evaluate(async (long) => {
      const api = (
        window as unknown as { maybePile: { items: { quickCapture(x: object): Promise<unknown> } } }
      ).maybePile;
      const types = ['movie', 'tv', 'game', 'book', 'anime'];
      await api.items.quickCapture({ title: long, type: 'movie', allowDuplicate: true });
      for (let i = 1; i < 150; i++)
        await api.items.quickCapture({
          title: `Item ${String(i).padStart(3, '0')}`,
          type: types[i % 5],
          allowDuplicate: true,
        });
    }, LONG);

    await resize(app, page, 1920, 1080);
    metrics['window'] = await page.evaluate(() => ({
      innerWidth: window.innerWidth,
      innerHeight: window.innerHeight,
      devicePixelRatio: window.devicePixelRatio,
    }));

    for (const density of ['normal', 'compact'] as const) {
      await setUi(page, { density, cornerStyle: 'slight' });
      await setView(page, 'list');
      await go(page, '#/dashboard');
      await go(page, '#/library');
      await page.waitForSelector('.results .result');
      metrics[`${density}.listRowsVisible`] = await rowsVisible(page);
      metrics[`${density}.listRowHeight`] = await page.evaluate(
        () => document.querySelector('.results .result')?.getBoundingClientRect().height,
      );
      metrics[`${density}.rootFontPx`] = await page.evaluate(
        () => getComputedStyle(document.documentElement).fontSize,
      );
      metrics[`${density}.controlHeight`] = await page.evaluate(
        () => document.querySelector('.library-toolbar .button')?.getBoundingClientRect().height,
      );
      // Truncation keeps the full title as the accessible name.
      const trunc = await page.evaluate((long) => {
        const t = [...document.querySelectorAll<HTMLElement>('.cell-title .item-title')].find(
          (x) => x.textContent === long,
        );
        const link = t?.closest('a');
        return t && link
          ? {
              clipped: t.scrollWidth > t.clientWidth,
              ellipsis: getComputedStyle(t).textOverflow,
              name: link.textContent ?? '',
            }
          : null;
      }, LONG);
      metrics[`${density}.longTitle`] = trunc;
      if (!trunc || !trunc.clipped || trunc.ellipsis !== 'ellipsis' || !trunc.name.includes(LONG))
        problems.push(`${density}: long title not truncated accessibly ${JSON.stringify(trunc)}`);
      problems.push(...(await smallTargets(page)).map((x) => `${density} library list target: ${x}`));
      problems.push(...(await smallText(page)).map((x) => `${density} library list text: ${x}`));
      problems.push(...(await axe(page, `${density} library list`)));
      // Focus ring on a row link.
      await page.locator('.results .item-select').first().focus();
      await page.keyboard.press('Tab');
      const ring = await page.evaluate(() => {
        const cs = getComputedStyle(document.activeElement as Element);
        return { width: Number.parseFloat(cs.outlineWidth), style: cs.outlineStyle };
      });
      if (ring.width < 2 || ring.style === 'none')
        problems.push(`${density}: focus ring ${JSON.stringify(ring)}`);

      await setView(page, 'grid');
      await go(page, '#/dashboard');
      await go(page, '#/library');
      await page.waitForSelector('.results .result');
      metrics[`${density}.gridColumns`] = await gridColumns(page);
      problems.push(...(await smallTargets(page)).map((x) => `${density} library grid target: ${x}`));

      const firstItem = await page.evaluate(() =>
        document.querySelector<HTMLAnchorElement>('.results .item-link')?.getAttribute('href'),
      );
      for (const [label, hash] of [
        ['home', '#/dashboard'],
        ['item', firstItem ?? '#/dashboard'],
        ['settings appearance', '#/settings/appearance'],
        ['settings interface', '#/settings/interface'],
        ['weekend', '#/weekend'],
      ] as const) {
        await go(page, hash);
        problems.push(...(await smallTargets(page)).map((x) => `${density} ${label} target: ${x}`));
        problems.push(...(await smallText(page)).map((x) => `${density} ${label} text: ${x}`));
        problems.push(...(await axe(page, `${density} ${label}`)));
      }
      // Add dialog.
      await go(page, '#/dashboard');
      await page.getByRole('button', { name: 'Add item' }).first().click();
      await page.getByRole('dialog', { name: 'Add an item' }).waitFor();
      problems.push(...(await smallTargets(page)).map((x) => `${density} add dialog target: ${x}`));
      problems.push(...(await axe(page, `${density} add dialog`)));
      await page.keyboard.press('Escape');
    }

    // Minimum window: no horizontal page scrolling in either density.
    await resize(app, page, 760, 520);
    for (const density of ['normal', 'compact'] as const) {
      await setUi(page, { density, textSize: 'larger' });
      for (const hash of ['#/library', '#/dashboard', '#/settings/appearance']) {
        await go(page, hash);
        const over = await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        );
        metrics[`${density}.larger.minWindow.${hash}.overflowPx`] = over;
        if (over > 0)
          problems.push(`${density} + larger text ${hash}: horizontal overflow ${over}px at 760×520`);
      }
    }
    await setUi(page, { textSize: 'normal' });

    // Visual matrix (evidence; not compared in CI — fonts differ per OS).
    await resize(app, page, 1280, 800);
    mkdirSync(visualDir, { recursive: true });
    await setView(page, 'list');
    for (const theme of ['pile-light', 'pile-dark'])
      for (const density of ['normal', 'compact'] as const)
        for (const cornerStyle of ['square', 'slight', 'round'] as const) {
          await page.evaluate(async (t) => {
            await (
              window as unknown as { maybePile: { settings: { update(x: object): Promise<unknown> } } }
            ).maybePile.settings.update({ activeThemeId: t });
          }, theme);
          await setUi(page, { density, cornerStyle });
          await go(page, '#/dashboard');
          await go(page, '#/library');
          await page.waitForTimeout(300);
          await page.screenshot({
            path: join(visualDir, `library-${density}-${cornerStyle}-${theme.replace('pile-', '')}.png`),
          });
        }
  } finally {
    metrics['problems'] = problems;
    mkdirSync(join(root, 'test-results'), { recursive: true });
    writeFileSync(join(root, 'test-results', 'layout-metrics.json'), `${JSON.stringify(metrics, null, 2)}\n`);
    await app.close();
  }
  expect(problems).toEqual([]);
  expect(metrics['normal.listRowsVisible'] as number).toBeGreaterThanOrEqual(20);
  expect(metrics['compact.listRowsVisible'] as number).toBeGreaterThanOrEqual(30);
  expect(metrics['compact.gridColumns'] as number).toBeGreaterThan(metrics['normal.gridColumns'] as number);
});

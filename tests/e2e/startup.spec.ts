/**
 * Startup timing (version-agnostic, so the same file can be run against an older build for a
 * before/after comparison). Launches the built app 3 times on a fresh profile and records the
 * time to the first <h1> and the renderer's first-contentful-paint. Writes startup.json to
 * $MP_VISUAL_OUT (default test-results/visual). Reports numbers; asserts only a sanity bound.
 */
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { _electron as electron, expect, test } from '@playwright/test';

const root = process.cwd();
const out = process.env['MP_VISUAL_OUT'] ?? join(root, 'test-results', 'visual');
mkdirSync(out, { recursive: true });

test('startup timing', async () => {
  const runs: { toH1Ms: number; fcpMs: number | null }[] = [];
  const userData = mkdtempSync(join(tmpdir(), 'mp-e2e-startup-'));
  for (let i = 0; i < 3; i++) {
    const env: Record<string, string> = {};
    for (const [k, v] of Object.entries(process.env))
      if (v !== undefined && k !== 'ELECTRON_RUN_AS_NODE') env[k] = v;
    env['MAYBEPILE_USER_DATA'] = userData;
    const t0 = Date.now();
    const app = await electron.launch({ args: [root], cwd: root, env });
    const page = await app.firstWindow();
    await page.waitForSelector('h1');
    const toH1Ms = Date.now() - t0;
    const fcpMs = await page.evaluate(
      () => performance.getEntriesByName('first-contentful-paint')[0]?.startTime ?? null,
    );
    runs.push({ toH1Ms, fcpMs: fcpMs === null ? null : Math.round(fcpMs) });
    await app.close();
  }
  const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)] ?? 0;
  const summary = {
    runs,
    medianToH1Ms: median(runs.map((r) => r.toH1Ms)),
    medianFcpMs: median(runs.map((r) => r.fcpMs ?? 0)),
  };
  writeFileSync(join(out, `startup-${process.env['MP_STARTUP_LABEL'] ?? 'current'}.json`), `${JSON.stringify(summary, null, 2)}\n`);
  expect(summary.medianToH1Ms).toBeLessThan(60_000);
});

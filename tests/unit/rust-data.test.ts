/**
 * The Rust crates read migrations, notify-state SQL and the shortcut table generated from the
 * TypeScript sources. This fails when they are stale: run `npm run rust:data`.
 */
import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { rustDataFiles } from '../../scripts/rust-data';

const root = join(__dirname, '..', '..');

describe('generated Rust inputs are up to date', () => {
  it.each(Object.entries(rustDataFiles()))('%s', (path, content) => {
    const file = join(root, path);
    expect(existsSync(file), `${path} missing — run npm run rust:data`).toBe(true);
    expect(
      readFileSync(file, 'utf8').replace(/\r\n/g, '\n'),
      `${path} is stale — run npm run rust:data`,
    ).toBe(content);
  });
});

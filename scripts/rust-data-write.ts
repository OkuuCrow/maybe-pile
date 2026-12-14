/** Writes the generated Rust inputs (see scripts/rust-data.ts). Usage: npm run rust:data */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { rustDataFiles } from './rust-data';

for (const [path, content] of Object.entries(rustDataFiles())) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content);
  console.log(`wrote ${path}`);
}

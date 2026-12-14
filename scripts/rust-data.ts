/**
 * Generated inputs for the Rust crates (Part 3, Tauri migration). The TypeScript sources stay
 * the single source of truth while both backends exist:
 *  - crates/mp-db/migrations/NNNN_name.sql + manifest.json — the library migrations, byte for byte
 *    (CRLF normalized, as the checksum does), with their checksums and foreign-keys-off flags;
 *  - crates/mp-notify/sql/state_vN.sql — the notify-state.sqlite migrations;
 *  - crates/mp-core/data/commands.json — the shortcut command table;
 *  - src-tauri/channels.json — the IPC channel allowlist (API_SHAPE) and event names.
 * Regenerate with `npm run rust:data`; tests/unit/rust-data.test.ts fails when a file is stale.
 */
import { MIGRATIONS, checksum } from '../src/db/migrate';
import { STATE_MIGRATIONS } from '../src/notifications/state/notify-state';
import { COMMANDS } from '../src/domain/shortcuts';
import { API_SHAPE, EVENT_CHANNELS } from '../src/shared/ipc-channels';

const lf = (s: string) => s.replace(/\r\n/g, '\n');
const json = (v: unknown) => `${JSON.stringify(v, null, 2)}\n`;
const pad = (n: number) => String(n).padStart(4, '0');

export function rustDataFiles(): Record<string, string> {
  const files: Record<string, string> = {};
  for (const m of MIGRATIONS) files[`crates/mp-db/migrations/${pad(m.version)}_${m.name}.sql`] = lf(m.sql);
  files['crates/mp-db/migrations/manifest.json'] = json(
    MIGRATIONS.map((m) => ({
      version: m.version,
      name: m.name,
      file: `${pad(m.version)}_${m.name}.sql`,
      checksum: checksum(m.sql),
      foreignKeysOff: m.foreignKeysOff === true,
    })),
  );
  for (const m of STATE_MIGRATIONS) files[`crates/mp-notify/sql/state_v${m.version}.sql`] = lf(m.sql);
  files['crates/mp-core/data/commands.json'] = json(
    COMMANDS.map((c) => ({
      id: c.id,
      scope: c.scope,
      defaults: c.defaults,
      fewer: c.fewer,
      fixed: c.fixed === true,
    })),
  );
  files['src-tauri/channels.json'] = json({
    channels: Object.values(API_SHAPE)
      .flatMap((ns) => Object.values(ns))
      .sort(),
    events: Object.values(EVENT_CHANNELS).sort(),
  });
  return files;
}

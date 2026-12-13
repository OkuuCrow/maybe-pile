/**
 * formatVersion 7 (2.5 visual pass): the optional `appearance` section of a JSON export.
 * It carries only the `look` setting (accent, motion, celebrations, illustrations, paper
 * texture, greeting). Themes, density and corner style travel as before (themes array,
 * pack21 `interface`). Older files simply have no section; values are validated with the
 * settings schema (newer fields filled from defaults) and never overwrite an existing value
 * in a merge import.
 */
import { z } from 'zod';
import type { Db } from '../../db/connection';
import { DEFAULT_SETTINGS, mergeOverDefault } from '../../db/repositories/config-repo';
import { AppSettingsSchema } from '../../shared/schemas';

export const AppearanceSectionSchema = z.object({
  settings: z.object({ look: z.unknown().optional() }),
});
export type AppearanceSection = z.infer<typeof AppearanceSectionSchema>;

export function exportAppearance(db: Db): AppearanceSection {
  const r = db.get<{ value: string }>("SELECT value FROM settings WHERE key = 'look'");
  let look: unknown;
  try {
    look = r ? (JSON.parse(r.value) as unknown) : undefined;
  } catch {
    look = undefined;
  }
  return { settings: look === undefined ? {} : { look } };
}

/** Returns true when the look setting was written. */
export function importAppearance(db: Db, s: AppearanceSection): boolean {
  const v = s.settings.look;
  if (v === undefined || db.get("SELECT 1 AS x FROM settings WHERE key = 'look'")) return false;
  const parsed = AppSettingsSchema.shape.look.safeParse(mergeOverDefault(DEFAULT_SETTINGS.look, v));
  if (!parsed.success) return false;
  db.run("INSERT INTO settings (key, value) VALUES ('look', ?)", [JSON.stringify(parsed.data)]);
  return true;
}

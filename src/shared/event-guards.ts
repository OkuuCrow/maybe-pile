/**
 * Validation for main → renderer events, shared by the Electron preload and the Tauri
 * backend of the renderer `Api`, so both accept exactly the same shapes.
 * No runtime dependencies (the sandboxed preload stays tiny).
 */
import { MENU_COMMANDS, type MenuCommand } from './ipc-channels';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function asMenuCommand(command: unknown): MenuCommand | null {
  return typeof command === 'string' && (MENU_COMMANDS as readonly string[]).includes(command)
    ? (command as MenuCommand)
    : null;
}

/** In-app reminder banner: only plain strings (length-capped) and a UUID item id pass through. */
export function asInAppNotification(
  n: unknown,
): { title: string; body: string; itemId: string | null } | null {
  if (!n || typeof n !== 'object') return null;
  const { title, body, itemId } = n as Record<string, unknown>;
  if (typeof title !== 'string' || typeof body !== 'string') return null;
  const id = typeof itemId === 'string' && UUID.test(itemId) ? itemId : null;
  return { title: title.slice(0, 200), body: body.slice(0, 400), itemId: id };
}

/** Notification click / maybepile://item link: an item UUID, navigation only. */
export function asItemId(id: unknown): string | null {
  return typeof id === 'string' && UUID.test(id) ? id : null;
}

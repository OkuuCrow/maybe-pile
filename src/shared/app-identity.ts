/**
 * Platform identity, derived from app-identity.json (the single source of truth
 * shared with electron-builder.config.cjs and scripts/verify-linux-integration.mjs).
 *
 * Linux naming rules (docs/linux-integration.md):
 *  - executable, .desktop file name, Icon= and hicolor file names all use `id`.
 *  - Wayland app_id comes from desktopName (`<id>.desktop`, set in package.json and at runtime).
 *  - X11 WM_CLASS is set by Electron from the app name (`productName`), so StartupWMClass
 *    is `productName`. The app name is deliberately NOT changed to `id` at runtime: on
 *    Linux, safeStorage keys its keyring entry by app name, and renaming would make saved
 *    API keys unreadable.
 */
import identity from './app-identity.json';

export const APP_IDENTITY = identity;
export const LINUX_ID: string = identity.id;
export const PRODUCT_NAME: string = identity.productName;
export const DESKTOP_FILE = `${identity.id}.desktop`;
/** Electron sets WM_CLASS class = app name on X11 (native_window_views.cc). */
export const STARTUP_WM_CLASS: string = identity.productName;
export const ICON_NAME: string = identity.id;
export const ICON_SIZES: readonly number[] = identity.iconSizes;

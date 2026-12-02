/**
 * Linux desktop integration for AppImage builds ("Add to application menu").
 *
 * AppImages are not installed, so there is no menu entry or hicolor icon until something
 * writes one. This is the optional, user-initiated way to do that:
 *  - preview() lists the exact files (with full content for the .desktop file) — nothing is written;
 *  - apply() writes ~/.local/share/applications/maybe-pile.desktop (Exec = current $APPIMAGE,
 *    escaped per the Desktop Entry spec) and copies the icon set into
 *    ~/.local/share/icons/hicolor/<size>x<size>/apps/, then refreshes caches best-effort;
 *  - status() reports none / ok / moved (the AppImage moved: apply() again re-points Exec);
 *  - remove() deletes exactly the files apply() creates.
 * Never runs automatically. Names come from src/shared/app-identity.json.
 */
import { posix } from 'node:path';

const { join } = posix;
import {
  APP_IDENTITY,
  DESKTOP_FILE,
  ICON_NAME,
  ICON_SIZES,
  STARTUP_WM_CLASS,
} from '../../shared/app-identity';
import type { ExecFn } from '../../notifications/adapters/types';

/** Marker key so we only ever touch an entry we created. */
export const MARKER_KEY = 'X-MaybePile-Integration';
export const APPIMAGE_KEY = 'X-MaybePile-AppImage';

export class UnsafeExecPathError extends Error {
  constructor() {
    super('The AppImage path contains characters that cannot be written safely into a menu entry.');
    this.name = 'UnsafeExecPathError';
  }
}

/**
 * Quotes one Exec argument per the Desktop Entry spec:
 *  1. inside double quotes, `"`, `` ` ``, `$` and `\` are escaped with a backslash;
 *  2. the value is a "string", so every backslash is then escaped again (`\` → `\\`);
 *  3. a literal `%` must be written `%%` (field codes).
 * Control characters (incl. newlines) are refused, as are relative paths.
 */
export function quoteExecArg(p: string): string {
  // eslint-disable-next-line no-control-regex
  if (!p.startsWith('/') || p.length > 4096 || /[\u0000-\u001F\u007F]/.test(p))
    throw new UnsafeExecPathError();
  const argLevel = p.replace(/[\\"`$]/g, (c) => `\\${c}`);
  const stringLevel = argLevel.replace(/\\/g, '\\\\');
  return `"${stringLevel.replace(/%/g, '%%')}"`;
}

/** Inverse of quoteExecArg for the first argument of an Exec line (used to detect moved AppImages). */
export function unquoteExecArg(exec: string): string | null {
  // 1. string-level unescape of the whole value (\\ \s \n \t \r)
  const v = exec.replace(/\\([\\snrt])/g, (_m, c: string) =>
    c === '\\' ? '\\' : c === 's' ? ' ' : c === 'n' ? '\n' : c === 't' ? '\t' : '\r',
  );
  // 2. the first argument: a double-quoted string with \" \` \$ \\ escapes
  const m = /^"((?:[^"\\]|\\[\\"`$])*)"/.exec(v);
  if (!m || m[1] === undefined) return null;
  // 3. field-code escape
  return m[1].replace(/\\([\\"`$])/g, '$1').replace(/%%/g, '%');
}

const listValue = (xs: readonly string[]) => `${xs.join(';')};`;

/** The .desktop file for an AppImage at `appImagePath`. Deterministic for a given path. */
export function buildAppImageDesktopEntry(appImagePath: string): string {
  const exec = quoteExecArg(appImagePath);
  // Our marker value never contains the path itself (that lives only in Exec, quoted).
  return [
    '[Desktop Entry]',
    'Type=Application',
    `Name=${APP_IDENTITY.productName}`,
    `GenericName=${APP_IDENTITY.genericName}`,
    `Comment=${APP_IDENTITY.comment}`,
    `Exec=${exec} %U`,
    `Icon=${ICON_NAME}`,
    'Terminal=false',
    'StartupNotify=true',
    `StartupWMClass=${STARTUP_WM_CLASS}`,
    `Categories=${listValue(APP_IDENTITY.categories)}`,
    `Keywords=${listValue(APP_IDENTITY.keywords)}`,
    `MimeType=${listValue(APP_IDENTITY.mimeTypes)}`,
    `${MARKER_KEY}=appimage`,
    '',
  ].join('\n');
}

export interface PlannedFile {
  /** Absolute target path. */
  path: string;
  kind: 'desktop' | 'icon';
  /** Text for the .desktop file; null for icons (copied from `source`). */
  content: string | null;
  source: string | null;
}

export interface IntegrationPaths {
  /** $XDG_DATA_HOME or ~/.local/share */
  dataHome: string;
  /** Folder holding <size>x<size>.png (and <id>.svg) shipped inside the app. */
  iconSourceDir: string;
}

export function integrationPaths(
  env: NodeJS.ProcessEnv,
  home: string,
  iconSourceDir: string,
): IntegrationPaths {
  const xdg = env['XDG_DATA_HOME'];
  const dataHome = xdg && xdg.startsWith('/') ? xdg : join(home, '.local', 'share');
  return { dataHome, iconSourceDir };
}

export function planIntegration(appImagePath: string, paths: IntegrationPaths): PlannedFile[] {
  const out: PlannedFile[] = [
    {
      path: join(paths.dataHome, 'applications', DESKTOP_FILE),
      kind: 'desktop',
      content: buildAppImageDesktopEntry(appImagePath),
      source: null,
    },
  ];
  for (const s of ICON_SIZES) {
    out.push({
      path: join(paths.dataHome, 'icons', 'hicolor', `${s}x${s}`, 'apps', `${ICON_NAME}.png`),
      kind: 'icon',
      content: null,
      source: join(paths.iconSourceDir, `${s}x${s}.png`),
    });
  }
  return out;
}

export interface IntegrationFs {
  exists(p: string): boolean;
  readText(p: string): string;
  writeText(p: string, text: string): void;
  copy(from: string, to: string): void;
  remove(p: string): void;
}

export type IntegrationState = 'unavailable' | 'none' | 'ok' | 'moved' | 'foreign';

export interface IntegrationStatus {
  state: IntegrationState;
  /** Only for AppImage runs. */
  appImagePath: string | null;
  desktopFile: string | null;
  /** Exec target currently written in our entry (moved/ok). */
  currentTarget: string | null;
}

export interface LinuxIntegrationDeps {
  platform: NodeJS.Platform;
  appImagePath: string | null;
  paths: IntegrationPaths;
  fs: IntegrationFs;
  exec: ExecFn;
}

export class LinuxIntegrationService {
  constructor(private readonly d: LinuxIntegrationDeps) {}

  private get available(): boolean {
    return this.d.platform === 'linux' && !!this.d.appImagePath;
  }

  private desktopPath(): string {
    return join(this.d.paths.dataHome, 'applications', DESKTOP_FILE);
  }

  status(): IntegrationStatus {
    if (!this.available)
      return { state: 'unavailable', appImagePath: null, desktopFile: null, currentTarget: null };
    const file = this.desktopPath();
    const base = { appImagePath: this.d.appImagePath, desktopFile: file };
    if (!this.d.fs.exists(file)) return { state: 'none', ...base, currentTarget: null };
    const text = this.d.fs.readText(file);
    if (!text.split('\n').includes(`${MARKER_KEY}=appimage`))
      return { state: 'foreign', ...base, currentTarget: null };
    const execLine = text.split('\n').find((l) => l.startsWith('Exec='));
    const target = execLine ? unquoteExecArg(execLine.slice(5)) : null;
    return { state: target === this.d.appImagePath ? 'ok' : 'moved', ...base, currentTarget: target };
  }

  preview(): PlannedFile[] {
    if (!this.available || !this.d.appImagePath) return [];
    return planIntegration(this.d.appImagePath, this.d.paths);
  }

  /** Writes (or repairs) the entry and icons. Refuses to overwrite a .desktop file we did not create. */
  async apply(): Promise<IntegrationStatus> {
    const st = this.status();
    if (st.state === 'unavailable')
      throw new Error('Menu integration is only for the AppImage build on Linux.');
    if (st.state === 'foreign')
      throw new Error(
        `${this.desktopPath()} already exists and was not created by Maybe Pile; it was left unchanged.`,
      );
    for (const f of this.preview()) {
      if (f.kind === 'desktop' && f.content !== null) this.d.fs.writeText(f.path, f.content);
      else if (f.source && this.d.fs.exists(f.source)) this.d.fs.copy(f.source, f.path);
    }
    await this.refreshCaches();
    return this.status();
  }

  /** Removes exactly the files apply() writes (only if the entry is ours). */
  async remove(): Promise<IntegrationStatus> {
    const st = this.status();
    if (st.state === 'unavailable' || st.state === 'none') return st;
    if (st.state === 'foreign')
      throw new Error('That menu entry was not created by Maybe Pile; it was left unchanged.');
    for (const f of planIntegration(this.d.appImagePath ?? '/x', this.d.paths))
      if (this.d.fs.exists(f.path)) this.d.fs.remove(f.path);
    await this.refreshCaches();
    return this.status();
  }

  /** Best-effort; missing tools are fine. */
  async refreshCaches(): Promise<string[]> {
    const ran: string[] = [];
    const run = async (file: string, args: string[]) => {
      try {
        const r = await this.d.exec(file, args, { timeoutMs: 10_000 });
        ran.push(`${file}:${r.code}`);
      } catch {
        ran.push(`${file}:missing`);
      }
    };
    await run('update-desktop-database', [join(this.d.paths.dataHome, 'applications')]);
    await run('gtk-update-icon-cache', ['-f', '-t', join(this.d.paths.dataHome, 'icons', 'hicolor')]);
    return ran;
  }
}

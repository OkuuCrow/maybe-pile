/** Linux launcher-icon fix: naming single source of truth, packaging config, AppImage menu integration. */
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import identity from '../../src/shared/app-identity.json';
import { DESKTOP_FILE, ICON_NAME, LINUX_ID, STARTUP_WM_CLASS } from '../../src/shared/app-identity';
import {
  LinuxIntegrationService,
  MARKER_KEY,
  buildAppImageDesktopEntry,
  integrationPaths,
  planIntegration,
  quoteExecArg,
  unquoteExecArg,
  type IntegrationFs,
} from '../../src/main/services/linux-integration';
import { renderPng, renderSvg } from '../../scripts/generate-icons.mjs';

const require = createRequire(import.meta.url);
const pkg = require('../../package.json') as {
  name: string;
  desktopName: string;
  scripts: Record<string, string>;
};
const builder = require('../../electron-builder.config.cjs') as {
  appId: string;
  productName: string;
  linux: {
    icon: string;
    executableName: string;
    syncDesktopName: boolean;
    desktop: { entry: Record<string, string> };
    extraFiles: { from: string; to: string }[];
  };
  deb: { afterInstall: string; afterRemove: string; fpm: string[] };
  rpm: { afterInstall: string; afterRemove: string; fpm: string[] };
  files: string[];
};

describe('single source of truth for Linux names', () => {
  it('derives every name from app-identity.json', () => {
    expect(LINUX_ID).toBe('maybe-pile');
    expect(pkg.name).toBe(identity.id);
    expect(pkg.desktopName).toBe(DESKTOP_FILE);
    expect(builder.productName).toBe(identity.productName);
    expect(builder.appId).toBe(identity.appId);
    expect(builder.linux.executableName).toBe(identity.id);
    expect(builder.linux.syncDesktopName).toBe(true);
    expect(builder.linux.desktop.entry['Icon']).toBe(ICON_NAME);
    // Electron sets X11 WM_CLASS class = app name (productName); the entry must match it.
    expect(builder.linux.desktop.entry['StartupWMClass']).toBe(STARTUP_WM_CLASS);
    expect(STARTUP_WM_CLASS).toBe(identity.productName);
  });
  it('declares the required desktop entry keys', () => {
    const e = builder.linux.desktop.entry;
    for (const k of [
      'Name',
      'GenericName',
      'Comment',
      'Icon',
      'Categories',
      'StartupWMClass',
      'StartupNotify',
      'MimeType',
    ])
      expect(e[k], k).toBeTruthy();
    expect(e['MimeType']).toContain('x-scheme-handler/maybepile;');
    expect(e['MimeType']).toContain('application/x-maybepile-backup;');
    // One main category only (two make some menus list the app twice; desktop-file-validate hint).
    expect(e['Categories']).toBe('Utility;');
  });
  it('ships a size-named icon directory plus pixmaps and scalable fallbacks for deb/rpm', () => {
    expect(builder.linux.icon).toBe('build/icons');
    for (const t of [builder.deb, builder.rpm]) {
      expect(t.fpm.some((m) => m.endsWith(`=/usr/share/pixmaps/${LINUX_ID}.png`))).toBe(true);
      expect(t.fpm.some((m) => m.endsWith(`=/usr/share/icons/hicolor/scalable/apps/${LINUX_ID}.svg`))).toBe(
        true,
      );
      expect(t.afterInstall).toBe('build/linux/after-install.tpl');
      expect(t.afterRemove).toBe('build/linux/after-remove.tpl');
    }
    expect(builder.files).toContain('build/icons/*.png');
    expect(builder.linux.extraFiles.map((f) => f.to)).toContain('install-desktop-entry.sh');
    expect(pkg.scripts['verify:linux-packaging']).toBeTruthy();
  });
  it('maintainer scripts refresh caches, tolerate missing tools and always exit 0', () => {
    for (const f of ['build/linux/after-install.tpl', 'build/linux/after-remove.tpl']) {
      const s = readFileSync(f, 'utf8');
      expect(s).toContain('gtk-update-icon-cache -f -t /usr/share/icons/hicolor');
      expect(s).toContain('update-desktop-database');
      expect(s).toMatch(/hash gtk-update-icon-cache 2>\/dev\/null/);
      expect(s.trimEnd().endsWith('exit 0')).toBe(true);
      expect(s).not.toMatch(/\$HOME|~\/|\.local\/share/);
    }
  });
});

describe('icon generator', () => {
  const dims = (png: Buffer) => [png.readUInt32BE(16), png.readUInt32BE(20), png[25]];
  it('renders valid RGBA PNGs at each requested size with a transparent background', () => {
    for (const n of [16, 48, 256]) {
      const png = renderPng(n);
      expect(png.subarray(0, 8)).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
      expect(dims(png)).toEqual([n, n, 6]);
    }
    const committed = readFileSync('build/icons/32x32.png');
    expect(dims(committed)).toEqual([32, 32, 6]);
  });
  it('emits a scalable SVG from the same master', () => {
    const svg = renderSvg();
    expect(svg).toContain('viewBox="0 0 1024 1024"');
    expect((svg.match(/<rect /g) ?? []).length).toBe(4);
  });
});

describe('Exec escaping (Desktop Entry spec)', () => {
  it('quotes and escapes reserved characters, then doubles backslashes and percent signs', () => {
    expect(quoteExecArg('/home/a/Maybe Pile.AppImage')).toBe('"/home/a/Maybe Pile.AppImage"');
    expect(quoteExecArg('/h/"q"')).toBe('"/h/\\\\"q\\\\""');
    expect(quoteExecArg('/h/$HOME`x`')).toBe('"/h/\\\\$HOME\\\\`x\\\\`"');
    expect(quoteExecArg('/h/back\\slash')).toBe('"/h/back\\\\\\\\slash"');
    expect(quoteExecArg('/h/100%/a')).toBe('"/h/100%%/a"');
  });
  it('round-trips hostile paths', () => {
    for (const p of ['/x/y z', '/a/"b"/$c/`d`/\\e/%f/%%g', "/it's/[weird]/(path)/;&|", '/ünï/cödé/漢字'])
      expect(unquoteExecArg(quoteExecArg(p))).toBe(p);
  });
  it('refuses relative paths and control characters', () => {
    expect(() => quoteExecArg('relative/x')).toThrow();
    expect(() => quoteExecArg('/a\nExec=evil')).toThrow();
    expect(() => quoteExecArg('/a\u0000b')).toThrow();
  });
  it('builds a complete entry that cannot be broken by the path', () => {
    const e = buildAppImageDesktopEntry('/home/u/Apps/Maybe Pile "x".AppImage');
    const lines = e.trim().split('\n');
    expect(lines[0]).toBe('[Desktop Entry]');
    expect(lines.filter((l) => l.startsWith('Exec='))).toHaveLength(1);
    for (const k of [
      'Type=Application',
      'Name=Maybe Pile',
      'Icon=maybe-pile',
      'Terminal=false',
      'StartupNotify=true',
      `StartupWMClass=Maybe Pile`,
      `${MARKER_KEY}=appimage`,
    ])
      expect(lines).toContain(k);
    expect(lines.find((l) => l.startsWith('MimeType='))).toBe(
      'MimeType=application/x-maybepile-backup;x-scheme-handler/maybepile;',
    );
    expect(lines.find((l) => l.startsWith('Exec='))!.endsWith(' %U')).toBe(true);
  });
});

class MemFs implements IntegrationFs {
  files = new Map<string, string>();
  exists = (p: string) => this.files.has(p);
  readText = (p: string) => this.files.get(p) ?? '';
  writeText = (p: string, t: string) => void this.files.set(p, t);
  copy = (from: string, to: string) => void this.files.set(to, `copy:${from}`);
  remove = (p: string) => void this.files.delete(p);
}

describe('AppImage "Add to application menu"', () => {
  const paths = integrationPaths({}, '/home/u', '/app/build/icons');
  const make = (appImagePath: string | null, fs = new MemFs(), platform: NodeJS.Platform = 'linux') => {
    for (const s of identity.iconSizes) fs.files.set(`/app/build/icons/${s}x${s}.png`, 'png');
    const ran: string[] = [];
    const svc = new LinuxIntegrationService({
      platform,
      appImagePath,
      paths,
      fs,
      exec: async (file) => {
        ran.push(file);
        if (file === 'gtk-update-icon-cache') throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' });
        return { code: 0, stdout: '', stderr: '' };
      },
    });
    return { svc, fs, ran };
  };
  const desktop = '/home/u/.local/share/applications/maybe-pile.desktop';

  it('uses XDG_DATA_HOME when absolute', () => {
    expect(integrationPaths({ XDG_DATA_HOME: '/data' }, '/home/u', '/i').dataHome).toBe('/data');
    expect(integrationPaths({ XDG_DATA_HOME: 'rel' }, '/home/u', '/i').dataHome).toBe('/home/u/.local/share');
  });
  it('is unavailable outside AppImage/Linux and previews nothing', () => {
    expect(make(null).svc.status().state).toBe('unavailable');
    expect(make('/a.AppImage', new MemFs(), 'win32').svc.preview()).toEqual([]);
  });
  it('previews the exact files without writing anything', () => {
    const { svc, fs } = make('/home/u/Apps/Maybe Pile.AppImage');
    const before = fs.files.size;
    const plan = svc.preview();
    expect(fs.files.size).toBe(before);
    expect(plan[0]).toMatchObject({ path: desktop, kind: 'desktop' });
    expect(plan.filter((f) => f.kind === 'icon').map((f) => f.path)).toContain(
      '/home/u/.local/share/icons/hicolor/48x48/apps/maybe-pile.png',
    );
    expect(plan).toHaveLength(1 + identity.iconSizes.length);
    expect(planIntegration('/x.AppImage', paths)).toEqual(make('/x.AppImage').svc.preview());
  });
  it('applies, is idempotent, repairs a moved AppImage and removes cleanly', async () => {
    const fs = new MemFs();
    const first = make('/home/u/Apps/Maybe Pile.AppImage', fs);
    expect((await first.svc.apply()).state).toBe('ok');
    expect(first.ran).toEqual(['update-desktop-database', 'gtk-update-icon-cache']);
    const snapshot = new Map(fs.files);
    await first.svc.apply();
    expect(fs.files).toEqual(snapshot);
    const moved = make('/home/u/Downloads/Maybe-Pile-2.3.0.AppImage', fs);
    expect(moved.svc.status()).toMatchObject({
      state: 'moved',
      currentTarget: '/home/u/Apps/Maybe Pile.AppImage',
    });
    expect((await moved.svc.apply()).state).toBe('ok');
    expect(fs.readText(desktop)).toContain('Exec="/home/u/Downloads/Maybe-Pile-2.3.0.AppImage" %U');
    expect((await moved.svc.remove()).state).toBe('none');
    expect([...fs.files.keys()].filter((k) => k.startsWith('/home/u'))).toEqual([]);
  });
  it('never overwrites or removes a desktop file it did not create', async () => {
    const fs = new MemFs();
    fs.files.set(desktop, '[Desktop Entry]\nName=Mine\n');
    const { svc } = make('/a.AppImage', fs);
    expect(svc.status().state).toBe('foreign');
    await expect(svc.apply()).rejects.toThrow(/not created by Maybe Pile/);
    await expect(svc.remove()).rejects.toThrow();
    expect(fs.readText(desktop)).toBe('[Desktop Entry]\nName=Mine\n');
  });
});

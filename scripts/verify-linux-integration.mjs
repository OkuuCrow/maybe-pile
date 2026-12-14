#!/usr/bin/env node
// Static verification of the Linux packages in release/ (npm run verify:linux-packaging).
// Unpacks each artifact (deb, rpm, AppImage, tar.gz) into a temp folder and checks that the
// launcher can resolve the icon: desktop entry keys (desktop-file-validate when installed),
// Icon= resolves to installed hicolor PNGs of every required size (valid PNG, right
// dimensions), pixmaps fallback (deb/rpm), StartupWMClass/desktop name consistency with
// src/shared/app-identity.json and package.json, and maintainer scripts that refresh caches
// and exit 0 when tools are missing.
//
// Results are PASS / FAIL / SKIP. SKIP means a tool or artifact was missing — it is never
// reported as a pass. --strict turns SKIPs into failures (used in CI on ubuntu).
// Usage: node scripts/verify-linux-integration.mjs [--dir release] [--strict] [--version X] [--shell electron|tauri]
// --shell tauri checks the Tauri preview bundles (Part 3): same desktop id, icons and scripts;
// Exec is /usr/bin/maybe-pile and the GTK WM_CLASS instance is "maybe-pile" (seen with xprop).
import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  mkdirSync,
  chmodSync,
  copyFileSync,
  accessSync,
  constants,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const args = process.argv.slice(2);
const opt = (k, d) => {
  const i = args.indexOf(k);
  return i >= 0 && args[i + 1] ? args[i + 1] : d;
};
const STRICT = args.includes('--strict');
const DIR = resolve(opt('--dir', 'release'));
const root = fileURLToPath(new URL('..', import.meta.url));
const identity = JSON.parse(readFileSync(join(root, 'src/shared/app-identity.json'), 'utf8'));
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const VERSION = opt('--version', pkg.version);
const ID = identity.id;
const TAURI = opt('--shell', 'electron') === 'tauri';
const EXEC = TAURI ? ID : `/opt/${identity.productName}/${ID}`;
const WM_CLASS = TAURI ? ID : identity.productName;

const results = [];
const record = (artifact, check, status, detail = '') => {
  results.push({ artifact, check, status, detail });
  const mark = status === 'PASS' ? 'PASS' : status === 'FAIL' ? 'FAIL' : 'SKIP';
  console.log(`[${mark}] ${artifact}: ${check}${detail ? ` — ${detail}` : ''}`);
};
// Looks the tool up on PATH directly instead of spawning a shell with an interpolated command.
const has = (tool) =>
  (process.env.PATH ?? '')
    .split(delimiter)
    .filter(Boolean)
    .some((dir) => {
      try {
        accessSync(join(dir, tool), constants.X_OK);
        return statSync(join(dir, tool)).isFile();
      } catch {
        return false;
      }
    });
const PAYLOAD_MAX = 1024 * 1024 * 1024;
const run = (cmd, a, o = {}) => spawnSync(cmd, a, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, ...o });

/* ------------------------------------------------------------------ helpers */

export function pngSize(buf) {
  const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (buf.length < 33 || sig.some((b, i) => buf[i] !== b) || buf.toString('latin1', 12, 16) !== 'IHDR')
    return null;
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20), colorType: buf[25] };
}

export function parseDesktop(text) {
  const groups = {};
  let cur = null;
  for (const raw of text.split('\n')) {
    const line = raw.trimEnd();
    if (!line || line.startsWith('#')) continue;
    const g = /^\[(.+)\]$/.exec(line);
    if (g) {
      cur = groups[g[1]] = {};
      continue;
    }
    const kv = /^([A-Za-z0-9-]+(?:\[[^\]]+\])?)\s*=\s*(.*)$/.exec(line);
    if (kv && cur) cur[kv[1]] = kv[2];
  }
  return groups;
}

function checkDesktop(artifact, file, { expectExecContains }) {
  if (!existsSync(file)) return record(artifact, `desktop file ${ID}.desktop`, 'FAIL', 'missing');
  record(artifact, `desktop file ${ID}.desktop`, 'PASS');
  const text = readFileSync(file, 'utf8');
  if (has('desktop-file-validate')) {
    const r = run('desktop-file-validate', [file]);
    const out = `${r.stdout}${r.stderr}`.trim();
    // Hints (non-fatal) are printed with "hint:"; errors make the exit code non-zero.
    record(
      artifact,
      'desktop-file-validate',
      r.status === 0 ? 'PASS' : 'FAIL',
      out.split('\n').slice(0, 4).join(' | '),
    );
  } else
    record(
      artifact,
      'desktop-file-validate',
      'SKIP',
      'tool not installed (desktop-file-utils); parsed keys instead',
    );
  const e = parseDesktop(text)['Desktop Entry'] ?? {};
  const required = [
    'Name',
    'GenericName',
    'Comment',
    'Exec',
    'Icon',
    'Terminal',
    'Type',
    'Categories',
    'StartupWMClass',
    'StartupNotify',
    'MimeType',
  ];
  const missing = required.filter((k) => !e[k]);
  record(
    artifact,
    'required keys',
    missing.length ? 'FAIL' : 'PASS',
    missing.length ? `missing ${missing.join(', ')}` : '',
  );
  record(artifact, `Icon=${ID}`, e.Icon === ID ? 'PASS' : 'FAIL', `found ${e.Icon}`);
  record(artifact, 'Type/Terminal', e.Type === 'Application' && e.Terminal === 'false' ? 'PASS' : 'FAIL');
  record(
    artifact,
    `StartupWMClass=${WM_CLASS} (${TAURI ? 'Tauri/GTK' : 'Electron'} X11 WM_CLASS)`,
    e.StartupWMClass === WM_CLASS ? 'PASS' : 'FAIL',
    `found ${e.StartupWMClass}`,
  );
  const mimes = (e.MimeType ?? '').split(';').filter(Boolean);
  const missingMime = identity.mimeTypes.filter((m) => !mimes.includes(m));
  record(
    artifact,
    'MimeType (backup + maybepile://)',
    missingMime.length ? 'FAIL' : 'PASS',
    missingMime.join(', '),
  );
  record(artifact, 'Exec has %U', /%U\b/.test(e.Exec ?? '') ? 'PASS' : 'FAIL', e.Exec);
  if (expectExecContains)
    record(
      artifact,
      `Exec runs ${expectExecContains}`,
      (e.Exec ?? '').includes(expectExecContains) ? 'PASS' : 'FAIL',
      e.Exec,
    );
}

function checkHicolor(artifact, hicolor) {
  const bad = [];
  for (const s of identity.iconSizes) {
    const p = join(hicolor, `${s}x${s}`, 'apps', `${ID}.png`);
    if (!existsSync(p)) {
      bad.push(`${s}: missing`);
      continue;
    }
    const d = pngSize(readFileSync(p));
    if (!d) bad.push(`${s}: not a PNG`);
    else if (d.width !== s || d.height !== s) bad.push(`${s}: is ${d.width}x${d.height}`);
  }
  record(
    artifact,
    `hicolor ${identity.iconSizes.join('/')} PNGs (valid, exact size)`,
    bad.length ? 'FAIL' : 'PASS',
    bad.join('; '),
  );
  return join(hicolor, 'scalable/apps', `${ID}.svg`);
}

function checkScripts(artifact, scripts) {
  for (const [name, text] of Object.entries(scripts)) {
    if (text === null) {
      record(artifact, `${name} script`, 'FAIL', 'missing');
      continue;
    }
    const need =
      name.includes('install') || name === 'postinst'
        ? ['update-desktop-database', 'gtk-update-icon-cache']
        : ['gtk-update-icon-cache'];
    const miss = need.filter((n) => !text.includes(n));
    record(artifact, `${name} refreshes caches`, miss.length ? 'FAIL' : 'PASS', miss.join(', '));
    const guarded = /hash gtk-update-icon-cache 2>\/dev\/null/.test(text);
    record(
      artifact,
      `${name} tolerates missing tools and exits 0`,
      guarded && /exit 0\s*$/.test(text.trimEnd()) ? 'PASS' : 'FAIL',
    );
    record(
      artifact,
      `${name} touches no per-user files`,
      /\$HOME|\.local\/share/.test(text) ? 'FAIL' : 'PASS',
    );
  }
}

/* ------------------------------------------------------------------ static source checks */

record('source', 'package.json name == identity id', pkg.name === ID ? 'PASS' : 'FAIL', pkg.name);
record(
  'source',
  'package.json desktopName == <id>.desktop (Wayland app_id)',
  pkg.desktopName === `${ID}.desktop` ? 'PASS' : 'FAIL',
  pkg.desktopName,
);
if (TAURI) {
  const conf = JSON.parse(readFileSync(join(root, 'src-tauri/tauri.linux.conf.json'), 'utf8'));
  record(
    'source',
    'tauri.linux.conf.json productName == identity id',
    conf.productName === ID ? 'PASS' : 'FAIL',
    conf.productName,
  );
} else {
  const mainSrc = readFileSync(join(root, 'src/main/main.ts'), 'utf8');
  record(
    'source',
    'main sets app.setDesktopName(DESKTOP_FILE) on Linux',
    /app\.setDesktopName\(DESKTOP_FILE\)/.test(mainSrc) ? 'PASS' : 'FAIL',
  );
  record('source', 'main keeps the BrowserWindow icon', /icon: iconPath/.test(mainSrc) ? 'PASS' : 'FAIL');
}

/* ------------------------------------------------------------------ artifacts */

const files = existsSync(DIR) ? readdirSync(DIR) : [];
const find = (re) => files.find((f) => re.test(f) && f.includes(VERSION));
const work = mkdtempSync(join(tmpdir(), 'mp-verify-'));

// deb
(() => {
  const f = find(/\.deb$/);
  if (!f) return record('deb', 'artifact present', 'SKIP', `no .deb for ${VERSION} in ${DIR}`);
  const out = join(work, 'deb');
  mkdirSync(out);
  if (!has('dpkg-deb')) return record('deb', 'unpack', 'SKIP', 'dpkg-deb not installed');
  const x = run('dpkg-deb', ['-x', join(DIR, f), out]);
  if (x.status !== 0) return record('deb', 'unpack', 'FAIL', x.stderr);
  const ctl = join(work, 'deb-ctl');
  run('dpkg-deb', ['-e', join(DIR, f), ctl]);
  record('deb', `unpack ${f}`, 'PASS');
  checkDesktop('deb', join(out, 'usr/share/applications', `${ID}.desktop`), {
    expectExecContains: EXEC,
  });
  const svg = checkHicolor('deb', join(out, 'usr/share/icons/hicolor'));
  record('deb', 'hicolor scalable SVG', existsSync(svg) ? 'PASS' : 'FAIL');
  const pm = join(out, 'usr/share/pixmaps', `${ID}.png`);
  const d = existsSync(pm) ? pngSize(readFileSync(pm)) : null;
  record(
    'deb',
    `/usr/share/pixmaps/${ID}.png fallback`,
    d ? 'PASS' : 'FAIL',
    d ? `${d.width}x${d.height}` : 'missing',
  );
  const rd = (n) => (existsSync(join(ctl, n)) ? readFileSync(join(ctl, n), 'utf8') : null);
  checkScripts('deb', { postinst: rd('postinst'), postrm: rd('postrm') });
})();

// rpm
(() => {
  const f = find(/\.rpm$/);
  if (!f) return record('rpm', 'artifact present', 'SKIP', `no .rpm for ${VERSION} in ${DIR}`);
  const out = join(work, 'rpm');
  mkdirSync(out);
  // rpm >= 4.17 payloads can exceed cpio's limits: prefer rpm2archive (tar), fall back to rpm2cpio | cpio.
  let x;
  if (has('rpm2archive')) {
    // The payload of the Electron rpm is >100 MB, past run()'s default 64 MiB buffer (ENOBUFS).
    const archive = run('rpm2archive', ['-'], {
      cwd: out,
      encoding: null,
      maxBuffer: PAYLOAD_MAX,
      input: readFileSync(join(DIR, f)),
    });
    x =
      archive.status === 0
        ? run('tar', ['-xzf', '-', '-C', out], {
            cwd: out,
            encoding: 'utf8',
            input: archive.stdout,
            maxBuffer: PAYLOAD_MAX,
          })
        : archive;
  } else if (has('rpm2cpio') && has('cpio')) {
    const payload = run('rpm2cpio', [join(DIR, f)], { cwd: out, encoding: null, maxBuffer: PAYLOAD_MAX });
    x =
      payload.status === 0
        ? run('cpio', ['-idm', '--quiet'], { cwd: out, encoding: 'utf8', input: payload.stdout })
        : payload;
  } else return record('rpm', 'unpack', 'SKIP', 'rpm2archive / rpm2cpio+cpio not installed');
  if (x.status !== 0)
    return record(
      'rpm',
      'unpack',
      'FAIL',
      typeof x.stderr === 'string' ? x.stderr : (x.stderr?.toString() ?? 'unpack failed'),
    );
  record('rpm', `unpack ${f}`, 'PASS');
  checkDesktop('rpm', join(out, 'usr/share/applications', `${ID}.desktop`), {
    expectExecContains: EXEC,
  });
  const svg = checkHicolor('rpm', join(out, 'usr/share/icons/hicolor'));
  record('rpm', 'hicolor scalable SVG', existsSync(svg) ? 'PASS' : 'FAIL');
  record(
    'rpm',
    `/usr/share/pixmaps/${ID}.png fallback`,
    existsSync(join(out, 'usr/share/pixmaps', `${ID}.png`)) ? 'PASS' : 'FAIL',
  );
  if (has('rpm')) {
    const s = run('rpm', ['-qp', '--scripts', join(DIR, f)]).stdout;
    const post = /postinstall scriptlet[^\n]*\n([\s\S]*?)(?=\n\S+ scriptlet|$)/.exec(s)?.[1] ?? null;
    const postun = /postuninstall scriptlet[^\n]*\n([\s\S]*?)(?=\n\S+ scriptlet|$)/.exec(s)?.[1] ?? null;
    checkScripts('rpm', { 'post-install': post, 'post-uninstall': postun });
  } else record('rpm', 'scriptlets', 'SKIP', 'rpm not installed');
})();

// AppImage
(() => {
  const f = find(/\.AppImage$/);
  if (!f) return record('AppImage', 'artifact present', 'SKIP', `no .AppImage for ${VERSION} in ${DIR}`);
  if (process.platform !== 'linux')
    return record('AppImage', 'extract', 'SKIP', 'needs Linux to run --appimage-extract');
  const out = join(work, 'appimage');
  mkdirSync(out);
  const copy = join(out, 'a.AppImage');
  copyFileSync(join(DIR, f), copy);
  chmodSync(copy, 0o755);
  const x = run(copy, ['--appimage-extract'], {
    cwd: out,
    env: { ...process.env, APPIMAGE_EXTRACT_AND_RUN: '1' },
  });
  const sq = join(out, 'squashfs-root');
  if (!existsSync(sq)) return record('AppImage', 'extract', 'FAIL', x.stderr?.slice(0, 300));
  record('AppImage', `extract ${f}`, 'PASS');
  checkDesktop('AppImage', join(sq, `${ID}.desktop`), {});
  const dir = join(sq, '.DirIcon');
  let d = null;
  try {
    d = pngSize(readFileSync(dir));
  } catch {
    /* missing */
  }
  record('AppImage', '.DirIcon is a PNG', d ? 'PASS' : 'FAIL', d ? `${d.width}x${d.height}` : 'missing');
  checkHicolor('AppImage', join(sq, 'usr/share/icons/hicolor'));
  const ex = join(sq, 'usr/share/icons/hicolor');
  record('AppImage', 'hicolor tree at AppDir', existsSync(ex) ? 'PASS' : 'FAIL');
  if (TAURI) return; // "Add to application menu" reads icons from app.asar (Electron only).
  const asar = join(sq, 'resources/app.asar');
  record(
    'AppImage',
    'app.asar contains icons for "Add to application menu"',
    existsSync(asar) && readFileSync(asar).includes(Buffer.from('build/icons')) ? 'PASS' : 'FAIL',
  );
})();

// tar.gz
(() => {
  const f = find(/\.tar\.gz$/);
  if (!f) return record('tar.gz', 'artifact present', 'SKIP', `no .tar.gz for ${VERSION} in ${DIR}`);
  const out = join(work, 'tar');
  mkdirSync(out);
  const x = run('tar', ['-xzf', join(DIR, f), '-C', out]);
  if (x.status !== 0) return record('tar.gz', 'unpack', 'FAIL', x.stderr);
  const top = readdirSync(out)
    .map((n) => join(out, n))
    .find((p) => statSync(p).isDirectory());
  if (!top) return record('tar.gz', 'unpack', 'FAIL', 'no folder');
  record('tar.gz', `unpack ${f}`, 'PASS');
  const script = join(top, 'install-desktop-entry.sh');
  record(
    'tar.gz',
    'install-desktop-entry.sh present and executable',
    existsSync(script) && (statSync(script).mode & 0o111) !== 0 ? 'PASS' : 'FAIL',
  );
  const bad = identity.iconSizes.filter((s) => {
    const p = join(top, 'icons', `${s}x${s}.png`);
    const d = existsSync(p) ? pngSize(readFileSync(p)) : null;
    return !d || d.width !== s;
  });
  record('tar.gz', 'icons/<size>x<size>.png shipped', bad.length ? 'FAIL' : 'PASS', bad.join(','));
  if (process.platform === 'linux' && existsSync(script)) {
    // Run the user-level installer against a throwaway HOME, then remove again.
    const home = join(work, 'home');
    mkdirSync(home);
    const env = { ...process.env, HOME: home, XDG_DATA_HOME: join(home, 'share') };
    const a = run('sh', [script], { env });
    const entry = join(home, 'share/applications', `${ID}.desktop`);
    if (a.status === 0 && existsSync(entry)) {
      record('tar.gz', 'install-desktop-entry.sh writes a user entry', 'PASS');
      checkDesktop('tar.gz (user entry)', entry, { expectExecContains: `/${ID}"` });
      checkHicolor('tar.gz (user entry)', join(home, 'share/icons/hicolor'));
    } else record('tar.gz', 'install-desktop-entry.sh writes a user entry', 'FAIL', a.stderr);
    const r = run('sh', [script, '--remove'], { env });
    record(
      'tar.gz',
      'install-desktop-entry.sh --remove cleans up',
      r.status === 0 && !existsSync(entry) ? 'PASS' : 'FAIL',
    );
  } else
    record(
      'tar.gz',
      'run install-desktop-entry.sh',
      'SKIP',
      existsSync(script) ? 'needs Linux' : 'script not shipped',
    );
})();

rmSync(work, { recursive: true, force: true });
const fail = results.filter((r) => r.status === 'FAIL').length;
const skip = results.filter((r) => r.status === 'SKIP').length;
const pass = results.filter((r) => r.status === 'PASS').length;
console.log(
  `\n${pass} passed, ${fail} failed, ${skip} skipped${STRICT && skip ? ' (strict: skips count as failures)' : ''}`,
);
process.exit(fail > 0 || (STRICT && skip > 0) ? 1 : 0);

// Maybe Pile packaging (electron-builder 26). See docs/packaging.md and docs/linux-integration.md.
// JS (not YAML) so every Linux name is DERIVED from src/shared/app-identity.json and cannot drift:
// executable, .desktop file name, Icon=, hicolor/pixmaps file names and StartupWMClass.
const path = require('node:path');
const identity = require('./src/shared/app-identity.json');
const pkg = require('./package.json');

const ID = identity.id;
if (pkg.name !== ID) throw new Error(`package.json name (${pkg.name}) must equal app-identity id (${ID})`);
if (pkg.desktopName !== `${ID}.desktop`)
  throw new Error(
    `package.json desktopName must be "${ID}.desktop" (Wayland app_id), got ${pkg.desktopName}`,
  );

const abs = (p) => path.resolve(__dirname, p);
/** Extra files installed by deb/rpm (fpm "source=dest" mappings). */
const linuxSystemFiles = [
  // Fallback for simple launchers that only look in /usr/share/pixmaps.
  `${abs('build/icons/256x256.png')}=/usr/share/pixmaps/${ID}.png`,
  `${abs(`build/${ID}.svg`)}=/usr/share/icons/hicolor/scalable/apps/${ID}.svg`,
];

/** @type {import('electron-builder').Configuration} */
module.exports = {
  appId: identity.appId,
  productName: identity.productName,
  copyright: 'Copyright © 2026 Maybe Pile contributors',
  directories: { output: 'release', buildResources: 'build' },
  // Everything is bundled by esbuild/Vite into dist/, so the app ships no node_modules.
  files: [
    'dist/**/*',
    '!dist/**/*.map',
    'build/icon.png',
    'build/icons/*.png',
    `build/${ID}.svg`,
    'package.json',
  ],
  asar: true,
  // 2.5: the bundled fonts are SIL OFL 1.1, which asks that the license travel with them.
  extraResources: [
    { from: 'src/renderer/assets/fonts', to: 'licenses/fonts', filter: ['*.txt'] },
    { from: 'THIRD_PARTY_LICENSES.md', to: 'licenses/THIRD_PARTY_LICENSES.md' },
  ],
  // 2.1: notification clicks / silent snooze+mute actions (strict allowlist: docs/security.md "Protocol").
  protocols: [{ name: identity.productName, schemes: ['maybepile'] }],
  fileAssociations: [
    {
      ext: 'mpbackup',
      name: 'Maybe Pile Backup',
      description: 'Maybe Pile full backup',
      mimeType: 'application/x-maybepile-backup',
      role: 'Viewer',
      icon: 'build/icon.png',
    },
  ],

  win: {
    target: ['nsis', 'portable'],
    icon: 'build/icon.png',
    // Code signing is configured through CSC_LINK / CSC_KEY_PASSWORD env vars in CI; unsigned locally.
  },
  nsis: {
    oneClick: false,
    perMachine: false,
    allowElevation: true,
    allowToChangeInstallationDirectory: true,
    // Shortcuts are created by our own page (build/installer.nsh) so the user can opt out of each.
    createDesktopShortcut: false,
    createStartMenuShortcut: false,
    shortcutName: identity.productName,
    include: 'build/installer.nsh',
    deleteAppDataOnUninstall: false,
    artifactName: 'Maybe-Pile-Setup-${version}.${ext}',
    uninstallDisplayName: identity.productName,
  },
  portable: { artifactName: 'Maybe-Pile-Portable-${version}.${ext}' },

  mac: {
    category: 'public.app-category.entertainment',
    icon: 'build/icon.png',
    target: [
      { target: 'dmg', arch: ['x64', 'arm64'] },
      { target: 'zip', arch: ['x64', 'arm64'] },
    ],
    hardenedRuntime: true,
    gatekeeperAssess: false,
    entitlements: 'build/entitlements.mac.plist',
    entitlementsInherit: 'build/entitlements.mac.plist',
    notarize: false,
  },
  dmg: { artifactName: 'Maybe-Pile-${version}-${arch}.${ext}' },

  linux: {
    target: ['AppImage', 'deb', 'rpm', 'tar.gz'],
    // A directory of <size>x<size>.png files: one hicolor size each (2.1.1 shipped only 1024x1024).
    icon: 'build/icons',
    executableName: ID,
    // Use package.json desktopName for the .desktop file name (Wayland app_id match).
    syncDesktopName: true,
    maintainer: 'Maybe Pile contributors <83544754+OkuuCrow@users.noreply.github.com>',
    vendor: identity.productName,
    artifactName: 'Maybe-Pile-${version}-${arch}.${ext}',
    category: identity.categories[identity.categories.length - 1],
    synopsis: 'A local-first backlog for movies, shows, games and books',
    description:
      'Someday, maybe. Now organized. Track what you want to watch, play and read — offline, private, portable.',
    desktop: {
      entry: {
        Name: identity.productName,
        GenericName: identity.genericName,
        Comment: identity.comment,
        Icon: ID,
        Categories: `${identity.categories.join(';')};`,
        Keywords: `${identity.keywords.join(';')};`,
        // Electron sets the X11 WM_CLASS class to the app name (productName); Wayland uses desktopName.
        StartupWMClass: identity.productName,
        StartupNotify: 'true',
        MimeType: `${identity.mimeTypes.join(';')};`,
      },
    },
    // tar.gz has no installer: ship a user-level menu-entry script and the icon set next to the binary.
    extraFiles: [
      { from: 'build/linux/install-desktop-entry.sh', to: 'install-desktop-entry.sh' },
      { from: 'build/icons', to: 'icons', filter: ['*.png', '!1024x1024.png'] },
      { from: `build/${ID}.svg`, to: `icons/${ID}.svg` },
    ],
  },
  appImage: { artifactName: 'Maybe-Pile-${version}-${arch}.${ext}' },
  deb: {
    // libsecret enables OS-encrypted API key storage (safeStorage); without it keys fall back to plaintext with a warning.
    depends: [
      'libgtk-3-0',
      'libnss3',
      'libxss1',
      'libxtst6',
      'xdg-utils',
      'libatspi2.0-0',
      'libuuid1',
      'libsecret-1-0',
    ],
    afterInstall: 'build/linux/after-install.tpl',
    afterRemove: 'build/linux/after-remove.tpl',
    fpm: linuxSystemFiles,
  },
  rpm: {
    depends: ['gtk3', 'nss', 'libXScrnSaver', 'libXtst', 'xdg-utils', 'at-spi2-core', 'libuuid', 'libsecret'],
    afterInstall: 'build/linux/after-install.tpl',
    afterRemove: 'build/linux/after-remove.tpl',
    fpm: linuxSystemFiles,
  },
};

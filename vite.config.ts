import { resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// Renderer build. Output is served by the app:// protocol in main with a strict CSP.
// MP_COMPAT=1 adds the webview compatibility probe page (compat.html, Part 3) — never
// in release builds, so axe-core and the probe are not shipped.
const compat = process.env['MP_COMPAT'] === '1';

export default defineConfig({
  root: 'src/renderer',
  base: './',
  plugins: [react()],
  build: {
    outDir: '../../dist/renderer',
    emptyOutDir: true,
    sourcemap: true,
    target: 'chrome130',
    // Keep everything as files (CSP forbids inline scripts/styles and data: scripts).
    assetsInlineLimit: 0,
    modulePreload: { polyfill: false },
    ...(compat
      ? {
          rollupOptions: {
            input: {
              main: resolve(import.meta.dirname, 'src/renderer/index.html'),
              compat: resolve(import.meta.dirname, 'src/renderer/compat.html'),
            },
          },
        }
      : {}),
  },
  server: { port: 5173, strictPort: true },
});

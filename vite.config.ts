import { defineConfig } from 'vite';
import { resolveConfig } from './scripts/lib/config.ts';
import { devPages } from './scripts/lib/dev-pages.ts';
import { licenseBanner } from './scripts/lib/license-banner.ts';

const cfg = resolveConfig(process.env);

export default defineConfig({
  base: cfg.base,
  // mpa: без SPA-фолбэка — неизвестный адрес даёт 404, как на GitHub Pages.
  appType: 'mpa',
  publicDir: 'public',
  server: { port: 5173 },
  preview: { port: 4173 },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    // Бандлы — в dist/static/, чтобы не смешивать с dist/assets/ (фото, модель, шрифты).
    assetsDir: 'static',
    manifest: true,
    // Л1 (исследователь): тексты лицензий всех бандлируемых пакетов — в dist/licenses/third-party.md
    license: { fileName: 'licenses/third-party.md' },
    rollupOptions: {
      input: 'src/main.ts',
      // Л1: уведомления о правах (MIT, GSAP) в начале каждого чанка — после минификации
      output: { postBanner: (chunk) => licenseBanner(chunk.moduleIds) },
    },
  },
  plugins: [devPages(cfg)],
});

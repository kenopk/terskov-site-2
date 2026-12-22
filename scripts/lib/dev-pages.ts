/**
 * Vite-плагин для `npm run dev`: отдаёт те же страницы, что пререндер, на лету
 * (рендер через ssrLoadModule — правки src/render и content видны без перезапуска).
 */
import { createReadStream, existsSync, statSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import type { Plugin } from 'vite';
import type { BuildConfig } from './config.ts';

const TYPES: Record<string, string> = {
  '.avif': 'image/avif', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png',
  '.glb': 'model/gltf-binary', '.gltf': 'model/gltf+json', '.bin': 'application/octet-stream',
  '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf', '.otf': 'font/otf', '.json': 'application/json', '.pdf': 'application/pdf',
};

export function devPages(cfg: BuildConfig, root = process.cwd()): Plugin {
  return {
    name: 'site:dev-pages',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const path = decodeURIComponent((req.url ?? '/').split('?')[0]!);
        if (!path.startsWith(cfg.base)) return next();
        const rel = path.slice(cfg.base.length);

        // Статика сайта: assets/field/* — из .generated, прочее assets/* — из исходников.
        if (rel.startsWith('assets/')) {
          const sub = normalize(rel.slice('assets/'.length));
          if (sub.startsWith('..')) return next();
          const candidates = [join(root, '.generated', sub), join(root, 'assets', sub)];
          // файлы из папки проекта: assets/projects/<slug>/x → content/projects/<slug>/x (как в сборке)
          if (sub.startsWith('projects/')) candidates.push(join(root, 'content', sub));
          const file = candidates.find((f) => existsSync(f) && statSync(f).isFile());
          if (!file) return next();
          res.setHeader('Content-Type', TYPES[extname(file)] ?? 'application/octet-stream');
          createReadStream(file).pipe(res);
          return;
        }

        try {
          const pages = (await server.ssrLoadModule('/src/render/pages.ts')) as typeof import('../../src/render/pages.ts');
          const routes = (await server.ssrLoadModule('/src/shared/routes.ts')) as typeof import('../../src/shared/routes.ts');
          const parsed = routes.parsePath(path, cfg.base);
          const isRoot = rel === '' || rel === 'index.html';
          if (!parsed && !isRoot && rel !== '404.html') return next();

          const { readContent } = (await server.ssrLoadModule('/scripts/lib/content-fs.ts')) as typeof import('./content-fs.ts');
          const content = readContent(root);
          // dev: постер неба и рендеры дрона — прямо из assets/ (без производных)
          const bg = content.site.background;
          const poster = bg.mode === 'procedural' && existsSync(join(root, bg.poster)) ? { src: cfg.base + bg.poster } : null;
          const r = (f: string) => ({ src: `${cfg.base}assets/models/renders/${f}` });
          const stills = existsSync(join(root, 'assets/models/renders/vtol-hero.png')) ? { hero: r('vtol-hero.png'), close: r('vtol-close.png') } : null;
          // витрина: модели и рендеры прямо из исходников (без WebP и копирования)
          const { projectMedia } = (await server.ssrLoadModule('/scripts/lib/project-media.ts')) as typeof import('./project-media.ts');
          const exhibits = await projectMedia(content, { root, outDir: null, base: cfg.base, preview: false, warn: () => {} });
          // документы об образовании: миниатюра, страница и PDF — прямо из assets/certificates (без производных)
          const certDir = `${cfg.base}assets/certificates/`;
          const certificates = Object.fromEntries(content.certificates.map((c) => [c.slug, {
            thumb: { src: `${certDir}${c.slug}-thumb.webp`, width: 64, height: 45 },
            page: { src: `${certDir}${c.slug}-p1.webp` },
            pdf: `${certDir}${c.slug}.pdf`,
          }]));
          const ctx: import('../../src/render/pages.ts').RenderContext = {
            content, config: cfg, lang: parsed?.lang ?? 'ru', route: parsed?.route ?? 'home',
            assets: { scripts: [`${cfg.base}src/main.ts`], styles: [], poster, stills, exhibits, certificates },
          };
          const html = isRoot ? pages.renderRootIndex(ctx) : parsed ? pages.renderPage(ctx) : pages.render404(ctx);
          res.setHeader('Content-Type', 'text/html; charset=utf-8');
          res.end(await server.transformIndexHtml(path, html));
        } catch (e) {
          res.statusCode = 500;
          res.setHeader('Content-Type', 'text/plain; charset=utf-8');
          res.end(String((e as Error).message ?? e));
        }
      });
    },
  };
}

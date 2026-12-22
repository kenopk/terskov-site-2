/**
 * Сборка сайта в двух режимах:
 *  - full    (npm run build)          → dist/: ru/en × главная, все проекты, авторы; корень, 404, sitemap, robots, PDF;
 *  - preview (npm run build:preview)  → dist-preview/: одна страница index.html (русская главная) для артефакта
 *    claude.ai: все пути относительные (./…), без внешних запросов, без AVIF (claude.ai его не проверяет),
 *    без PDF и загрузок, без service worker.
 * Порядок: контент → шаг сборки сцены (если есть) → фон → vite (JS/CSS/шрифты) → рендеры дрона (WebP) → модели → HTML.
 */
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, relative } from 'node:path';
import { pathToFileURL } from 'node:url';
import sharp from 'sharp';
import { build as viteBuild } from 'vite';
import type { Content } from '../../src/content/content.ts';
import { LANGS } from '../../src/content/schema.ts';
import { type ImageRef, LICENSE_FILES, type RenderContext, render404, renderPage, renderRobots, renderRootIndex, renderSitemap } from '../../src/render/pages.ts';
import { ROUTES, routePath } from '../../src/shared/routes.ts';
import { renderStyledResume } from '../resume/resume.ts';
import { MESHOPT_LICENSE } from './license-banner.ts';
import { type BuildConfig, resolveConfig } from './config.ts';
import { readContent } from './content-fs.ts';
import { generateImages, srcset } from './images.ts';
import { previewDroneModel, projectMedia } from './project-media.ts';
import { certificateAssets } from './certificates.ts';

export type BuildMode = 'full' | 'preview';

export interface BuildResult {
  outDir: string;
  /** Вес первой загрузки до модели: HTML + JS + CSS + шрифты + постер (без сжатия), байт */
  beforeModel: number;
  total: number;
  files: number;
}

const write = (file: string, body: string) => {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, body);
};

export function dirSize(dir: string): { bytes: number; files: number } {
  let bytes = 0;
  let files = 0;
  for (const d of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, d.name);
    if (d.isDirectory()) {
      const s = dirSize(p);
      bytes += s.bytes;
      files += s.files;
    } else {
      bytes += statSync(p).size;
      files++;
    }
  }
  return { bytes, files };
}

/**
 * Тексты лицензий в dist/licenses/ (заявки исследователя Л1, Л2): OFL шрифтов (каждая копия шрифта — с текстом
 * лицензии) и сводка сторонних пакетов, которую пишет Vite (build.license). Нет сводки — ошибка сборки.
 */
export function copyLicenses(root: string, outDir: string) {
  const dir = join(outDir, 'licenses');
  mkdirSync(dir, { recursive: true });
  for (const f of LICENSE_FILES) {
    if (f === 'third-party.md') continue;
    cpSync(join(root, 'assets/fonts', f), join(dir, f));
  }
  const tp = join(dir, 'third-party.md');
  if (!existsSync(tp)) throw new Error('vite: нет licenses/third-party.md (build.license в vite.config.ts)');
  const text = readFileSync(tp, 'utf8');
  if (!text.includes('meshoptimizer')) writeFileSync(tp, `${text.trimEnd()}\n${MESHOPT_LICENSE}`);
}

/** Шаг сборки сцены (зона сцены): scripts/scene/build.ts → export default (root) => Promise<void>. */
async function runSceneBuild(root: string, log: (s: string) => void) {
  const file = join(root, 'scripts/scene/build.ts');
  if (!existsSync(file)) return;
  const mod = (await import(pathToFileURL(file).href)) as { default?: (root: string) => unknown };
  if (typeof mod.default === 'function') {
    await mod.default(root);
    log('✔ сцена: шаг сборки scripts/scene/build.ts');
  }
}

/**
 * Постер неба (статичный кадр сцены, R25): файлы assets/images/sky/sky-<w>.<ext> или sky-<w>x<h>.<ext>
 * (так их пишет scripts/scene/render-fallback.mjs). Горизонтальные — srcset по ширине, вертикальный
 * (h > w) — отдельный источник для портретной ориентации. Главный — background.poster, если он есть,
 * иначе самый широкий горизонтальный. Пресеты других секций (sky-…-contacts) не берём. AVIF в превью не кладём.
 */
export function skyPoster(root: string, content: Content, outDir: string, base: string, preview: boolean): ImageRef | null {
  const bg = content.site.background;
  if (bg.mode !== 'procedural') return null;
  const dir = join(root, dirname(bg.poster));
  if (!existsSync(dir)) return null;
  const relDir = relative(root, dir).split('\\').join('/');
  const found = readdirSync(dir)
    .map((f) => ({ f, m: /^sky-(\d+)(?:x(\d+))?\.(webp|jpe?g|png)$/i.exec(f) }))
    .filter((x) => x.m)
    .map((x) => ({ file: x.f, w: Number(x.m![1]), h: x.m![2] ? Number(x.m![2]) : 0, ext: x.m![3]!.toLowerCase() }));
  const pick = (list: typeof found) => {
    const best = new Map<string, (typeof found)[number]>();
    for (const x of list) {
      const key = `${x.w}x${x.h}`;
      const prev = best.get(key);
      if (!prev || (x.ext === 'webp' && prev.ext !== 'webp')) best.set(key, x);
    }
    return [...best.values()].sort((a, b) => a.w - b.w);
  };
  const land = pick(found.filter((x) => !x.h || x.w >= x.h));
  const port = pick(found.filter((x) => x.h > x.w));
  const mainName = basename(bg.poster);
  const main = found.find((x) => x.file === mainName) ?? land[land.length - 1];
  if (!main) return null;
  const used = new Set([main, ...land, ...port.slice(-1)]);
  mkdirSync(join(outDir, relDir), { recursive: true });
  for (const x of used) {
    if (preview && x.ext === 'avif') continue;
    cpSync(join(dir, x.file), join(outDir, relDir, x.file));
  }
  const url = (x: (typeof found)[number]) => `${base}${relDir}/${x.file}`;
  return {
    src: url(main),
    srcset: land.length > 1 ? land.map((x) => `${url(x)} ${x.w}w`).join(', ') : undefined,
    width: main.w || undefined,
    height: main.h || undefined,
    portrait: port.length ? url(port[port.length - 1]!) : undefined,
  };
}

/** Фото фона (background.mode = image): производные без AVIF в превью. */
async function photoPoster(root: string, content: Content, outDir: string, base: string, preview: boolean): Promise<ImageRef | null> {
  const bg = content.site.background;
  if (bg.mode !== 'image') return null;
  const m = await generateImages(join(root, bg.src), join(root, '.generated/field'));
  mkdirSync(join(outDir, 'assets/field'), { recursive: true });
  const formats = preview ? (['webp', 'jpeg'] as const) : (['avif', 'webp', 'jpeg'] as const);
  for (const f of formats) for (const x of m.files[f]) cpSync(join(root, '.generated/field', x.file), join(outDir, 'assets/field', x.file));
  const largest = m.files.jpeg[m.files.jpeg.length - 1]!;
  return { src: `${base}assets/field/${largest.file}`, srcset: srcset(m, 'webp', `${base}assets/field/`), width: largest.width, height: largest.height };
}

/** Статичные рендеры дрона для запасного режима: PNG 3D → WebP (кэш в .generated/stills). */
async function droneStills(root: string, outDir: string, base: string): Promise<RenderContext['assets']['stills']> {
  const src = join(root, 'assets/models/renders');
  const want = { hero: ['vtol-hero.png', 1000], close: ['vtol-close.png', 1400] } as const;
  if (!existsSync(join(src, want.hero[0])) || !existsSync(join(src, want.close[0]))) return null;
  const cache = join(root, '.generated/stills');
  mkdirSync(cache, { recursive: true });
  mkdirSync(join(outDir, 'assets/models/renders'), { recursive: true });
  const out = {} as Record<'hero' | 'close', ImageRef>;
  for (const [key, [file, width]] of Object.entries(want) as Array<['hero' | 'close', readonly [string, number]]>) {
    const name = file.replace(/\.png$/, '.webp');
    const from = join(src, file);
    const cached = join(cache, name);
    if (!existsSync(cached) || statSync(cached).mtimeMs < statSync(from).mtimeMs) {
      await sharp(from).resize({ width, withoutEnlargement: true }).webp({ quality: 82, alphaQuality: 90 }).toFile(cached);
    }
    const meta = await sharp(cached).metadata();
    cpSync(cached, join(outDir, 'assets/models/renders', name));
    out[key] = { src: `${base}assets/models/renders/${name}`, width: meta.width, height: meta.height };
  }
  return out;
}

/**
 * Модели: всё из assets/models, кроме archive/ и исходных PNG-рендеров дрона и проектов (3Д-ФС1, 3Д-ФС2;
 * рендеры идут в WebP отдельно). В превью .glb/.gltf/.bin не копируем: модели пишутся как *.gltf.json.
 */
export function copyModels(root: string, outDir: string, preview = false) {
  const from = join(root, 'assets/models');
  if (!existsSync(from)) return;
  cpSync(from, join(outDir, 'assets/models'), {
    recursive: true,
    filter: (s) => {
      const rel = relative(from, s).split('\\').join('/');
      if (rel === 'archive' || rel.startsWith('archive/')) return false;
      if (/^(renders|projects)\/.+\.(png|jpe?g)$/i.test(rel)) return false;
      if (preview && /\.(glb|gltf|bin)$/i.test(rel)) return false;
      return true;
    },
  });
}

export async function buildSite(opts: { root?: string; mode: BuildMode; env?: Record<string, string | undefined>; log?: (s: string) => void }): Promise<BuildResult> {
  const root = opts.root ?? process.cwd();
  const log = opts.log ?? console.log;
  const preview = opts.mode === 'preview';
  const outDir = join(root, preview ? 'dist-preview' : 'dist');
  const config: BuildConfig = preview
    ? { base: './', siteUrl: './' }
    : resolveConfig(opts.env ?? process.env);
  log(`▸ ${opts.mode}: base=${config.base}  siteUrl=${config.siteUrl}`);

  const source = readContent(root);
  log(`✔ контент: ${source.projects.length} проектов, фон: ${source.site.background.mode}`);
  await runSceneBuild(root, log);

  // vite: JS/CSS/шрифты в static/ (outDir очищается)
  await viteBuild({
    root,
    configFile: join(root, 'vite.config.ts'),
    logLevel: 'warn',
    base: config.base,
    build: { outDir, emptyOutDir: true, assetsDir: 'static', manifest: true },
  });
  const manifest = JSON.parse(readFileSync(join(outDir, '.vite/manifest.json'), 'utf8')) as Record<string, { file: string; css?: string[]; assets?: string[] }>;
  const entry = manifest['src/main.ts'];
  if (!entry) throw new Error('vite: в манифесте нет src/main.ts');
  rmSync(join(outDir, '.vite'), { recursive: true, force: true });
  copyLicenses(root, outDir);
  log(`✔ лицензии: ${LICENSE_FILES.map((f) => `licenses/${f}`).join(', ')}`);

  // Превью: модель дрона — встроенный glTF JSON (артефакт claude.ai не отдаёт .glb)
  const content: Content = preview
    ? { ...source, drone: { ...source.drone, model: { ...source.drone.model, src: previewDroneModel(root, outDir, source.drone.model.src) } } }
    : source;
  const poster = skyPoster(root, content, outDir, config.base, preview) ?? (await photoPoster(root, content, outDir, config.base, preview));
  log(poster ? `✔ фон: постер ${poster.src}` : '✔ фон: постера нет — CSS-градиент неба (сцена нарисует небо)');
  const stills = await droneStills(root, outDir, config.base);
  copyModels(root, outDir, preview);
  if (!existsSync(join(root, source.drone.model.src))) log(`! ${source.drone.model.src} не найден — сцена должна это пережить`);
  const exhibits = await projectMedia(content, { root, outDir, base: config.base, preview, warn: log });
  const withModel = Object.values(exhibits).filter((x) => x.model).length;
  log(`✔ витрина: ${Object.keys(exhibits).length} проектов с моделью в project.json, файлов моделей: ${withModel}${preview ? ' (как .gltf.json)' : ''}`);

  const certificates = await certificateAssets(content, { root, outDir, base: config.base, preview, warn: log });
  log(`✔ документы об образовании: ${Object.keys(certificates).length} из ${content.certificates.length}${preview ? ' (без PDF)' : ', PDF — по кнопке «Открыть PDF»'}`);

  // preload: OpenGost Type B (основной шрифт надписей, концепт v3.1 §3); Commissioner и Type A — по CSS
  const fonts = (entry.assets ?? []).filter((a) => /OpenGostTypeB-Regular.*\.ttf$/.test(basename(a)));
  const assets: RenderContext['assets'] = {
    scripts: [config.base + entry.file],
    styles: (entry.css ?? []).map((c) => config.base + c),
    preload: fonts.map((f) => ({ href: config.base + f, as: 'font' as const, type: 'font/ttf' })),
    poster,
    stills,
    exhibits,
    certificates,
  };
  const ctx: RenderContext = { content, config, assets, lang: 'ru', route: 'home', preview };

  if (preview) {
    write(join(outDir, 'index.html'), renderPage(ctx));
    log('✔ HTML: index.html (русская главная, RU/EN внутри страницы)');
  } else {
    for (const lang of LANGS) {
      for (const route of ROUTES) {
        const rel = routePath(lang, route, config.base).slice(config.base.length);
        write(join(outDir, rel, 'index.html'), renderPage({ ...ctx, lang, route }));
      }
    }
    write(join(outDir, 'index.html'), renderRootIndex(ctx));
    write(join(outDir, '404.html'), render404(ctx));
    write(join(outDir, 'sitemap.xml'), renderSitemap(config));
    write(join(outDir, 'robots.txt'), renderRobots(config));
    write(join(outDir, '.nojekyll'), '');
    log('✔ HTML: ru/en × главная, проекты, авторы + корень, 404, sitemap, robots');
    // PDF-резюме в стиле сайта (R39): scripts/resume/resume.ts. Портрет владельца берётся готовым
    // (assets/images/owner/portrait.png) и попадает ТОЛЬКО в PDF — в dist/assets его нет.
    for (const lang of LANGS) await renderStyledResume({ root, lang, outFile: join(outDir, `resume-${lang}.pdf`), siteUrl: config.siteUrl });
    log('✔ PDF: resume-ru.pdf, resume-en.pdf (стиль сайта)');
  }

  // Вес до загрузки модели (ТЗ ≤ 1,5 МБ): HTML главной + все JS/CSS/шрифты из static/ (включая чанк сцены) + постер
  const html = statSync(join(outDir, preview ? 'index.html' : 'ru/index.html')).size;
  const staticBytes = dirSize(join(outDir, 'static')).bytes;
  const posterBytes = poster ? statSync(join(outDir, poster.src.slice(config.base.length))).size : 0; // для десктопа
  const beforeModel = html + staticBytes + posterBytes;
  const { bytes: total, files } = dirSize(outDir);
  log(`✔ ${relative(root, outDir)}: ${(total / 1024).toFixed(0)} КБ, ${files} файлов; главная до модели ≈ ${(beforeModel / 1024).toFixed(0)} КБ (без сжатия)`);
  return { outDir, beforeModel, total, files };
}

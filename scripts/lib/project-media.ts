/**
 * Модели и запасные кадры витрины проектов (R29/R30) для сборки:
 *  - проверяет, что файл модели есть (нет — предупреждение «файл: поле — что делать», не ошибка:
 *    временные модели 3D-дизайнер кладёт параллельно; витрина тогда покажет запасной кадр/заглушку);
 *  - копирует файлы из папки проекта (content/projects/<slug>/…) в assets/projects/<slug>/;
 *  - в превью-сборке переводит модель в встроенный glTF JSON (*.gltf.json) — артефакт не отдаёт .glb;
 *  - рендеры render-hero/render-exploded/render-action (PNG) → WebP 1200 px (кэш .generated/exhibits) с размерами — без CLS;
 *    render-action необязателен (кадр «действия устройства», есть не у всех моделей) — без предупреждения.
 */
import { cpSync, existsSync, mkdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import sharp from 'sharp';
import type { Content } from '../../src/content/content.ts';
import type { ProjectFile } from '../../src/content/projects.ts';
import type { ExhibitAssets, ImageRef } from '../../src/render/pages.ts';
import { previewModelPath, toEmbeddedGltf } from './gltf.ts';

export interface MediaOptions {
  root: string;
  /** null — dev-сервер: ничего не копируем, ссылки на исходники */
  outDir: string | null;
  base: string;
  preview: boolean;
  warn?: (s: string) => void;
}

const RENDER_WIDTH = 1200;

async function still(o: MediaOptions, slug: string, kind: 'hero' | 'exploded' | 'action', f: ProjectFile): Promise<ImageRef | undefined> {
  const src = join(o.root, f.file);
  if (!existsSync(src)) return undefined;
  if (!o.outDir) {
    const meta = await sharp(src).metadata();
    return { src: o.base + f.path, width: meta.width, height: meta.height };
  }
  const outPath = f.path.replace(/\.(png|jpe?g|webp)$/i, '.webp');
  const cache = join(o.root, '.generated/exhibits', slug, `${kind}.webp`);
  mkdirSync(dirname(cache), { recursive: true });
  if (!existsSync(cache) || statSync(cache).mtimeMs < statSync(src).mtimeMs) {
    await sharp(src).resize({ width: RENDER_WIDTH, withoutEnlargement: true }).webp({ quality: 82, alphaQuality: 90 }).toFile(cache);
  }
  const meta = await sharp(cache).metadata();
  mkdirSync(dirname(join(o.outDir, outPath)), { recursive: true });
  cpSync(cache, join(o.outDir, outPath));
  return { src: o.base + outPath, width: meta.width, height: meta.height };
}

/** Ширины обложек ленты «Все проекты» (R41): 640 и 960 (DPR ≥ 1,5) */
export const RIBBON_WIDTHS = [640, 960] as const;

/** Обложка ленты: render-hero → WebP 640/960 (кэш .generated/ribbon), srcset; src — 640. */
async function ribbonCover(o: MediaOptions, slug: string, f: ProjectFile): Promise<ImageRef | undefined> {
  const src = join(o.root, f.file);
  if (!existsSync(src)) return undefined;
  if (!o.outDir) {
    const meta = await sharp(src).metadata();
    return { src: o.base + f.path, width: meta.width, height: meta.height };
  }
  const out: Array<{ path: string; width: number; height: number }> = [];
  for (const w of RIBBON_WIDTHS) {
    const outPath = f.path.replace(/\.(png|jpe?g|webp)$/i, `-${w}.webp`);
    const cache = join(o.root, '.generated/ribbon', slug, `hero-${w}.webp`);
    mkdirSync(dirname(cache), { recursive: true });
    if (!existsSync(cache) || statSync(cache).mtimeMs < statSync(src).mtimeMs) {
      await sharp(src).resize({ width: w, withoutEnlargement: true }).webp({ quality: 80, alphaQuality: 85 }).toFile(cache);
    }
    const meta = await sharp(cache).metadata();
    mkdirSync(dirname(join(o.outDir, outPath)), { recursive: true });
    cpSync(cache, join(o.outDir, outPath));
    out.push({ path: outPath, width: meta.width ?? w, height: meta.height ?? 0 });
  }
  const first = out[0]!;
  return { src: o.base + first.path, srcset: out.map((x) => `${o.base}${x.path} ${x.width}w`).join(', '), width: first.width, height: first.height };
}

/** Модель на сайте: путь от корня сайта (без base) или null, если файла нет. */
function model(o: MediaOptions, f: ProjectFile): string | null {
  const src = join(o.root, f.file);
  if (!existsSync(src)) return null;
  if (!o.outDir) return f.path;
  if (o.preview) {
    const out = previewModelPath(f.path);
    mkdirSync(dirname(join(o.outDir, out)), { recursive: true });
    writeFileSync(join(o.outDir, out), toEmbeddedGltf(src));
    return out;
  }
  // assets/… копирует общий шаг (copyModels); файлы из папки проекта — сюда
  if (f.file !== f.path) {
    mkdirSync(dirname(join(o.outDir, f.path)), { recursive: true });
    cpSync(src, join(o.outDir, f.path));
  }
  return f.path;
}

export async function projectMedia(content: Content, o: MediaOptions): Promise<Record<string, ExhibitAssets>> {
  const warn = o.warn ?? ((s: string) => console.warn(s));
  const out: Record<string, ExhibitAssets> = {};
  for (const p of content.projects) {
    if (!p.media || !p.featured) continue; // витрина — только главные проекты
    const where = `content/projects/${p.slug}/project.json: поле model.src`;
    const m = model(o, p.media.model);
    const hero = await still(o, p.slug, 'hero', p.media.renders.hero);
    const exploded = await still(o, p.slug, 'exploded', p.media.renders.exploded);
    const action = await still(o, p.slug, 'action', p.media.renders.action);
    const ribbon = await ribbonCover(o, p.slug, p.media.renders.hero);
    if (!m) warn(`! ${where} — нет файла ${p.media.model.file}; витрина покажет ${hero ? 'запасной кадр' : 'нейтральную заглушку'} (положите модель и пересоберите)`);
    else if (!hero) warn(`! content/projects/${p.slug}/project.json: поле model.renders.hero — нет файла ${p.media.renders.hero.file}; без WebGL будет нейтральная заглушка`);
    out[p.slug] = { model: m, temporary: p.media.temporary, hero, exploded, action, ribbon };
  }
  return out;
}

/** Модель дрона в превью: тот же перевод в .gltf.json. Возвращает новый путь (или исходный, если файла нет). */
export function previewDroneModel(root: string, outDir: string, src: string): string {
  const file = join(root, src);
  if (!existsSync(file)) return src;
  const out = previewModelPath(src);
  mkdirSync(dirname(join(outDir, out)), { recursive: true });
  writeFileSync(join(outDir, out), toEmbeddedGltf(file));
  return out;
}

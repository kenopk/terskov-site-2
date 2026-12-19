/**
 * Производные фонового фото (R6): AVIF/WebP/JPEG только тех ширин, что не больше
 * исходника. При замене assets/images/field-source.jpg всё пересобирается само
 * (кэш по SHA-256 исходника и настройкам).
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';

/** Десктопные ширины из ТЗ (1920/2560/3840) + мобильные 1280 и 768. */
export const TARGET_WIDTHS = [768, 1280, 1920, 2560, 3840] as const;
export const FORMATS = ['avif', 'webp', 'jpeg'] as const;
export type Format = (typeof FORMATS)[number];
const EXT: Record<Format, string> = { avif: 'avif', webp: 'webp', jpeg: 'jpg' };
const QUALITY: Record<Format, number> = { avif: 55, webp: 78, jpeg: 82 };
const PIPELINE_VERSION = 1;

export interface ImageFile { width: number; height: number; file: string; bytes: number }
export interface ImageManifest {
  source: { width: number; height: number; sha256: string };
  key: string;
  widths: number[];
  files: Record<Format, ImageFile[]>;
  cached?: boolean;
}

export function planWidths(sourceWidth: number, targets: readonly number[] = TARGET_WIDTHS): number[] {
  const fit = targets.filter((w) => w <= sourceWidth);
  return fit.length ? fit : [sourceWidth];
}

export function srcset(m: ImageManifest, format: Format, publicBase: string): string {
  return m.files[format].map((f) => `${publicBase}${f.file} ${f.width}w`).join(', ');
}

export async function generateImages(sourcePath: string, outDir: string, name = 'field'): Promise<ImageManifest> {
  if (!existsSync(sourcePath)) throw new Error(`${sourcePath}: исходное фото не найдено`);
  const buf = readFileSync(sourcePath);
  const sha256 = createHash('sha256').update(buf).digest('hex');
  const meta = await sharp(buf).metadata();
  if (!meta.width || !meta.height) throw new Error(`${sourcePath}: не удалось прочитать размеры`);
  const widths = planWidths(meta.width);
  const key = `${PIPELINE_VERSION}:${sha256}:${widths.join(',')}:${JSON.stringify(QUALITY)}`;

  const manifestPath = join(outDir, 'manifest.json');
  if (existsSync(manifestPath)) {
    const old = JSON.parse(readFileSync(manifestPath, 'utf8')) as ImageManifest;
    const complete = FORMATS.every((f) => old.files[f]?.every((x) => existsSync(join(outDir, x.file))));
    if (old.key === key && complete) return { ...old, cached: true };
  }

  rmSync(outDir, { recursive: true, force: true });
  mkdirSync(outDir, { recursive: true });
  const files = { avif: [], webp: [], jpeg: [] } as Record<Format, ImageFile[]>;
  for (const width of widths) {
    const height = Math.round((meta.height * width) / meta.width);
    for (const format of FORMATS) {
      const file = `${name}-${width}.${EXT[format]}`;
      const info = await sharp(buf)
        .rotate()
        .resize({ width, withoutEnlargement: true })
        [format]({ quality: QUALITY[format], ...(format === 'jpeg' ? { mozjpeg: true, progressive: true } : {}) })
        .toFile(join(outDir, file));
      files[format].push({ width, height: info.height ?? height, file, bytes: info.size });
    }
  }
  const manifest: ImageManifest = { source: { width: meta.width, height: meta.height, sha256 }, key, widths, files };
  writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
  return manifest;
}

/** Данные для <picture> героя (тип HeroImage из src/render/pages.ts). */
export function heroImage(m: ImageManifest, publicBase: string) {
  const largest = m.files.jpeg[m.files.jpeg.length - 1]!;
  return {
    width: largest.width,
    height: largest.height,
    avif: srcset(m, 'avif', publicBase),
    webp: srcset(m, 'webp', publicBase),
    jpeg: srcset(m, 'jpeg', publicBase),
    src: publicBase + largest.file,
  };
}

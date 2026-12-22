/**
 * Документы об образовании (R51) для сборки: исходники — assets/certificates/<slug>.pdf, <slug>-p1.webp (страница
 * 1400 px), <slug>-thumb.webp (480 px). В dist/assets/certificates/ кладём:
 *  - миниатюры 64 × 45 и 128 × 90 (DPR 2) — из <slug>-thumb.webp, вписаны без обрезки (кэш .generated/certs);
 *  - страницу <slug>-p1.webp — грузится только при открытии лайтбокса;
 *  - В3: у страницы и миниатюры срезаются белые поля скана (scan-trim.ts, небольшой отступ). Исходники обычно уже
 *    обрезаны подготовкой (npm run certs:trim) — тогда файл идёт как есть, без пережатия; размеры в разметке — по итогу;
 *  - PDF как есть — только полная сборка, открывается по кнопке «Открыть PDF» (в превью PDF нет).
 * Нет файла страницы или миниатюры — документ выводится без миниатюры (предупреждение), сборка не падает.
 */
import { cpSync, existsSync, mkdirSync, statSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import sharp from 'sharp';
import { trimScan } from './scan-trim.ts';
import type { Content } from '../../src/content/content.ts';
import type { CertificateAssets } from '../../src/render/pages.ts';

export const CERT_SRC = 'assets/certificates';
export const CERT_OUT = 'assets/certificates';
/** Габарит миниатюры в спецификации, px (концепт v3.1 §6) */
export const THUMB_BOX = { w: 64, h: 45 } as const;

async function thumb(root: string, outDir: string, slug: string, scale: 1 | 2) {
  const src = join(root, CERT_SRC, `${slug}-thumb.webp`);
  const name = `${slug}-t${THUMB_BOX.w * scale}.webp`;
  const cache = join(root, '.generated/certs', name);
  mkdirSync(join(root, '.generated/certs'), { recursive: true });
  if (!existsSync(cache) || statSync(cache).mtimeMs < statSync(src).mtimeMs) {
    const trimmed = await trimScan(src);
    await sharp(trimmed.data).resize({ width: THUMB_BOX.w * scale, height: THUMB_BOX.h * scale, fit: 'inside' }).webp({ quality: 78 }).toFile(cache);
  }
  const meta = await sharp(cache).metadata();
  cpSync(cache, join(outDir, CERT_OUT, name));
  return { name, width: Math.round((meta.width ?? 0) / scale), height: Math.round((meta.height ?? 0) / scale) };
}

/** Страница скана без белых полей (В3): обрезанная — из кэша .generated/certs, иначе — исходник как есть */
async function pageFile(root: string, src: string, out: string) {
  const cache = join(root, '.generated/certs', `trim-${basename(src)}`);
  if (!existsSync(cache) || statSync(cache).mtimeMs < statSync(src).mtimeMs) {
    const r = await trimScan(src);
    writeFileSync(cache, r.data);
  }
  cpSync(cache, out);
  return sharp(cache).metadata();
}

export async function certificateAssets(content: Content, o: { root: string; outDir: string; base: string; preview: boolean; warn?: (s: string) => void }): Promise<Record<string, CertificateAssets>> {
  const warn = o.warn ?? ((s: string) => console.warn(s));
  const out: Record<string, CertificateAssets> = {};
  if (!content.certificates.length) return out;
  mkdirSync(join(o.outDir, CERT_OUT), { recursive: true });
  mkdirSync(join(o.root, '.generated/certs'), { recursive: true });
  for (const c of content.certificates) {
    const page = join(o.root, CERT_SRC, `${c.slug}-p1.webp`);
    const th = join(o.root, CERT_SRC, `${c.slug}-thumb.webp`);
    if (!existsSync(page) || !existsSync(th)) {
      warn(`! content/certificates.json: ${c.slug} — нет ${existsSync(page) ? `${c.slug}-thumb.webp` : `${c.slug}-p1.webp`} в ${CERT_SRC}; документ без миниатюры`);
      continue;
    }
    const t1 = await thumb(o.root, o.outDir, c.slug, 1);
    const t2 = await thumb(o.root, o.outDir, c.slug, 2);
    const pm = await pageFile(o.root, page, join(o.outDir, CERT_OUT, `${c.slug}-p1.webp`));
    const pdfSrc = join(o.root, CERT_SRC, `${c.slug}.pdf`);
    let pdf: string | null = null;
    if (!o.preview && existsSync(pdfSrc)) {
      cpSync(pdfSrc, join(o.outDir, CERT_OUT, `${c.slug}.pdf`));
      pdf = `${o.base}${CERT_OUT}/${c.slug}.pdf`;
    }
    out[c.slug] = {
      thumb: { src: `${o.base}${CERT_OUT}/${t1.name}`, src2x: `${o.base}${CERT_OUT}/${t2.name}`, width: t1.width, height: t1.height },
      page: { src: `${o.base}${CERT_OUT}/${c.slug}-p1.webp`, width: pm.width, height: pm.height },
      pdf,
    };
  }
  return out;
}

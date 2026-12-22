/**
 * В3 (приёмка v3.1): белые поля сканов документов. Страница (<slug>-p1.webp) и миниатюра (<slug>-thumb.webp)
 * обрезаются по содержимому (sharp.trim по белому фону с порогом) и получают небольшой равный отступ.
 * PDF не трогаем. Повторная обрезка уже обрезанного файла ничего не меняет (размеры те же → trimmed: false),
 * поэтому подготовка (npm run certs:trim) и сборка могут вызывать её безопасно, без лишнего пережатия.
 */
import sharp from 'sharp';

/** Порог отличия от белого (0–255): шум и желтизна бумаги в полях скана — в пределах порога */
export const SCAN_TRIM_THRESHOLD = 40;
/** Отступ вокруг содержимого — доля его длинной стороны (≈1400 px → 17 px, ≈480 px → 6 px) */
export const SCAN_TRIM_MARGIN = 0.012;
export const SCAN_WEBP_QUALITY = 82;

/** Отступ по размеру содержимого (не исходника) — так повторная обрезка даёт тот же кадр */
export const scanMargin = (width: number, height: number) => Math.max(2, Math.round(Math.max(width, height) * SCAN_TRIM_MARGIN));

export interface TrimmedScan {
  /** WebP после обрезки; если обрезать нечего — исходные байты без пережатия */
  data: Buffer;
  width: number;
  height: number;
  /** Были ли срезаны поля */
  trimmed: boolean;
  source: { width: number; height: number };
}

export async function trimScan(input: string | Buffer): Promise<TrimmedScan> {
  const src = typeof input === 'string' ? await sharp(input).toBuffer() : input;
  const meta = await sharp(src).metadata();
  const sw = meta.width ?? 0;
  const sh = meta.height ?? 0;
  const same: TrimmedScan = { data: src, width: sw, height: sh, trimmed: false, source: { width: sw, height: sh } };
  let box: { left: number; top: number; width: number; height: number };
  try {
    // рамка содержимого: всё, что заметно отличается от белого
    const { info } = await sharp(src)
      .flatten({ background: '#ffffff' })
      .trim({ background: '#ffffff', threshold: SCAN_TRIM_THRESHOLD })
      .toBuffer({ resolveWithObject: true });
    box = { left: -(info.trimOffsetLeft ?? 0), top: -(info.trimOffsetTop ?? 0), width: info.width, height: info.height };
  } catch {
    // однотонный кадр и т. п. — sharp не нашёл содержимого: не режем
    return same;
  }
  const m = scanMargin(box.width, box.height);
  const fields = [box.left, box.top, sw - box.left - box.width, sh - box.top - box.height];
  // поля уже не больше полутора отступов (или скан без белых полей) — оставляем файл как есть, без пережатия;
  // запас нужен и для повторного запуска: после пережатия рамка содержимого может сдвинуться на пиксель-другой
  if (Math.max(...fields) <= Math.ceil(m * 1.5)) return same;
  // содержимое + отступ из самого скана (бумага, а не залитый белый), в пределах кадра
  const x0 = Math.max(0, box.left - m);
  const y0 = Math.max(0, box.top - m);
  const x1 = Math.min(sw, box.left + box.width + m);
  const y1 = Math.min(sh, box.top + box.height + m);
  const { data, info } = await sharp(src)
    .flatten({ background: '#ffffff' })
    .extract({ left: x0, top: y0, width: x1 - x0, height: y1 - y0 })
    .webp({ quality: SCAN_WEBP_QUALITY })
    .toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height, trimmed: true, source: { width: sw, height: sh } };
}

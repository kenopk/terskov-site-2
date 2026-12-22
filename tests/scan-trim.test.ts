import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { scanMargin, trimScan } from '../scripts/lib/scan-trim.ts';

/** Белый «скан» w×h с тёмным документом в рамке (x, y, dw, dh) и лёгким шумом бумаги в полях */
async function scan(w: number, h: number, x: number, y: number, dw: number, dh: number) {
  const doc = await sharp({ create: { width: dw, height: dh, channels: 3, background: '#7a9a5c' } }).png().toBuffer();
  return sharp({ create: { width: w, height: h, channels: 3, background: '#f6f6f2' } })
    .composite([{ input: doc, left: x, top: y }])
    .webp({ quality: 90 })
    .toBuffer();
}

describe('В3: белые поля сканов документов', () => {
  it('поля срезаются, остаётся небольшой отступ по содержимому', async () => {
    const r = await trimScan(await scan(1400, 1018, 9, 210, 1080, 790));
    expect(r.trimmed).toBe(true);
    const m = scanMargin(1080, 790);
    expect(r.width).toBeGreaterThanOrEqual(1080);
    expect(r.width).toBeLessThanOrEqual(1080 + 2 * m + 2);
    expect(r.height).toBeLessThanOrEqual(790 + 2 * m + 2);
    expect(r.height).toBeGreaterThanOrEqual(790 + m); // снизу и сверху отступ есть
  });

  it('повторная обрезка ничего не меняет (без пережатия)', async () => {
    const once = await trimScan(await scan(480, 679, 30, 60, 400, 520));
    const twice = await trimScan(once.data);
    expect(twice.trimmed).toBe(false);
    expect(twice.data).toBe(once.data);
    expect([twice.width, twice.height]).toEqual([once.width, once.height]);
  });

  it('скан без полей и однотонный кадр — как есть', async () => {
    const full = await scan(480, 340, 0, 0, 480, 340);
    expect((await trimScan(full)).trimmed).toBe(false);
    const blank = await sharp({ create: { width: 200, height: 100, channels: 3, background: '#ffffff' } }).webp().toBuffer();
    const b = await trimScan(blank);
    expect(b.trimmed).toBe(false);
    expect([b.width, b.height]).toEqual([200, 100]);
  });

  it('сканы в assets/certificates уже подготовлены: широких белых полей нет, PDF на месте', async () => {
    const dir = 'assets/certificates';
    const files = readdirSync(dir);
    const scans = files.filter((f) => /-(p\d+|thumb)\.webp$/.test(f));
    expect(scans.length).toBeGreaterThan(0);
    for (const f of scans) expect((await trimScan(join(dir, f))).trimmed, f).toBe(false);
    // PDF не трогаем: на каждую страницу p1 есть исходный PDF
    for (const f of scans.filter((s) => s.endsWith('-p1.webp'))) expect(files, f).toContain(f.replace('-p1.webp', '.pdf'));
  }, 30_000);
});

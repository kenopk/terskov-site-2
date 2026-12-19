import { mkdtempSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { generateImages, planWidths, srcset } from '../scripts/lib/images.ts';

describe('planWidths: не апскейлить', () => {
  it('1920 → 768, 1280, 1920', () => expect(planWidths(1920)).toEqual([768, 1280, 1920]));
  it('3840 → все размеры', () => expect(planWidths(3840)).toEqual([768, 1280, 1920, 2560, 3840]));
  it('2600 → до 2560', () => expect(planWidths(2600)).toEqual([768, 1280, 1920, 2560]));
  it('исходник меньше минимума → его собственная ширина', () => expect(planWidths(600)).toEqual([600]));
});

describe('generateImages', () => {
  it('делает AVIF/WebP/JPEG нужных ширин, манифест и кэш по хешу', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'img-'));
    const src = join(dir, 'src.jpg');
    await sharp({ create: { width: 1400, height: 700, channels: 3, background: '#6a9' } }).jpeg().toFile(src);
    const out = join(dir, 'out');

    const m = await generateImages(src, out);
    expect(m.source).toMatchObject({ width: 1400, height: 700 });
    expect(m.widths).toEqual([768, 1280]);
    for (const f of ['avif', 'webp', 'jpeg'] as const) {
      expect(m.files[f].map((x) => x.width)).toEqual([768, 1280]);
      for (const x of m.files[f]) expect(existsSync(join(out, x.file))).toBe(true);
    }
    expect(m.files.jpeg[0]!.height).toBe(384);
    const meta = await sharp(join(out, m.files.avif[1]!.file)).metadata();
    expect(meta.width).toBe(1280);
    expect(JSON.parse(readFileSync(join(out, 'manifest.json'), 'utf8')).source.sha256).toBe(m.source.sha256);

    const again = await generateImages(src, out);
    expect(again.cached).toBe(true);
    expect(srcset(m, 'webp', '/repo/assets/field/')).toBe('/repo/assets/field/field-768.webp 768w, /repo/assets/field/field-1280.webp 1280w');
  });
});

describe('heroImage', () => {
  it('srcset с базой, запасной src — самый крупный JPEG', async () => {
    const { heroImage } = await import('../scripts/lib/images.ts');
    const m = {
      source: { width: 1920, height: 1080, sha256: 'x' }, key: 'k', widths: [768, 1920],
      files: {
        avif: [{ width: 768, height: 432, file: 'field-768.avif', bytes: 1 }, { width: 1920, height: 1080, file: 'field-1920.avif', bytes: 1 }],
        webp: [{ width: 768, height: 432, file: 'field-768.webp', bytes: 1 }, { width: 1920, height: 1080, file: 'field-1920.webp', bytes: 1 }],
        jpeg: [{ width: 768, height: 432, file: 'field-768.jpg', bytes: 1 }, { width: 1920, height: 1080, file: 'field-1920.jpg', bytes: 1 }],
      },
    };
    expect(heroImage(m, '/b/assets/field/')).toEqual({
      width: 1920, height: 1080,
      avif: '/b/assets/field/field-768.avif 768w, /b/assets/field/field-1920.avif 1920w',
      webp: '/b/assets/field/field-768.webp 768w, /b/assets/field/field-1920.webp 1920w',
      jpeg: '/b/assets/field/field-768.jpg 768w, /b/assets/field/field-1920.jpg 1920w',
      src: '/b/assets/field/field-1920.jpg',
    });
  });
});

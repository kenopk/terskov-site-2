/**
 * Запасные кадры окна «Вид А» (приёмка v3.1, В1): чертёж src/scene/frames/art.ts → WebP.
 *   node scripts/scene/render-frames.ts                    # все кадры → assets/images/view-a/, постеры → assets/images/sky/
 *   node scripts/scene/render-frames.ts --sheet=/tmp/fr    # контактные листы PNG для просмотра (ничего не пишет в assets)
 * 5 ступеней × 3 палитры × 2 формы × 2 ширины = 60 кадров. Постеры страницы (sky-1920/1280/390x844, без JS) —
 * нижняя ступень днём без площадки: площадку и дрон поверх рисует SVG страницы.
 */
import { mkdirSync, readdirSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { frameSvg } from '../../src/scene/frames/art.ts';
import { FRAME_MODES, FRAME_SHAPES, FRAME_STEPS, FRAME_WIDTHS, type FrameShape, frameName } from '../../src/scene/frames/frames.ts';

const root = resolve(fileURLToPath(import.meta.url), '../../..');
const args = Object.fromEntries(process.argv.slice(2).map((a) => a.replace(/^--/, '').split('=') as [string, string]));

const raster = (svg: string) => sharp(Buffer.from(svg), { density: 72 }).removeAlpha();
const WEBP = { quality: 80, effort: 6, smartSubsample: true } as const;

export async function renderFrames(rootDir = root): Promise<{ files: number; bytes: number }> {
  const dir = join(rootDir, 'assets/images/view-a');
  mkdirSync(dir, { recursive: true });
  for (const f of readdirSync(dir)) if (/^view-a-.*\.webp$/.test(f)) rmSync(join(dir, f));
  let files = 0;
  let bytes = 0;
  for (const step of FRAME_STEPS)
    for (const mode of FRAME_MODES)
      for (const shape of Object.keys(FRAME_SHAPES) as FrameShape[])
        for (const width of FRAME_WIDTHS) {
          const info = await raster(frameSvg({ step, mode, shape, width })).webp(WEBP).toFile(join(dir, frameName(step, mode, shape, width)));
          files++;
          bytes += info.size;
        }
  // постеры страницы (без JS): прежние имена — их подхватывает сборка (scripts/lib/site-build.ts → skyPoster)
  const sky = join(rootDir, 'assets/images/sky');
  mkdirSync(sky, { recursive: true });
  for (const [w, h, shape, k] of [[1920, 1080, 'wide', 1], [1280, 720, 'wide', 1], [390, 844, 'square', 2]] as const) {
    const svg = frameSvg({ step: 'ground', mode: 'day', shape, width: w * k, poster: { width: w * k, height: h * k } });
    const name = `sky-${h > w ? `${w}x${h}` : w}`;
    await raster(svg).webp(WEBP).toFile(join(sky, `${name}.webp`));
    await raster(svg).jpeg({ quality: 84, mozjpeg: true }).toFile(join(sky, `${name}.jpg`));
  }
  return { files, bytes };
}

async function sheets(out: string) {
  mkdirSync(out, { recursive: true });
  for (const shape of Object.keys(FRAME_SHAPES) as FrameShape[])
    for (const mode of FRAME_MODES) {
      const imgs = await Promise.all(FRAME_STEPS.map((step) => raster(frameSvg({ step, mode, shape, width: 960 })).png().toBuffer()));
      const m = await sharp(imgs[0]).metadata();
      const w = m.width!;
      const h = m.height!;
      await sharp({ create: { width: w * 3 + 20, height: h * 2 + 10, channels: 3, background: '#808080' } })
        .composite(imgs.map((b, i) => ({ input: b, left: (i % 3) * (w + 10), top: Math.floor(i / 3) * (h + 10) })))
        .png()
        .toFile(join(out, `sheet-${shape}-${mode}.png`));
    }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (args.sheet) await sheets(resolve(args.sheet));
  else {
    const t0 = Date.now();
    const r = await renderFrames();
    console.log(`✔ «Вид А»: ${r.files} кадров, ${(r.bytes / 1024).toFixed(0)} КБ, ${((Date.now() - t0) / 1000).toFixed(1)} с`);
  }
}

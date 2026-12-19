/**
 * Проверка дымки глазами (N3): CPU-двойник шейдера (src/scene/sky/haze-model.ts) поверх постера неба.
 *   node scripts/scene/render-haze.ts [--out=/tmp/haze] [--w=1920] [--h=900] [--haze=0.82]
 * Пишет haze-<h>.png для нескольких сил дымки (колокол стыка) — смотреть, что это облако, а не помехи.
 */
import { mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { hazeSample } from '../../src/scene/sky/haze-model.ts';
import { makeNoise } from '../../src/scene/sky/noise.ts';

const root = resolve(fileURLToPath(import.meta.url), '../../..');
const args = Object.fromEntries(process.argv.slice(2).map((a) => a.replace(/^--/, '').split('=') as [string, string]));
const W = Number(args.w ?? 1920);
const H = Number(args.h ?? 900);
const out = resolve(args.out ?? '/tmp/haze');
mkdirSync(out, { recursive: true });
const tex = makeNoise();
const bg = await sharp(join(root, 'assets/images/sky/sky-1920.jpg')).resize(W, H, { fit: 'cover' }).removeAlpha().raw().toBuffer();
const lit = [0.96, 0.96, 0.98];
const shade = [0.7, 0.75, 0.88];
for (const h of (args.haze ? [Number(args.haze)] : [0.25, 0.5, 0.82])) {
  const px = Buffer.alloc(W * H * 3);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const s = hazeSample(tex, ((x + 0.5) / W) * 2 - 1, 1 - ((y + 0.5) / H) * 2, 3.2, W / H, h);
      const i = (y * W + x) * 3;
      for (let c = 0; c < 3; c++) {
        const col = (shade[c]! + (lit[c]! - shade[c]!) * s.lit) * 255;
        px[i + c] = Math.round(bg[i + c]! * (1 - s.alpha) + col * s.alpha);
      }
    }
  }
  const f = join(out, `haze-${h}.png`);
  await sharp(px, { raw: { width: W, height: H, channels: 3 } }).png().toFile(f);
  console.log(f);
}

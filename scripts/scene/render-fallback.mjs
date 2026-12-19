#!/usr/bin/env node
/**
 * Запасной кадр неба без WebGL и постер под canvas (R25): CPU-порт шейдера неба
 * (src/scene/sky/sky-model.ts повторяет src/scene/sky/sky-shader.ts строка в строку).
 *
 *   node scripts/scene/render-fallback.mjs                 # все размеры, пресет hero → assets/images/sky/
 *   node scripts/scene/render-fallback.mjs --preset=contacts --sizes=960x540 --out=/tmp/sky
 *   node scripts/scene/render-fallback.mjs --all-presets --sizes=640x360 --out=/tmp/sky   # проверка всех секций
 *
 * Пишет sky-<W>.webp и .jpg для десктопа (sky-1920, sky-1280), sky-<w>x<h> для портретного кадра
 * (sky-390x844), и -<preset> в имени, если пресет не hero. Дрон не впекается:
 * рендер дрона (assets/models/renders/vtol-hero.png) — отдельный слой поверх.
 * Размеры по умолчанию: 1920×1080, 1280×720 (десктоп) и 390×844 (телефон; рисуется с плотностью 2× — 780×1688).
 */
import { mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { makeNoise } from '../../src/scene/sky/noise.ts';
import { SKY_PRESETS } from '../../src/scene/sky/presets.ts';
import { presetUniforms, renderSkyCpu, skyBasis } from '../../src/scene/sky/sky-model.ts';

const root = resolve(fileURLToPath(import.meta.url), '../../..');
const args = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const [k, v] = a.replace(/^--/, '').split('=');
    return [k, v ?? true];
  }),
);

const outDir = resolve(typeof args.out === 'string' ? args.out : join(root, 'assets/images/sky'));
const presets = args['all-presets'] ? Object.keys(SKY_PRESETS) : [typeof args.preset === 'string' ? args.preset : 'hero'];
const sizes = (typeof args.sizes === 'string' ? args.sizes : '1920x1080,1280x720,390x844')
  .split(',')
  .map((s) => s.split('x').map(Number));
/** телефонный кадр — с плотностью 2× (экраны 2–3×), десктопные — 1× */
const densityFor = (w, h) => (h > w ? 2 : 1);
/** камера неба: на портретном экране горизонт ниже (как в сцене при узком кадре — та же формула) */
const basisFor = (w, h) => skyBasis(h > w ? -1.5 : 0);

const noise = makeNoise();
mkdirSync(outDir, { recursive: true });

for (const id of presets) {
  const p = SKY_PRESETS[id];
  if (!p) throw new Error(`нет пресета «${id}» (есть: ${Object.keys(SKY_PRESETS).join(', ')})`);
  const U = presetUniforms(p);
  for (const [w, h] of sizes) {
    const k = densityFor(w, h);
    const W = w * k, H = h * k;
    const t0 = performance.now();
    const px = renderSkyCpu(W, H, U, noise, { basis: basisFor(w, h), flow: [0, 0], steps: Number(args.steps) || undefined });
    const name = `sky-${h > w ? `${w}x${h}` : w}${id === 'hero' ? '' : `-${id}`}`;
    const img = sharp(Buffer.from(px.buffer), { raw: { width: W, height: H, channels: 4 } }).removeAlpha();
    await img.clone().webp({ quality: 82, effort: 6, smartSubsample: true }).toFile(join(outDir, `${name}.webp`));
    await img.clone().jpeg({ quality: 84, mozjpeg: true, chromaSubsampling: '4:4:4' }).toFile(join(outDir, `${name}.jpg`));
    if (args.png) await img.clone().png().toFile(join(outDir, `${name}.png`));
    console.log(`✔ ${name} (${W}×${H}) — ${((performance.now() - t0) / 1000).toFixed(1)} с`);
  }
}

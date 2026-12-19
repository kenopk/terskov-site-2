#!/usr/bin/env node
/**
 * Слои параллакса «небо» и «холм» из assets/images/field-source.jpg — ручной маской
 * по линии горизонта (без нейросетей). Концептолог, 2026-12-18.
 *
 * Линия горизонта = ломаная из точек, подобранных по фото (осмотр + замер «первый
 * зелёный пиксель столбца», см. docs/design/concept.md, раздел «Фото»). Точки заданы
 * в ДОЛЯХ ширины/высоты, поэтому скрипт работает и для оригинала 3840+ того же кадра.
 * Если придёт кадр с другой обрезкой — точки подобрать заново (флаг --debug рисует линию).
 *
 *   hill: холм, всё выше линии прозрачно, мягкий край FEATHER px (в масштабе 1920).
 *   sky:  всё фото; ниже горизонта на глубину REFLECT_DEPTH небо «отражено» вверх от
 *         линии (зеркало столбца), чтобы при опускании холма не открылась дыра.
 *         Ничего не дорисовывается генеративно: только копии пикселей того же столбца.
 *
 * Запуск (из корня рабочей копии):  node scripts/design/make-layers.mjs [--debug]
 * Результат: assets/images/layers/{sky,hill}.webp (полный размер исходника); .png — в --check-dir (для макетов).
 * Проверочные кадры check-shift.png и debug-horizon.png — в папку --check-dir=<путь> (по умолчанию
 * системная временная папка), чтобы не попадали в ассеты сайта.
 */
import sharp from 'sharp';
import { mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const arg = (name, def) => (process.argv.find((a) => a.startsWith(`--${name}=`)) || `--${name}=${def}`).split('=').slice(1).join('=');
const SRC = arg('src', join(root, 'assets/images/field-source.jpg'));
const OUT = arg('out', join(root, 'assets/images/layers'));

// v3 (2026-12-19): точки горизонта под оригинал 4510×3627 (соотношение 1,24).
// x < 3700: первый «зелёный» пиксель столбца (G > B + 20 и G > R, 5 подряд), медиана по 5 соседним
// столбцам, минус 2 px; 3700–3800: деревья — первый «не-небесный» пиксель (max < 215, B − R < 75);
// x ≥ 3800: дальние холмы и гора справа — вручную по увеличенному фрагменту (линия по силуэту горы,
// гора уходит в слой холма). Проверено наложением (--debug), docs/design/screens/v3/layers-horizon-line.jpg.
const SRC_W0 = 4510, SRC_H0 = 3627;
const HORIZON = [[0,2017],[60,2009],[120,1999],[180,1990],[240,1980],[300,1970],[360,1960],[420,1951],[480,1944],[540,1937],[600,1932],[660,1927],[720,1923],[780,1921],[840,1920],[900,1919],[960,1916],[1020,1916],[1080,1914],[1140,1913],[1200,1913],[1260,1913],[1320,1912],[1380,1914],[1440,1917],[1500,1923],[1560,1927],[1620,1932],[1680,1936],[1740,1940],[1800,1944],[1860,1951],[1920,1955],[1980,1960],[2040,1966],[2100,1975],[2160,1981],[2220,1989],[2280,1995],[2340,2004],[2400,2012],[2460,2018],[2520,2026],[2580,2033],[2640,2038],[2700,2045],[2760,2052],[2820,2058],[2880,2066],[2940,2074],[3000,2083],[3060,2088],[3120,2096],[3180,2106],[3240,2115],[3300,2125],[3360,2133],[3420,2141],[3480,2152],[3540,2161],[3600,2171],[3660,2179],[3700,2178],[3710,2179],[3720,2180],[3730,2182],[3740,2185],[3750,2180],[3760,2173],[3770,2170],[3780,2175],[3790,2175],[3800,2184],[3900,2187],[3990,2189],[4056,2179],[4105,2173],[4159,2164],[4195,2157],[4235,2152],[4268,2155],[4316,2167],[4365,2179],[4407,2182],[4437,2179],[4486,2178],[4510,2182]].map(([x, y]) => [x / SRC_W0, y / SRC_H0]);

const FEATHER_1920 = 3;        // ширина мягкого края, px при ширине 1920 (на 4510 — 7 px)
const REFLECT_DEPTH = 0.14;    // глубина «отражённого» неба под горизонтом, доля высоты (UX просит ≥ 5 %)
const REFLECT_GAP_1920 = 4;    // пропуск у самой кромки при отражении (переходные пиксели)

function horizonY(xFrac) {
  for (let i = 1; i < HORIZON.length; i++) {
    const [x0, y0] = HORIZON[i - 1], [x1, y1] = HORIZON[i];
    if (xFrac <= x1) return y0 + ((y1 - y0) * (xFrac - x0)) / (x1 - x0 || 1);
  }
  return HORIZON[HORIZON.length - 1][1];
}

const debug = process.argv.includes('--debug');
const CHECK = (process.argv.find((a) => a.startsWith('--check-dir=')) || `--check-dir=${tmpdir()}`).split('=')[1];
mkdirSync(CHECK, { recursive: true });
mkdirSync(OUT, { recursive: true });

const { data, info } = await sharp(SRC).removeAlpha().raw().toBuffer({ resolveWithObject: true });
const W = info.width, H = info.height, k = W / 1920;
const feather = Math.max(1, FEATHER_1920 * k);
const gap = Math.round(REFLECT_GAP_1920 * k);
const depth = Math.round(REFLECT_DEPTH * H);

const hill = Buffer.alloc(W * H * 4);
const sky = Buffer.alloc(W * H * 3);
for (let x = 0; x < W; x++) {
  const hy = horizonY((x + 0.5) / W) * H;
  for (let y = 0; y < H; y++) {
    const i3 = (y * W + x) * 3, i4 = (y * W + x) * 4;
    // холм: альфа растёт от (hy - feather/2) до (hy + feather/2)
    const a = Math.min(1, Math.max(0, (y + 0.5 - (hy - feather / 2)) / feather));
    hill[i4] = data[i3]; hill[i4 + 1] = data[i3 + 1]; hill[i4 + 2] = data[i3 + 2];
    hill[i4 + 3] = Math.round(a * 255);
    // небо: выше линии — как есть; ниже — зеркало столбца относительно линии
    let sy = y;
    const d = y - Math.floor(hy);
    if (d >= -gap && d < depth) sy = Math.max(0, Math.floor(hy) - gap - Math.max(0, d + gap) - 1);
    const j3 = (sy * W + x) * 3;
    sky[i3] = data[j3]; sky[i3 + 1] = data[j3 + 1]; sky[i3 + 2] = data[j3 + 2];
  }
}

const skyImg = sharp(sky, { raw: { width: W, height: H, channels: 3 } });
const hillImg = sharp(hill, { raw: { width: W, height: H, channels: 4 } });
await skyImg.clone().webp({ quality: 86 }).toFile(join(OUT, 'sky.webp'));
await skyImg.clone().png().toFile(join(CHECK, 'sky.png')); // png — только для проверки и макетов, в ассеты не кладём (размер)
await hillImg.clone().webp({ quality: 86, alphaQuality: 100 }).toFile(join(OUT, 'hill.webp'));
await hillImg.clone().png().toFile(join(CHECK, 'hill.png'));

// Проверка: холм опущен на +5 % H (больше, чем в сценарии UX: max +4 %), небо поднято на −2 % H.
const dyHill = Math.round(0.05 * H), dySky = Math.round(-0.02 * H);
const skyShift = await sharp({ create: { width: W, height: H, channels: 3, background: '#ff00ff' } })
  .composite([{ input: await skyImg.clone().png().toBuffer(), top: dySky, left: 0 }]).png().toBuffer();
const hillCrop = await hillImg.clone().extract({ left: 0, top: 0, width: W, height: H - dyHill }).png().toBuffer();
await sharp(skyShift).composite([{ input: hillCrop, top: dyHill, left: 0 }])
  .png().toFile(join(CHECK, 'check-shift.png'));
// Без сдвига слои должны давать исходник (разница — только в полосе мягкого края).
const recomposed = await sharp(await skyImg.clone().png().toBuffer())
  .composite([{ input: await hillImg.clone().png().toBuffer() }]).removeAlpha().raw().toBuffer();
let maxDiff = 0, diffPx = 0;
for (let i = 0; i < recomposed.length; i++) {
  const dd = Math.abs(recomposed[i] - data[i]);
  if (dd > 8) diffPx++;
  if (dd > maxDiff) maxDiff = dd;
}
console.log(`layers: ${W}×${H}, feather ${feather.toFixed(1)} px, reflect ${depth} px; ` +
  `recompose: ${diffPx} channel values differ > 8 (max ${maxDiff}) — только кромка`);

if (debug) {
  const pts = HORIZON.map(([x, y]) => `${(x * W).toFixed(1)},${(y * H).toFixed(1)}`).join(' ');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><polyline points="${pts}" fill="none" stroke="#f00" stroke-width="${Math.max(1, k)}"/></svg>`;
  await sharp(SRC).composite([{ input: Buffer.from(svg) }]).png().toFile(join(CHECK, 'debug-horizon.png'));
}

/**
 * v3 «Лётные испытания» — общие функции статичных экранов (концептолог, 2026-12-19).
 *
 * Сборка экрана: кадр фото (слои sky/hill из оригинала 4510×3627) + рендер дрона + SVG-слой форм
 * (полупрозрачные плашки, выноски) + SVG-слой текста. Контраст каждого текстового элемента — по
 * худшему пикселю композиции под рамкой текста (фото, дрон и плашка с её альфой уже смешаны).
 *
 * Шрифт: Commissioner (OFL-1.1) из @fontsource-variable/commissioner — для макета из woff2 Fontsource
 * делаются статические срезы осей wght/slnt (harfbuzz через npm subset-font) с уникальным именем
 * семейства; latin и cyrillic — отдельные файлы, поэтому текст рендерится группами по шрифту
 * (resvg подбирает недостающие глифы только среди загруженных в этот проход файлов).
 * Временные пакеты — DESIGN_TMP (/home/user/design-tmp): @resvg/resvg-js, subset-font,
 * @fontsource-variable/commissioner, @expo-google-fonts/pt-mono. В package.json проекта не добавляются.
 * Слои фото для макетов — PNG из make-layers.mjs --check-dir=$DESIGN_TMP/v3/layers.
 * Рендеры дрона — копия программного рендера 3D ($DESIGN_TMP/render3, материал accent = токен).
 */
import sharp from 'sharp';
import { createRequire } from 'node:module';
import { join, dirname } from 'node:path';
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const TMP = process.env.DESIGN_TMP || '/home/user/design-tmp';
const req = createRequire(join(TMP, 'package.json'));
const { Resvg } = req('@resvg/resvg-js');
const subsetFont = req('subset-font');
export const T = JSON.parse(readFileSync(join(ROOT, 'design-tokens.json'), 'utf8'));
export const C = T.color;

// ---------------------------------------------------------------- шрифты
const FS = join(TMP, 'node_modules/@fontsource-variable/commissioner/files');
const FONT_DIR = join(TMP, 'v3/fonts');
mkdirSync(FONT_DIR, { recursive: true });
/** ключ → оси. Имена семейств ровно 12 знаков (замена в таблице name той же длины). */
export const FONTS = {
  d200: { wght: 200, slnt: -12 },
  d250: { wght: 250, slnt: -12 },
  s300: { wght: 300, slnt: -12 },
  s400: { wght: 400, slnt: -12 },
  s500: { wght: 500, slnt: -12 },
  u300: { wght: 300, slnt: 0 },
  u400: { wght: 400, slnt: 0 },
  u500: { wght: 500, slnt: 0 },
};
const famName = (k) => ('Cmsn' + k + 'xxxxxxxx').slice(0, 12);
const CHARS = Array.from({ length: 0x17f - 0x20 }, (_, i) => String.fromCharCode(i + 0x20)).join('') +
  Array.from({ length: 0x60 }, (_, i) => String.fromCharCode(0x400 + i)).join('') + '–—«»„“”‘’…№↗↘↓↑←→×°·•\u00a0\u202f%';
function rename(buf, from, to) {
  const b = Buffer.from(buf);
  const rep = (a, c) => { let i = 0; while ((i = b.indexOf(a, i)) >= 0) { c.copy(b, i); i += a.length; } };
  rep(Buffer.from(from, 'latin1'), Buffer.from(to, 'latin1'));
  const u = (s) => Buffer.from(s.split('').map((ch) => '\0' + ch).join(''), 'latin1');
  rep(u(from), u(to));
  return b;
}
const fontFiles = {};
export async function ensureFonts() {
  for (const [k, axes] of Object.entries(FONTS)) {
    const files = [];
    for (const sub of ['latin', 'cyrillic']) {
      const out = join(FONT_DIR, `${famName(k)}-${sub}.ttf`);
      if (!existsSync(out)) {
        const r = await subsetFont(readFileSync(join(FS, `commissioner-${sub}-standard-normal.woff2`)), CHARS, { targetFormat: 'truetype', variationAxes: axes });
        writeFileSync(out, rename(r, 'Commissioner', famName(k)));
      }
      files.push(out);
    }
    fontFiles[k] = files;
  }
  fontFiles.mono = [join(TMP, 'node_modules/@expo-google-fonts/pt-mono/400Regular/PTMono_400Regular.ttf')];
}
const famOf = (k) => (k === 'mono' ? 'PT Mono' : famName(k));
const resvgOpt = (k) => ({ font: { fontFiles: fontFiles[k], loadSystemFonts: false, defaultFontFamily: famOf(k) } });

export function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
export const svgDoc = (W, H, inner) => `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${inner}</svg>`;
export const renderSvg = (svg, k) => new Resvg(svg, k ? resvgOpt(k) : { font: { loadSystemFonts: false } }).render().asPng();

/** Текст. o: {x, y (базовая), size, f (ключ шрифта), fill, anchor, ls (em), text, opacity, id, skipContrast} */
export function textEl(o) {
  const ls = o.ls ? ` letter-spacing="${(o.ls * o.size).toFixed(2)}"` : '';
  const anchor = o.anchor ? ` text-anchor="${o.anchor}"` : '';
  const op = o.opacity != null ? ` opacity="${o.opacity}"` : '';
  return `<text xml:space="preserve" x="${o.x}" y="${o.y}" font-family="${famOf(o.f)}" font-size="${o.size}"${ls}${anchor}${op} fill="${o.fill || C.ink}">${esc(o.text)}</text>`;
}
const mCache = new Map();
/** Ширина строки по рендеру. */
export function measure(o) {
  const key = JSON.stringify([o.f, o.size, o.ls, o.text]);
  if (mCache.has(key)) return mCache.get(key);
  const el = textEl({ ...o, x: 20, y: o.size * 1.5, anchor: undefined });
  const b = new Resvg(svgDoc(5000, Math.ceil(o.size * 3), el), resvgOpt(o.f)).getBBox();
  const r = b ? { w: b.width, left: b.x - 20, top: b.y - o.size * 1.5, h: b.height } : { w: 0, left: 0, top: 0, h: 0 };
  mCache.set(key, r);
  return r;
}
/** Перенос по словам; неразрывный пробел после слов из 1–2 букв. */
export function wrap(text, maxW, o) {
  let tx = text;
  for (let i = 0; i < 3; i++) tx = tx.replace(/(^|[\s\u00a0])([А-ЯЁа-яёA-Za-z0-9]{1,2}) /g, '$1$2\u00a0');
  const words = tx.split(' ');
  const lines = [];
  let cur = '';
  for (const w of words) {
    const t = cur ? cur + ' ' + w : w;
    if (cur && measure({ ...o, text: t }).w > maxW) { lines.push(cur); cur = w; } else cur = t;
  }
  if (cur) lines.push(cur);
  return lines;
}

// ---------------------------------------------------------------- фото
const LAYERS = join(TMP, 'v3/layers');
const SRC_W = 4510, SRC_H = 3627;
const layerCache = new Map();
async function layerAt(name, sw, sh) {
  const key = `${name}${sw}x${sh}`;
  if (!layerCache.has(key)) layerCache.set(key, await sharp(join(LAYERS, `${name}.png`)).resize(sw, sh, { kernel: 'lanczos3' }).png().toBuffer());
  return layerCache.get(key);
}
/**
 * Кадр фото как в CSS: object-fit cover × k, object-position px/py (0…1); hillDy — сдвиг холма (доля H).
 * Возвращает буфер и horizonAt(x).
 */
export async function photoFrame(W, H, { k = 1, px = 0.5, py = 0.5, hillDy = 0 } = {}) {
  const s = Math.max(W / SRC_W, H / SRC_H) * k;
  const sw = Math.round(SRC_W * s), sh = Math.round(SRC_H * s);
  const left = Math.round(px * (sw - W)), top = Math.round(py * (sh - H));
  const sky = await sharp(await layerAt('sky', sw, sh)).extract({ left, top, width: W, height: H }).png().toBuffer();
  const hill = await sharp(await layerAt('hill', sw, sh)).extract({ left, top, width: W, height: H }).png().toBuffer();
  const dy = Math.round(hillDy * H);
  let hillIn = { input: hill, top: 0, left: 0 };
  if (dy > 0) hillIn = { input: await sharp(hill).extract({ left: 0, top: 0, width: W, height: H - dy }).png().toBuffer(), top: dy, left: 0 };
  const buf = await sharp({ create: { width: W, height: H, channels: 4, background: C.photoFallback } }).composite([{ input: sky, top: 0, left: 0 }, hillIn]).png().toBuffer();
  const a = await sharp(hill).extractChannel(3).raw().toBuffer();
  const hz = new Int32Array(W);
  for (let x = 0; x < W; x++) { let y = 0; while (y < H && a[y * W + x] < 128) y++; hz[x] = y + dy; }
  return { buf, horizonAt: (x) => hz[Math.max(0, Math.min(W - 1, Math.round(x)))], frame: { k, px, py, scale: +s.toFixed(4), crop: [left, top] } };
}

// ---------------------------------------------------------------- дрон
const RENDERS = join(TMP, 'render3/out');
/**
 * Рендер дрона: ширина модели w (по альфе), центр (cx, cy); haze — дымка до цвета горизонта,
 * grain — зерно как у фото, soften — смягчение, flip — зеркально, rot — поворот (крен на экране).
 * Возвращает слой и pt(rx, ry) — перевод точки рендера (в px исходного PNG) в экран.
 */
export async function drone(file, { cx, cy, w, haze = 0.04, grain = 2.0, soften = 0.3, hazeColor = [176, 200, 236], opacity = 1 }) {
  const src = join(RENDERS, file);
  const { data, info } = await sharp(src).raw().ensureAlpha().toBuffer({ resolveWithObject: true });
  let x0 = info.width, y0 = info.height, x1 = 0, y1 = 0;
  for (let y = 0; y < info.height; y++) for (let x = 0; x < info.width; x++) if (data[(y * info.width + x) * 4 + 3] > 8) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  const kk = w / (x1 - x0);
  const rw = Math.round(info.width * kk), rh = Math.round(info.height * kk);
  const left = Math.round(cx - ((x0 + x1) / 2) * kk), top = Math.round(cy - ((y0 + y1) / 2) * kk);
  let img = sharp(src).resize(rw, rh, { kernel: 'lanczos3' });
  if (soften) img = img.blur(0.3 + soften);
  const { data: d2, info: i2 } = await img.raw().ensureAlpha().toBuffer({ resolveWithObject: true });
  let seed = 12345;
  const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
  const gauss = () => Math.sqrt(-2 * Math.log(rnd() + 1e-9)) * Math.cos(2 * Math.PI * rnd());
  for (let i = 0; i < d2.length; i += 4) {
    if (!d2[i + 3]) continue;
    const n = gauss() * grain;
    for (let c = 0; c < 3; c++) d2[i + c] = Math.max(0, Math.min(255, Math.round(d2[i + c] * (1 - haze) + hazeColor[c] * haze + n)));
    if (opacity < 1) d2[i + 3] = Math.round(d2[i + 3] * opacity);
  }
  // слой может выходить за экран — обрезку делает compose
  const input = await sharp(d2, { raw: { width: i2.width, height: i2.height, channels: 4 } }).png().toBuffer();
  return { layer: { input, left, top, w: i2.width, h: i2.height }, pt: (px, py) => [left + px * kk, top + py * kk], box: [left + x0 * kk, top + y0 * kk, left + x1 * kk, top + y1 * kk], k: kk };
}
/** Обрезать слой по экрану (sharp не принимает слои за краем). */
async function clipLayer(l, W, H) {
  const x0 = Math.max(0, l.left), y0 = Math.max(0, l.top);
  const x1 = Math.min(W, l.left + l.w), y1 = Math.min(H, l.top + l.h);
  if (x1 <= x0 || y1 <= y0) return null;
  const input = await sharp(l.input).extract({ left: x0 - l.left, top: y0 - l.top, width: x1 - x0, height: y1 - y0 }).png().toBuffer();
  return { input, left: x0, top: y0 };
}
/** Контактная тень на холме (солнце слева → тень вправо). */
export function groundShadow(W, H, { cx, cy, rx, ry, dx = 0, opacity = 0.42 }) {
  const svg = svgDoc(W, H, `<defs><filter id="b" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="${(ry * 0.55).toFixed(1)}"/></filter>` +
    `<filter id="b2" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="${(ry * 0.22).toFixed(1)}"/></filter></defs>` +
    `<ellipse cx="${cx + dx}" cy="${cy}" rx="${rx}" ry="${ry}" fill="#0f1f05" opacity="${opacity * 0.7}" filter="url(#b)"/>` +
    `<ellipse cx="${cx + dx * 0.4}" cy="${cy}" rx="${rx * 0.62}" ry="${ry * 0.45}" fill="#0a1503" opacity="${opacity}" filter="url(#b2)"/>`);
  return { input: renderSvg(svg), top: 0, left: 0 };
}

// ---------------------------------------------------------------- формы системы
const TAN = Math.tan((T.shape.slantDeg * Math.PI) / 180);
export const slantDx = (h) => h * TAN;
const P = () => C.plate;
/**
 * Плашка: прямоугольник от края экрана, внутренний край скошен на slantDeg (наклон как у курсива: верх правее низа).
 * side 'left' — от x=0 до right (right — x верхнего угла внутреннего края), 'right' — от left до W,
 * 'center' — скошены обе стороны. lead — оранжевая «передняя кромка» по скошенному краю.
 */
export function plate({ side, x0 = 0, x1, y0, y1, W, alpha = C.plateAlpha, lead = true, fill }) {
  const h = y1 - y0, d = slantDx(h);
  let pts;
  if (side === 'left') pts = [[0, y0], [x1, y0], [x1 - d, y1], [0, y1]];
  else if (side === 'right') pts = [[x0, y0], [W, y0], [W, y1], [x0 - d, y1]];
  else pts = [[x0, y0], [x1, y0], [x1 - d, y1], [x0 - d, y1]];
  const poly = `<polygon points="${pts.map((p) => p.map((v) => v.toFixed(1)).join(',')).join(' ')}" fill="${fill || P()}" fill-opacity="${alpha}"/>`;
  let edge = '';
  if (lead) {
    const lw = T.line.lead;
    if (side === 'left' || side === 'center') edge += `<line x1="${pts[1][0]}" y1="${y0}" x2="${pts[2][0]}" y2="${y1}" stroke="${C.signal}" stroke-width="${lw}"/>`;
    if (side === 'right' || side === 'center') edge += `<line x1="${pts[0][0]}" y1="${y0}" x2="${pts[3][0]}" y2="${y1}" stroke="${C.signal}" stroke-width="${lw}"/>`;
  }
  return poly + edge;
}
/** Двойная линия (ореол + сердцевина) — ≥ 3:1 к любому фону. */
export function dline(d, { w = 1.5 } = {}) {
  return `<path d="${d}" fill="none" stroke="${C.halo}" stroke-width="${w + 2}" stroke-linejoin="round" stroke-linecap="round"/>` +
    `<path d="${d}" fill="none" stroke="${C.ink}" stroke-width="${w}" stroke-linejoin="round" stroke-linecap="round"/>`;
}
/** Точка-якорь: ореол, кольцо ink, сердцевина signal. */
export function dot(x, y, r = 4.5) {
  return `<circle cx="${x}" cy="${y}" r="${r + 2.5}" fill="${C.halo}"/><circle cx="${x}" cy="${y}" r="${r + 1}" fill="${C.ink}"/><circle cx="${x}" cy="${y}" r="${r - 0.5}" fill="${C.signal}"/>`;
}
/**
 * Выноска-характеристика: бирка (полупрозрачная, скошенная) + полка (нижний край бирки, основная линия)
 * + наклонная к якорю. tag {x, y (верх), w, h}, anchor [ax, ay], shelf: 'left'|'right' — с какого угла полки уходит линия.
 */
export function callout({ x, y, w, h = 64, anchor, from = 'left', label, value, lang = 'ru' }) {
  const d = slantDx(h);
  const shapes = `<polygon points="${x + d},${y} ${x + w + d},${y} ${x + w},${y + h} ${x},${y + h}" fill="${C.plate}" fill-opacity="${C.plateAlpha}"/>`;
  const sx = from === 'left' ? x : x + w;
  const [ax, ay] = anchor;
  const line = dline(`M${x} ${y + h} L${x + w} ${y + h}`, { w: 1.5 }) + dline(`M${sx} ${y + h} L${ax} ${ay}`, { w: 1.25 }) + dot(ax, ay);
  const texts = [
    { x: x + 16 + d * 0.62, y: y + 24, size: 14, f: 's400', text: label, id: `выноска: ${label}` },
    { x: x + 16 + d * 0.22, y: y + 50, size: 19, f: 'u500', text: value, ls: 0.01, id: `значение: ${label}` },
  ];
  return { shapes, line, texts };
}

// ---------------------------------------------------------------- сборка
const lin = (c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
const lum = (r, g, b) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
export const hexLum = (h) => lum(parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16));
export const ratio = (a, b) => { const [x, y] = [hexLum(a), hexLum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

/**
 * Собрать экран. layers — слои дрона и тени (под плашками), shapes — SVG плашек и линий,
 * overShapes — SVG поверх всего (выноски у дрона, кольцо фокуса), texts — элементы textEl.
 */
export async function compose({ W, H, base, layers = [], shapes = '', overShapes = '', texts = [] }) {
  const ls = [];
  for (const l of layers) {
    if (l.w != null) { const c = await clipLayer(l, W, H); if (c) ls.push(c); } else ls.push(l);
  }
  const shapesPng = renderSvg(svgDoc(W, H, shapes));
  const overPng = renderSvg(svgDoc(W, H, overShapes));
  const bg = await sharp(base).composite([...ls, { input: shapesPng, top: 0, left: 0 }, { input: overPng, top: 0, left: 0 }]).png().toBuffer();
  const bgRaw = await sharp(bg).removeAlpha().raw().toBuffer();
  const rows = [];
  const groups = new Map();
  for (const t of texts) {
    if (!groups.has(t.f)) groups.set(t.f, []);
    groups.get(t.f).push(t);
    if (t.skipContrast) continue;
    const b = new Resvg(svgDoc(W, H, textEl(t)), resvgOpt(t.f)).getBBox();
    if (!b) continue;
    const x0 = Math.max(0, Math.floor(b.x)), y0 = Math.max(0, Math.floor(b.y));
    const x1 = Math.min(W, Math.ceil(b.x + b.width)), y1 = Math.min(H, Math.ceil(b.y + b.height));
    if (x1 <= x0 || y1 <= y0) continue;
    const Lt = hexLum(t.fill || C.ink);
    let worst = Infinity;
    const vals = [];
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
      const i = (y * W + x) * 3;
      const Lb = lum(bgRaw[i], bgRaw[i + 1], bgRaw[i + 2]);
      const cr = Lt < Lb ? (Lb + 0.05) / (Lt + 0.05) : (Lt + 0.05) / (Lb + 0.05);
      vals.push(cr);
      if (cr < worst) worst = cr;
    }
    vals.sort((a, c) => a - c);
    rows.push({ id: t.id || t.text.slice(0, 32), fill: t.fill || C.ink, size: t.size, f: t.f, worst: +worst.toFixed(2), p5: +vals[Math.floor(vals.length * 0.05)].toFixed(2), bbox: [x0, y0, x1, y1] });
  }
  const textLayers = [...groups.entries()].map(([k, arr]) => ({ input: new Resvg(svgDoc(W, H, arr.map(textEl).join('')), resvgOpt(k)).render().asPng(), top: 0, left: 0 }));
  const png = await sharp(bg).composite(textLayers).png().toBuffer();
  return { png, rows };
}

/**
 * Стрелка-иконка (в Commissioner нет глифов ↗↓↑ — проверено рендером): тонкий штрих как у текста,
 * квадрат size (≈ высота строчных), x/y — левый нижний угол на базовой линии. dir: 'ne' | 'down' | 'up'.
 */
export function arrow(x, y, size, dir = 'ne', color = C.ink, w = 1.5) {
  const s = size, h = s * 0.42;
  let d;
  if (dir === 'ne') d = `M${x} ${y} L${x + s} ${y - s} M${x + s - h * 1.25} ${y - s} L${x + s} ${y - s} L${x + s} ${y - s + h * 1.25}`;
  else if (dir === 'down') d = `M${x + s / 2} ${y - s * 1.1} L${x + s / 2} ${y} M${x + s / 2 - h} ${y - h} L${x + s / 2} ${y} L${x + s / 2 + h} ${y - h}`;
  else d = `M${x + s / 2} ${y} L${x + s / 2} ${y - s * 1.1} M${x + s / 2 - h} ${y - s * 1.1 + h} L${x + s / 2} ${y - s * 1.1} L${x + s / 2 + h} ${y - s * 1.1 + h}`;
  return `<path d="${d}" fill="none" stroke="${color}" stroke-width="${w}" stroke-linecap="square" stroke-linejoin="miter"/>`;
}

/**
 * Выноска v3 (полка + наклон 12°): бирка над полкой; полка — нижний край бирки, при необходимости
 * продлевается вбок до отвеса; отвес идёт вертикально к якорю, поэтому линии всех бирок параллельны и не
 * пересекаются (наклон 12° проверен и отклонён: при колонке бирок линии верхних проходили сквозь нижние).
 * mode 'below' — бирка под якорем: отвес от верхнего края бирки до якоря.
 */
export function callout3({ x, y, w, h = 64, anchor, label, value, mode = 'shelf', labelSize = 14, valueSize = 19, lean = 0 }) {
  const d = slantDx(h), [ax, ay] = anchor;
  const shapes = `<polygon points="${x + d},${y} ${x + w + d},${y} ${x + w},${y + h} ${x},${y + h}" fill="${C.plate}" fill-opacity="${C.plateAlpha}"/>`;
  let line;
  if (mode === 'below') {
    line = dline(`M${x} ${y + h} L${x + w} ${y + h}`, { w: 1.5 }) + dline(`M${ax} ${y} L${ax} ${ay}`, { w: 1.25 }) + dot(ax, ay);
  } else {
    const sy = y + h;
    const xs = ax + (ay - sy) * lean; // lean 0 — отвес: линии параллельны и не пересекаются
    const sx0 = Math.min(x, xs), sx1 = Math.max(x + w, xs);
    line = dline(`M${sx0} ${sy} L${sx1} ${sy}`, { w: 1.5 }) + dline(`M${xs} ${sy} L${ax} ${ay}`, { w: 1.25 }) + dot(ax, ay);
  }
  const texts = [{ x: x + 16 + d * 0.62, y: y + 24, size: labelSize, f: 's400', text: label, id: `выноска: ${label}` }];
  if (value != null) texts.push({ x: x + 16 + d * 0.22, y: y + 50, size: valueSize, f: 'u500', text: value, ls: 0.01, id: `значение: ${label}` });
  return { shapes, line, texts };
}

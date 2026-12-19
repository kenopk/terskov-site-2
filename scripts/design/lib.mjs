/**
 * Общие функции для статичных экранов концепции (концептолог, 2026-12-18).
 * Сборка: фото (слои sky/hill) + рендер дрона (sharp) + SVG-слой форм + SVG-слой текста (resvg-js
 * со шрифтами концепции). Контраст каждого текстового элемента считается по реальным пикселям
 * фона под его рамкой (худший пиксель), как в docs/ux/zones.py.
 *
 * Зависимости: sharp (из проекта), @resvg/resvg-js и TTF-шрифты для рендера — из временной папки
 * DESIGN_TMP (по умолчанию /home/user/design-tmp, там `npm i @resvg/resvg-js @expo-google-fonts/geologica
 * @expo-google-fonts/pt-serif @expo-google-fonts/pt-mono`). В package.json проекта не добавляются.
 */
import sharp from 'sharp';
import { createRequire } from 'node:module';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import tokens from '../../design-tokens.json' with { type: 'json' };

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const TMP = process.env.DESIGN_TMP || '/home/user/design-tmp';
const req = createRequire(join(TMP, 'package.json'));
const { Resvg } = req('@resvg/resvg-js');
const E = join(TMP, 'node_modules/@expo-google-fonts');
export const FONT_FILES = [
  'geologica/200ExtraLight/Geologica_200ExtraLight.ttf',
  'geologica/300Light/Geologica_300Light.ttf',
  'geologica/400Regular/Geologica_400Regular.ttf',
  'geologica/500Medium/Geologica_500Medium.ttf',
  'pt-serif/400Regular_Italic/PTSerif_400Regular_Italic.ttf',
  'pt-mono/400Regular/PTMono_400Regular.ttf',
].map((f) => join(E, f));

export const C = tokens.color;
export const T = tokens;

const RESVG = { font: { fontFiles: FONT_FILES, loadSystemFonts: false, defaultFontFamily: 'Geologica' } };

export function esc(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
export const svgDoc = (W, H, inner) => `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${inner}</svg>`;
export function renderSvg(svg) {
  return new Resvg(svg, RESVG).render().asPng();
}

/** Сетка: 12 колонок, поля и межколонник из токенов. */
export function grid(W) {
  const g = W >= 1024 ? T.grid.desktop : W >= 768 ? T.grid.tablet : T.grid.mobile;
  const cols = g.columns, m = g.margin, gut = g.gutter;
  const cw = (W - 2 * m - (cols - 1) * gut) / cols;
  return {
    cols, m, gut, cw,
    x: (n) => m + (n - 1) * (cw + gut),
    end: (n) => m + n * cw + (n - 1) * gut,
    span: (a, b) => m + b * cw + (b - 1) * gut - (m + (a - 1) * (cw + gut)),
  };
}

const FAM = { sans: 'Geologica', serif: 'PT Serif', mono: 'PT Mono' };
/** Текстовый элемент. o: {x,y(базовая линия),size,font:'sans'|'serif'|'mono',weight,italic,fill,anchor,ls(em),text,id} */
export function textEl(o) {
  const fam = FAM[o.font || 'sans'];
  const ls = o.ls ? ` letter-spacing="${(o.ls * o.size).toFixed(2)}"` : '';
  const st = o.italic ? ' font-style="italic"' : '';
  const anchor = o.anchor ? ` text-anchor="${o.anchor}"` : '';
  const op = o.opacity != null ? ` opacity="${o.opacity}"` : '';
  return `<text xml:space="preserve" x="${o.x}" y="${o.y}" font-family="${fam}" font-weight="${o.weight || 400}" font-size="${o.size}"${st}${ls}${anchor}${op} fill="${o.fill || C.ink}">${esc(o.text)}</text>`;
}
/** Ширина строки (по рендеру resvg). */
const bboxCache = new Map();
export function measure(o) {
  const el = textEl({ ...o, x: 10, y: o.size * 1.5, anchor: undefined });
  if (bboxCache.has(el)) return bboxCache.get(el);
  const r = new Resvg(svgDoc(4000, Math.ceil(o.size * 3), el), RESVG);
  const b = r.getBBox();
  const res = b ? { w: b.width, left: b.x - 10, h: b.height } : { w: 0, left: 0, h: 0 };
  bboxCache.set(el, res);
  return res;
}

/** Фото с параллаксом: hillDy/skyDy — доли высоты экрана (+ вниз). cover, по центру. */
export async function photo(W, H, { hillDy = 0, skyDy = 0, focusX = 0.5 } = {}) {
  const lay = (f) => sharp(join(ROOT, 'assets/images/layers', f)).resize(W, H, { fit: 'cover', position: focusX < 0.4 ? 'left' : focusX > 0.6 ? 'right' : 'centre' }).png().toBuffer();
  const [sky, hill] = await Promise.all([lay('sky.png'), lay('hill.png')]);
  const shift = async (buf, dyFrac) => {
    const dy = Math.round(dyFrac * H);
    if (dy === 0) return { input: buf, top: 0, left: 0 };
    if (dy > 0) return { input: await sharp(buf).extract({ left: 0, top: 0, width: W, height: H - dy }).png().toBuffer(), top: dy, left: 0 };
    return { input: await sharp(buf).extract({ left: 0, top: -dy, width: W, height: H + dy }).png().toBuffer(), top: 0, left: 0 };
  };
  return sharp({ create: { width: W, height: H, channels: 4, background: '#7fa6e6' } })
    .composite([await shift(sky, skyDy), await shift(hill, hillDy)]).png().toBuffer();
}

const RENDER_BBOX = {
  'drone-hero.png': [128, 239, 1472, 761], 'drone-left.png': [128, 100, 1472, 900],
  'drone-right.png': [128, 100, 1472, 900], 'drone-top.png': [112, 334, 1488, 1266],
};
/** Рендер дрона: ширина рамки модели w, центр рамки (cx, cy). Возвращает слой и функцию перевода точек рендера в экран. */
export async function drone(file, { cx, cy, w }) {
  const [x0, y0, x1, y1] = RENDER_BBOX[file];
  const k = w / (x1 - x0);
  const meta = await sharp(join(ROOT, 'assets/models/renders', file)).metadata();
  const rw = Math.round(meta.width * k), rh = Math.round(meta.height * k);
  const left = Math.round(cx - ((x0 + x1) / 2) * k), top = Math.round(cy - ((y0 + y1) / 2) * k);
  let input = await sharp(join(ROOT, 'assets/models/renders', file)).resize(rw, rh).png().toBuffer();
  return {
    layer: { input, left, top },
    pt: (px, py) => [left + px * k, top + py * k],
    box: [left + x0 * k, top + y0 * k, left + x1 * k, top + y1 * k],
  };
}

const lin = (c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
const lum = (r, g, b) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
const hexLum = (h) => lum(parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16));

/**
 * Собрать экран. shapes — SVG-строка форм (плашки, линии), texts — массив элементов textEl-опций.
 * Возвращает PNG и таблицу контраста.
 */
export async function compose({ W, H, base, layers = [], shapes = '', texts = [], overlays = [] }) {
  const shapesPng = renderSvg(svgDoc(W, H, shapes));
  const bg = await sharp(base).composite([...layers, { input: shapesPng, top: 0, left: 0 }]).png().toBuffer();
  const bgRaw = await sharp(bg).removeAlpha().raw().toBuffer();
  const rows = [];
  for (const t of texts) {
    if (t.skipContrast) continue;
    const r = new Resvg(svgDoc(W, H, textEl(t)), RESVG);
    const b = r.getBBox();
    if (!b) continue;
    const x0 = Math.max(0, Math.floor(b.x)), y0 = Math.max(0, Math.floor(b.y));
    const x1 = Math.min(W, Math.ceil(b.x + b.width)), y1 = Math.min(H, Math.ceil(b.y + b.height));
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
    if (!vals.length) continue; // элемент целиком за краем кадра
    vals.sort((a, b2) => a - b2);
    rows.push({ id: t.id || t.text.slice(0, 28), fill: t.fill || C.ink, size: t.size, worst: +worst.toFixed(2), p5: +vals[Math.floor(vals.length * 0.05)].toFixed(2), bbox: [x0, y0, x1, y1] });
  }
  const textPng = renderSvg(svgDoc(W, H, texts.map(textEl).join('')));
  const png = await sharp(bg).composite([{ input: textPng, top: 0, left: 0 }, ...overlays]).png().toBuffer();
  return { png, rows };
}

/** Линия-выноска с полкой (ГОСТ 2.316): точка на детали → наклонная → полка, надпись над полкой. */
export function leader({ from, elbow, shelfTo, label, size = 15, side = 'left' }) {
  const [fx, fy] = from, [ex, ey] = elbow;
  const sx = shelfTo;
  const s = `<circle cx="${fx}" cy="${fy}" r="3.5" fill="${C.paper}" stroke="${C.ink}" stroke-width="1.5"/>` +
    `<path d="M${fx} ${fy} L${ex} ${ey} L${sx} ${ey}" fill="none" stroke="${C.ink}" stroke-width="1"/>`;
  const tx = side === 'left' ? Math.min(ex, sx) : Math.min(ex, sx);
  return { shape: s, text: { x: tx, y: ey - 8, size, text: label, id: `выноска «${label}»` } };
}

export function contrastTable(name, rows) {
  const lines = rows.map((r) => `| ${name} | ${r.id} | ${r.size} | ${r.fill} | ${r.worst.toFixed(2)} | ${r.p5.toFixed(2)} | ${r.worst >= 4.5 ? 'да' : 'НЕТ'} |`);
  return lines.join('\n');
}

/** Перенос по словам под ширину (по замеру resvg). */
export function wrapText(text, maxW, o) {
  // типографика набора: неразрывный пробел после слов из 1–2 букв и чисел («от 0 до 100», «и проектировщик»)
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

// ======================================================================================
// v2 (раунд 1, 2026-12-18): кадр фото на секцию (R16), дрон с согласованной перспективой.
// ======================================================================================
const SRC_W = 1920, SRC_H = 1080;
/**
 * Кадр фото: масштаб s (1 = cover), точка кадрирования fx/fy (0 — левый/верхний край исходника,
 * 1 — правый/нижний), hillDy — параллакс холма в долях H. s ≤ 1,2: на 1440 это ≤ 1:1 к исходнику 1920 (R6).
 * Возвращает буфер и функцию horizonAt(x) — y линии горизонта на экране (по альфе слоя холма).
 */
export async function photoFrame(W, H, { s = 1, fx = 0.5, fy = 0.5, hillDy = 0 } = {}) {
  const k = Math.max(W / SRC_W, H / SRC_H) * s;
  const sw = Math.round(SRC_W * k), sh = Math.round(SRC_H * k);
  const left = Math.round(fx * (sw - W)), top = Math.round(fy * (sh - H));
  const lay = (f) => sharp(join(ROOT, 'assets/images/layers', f)).resize(sw, sh).extract({ left, top, width: W, height: H }).png().toBuffer();
  const [sky, hill] = await Promise.all([lay('sky.png'), lay('hill.png')]);
  const dy = Math.round(hillDy * H);
  let hillIn = { input: hill, top: 0, left: 0 };
  if (dy > 0) hillIn = { input: await sharp(hill).extract({ left: 0, top: 0, width: W, height: H - dy }).png().toBuffer(), top: dy, left: 0 };
  const buf = await sharp({ create: { width: W, height: H, channels: 4, background: '#7fa6e6' } }).composite([{ input: sky, top: 0, left: 0 }, hillIn]).png().toBuffer();
  const a = await sharp(hill).extractChannel(3).raw().toBuffer();
  const hz = new Int32Array(W);
  for (let x = 0; x < W; x++) { let y = 0; while (y < H && a[y * W + x] < 128) y++; hz[x] = y + dy; }
  return { buf, horizonAt: (x) => hz[Math.max(0, Math.min(W - 1, Math.round(x)))], frame: { s, fx, fy, hillDy, k: +k.toFixed(4), crop: [left, top] } };
}

/**
 * Дрон v2: рендер из DESIGN_TMP/render/out (камера согласована с горизонтом), ширина рамки модели w, центр (cx, cy).
 * Встраивание в фото без выдумок: haze — доля воздушной дымки (смешение с цветом неба у горизонта, растёт с дальностью),
 * grain — зерно как у фото (σ в уровнях), soften — лёгкое смягчение (фото не идеально резкое). Тень — отдельно (groundShadow).
 */
export async function droneV2(file, { cx, cy, w, haze = 0.06, grain = 2.2, soften = 0.35, hazeColor = [170, 196, 232] }) {
  const src = join(TMP, 'render/out', file);
  const { data, info } = await sharp(src).raw().ensureAlpha().toBuffer({ resolveWithObject: true });
  let x0 = info.width, y0 = info.height, x1 = 0, y1 = 0;
  for (let y = 0; y < info.height; y++) for (let x = 0; x < info.width; x++) if (data[(y * info.width + x) * 4 + 3] > 8) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  const kk = w / (x1 - x0);
  const rw = Math.round(info.width * kk), rh = Math.round(info.height * kk);
  const left = Math.round(cx - ((x0 + x1) / 2) * kk), top = Math.round(cy - ((y0 + y1) / 2) * kk);
  let img = sharp(src).resize(rw, rh);
  if (soften) img = img.blur(0.3 + soften);
  const { data: d2, info: i2 } = await img.raw().ensureAlpha().toBuffer({ resolveWithObject: true });
  let seed = 12345;
  const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
  const gauss = () => Math.sqrt(-2 * Math.log(rnd() + 1e-9)) * Math.cos(2 * Math.PI * rnd());
  for (let i = 0; i < d2.length; i += 4) {
    if (!d2[i + 3]) continue;
    const n = gauss() * grain;
    for (let c = 0; c < 3; c++) d2[i + c] = Math.max(0, Math.min(255, Math.round(d2[i + c] * (1 - haze) + hazeColor[c] * haze + n)));
  }
  const input = await sharp(d2, { raw: { width: i2.width, height: i2.height, channels: 4 } }).png().toBuffer();
  return {
    layer: { input, left, top },
    pt: (px, py) => [left + px * kk, top + py * kk],
    box: [left + x0 * kk, top + y0 * kk, left + x1 * kk, top + y1 * kk],
  };
}

/** Контактная тень на холме: мягкий эллипс (солнце слева ~27° → тень уходит вправо). SVG-слой с multiply-подобным видом через тёмно-зелёный. */
export function groundShadow(W, H, { cx, cy, rx, ry, dx = 0, opacity = 0.45 }) {
  const svg = svgDoc(W, H, `<defs><filter id="b" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="${(ry * 0.55).toFixed(1)}"/></filter>` +
    `<filter id="b2" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="${(ry * 0.22).toFixed(1)}"/></filter></defs>` +
    `<ellipse cx="${cx + dx}" cy="${cy}" rx="${rx}" ry="${ry}" fill="#0f1f05" opacity="${opacity * 0.7}" filter="url(#b)"/>` +
    `<ellipse cx="${cx + dx * 0.4}" cy="${cy}" rx="${rx * 0.62}" ry="${ry * 0.45}" fill="#0a1503" opacity="${opacity}" filter="url(#b2)"/>`);
  return { input: renderSvg(svg), top: 0, left: 0 };
}

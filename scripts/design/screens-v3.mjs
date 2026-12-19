#!/usr/bin/env node
/**
 * Экраны концепции v3 «Лётные испытания» — концептолог, 2026-12-19.
 * Правки владельца к КТ1, решения R18–R23 (docs/plan.md), UX v2 (plates/callouts/scroll/mobile), motion v2.
 * Запуск: node scripts/design/screens-v3.mjs [имя ...] → docs/design/screens/v3/*.png, contrast-v3.json (в DESIGN_TMP)
 * Тексты — docs/copy/strings.json. Фото — кадры photoFrames (оригинал 4510×3627). Дрон — рендеры с материалом accent = signal.
 */
import sharp from 'sharp';
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { C, T, TMP, ensureFonts, measure, wrap, compose, svgDoc, renderSvg, photoFrame, drone, groundShadow, plate, dline, dot, callout, callout3, slantDx, arrow } from './lib3.mjs';

const DOCS = process.env.DOCS_DIR || '/mnt/project-files/site-rezume-v2/docs';
const OUT = join(DOCS, 'design/screens/v3');
mkdirSync(OUT, { recursive: true });
const S = JSON.parse(readFileSync(join(DOCS, 'copy/strings.json'), 'utf8'));
let LANG = 'ru';
const t = (o) => (typeof o === 'string' ? o : o[LANG]);
const FR = T.photoFrames;
const TY = T.type;
const sz = (k) => TY[k].size.at1440;
const INK = C.ink;

// ---------------------------------------------------------------- компоненты
const ACTIVE_NONE = null;
/** Шапка: скошенная плашка-язычок у правого края. active — ключ пункта. */
function header({ W, active = ACTIVE_NONE, mobile = false }) {
  const shapes = [], texts = [], over = [];
  const y = mobile ? 34 : 38;
  if (mobile) {
    const w = 236, h = 52;
    shapes.push(plate({ side: 'right', x0: W - w, y0: 0, y1: h, W, lead: false }));
    const items = [['RU', LANG === 'ru'], ['EN', LANG === 'en']];
    let x = W - w + 26;
    for (const [s, on] of items) { texts.push({ x, y, size: 14, f: on ? 'u500' : 'u400', text: s, id: `шапка ${s}` }); if (on) shapes.push(`<rect x="${x}" y="${y + 8}" width="${measure({ f: 'u500', size: 14, text: s }).w + 1}" height="2" fill="${C.signal}"/>`); x += 34; }
    texts.push({ x: W - 24, y, size: 14, f: 'u500', anchor: 'end', text: t(S.ui.menu), id: 'шапка Меню' });
    return { shapes: shapes.join(''), texts, over: '' };
  }
  const nav = ['projects', 'skills', 'experience', 'education', 'contact'];
  const size = 15, gap = 28;
  const parts = nav.map((k) => ({ k, text: t(S.ui.nav[k]) }));
  const pdf = t(S.ui.download_cv_short);
  const widths = parts.map((p) => measure({ f: p.k === active ? 'u500' : 'u400', size, text: p.text }).w);
  const langW = 52, pdfW = measure({ f: 'u500', size, text: pdf }).w + 18;
  const total = widths.reduce((a, b) => a + b, 0) + gap * parts.length + langW + 40 + pdfW;
  const right = W - 80;
  let x = right - total;
  const h = 60;
  shapes.push(plate({ side: 'right', x0: x - 40 + slantDx(h), y0: 0, y1: h, W, lead: false }));
  parts.forEach((p, i) => {
    const on = p.k === active;
    texts.push({ x, y, size, f: on ? 'u500' : 'u400', text: p.text, id: `шапка ${p.text}` });
    if (on) shapes.push(`<rect x="${x}" y="${y + 9}" width="${widths[i]}" height="2" fill="${C.signal}"/>`);
    x += widths[i] + gap;
  });
  texts.push({ x, y, size, f: LANG === 'ru' ? 'u500' : 'u400', text: 'RU', id: 'шапка RU' });
  texts.push({ x: x + 28, y, size, f: LANG === 'en' ? 'u500' : 'u400', text: 'EN', id: 'шапка EN' });
  const lx = LANG === 'ru' ? x : x + 28;
  shapes.push(`<rect x="${lx}" y="${y + 9}" width="${measure({ f: 'u500', size, text: LANG.toUpperCase() }).w}" height="2" fill="${C.signal}"/>`);
  x += langW + 40;
  texts.push({ x, y, size, f: 'u500', text: pdf, id: 'шапка PDF' });
  shapes.push(arrow(x + pdfW - 12, y, 10, 'down'));
  return { shapes: shapes.join(''), texts, over: '' };
}
/** Имя + роль на небе. Дымка — вытянутое облако plate под именем. */
function nameBlock({ x = 80, y1 = 236, size = sz('display'), roleSize = sz('subhead'), roleY, haze = true, W }) {
  const lh = size * TY.display.lineHeight;
  const [a, b] = t(S.person.name_short).split(' ');
  const texts = [
    { x: x - 0.02 * size, y: y1, size, f: 'd200', ls: -0.03, text: a, id: 'имя, строка 1' },
    { x: x - 0.02 * size, y: y1 + lh, size, f: 'd200', ls: -0.03, text: b, id: 'имя, строка 2' },
  ];
  const ry = roleY ?? y1 + lh + roleSize * 1.9;
  const roleLines = roleSize < 24 ? wrap(t(S.person.role), W - 2 * x, { f: 's300', size: roleSize }) : [t(S.person.role)];
  roleLines.forEach((l, i) => texts.push({ x, y: ry + i * roleSize * 1.25, size: roleSize, f: 's300', text: l, id: `роль ${i + 1}` }));
  const wName = Math.max(...texts.slice(0, 2).map((e) => measure(e).w));
  let shapes = '';
  if (haze) {
    const top = y1 - size * 0.8, bot = y1 + lh + size * 0.18;
    const cx = x + wName / 2 + size * 0.1, cy = (top + bot) / 2, rx = wName / 2 + size * 0.8, ryy = (bot - top) / 2 + size * 0.3;
    shapes = `<defs><filter id="hz" x="-30%" y="-60%" width="160%" height="220%"><feGaussianBlur stdDeviation="${T.haze.blur}"/></filter></defs>` +
      `<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ryy}" fill="${C.plate}" fill-opacity="${T.haze.alphaCore}" filter="url(#hz)"/>`;
  }
  return { texts, shapes, box: [x, y1 - size * 0.75, x + wName, ry + 10], roleY: ry, roleLines };
}
/** Скорость: концевые следы с законцовок (motion B7) — две ленты plate, сходящие на нет. */
function trails(pts, dx, dy, w = 1.5) {
  return pts.map(([x, y], i) => `<defs><linearGradient id="tr${i}${Math.round(x)}" x1="${x}" y1="${y}" x2="${x + dx}" y2="${y + dy}" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="${C.plate}" stop-opacity="0.75"/><stop offset="1" stop-color="${C.plate}" stop-opacity="0"/></linearGradient></defs>` +
    `<line x1="${x}" y1="${y}" x2="${x + dx}" y2="${y + dy}" stroke="url(#tr${i}${Math.round(x)})" stroke-width="${w}" stroke-linecap="round"/>`).join('');
}
/** Верхний x внутреннего края левой плашки, чтобы скошенный край у низа был на 56 px правее содержимого. */
const leftX1 = (contentRight, y0, y1) => Math.round(contentRight + 56 + slantDx(y1 - y0));
/** Центральная плашка: левый край не ближе 64 px к тексту вверху, правый — 56 px от содержимого внизу. */
const centerPlate = (xL, xR, y0, y1) => plate({ side: 'center', x0: xL - 64, x1: Math.round(xR + 56 + slantDx(y1 - y0)), y0, y1, W });
/** H2 на плашке. */
const h2 = (x, y, text) => ({ x: x - 0.02 * sz('h2'), y, size: sz('h2'), f: 'd250', ls: -0.025, text, id: `H2 ${text}` });
/** Абзац: перенос, межстрочный по токену. */
function para(text, x, y, maxW, key = 'body', f = 'u300', id = 'абзац') {
  const size = typeof key === 'number' ? key : sz(key);
  const lh = typeof key === 'number' ? size * 1.5 : size * TY[key].lineHeight;
  const lines = wrap(text, maxW, { f, size });
  return { texts: lines.map((l, i) => ({ x, y: y + i * lh, size, f, text: l, id: `${id} ${i + 1}` })), bottom: y + (lines.length - 1) * lh, lines };
}
async function save(name, png, rows, extra = {}) {
  writeFileSync(join(OUT, `${name}.png`), png);
  const all = existsSync(join(TMP, 'v3/contrast-v3.json')) ? JSON.parse(readFileSync(join(TMP, 'v3/contrast-v3.json'), 'utf8')) : {};
  all[name] = { rows, ...extra };
  writeFileSync(join(TMP, 'v3/contrast-v3.json'), JSON.stringify(all, null, 1));
  const min = rows.length ? Math.min(...rows.map((r) => r.worst)) : null;
  const bad = rows.filter((r) => r.worst < 4.5);
  console.log(`${name}: ${rows.length} текстов, минимум ${min}${bad.length ? '  НЕ ПРОХОДЯТ: ' + bad.map((r) => `${r.id} ${r.worst}`).join('; ') : ''}`);
}

// ---------------------------------------------------------------- экраны
const W = 1440, H = 900;

async function heroBase({ withLead = false, state }) {
  const ph = await photoFrame(W, H, FR.desktop.hero);
  const hd = header({ W });
  const nb = nameBlock({ W });
  const texts = [...hd.texts, ...nb.texts];
  let shapes = nb.shapes + hd.shapes;
  return { ph, texts, shapes, nb };
}

/** Первый экран: влёт — дрон ещё далеко, в развороте с креном, следы с законцовок. */
async function heroFlyIn() {
  const b = await heroBase({});
  const d = await drone('vtol-bankL.png', { cx: 1112, cy: 292, w: 236, haze: 0.16, soften: 0.45 });
  const [x0, y0, x1, y1] = d.box;
  const over = trails([[x0 + 6, y0 + 0.1 * (y1 - y0)], [x1 - 4, y1 - 0.06 * (y1 - y0)]], 250, -95, 1.5);
  const r = await compose({ W, H, base: b.ph.buf, layers: [d.layer], shapes: b.shapes + over, texts: b.texts });
  await save('a1-hero-flyin-1440', r.png, r.rows);
}

/** Крупный план: дрон ≈ 3× покоя, камера и жгуты видны, 6 бирок-характеристик. */
async function heroCloseup(lang = 'ru', name = 'a2-hero-closeup-1440') {
  LANG = lang;
  const b = await heroBase({});
  const d = await drone('vtol-close3R.png', { cx: 800, cy: 640, w: 1200, haze: 0.0, soften: 0.15, grain: 1.6 });
  // якоря (пиксели рендера vtol-close3R 3600×2250, сняты по картинке; точка — на краю детали со стороны бирки)
  const A = {
    camera: d.pt(2070, 1179), wiring: d.pt(2270, 1066), lift: d.pt(2493, 900),
    gnss: d.pt(1872, 990), wing: d.pt(540, 972), pusher: d.pt(1512, 1368),
  };
  const val = t(S.drone.callout_value_pending);
  const lab = Object.fromEntries(S.drone.callouts.map((c) => [c.id, t(c.label)]));
  let shapes = b.shapes, over = '';
  const texts = [...b.texts];
  const add = (co) => { shapes += co.shapes; over += co.line; texts.push(...co.texts); };
  // правая колонка: сверху вниз — якоря слева направо (наклонные параллельны, не пересекаются)
  const tw = 176, th = 64, cx = 1170;
  ['gnss', 'camera', 'wiring', 'lift_motors'].forEach((id, i) => {
    const a = { gnss: A.gnss, camera: A.camera, wiring: A.wiring, lift_motors: A.lift }[id];
    add(callout3({ x: cx, y: 96 + i * 78, w: tw, h: th, anchor: a, label: lab[id], value: val }));
  });
  // крыло: бирка под ролью слева, над законцовкой
  add(callout3({ x: 80, y: 476, w: tw, h: th, anchor: A.wing, label: lab.wing, value: val }));
  // толкающий винт: бирка под дроном, линия продолжает скошенный край бирки
  add(callout3({ x: A.pusher[0] - 150, y: 822, w: tw, h: th, anchor: A.pusher, label: lab.pusher, value: val, mode: 'below' }));
  const r = await compose({ W, H, base: b.ph.buf, layers: [d.layer], shapes, overShapes: over, texts });
  await save(name, r.png, r.rows, { anchors: A });
}

/** Первый экран в покое: дрон на месте, «Модель временная» — выноска с полкой, лид на небе. */
async function heroRest(lang = 'ru', name = 'a3-hero-rest-1440') {
  LANG = lang;
  const b = await heroBase({});
  const d = await drone('vtol-hero.png', { cx: 860, cy: 596, w: 400, haze: 0.05 });
  // лид — на плашке слева (её же прелоадер передаёт герою); плашка у края экрана, скос 12° к дрону
  const ly0 = b.nb.roleY + 34;
  const lead = para(t(S.person.lead), 80, ly0 + 46, 520, 'body', 'u300', 'лид');
  const ly1 = lead.bottom + 34;
  let shapes = b.shapes + plate({ side: 'left', x1: 660, y0: ly0, y1: ly1, W });
  // «Модель временная»: бирка под дроном, отвес к корпусу
  const tag = t(S.drone.temp_model);
  const tw = measure({ f: 's400', size: 15, text: tag }).w + 44, th = 40;
  const anchor = d.pt(1000, 800);
  const co = callout3({ x: anchor[0] - 28, y: 716, w: tw, h: th, anchor, label: tag, mode: 'below', labelSize: 15 });
  co.texts[0].y = 716 + 26;
  shapes += co.shapes;
  const texts = [...b.texts, ...lead.texts, ...co.texts];
  // голова следующей плашки (факт 70 %): герой 100svh − 64 px, эстафета без проплешины
  const py = H - 64;
  shapes += plate({ side: 'left', x1: 900, y0: py, y1: H + 300, W });
  const big = wrap(t(S.key_fact.big), 700, { f: 'd250', size: sz('statement') });
  texts.push({ x: 80, y: py + 62, size: sz('statement'), f: 'd250', ls: -0.015, text: big[0], id: 'факт, голова' });
  const r = await compose({ W, H, base: b.ph.buf, layers: [d.layer], shapes, overShapes: co.line, texts });
  await save(name, r.png, r.rows);
  return r.png;
}

/** Прелоадер: сплошной цвет неба, плашка лога (станет плашкой лида), «осевая ВПП» прогресса. */
async function preloader() {
  LANG = 'ru';
  // фон: CSS-градиент неба (0 байт), пока фото не загружено; поверх него проявится фото
  const g = C.preloaderSky;
  const base = await sharp(renderSvg(svgDoc(W, H, `<defs><linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${g[0]}"/><stop offset="0.62" stop-color="${g[1]}"/><stop offset="1" stop-color="${g[2]}"/></linearGradient></defs><rect width="${W}" height="${H}" fill="url(#sky)"/>`))).png().toBuffer();
  const lines = S.preloader.lines.slice(0, 9).map((l) => l.text.replace('{lang}', 'ru').replace('{pct}', '62'));
  const times = [0, 4, 31, 58, 96, 142, 171, 180, 412];
  const x0 = 80, top = 404, lh = 15 * 1.6;
  const shapes = plate({ side: 'left', x1: 820, y0: top - 64, y1: top + lines.length * lh + 120, W });
  const texts = lines.map((l, i) => ({ x: x0, y: top + i * lh, size: 15, f: 'mono', text: S.preloader.variants.find((v) => v.event === 'timestamp_prefix').text.replace('{ms}', String(times[i]).padStart(3, ' ')) + l, id: `лог ${i + 1}` }));
  const ry = top + lines.length * lh + 34;
  // ВПП: пройденное — сплошные штрихи signal, остальное — тонкие штрихи ink
  let run = '';
  const rx0 = x0, rx1 = 700, done = 0.62;
  for (let x = rx0; x < rx1; x += 40) {
    const on = (x - rx0) / (rx1 - rx0) < done;
    run += on ? `<rect x="${x}" y="${ry - 1.5}" width="24" height="3" fill="${C.signal}"/>` : `<rect x="${x}" y="${ry - 0.5}" width="24" height="1" fill="${INK}"/>`;
  }
  texts.push({ x: x0, y: ry + 44, size: 15, f: 'u400', text: t(S.ui.a11y.preloader_skip), id: 'Пропустить загрузку' });
  const skW = measure({ f: 'u400', size: 15, text: t(S.ui.a11y.preloader_skip) }).w;
  const ul = `<rect x="${x0}" y="${ry + 50}" width="${skW}" height="1" fill="${INK}"/>`;
  texts.push({ x: rx1 + 16, y: ry + 5, size: 14, f: 'u500', text: '62 %', id: 'прогресс %' });
  const r = await compose({ W, H, base, shapes: shapes + run + ul, texts });
  await save('h-preloader-1440', r.png, r.rows);
}

/** Голова следующей плашки внизу экрана (эстафета, без проплешин). */
function peekNext({ side, title, y, W: w = W }) {
  const x = side === 'left' ? 80 : 700;
  const shapes = side === 'left' ? plate({ side: 'left', x1: 1250, y0: y, y1: H + 200, W: w }) : plate({ side: 'right', x0: 640, y0: y, y1: H + 200, W: w });
  return { shapes, texts: [h2(x, y + 116, title)] };
}

async function fact70() {
  LANG = 'ru';
  const ph = await photoFrame(W, H, FR.desktop.fact70);
  const hd = header({ W });
  const d = await drone('vtol-fact.png', { cx: 1150, cy: 400, w: 330, haze: 0.06 });
  const y0 = 176;
  const big = t(S.key_fact.big);
  const sl = wrap(big, 700, { f: 'd250', size: sz('statement') });
  const texts = [...hd.texts];
  sl.forEach((l, i) => texts.push({ x: 80, y: y0 + 100 + i * sz('statement') * 1.12, size: sz('statement'), f: 'd250', ls: -0.015, text: l, id: `факт ${i + 1}` }));
  const ny = y0 + 100 + (sl.length - 1) * sz('statement') * 1.12 + 70;
  const note = para(t(S.key_fact.note), 80, ny, 600, 22, 's300', 'примечание');
  texts.push(...note.texts);
  const ay = note.bottom + 64;
  let inner = '';
  let ax = 80;
  for (const k of ['anchor_ter1', 'anchor_bsync']) {
    const s2 = t(S.key_fact[k]);
    const w = measure({ f: 'u400', size: 20, text: s2 }).w;
    texts.push({ x: ax, y: ay, size: 20, f: 'u400', text: s2, id: `якорь ${s2}` });
    inner += `<rect x="${ax}" y="${ay + 7}" width="${w}" height="1" fill="${INK}"/>` + arrow(ax + w + 8, ay, 12, 'down');
    ax += w + 56;
  }
  const y1 = ay + 64;
  let shapes = plate({ side: 'left', x1: leftX1(760, y0, y1), y0, y1, W }) + inner + hd.shapes;
  const pk = peekNext({ side: 'left', title: t(S.ui.nav.projects), y: 812 });
  shapes += pk.shapes; texts.push(...pk.texts);
  const r = await compose({ W, H, base: ph.buf, layers: [d.layer], shapes, texts });
  await save('b-fact70-1440', r.png, r.rows);
  return r.png;
}

const FEATURED = ['fingerprint-login', 'card-access', 'qt-circuit-simulator', 'esp32-drivers', 'flight-controller', 'ter-1', 'soldering-guide'];
const TAGS = { 'fingerprint-login': ['ESP32', 'ESP-IDF'], 'card-access': ['ESP32', 'ESP-IDF', 'RFID'], 'qt-circuit-simulator': ['C++', 'Qt'], 'esp32-drivers': ['ESP32', 'ESP-IDF'], 'flight-controller': ['Pixhawk'], 'ter-1': [], 'soldering-guide': ['IPC-A-610D'] };
const LINKS = { 'fingerprint-login': 'github.com/kenopk/fingerprint_module_C1B92150', 'card-access': 'github.com/kenopk/rfid_door', 'qt-circuit-simulator': 'github.com/kenopk/ECSimulator', 'esp32-drivers': 4 };

async function projects({ hover = 'fingerprint-login', name = 'c-projects-hover-1440' } = {}) {
  LANG = 'ru';
  const ph = await photoFrame(W, H, FR.desktop.projects);
  const hd = header({ W, active: 'projects' });
  const d = await drone('vtol-top.png', { cx: 1338, cy: 230, w: 150, haze: 0.08 });
  const y0 = 96;
  let shapes = plate({ side: 'left', x1: 1250, y0, y1: H + 40, W }) + hd.shapes;
  const texts = [...hd.texts, h2(80, y0 + 112, t(S.ui.nav.projects))];
  const right = 1010, mx = 736, tcol = 610;
  let y = y0 + 150;
  FEATURED.forEach((slug, i) => {
    const p = S.projects.find((q) => q.slug === slug);
    const hov = slug === hover;
    const tl = wrap(t(p.title), tcol, { f: 'u400', size: sz('title') });
    const sm = wrap(t(p.summary), tcol, { f: 'u300', size: 16 });
    shapes += `<rect x="80" y="${y}" width="${right - 80}" height="${hov ? 2 : 1}" fill="${INK}"/>`;
    let yy = y + 36;
    tl.forEach((l, k) => {
      texts.push({ x: 80, y: yy, size: sz('title'), f: 'u400', text: l, id: `проект: ${l.slice(0, 24)}` });
      if (hov) shapes += `<rect x="80" y="${yy + 7}" width="${measure({ f: 'u400', size: sz('title'), text: l }).w}" height="1" fill="${INK}"/>`;
      yy += 29;
    });
    yy += -2;
    sm.forEach((l) => { texts.push({ x: 80, y: yy, size: 16, f: 'u300', text: l, id: `summary: ${l.slice(0, 20)}` }); yy += 24; });
    const L = LINKS[slug];
    if (hov && typeof L === 'string') { texts.push({ x: 80, y: yy + 4, size: 14, f: 'u400', text: L, id: 'адрес под наведением' }); yy += 26; }
    // мета: статус (наклон) и теги; справа — ссылка
    texts.push({ x: mx, y: y + 36, size: 15, f: 's400', text: t(S.ui.status['in-progress']), id: `статус ${i + 1}` });
    if (TAGS[slug].length) texts.push({ x: mx, y: y + 62, size: 14, f: 'u400', text: TAGS[slug].join('  '), id: `теги ${i + 1}` });
    if (typeof L === 'string') {
      const col = hov ? C.signal : INK;
      shapes += arrow(right - 16 + (hov ? 4 : 0), y + 34 - (hov ? 4 : 0), 14, 'ne', col, hov ? 2 : 1.5);
    } else if (typeof L === 'number') {
      const s2 = t(S.ui.repos_list_toggle_count).replace('{n}', L);
      texts.push({ x: right - 24, y: y + 36, size: 15, f: 'u400', anchor: 'end', text: s2, id: 'репозитории N' });
      shapes += arrow(right - 14, y + 36, 12, 'down');
    } else {
      texts.push({ x: right, y: y + 36, size: 15, f: 's400', anchor: 'end', text: t(S.ui.repo_soon), id: `скоро ${i + 1}` });
    }
    if (hov) shapes += `<polygon points="${52 + slantDx(yy - 14 - y)},${y + 2} ${56 + slantDx(yy - 14 - y)},${y + 2} ${56},${yy - 14} ${52},${yy - 14}" fill="${C.signal}"/>`;
    y = yy + 16;
  });
  shapes += `<rect x="80" y="${y}" width="${right - 80}" height="1" fill="${INK}"/>`;
  const all = t(S.ui.all_projects);
  texts.push({ x: 80, y: y + 40, size: 20, f: 'u400', text: all, id: 'Все проекты' });
  const aw = measure({ f: 'u400', size: 20, text: all }).w;
  shapes += `<rect x="80" y="${y + 47}" width="${aw}" height="1" fill="${INK}"/>`; // внутренняя ссылка — без стрелки (↗ только для внешних)
  const HH = Math.max(H, Math.ceil(y + 90));
  const ph2 = HH > H ? await photoFrame(W, HH, FR.desktop.projects) : ph;
  if (HH > H) shapes = shapes.replace(plate({ side: 'left', x1: 1250, y0, y1: H + 40, W }), plate({ side: 'left', x1: 1250, y0, y1: HH + 40, W }));
  const r = await compose({ W, H: HH, base: ph2.buf, layers: [d.layer], shapes, texts });
  await save(name, r.png, r.rows, { height: HH });
  return r.png;
}

async function skills() {
  LANG = 'ru';
  const ph = await photoFrame(W, H, FR.desktop.skills);
  const hd = header({ W, active: 'skills' });
  const d = await drone('vtol-skills.png', { cx: 300, cy: 380, w: 340, haze: 0.06 });
  const x0 = 640, y0 = 108, xT = 720, xV = 960;
  const texts = [...hd.texts, h2(xT, y0 + 112, t(S.sections.skills.heading))];
  let y = y0 + 186;
  const rows = [];
  for (const it of S.sections.skills.items) {
    texts.push({ x: xT, y, size: sz('caption') + 1, f: 's400', text: t(it.label), id: `группа ${t(it.label)}` });
    const v = para(t(it.value), xV, y, 400, 18, 'u300', `навык ${t(it.label)}`);
    texts.push(...v.texts);
    rows.push(y);
    y = v.bottom + 46;
  }
  const y1 = y + 30;
  let shapes = plate({ side: 'right', x0, y0, y1, W }) + hd.shapes;
  const pk = peekNext({ side: 'left', title: t(S.sections.experience.heading), y: Math.max(y1 + 40, 820) });
  shapes += pk.shapes; texts.push(...pk.texts);
  const r = await compose({ W, H, base: ph.buf, layers: [d.layer], shapes, texts });
  await save('d-skills-1440', r.png, r.rows);
  return r.png;
}

async function experience() {
  LANG = 'ru';
  const HH = 1060;
  const ph = await photoFrame(W, HH, FR.desktop.experience);
  const hd = header({ W, active: 'experience' });
  const d = await drone('vtol-exp.png', { cx: 1200, cy: 500, w: 320, haze: 0.06 });
  const E = S.sections.experience;
  const y0 = 96;
  const texts = [...hd.texts, h2(80, y0 + 112, t(E.heading))];
  texts.push({ x: 80, y: y0 + 176, size: 26, f: 's300', text: t(E.org), id: 'организация' });
  let y = y0 + 250;
  let shapes = '';
  for (const role of E.roles) {
    shapes += `<rect x="80" y="${y - 34}" width="760" height="1" fill="${INK}"/>`;
    texts.push({ x: 80, y, size: sz('title'), f: 'u400', text: t(role.title), id: `должность ${t(role.title).slice(0, 20)}` });
    texts.push({ x: 840, y, size: 16, f: 's400', anchor: 'end', text: t(role.period), id: `период ${t(role.period)}` });
    y += 40;
    for (const it of role.items) {
      const p = para(t(it), 104, y, 700, 17, 'u300', 'пункт');
      shapes += `<rect x="80" y="${y - 6}" width="12" height="1.5" fill="${INK}"/>`;
      texts.push(...p.texts);
      y = p.bottom + 34;
    }
    y += 40;
  }
  const y1 = y + 10;
  shapes = plate({ side: 'left', x1: leftX1(840, y0, y1), y0, y1, W }) + shapes + hd.shapes;
  const pk = peekNext({ side: 'right', title: t(S.sections.education.heading), y: Math.max(y1 + 40, HH - 72) });
  // голова следующей плашки — внутри кадра 1060
  shapes += plate({ side: 'right', x0: 640, y0: Math.max(y1 + 40, HH - 72), y1: HH + 200, W });
  texts.push({ ...h2(700, Math.max(y1 + 40, HH - 72) + 116, t(S.sections.education.heading)) });
  const r = await compose({ W, H: HH, base: ph.buf, layers: [d.layer], shapes, texts });
  await save('e-experience-1440', r.png, r.rows);
  return r.png;
}

async function education() {
  LANG = 'ru';
  const ph = await photoFrame(W, H, FR.desktop.education);
  const hd = header({ W, active: 'education' });
  const d = await drone('vtol-edu.png', { cx: 300, cy: 340, w: 330, haze: 0.06 });
  const Ed = S.sections.education;
  const x0 = 640, y0 = 150, xT = 720;
  const texts = [...hd.texts, h2(xT, y0 + 112, t(Ed.heading))];
  let y = y0 + 196;
  let inner = '';
  for (const it of Ed.items) {
    inner += `<rect x="${xT}" y="${y - 36}" width="640" height="1" fill="${INK}"/>`;
    texts.push({ x: xT, y, size: sz('title'), f: 'u400', text: t(it.title), id: `образование ${t(it.title)}` });
    if (t(it.period)) texts.push({ x: 1360, y, size: 16, f: 's400', anchor: 'end', text: t(it.period), id: `период ${t(it.period)}` });
    const p = para(t(it.text), xT, y + 36, 600, 18, 'u300', 'текст');
    texts.push(...p.texts);
    y = p.bottom + 86;
  }
  const y1 = y - 20;
  let shapes = plate({ side: 'right', x0, y0, y1, W }) + inner + hd.shapes;
  const pk = { shapes: centerPlate(470, 1000, 820, 1288), texts: [h2(470, 820 + 112, t(S.sections.contact.heading))] };
  shapes += pk.shapes; texts.push(...pk.texts);
  const r = await compose({ W, H, base: ph.buf, layers: [d.layer], shapes, texts });
  await save('f-education-1440', r.png, r.rows);
  return r.png;
}

async function contacts() {
  LANG = 'ru';
  const ph = await photoFrame(W, H, FR.desktop.contacts);
  const hd = header({ W, active: 'contact' });
  const d = await drone('vtol-land.png', { cx: 724, cy: 690, w: 300, haze: 0.04 });
  const sh = groundShadow(W, H, { cx: 742, cy: 756, rx: 140, ry: 15, dx: 20 });
  const y0 = 108, y1 = 576;
  const xL = 470, xV = 640;
  let shapes = centerPlate(xL, 1000, y0, y1) + hd.shapes;
  const texts = [...hd.texts, h2(xL, y0 + 112, t(S.sections.contact.heading))];
  let y = y0 + 190;
  for (const l of S.sections.contact.links) {
    shapes += `<rect x="${xL}" y="${y - 34}" width="${960 - xL + 40}" height="1" fill="${INK}"/>`;
    texts.push({ x: xL, y, size: 17, f: 's400', text: t(l.label), id: `контакт ${t(l.label)}` });
    texts.push({ x: xV, y, size: sz('title'), f: 'u400', text: l.value, id: `значение ${l.value}` });
    const w = measure({ f: 'u400', size: sz('title'), text: l.value }).w;
    if (l.id !== 'email') shapes += arrow(xV + w + 12, y, 13, 'ne'); // ↗ — только переход на внешний сайт
    else shapes += `<rect x="${xV}" y="${y + 7}" width="${w}" height="1" fill="${INK}"/>`;
    y += 58;
  }
  const cv = t(S.ui.download_cv);
  texts.push({ x: xL, y: y + 6, size: 20, f: 'u500', text: cv, id: 'Скачать резюме' });
  const cw = measure({ f: 'u500', size: 20, text: cv }).w;
  shapes += `<rect x="${xL}" y="${y + 13}" width="${cw}" height="1.5" fill="${INK}"/>` + arrow(xL + cw + 10, y + 6, 13, 'down');
  // подвал: плашка во всю ширину, без скоса
  const fy = 836;
  shapes += `<rect x="0" y="${fy}" width="${W}" height="${H - fy}" fill="${C.plate}" fill-opacity="${C.plateAlpha}"/><rect x="0" y="${fy}" width="${W}" height="3" fill="${C.signal}"/>`;
  const fb = fy + 40;
  texts.push({ x: 80, y: fb, size: 15, f: 'u400', text: t(S.ui.credits_link), id: 'Авторы и лицензии' });
  shapes += `<rect x="80" y="${fb + 6}" width="${measure({ f: 'u400', size: 15, text: t(S.ui.credits_link) }).w}" height="1" fill="${INK}"/>`;
  texts.push({ x: 720, y: fb, size: 15, f: 'u400', anchor: 'middle', text: t(S.ui.footer_copyright).replace('{year}', '2026'), id: 'копирайт' });
  const bt = t(S.ui.back_to_top);
  const btw = measure({ f: 'u400', size: 15, text: bt }).w;
  texts.push({ x: 1360 - 20, y: fb, size: 15, f: 'u400', anchor: 'end', text: bt, id: 'К началу' });
  shapes += arrow(1360 - 12, fb, 11, 'up');
  const r = await compose({ W, H, base: ph.buf, layers: [sh, d.layer], shapes, texts });
  await save('g-contacts-footer-1440', r.png, r.rows);
  return r.png;
}

// ---------------------------------------------------------------- телефон
const MW = 390, MH = 844;
function mobileName() {
  return nameBlock({ x: 24, y1: 124, size: 60, roleSize: 19, roleY: 214, W: MW });
}
async function mobileCloseup() {
  LANG = 'ru';
  const ph = await photoFrame(MW, MH, FR.mobile.hero);
  const hd = header({ W: MW, mobile: true });
  const nb = mobileName();
  const d = await drone('vtol-close3R.png', { cx: 104, cy: 410, w: 620, haze: 0, soften: 0.1, grain: 1.4 });
  const A = { camera: d.pt(2070, 1179), wiring: d.pt(2270, 1066), lift: d.pt(2493, 900), gnss: d.pt(1872, 990), pusher: d.pt(1512, 1368) };
  const ids = ['camera', 'wiring', 'lift_motors', 'pusher', 'gnss'];
  const amap = { camera: A.camera, wiring: A.wiring, lift_motors: A.lift, pusher: A.pusher, gnss: A.gnss };
  const lab = Object.fromEntries(S.drone.callouts.map((c) => [c.id, t(c.label)]));
  let shapes = nb.shapes + hd.shapes, over = '';
  const texts = [...hd.texts, ...nb.texts];
  const tw = 163, th = 64, gx = 16, gy = 12, X0 = 24, Y0 = 560;
  ids.forEach((id, i) => {
    const c = i % 2, r = Math.floor(i / 2);
    const x = X0 + c * (tw + gx), y = Y0 + r * (th + gy);
    const dd = slantDx(th);
    shapes += `<polygon points="${x + dd},${y} ${x + tw + dd},${y} ${x + tw},${y + th} ${x},${y + th}" fill="${C.plate}" fill-opacity="${C.plateAlpha}"/>`;
    over += dline(`M${x} ${y + th} L${x + tw} ${y + th}`, { w: 1.5 });
    // номер у бирки и у якоря
    const num = (cx, cy) => `<circle cx="${cx}" cy="${cy}" r="11.5" fill="${C.halo}"/><circle cx="${cx}" cy="${cy}" r="10" fill="${C.ink}"/>`;
    over += num(x + 22, y + 22);
    const [ax, ay] = amap[id];
    over += num(ax, ay);
    texts.push({ x: x + 22, y: y + 26.5, size: 12, f: 'u500', anchor: 'middle', fill: C.plate, text: String(i + 1), id: `номер ${i + 1}`, skipContrast: true });
    texts.push({ x: ax, y: ay + 4.5, size: 12, f: 'u500', anchor: 'middle', fill: C.plate, text: String(i + 1), id: `номер у якоря ${i + 1}`, skipContrast: true });
    texts.push({ x: x + 40, y: y + 26, size: 13, f: 's400', text: lab[id], id: `бирка ${lab[id]}` });
    texts.push({ x: x + 14 + dd * 0.2, y: y + 51, size: 17, f: 'u500', text: t(S.drone.callout_value_pending), id: `значение ${i + 1}` });
  });
  const r = await compose({ W: MW, H: MH, base: ph.buf, layers: [d.layer], shapes, overShapes: over, texts });
  await save('m1-mobile-closeup-390', r.png, r.rows);
}
async function mobileHero() {
  LANG = 'ru';
  const ph = await photoFrame(MW, MH, FR.mobile.hero);
  const hd = header({ W: MW, mobile: true });
  const nb = mobileName();
  const d = await drone('vtol-hero.png', { cx: 205, cy: 372, w: 230, haze: 0.05 });
  const tag = t(S.drone.temp_model);
  const tw = measure({ f: 's400', size: 14, text: tag }).w + 32, th = 36, tx = 196, ty = 446;
  const anchor = d.pt(1060, 760);
  let shapes = nb.shapes + hd.shapes + `<polygon points="${tx + slantDx(th)},${ty} ${tx + tw + slantDx(th)},${ty} ${tx + tw},${ty + th} ${tx},${ty + th}" fill="${C.plate}" fill-opacity="${C.plateAlpha}"/>`;
  const over = dline(`M${tx} ${ty + th} L${tx + tw} ${ty + th}`, { w: 1.5 }) + dline(`M${tx} ${ty + th} L${anchor[0]} ${anchor[1]}`, { w: 1.25 }) + dot(anchor[0], anchor[1], 4);
  const texts = [...hd.texts, ...nb.texts, { x: tx + 14 + 3, y: ty + 23, size: 14, f: 's400', text: tag, id: 'Модель временная' }];
  // лид на плашке
  const ly0 = 524;
  const lead = para(t(S.person.lead), 24, ly0 + 46, 342, 16, 'u300', 'лид');
  const ly1 = lead.bottom + 34;
  shapes += `<rect x="0" y="${ly0}" width="${MW}" height="${ly1 - ly0}" fill="${C.plate}" fill-opacity="${C.plateAlpha}"/>` + `<polygon points="${24 + slantDx(18)},${ly0} ${30 + slantDx(18)},${ly0} ${30},${ly0 + 18} ${24},${ly0 + 18}" fill="${C.signal}"/>`;
  texts.push(...lead.texts);
  // следующая плашка: факт
  const ny = ly1 + 40;
  shapes += `<rect x="0" y="${ny}" width="${MW}" height="${MH - ny + 10}" fill="${C.plate}" fill-opacity="${C.plateAlpha}"/>` + `<polygon points="${24 + slantDx(18)},${ny} ${30 + slantDx(18)},${ny} ${30},${ny + 18} ${24},${ny + 18}" fill="${C.signal}"/>`;
  const fl = wrap(t(S.key_fact.big), 340, { f: 'd250', size: 30 });
  fl.slice(0, 3).forEach((l, i) => texts.push({ x: 24, y: ny + 56 + i * 34, size: 30, f: 'd250', text: l, id: `факт ${i + 1}` }));
  const r = await compose({ W: MW, H: MH, base: ph.buf, layers: [d.layer], shapes, overShapes: over, texts });
  await save('m2-mobile-hero-390', r.png, r.rows);
}
async function mobileProjects() {
  LANG = 'ru';
  const ph = await photoFrame(MW, MH, FR.mobile.sections);
  const hd = header({ W: MW, mobile: true });
  const y0 = 84;
  let shapes = `<rect x="0" y="${y0}" width="${MW}" height="${MH - y0}" fill="${C.plate}" fill-opacity="${C.plateAlpha}"/>` + `<polygon points="${24 + slantDx(18)},${y0} ${30 + slantDx(18)},${y0} ${30},${y0 + 18} ${24},${y0 + 18}" fill="${C.signal}"/>` + hd.shapes;
  const texts = [...hd.texts, { x: 22, y: y0 + 74, size: 46, f: 'd250', ls: -0.025, text: t(S.ui.nav.projects), id: 'H2 Проекты' }];
  let y = y0 + 126;
  for (const slug of FEATURED.slice(0, 5)) {
    const p = S.projects.find((q) => q.slug === slug);
    shapes += `<rect x="24" y="${y}" width="${MW - 48}" height="1" fill="${INK}"/>`;
    const tl = wrap(t(p.title), 300, { f: 'u400', size: 19 });
    tl.forEach((l, i) => texts.push({ x: 24, y: y + 30 + i * 23, size: 19, f: 'u400', text: l, id: `проект ${l.slice(0, 18)}` }));
    let yy = y + 30 + (tl.length - 1) * 23;
    const L = LINKS[slug];
    if (typeof L === 'string') shapes += arrow(MW - 24 - 13, y + 30, 13, 'ne');
    const sm = para(t(p.summary), 24, yy + 24, 330, 15, 'u300', 'summary');
    texts.push(...sm.texts);
    yy = sm.bottom + 24;
    texts.push({ x: 24, y: yy, size: 14, f: 's400', text: t(S.ui.status['in-progress']), id: 'статус' });
    const sw = measure({ f: 's400', size: 14, text: t(S.ui.status['in-progress']) }).w;
    if (TAGS[slug].length) texts.push({ x: 24 + sw + 16, y: yy, size: 13, f: 'u400', text: TAGS[slug].join('  '), id: 'теги' });
    if (typeof L === 'number') texts.push({ x: MW - 24 - 20, y: yy, size: 14, f: 'u400', anchor: 'end', text: t(S.ui.repos_list_toggle_count).replace('{n}', L), id: 'репозитории' }), (shapes += arrow(MW - 24 - 11, yy, 11, 'down'));
    if (L == null) texts.push({ x: MW - 24, y: yy, size: 14, f: 's400', anchor: 'end', text: t(S.ui.repo_soon), id: 'скоро' });
    y = yy + 26;
  }
  const r = await compose({ W: MW, H: MH, base: ph.buf, shapes, texts });
  await save('m3-mobile-projects-390', r.png, r.rows);
}

// ---------------------------------------------------------------- обзор и палитра
/**
 * Обзор страницы целиком: секции в порядке страницы одной лентой. Фото на сайте закреплено, поэтому
 * «вся страница» — это кадры прокрутки; стыки между кадрами сделаны плавной сменой кадра фото
 * (как интерполяция photoFrames при прокрутке), без чёрных полос и без пустых промежутков.
 * Обрезка: шапка остаётся только у первого кадра; голова следующей плашки снизу кадра срезается
 * (в ленте её заменяет сама следующая плашка).
 */
async function overview() {
  const parts = [
    ['a3-hero-rest-1440', 0, 836], ['b-fact70-1440', 96, 800], ['c-projects-hover-1440', 64, null],
    ['d-skills-1440', 64, 800], ['e-experience-1440', 64, 980], ['f-education-1440', 112, 800], ['g-contacts-footer-1440', 64, null],
  ];
  const X = 120; // нахлёст стыка, px исходника
  const scale = 0.5, w = W * scale;
  const crops = [];
  for (const [f, top, bot] of parts) {
    const b = readFileSync(join(OUT, f + '.png'));
    const m = await sharp(b).metadata();
    const bottom = bot ?? m.height;
    crops.push(await sharp(b).extract({ left: 0, top, width: W, height: bottom - top }).resize(w).raw().ensureAlpha().toBuffer({ resolveWithObject: true }));
  }
  const x = Math.round(X * scale);
  const total = crops.reduce((a, c) => a + c.info.height, 0) - x * (crops.length - 1);
  const outBuf = Buffer.alloc(w * total * 4);
  let y0 = 0;
  crops.forEach((c, n) => {
    const h = c.info.height;
    for (let y = 0; y < h; y++) {
      const a = n > 0 && y < x ? (y + 0.5) / x : 1; // плавный вход кадра
      const a2 = a * a * (3 - 2 * a);
      const oy = y0 + y;
      for (let xx = 0; xx < w; xx++) {
        const i = (y * w + xx) * 4, o = (oy * w + xx) * 4;
        for (let ch = 0; ch < 3; ch++) outBuf[o + ch] = Math.round(outBuf[o + ch] * (1 - a2) + c.data[i + ch] * a2);
        outBuf[o + 3] = 255;
      }
    }
    y0 += h - x;
  });
  const png = await sharp(outBuf, { raw: { width: w, height: total, channels: 4 } }).png().toBuffer();
  writeFileSync(join(OUT, 'overview-desktop.png'), png);
  console.log('overview', w, total);
}

async function paletteType() {
  LANG = 'ru';
  const PW = 1440, PH = 1640;
  const ph = await photoFrame(PW, PH, { k: 1.0, px: 0.62, py: 0.5 });
  let shapes = '', over = '';
  const texts = [];
  const tx = (o) => texts.push(o);
  // слева: плашка во всю высоту — сама демонстрирует α на фото (небо → облака → холм)
  shapes += plate({ side: 'left', x1: Math.round(1000 + slantDx(PH - 40)), y0: 40, y1: PH - 40, W: PW });
  tx({ x: 80, y: 140, size: 64, f: 'd200', ls: -0.03, text: 'Лётные испытания', id: 'лист: заголовок' });
  tx({ x: 80, y: 186, size: 22, f: 's300', text: 'палитра, шрифт, формы — концепт v3', id: 'лист: подзаголовок' });
  // цвета
  const sw = [
    { n: 'ink — ультрамарин', hex: C.ink, note: 'весь текст, сердцевина линий, кольцо фокуса' },
    { n: 'plate — облачный белый', hex: C.plate, note: `плашки, бирки, шапка, дымка: альфа ${String(C.plateAlpha).replace('.', ',')} (минимум 0,58), без размытия` },
    { n: 'signal — международный оранжевый', hex: C.signal, note: 'кромка плашки, точка-якорь, активный пункт, кили дрона; не текст' },
  ];
  sw.forEach((c, i) => {
    const y = 250 + i * 96;
    shapes += `<rect x="80" y="${y}" width="120" height="72" fill="${c.hex}"/>` + (c.hex === C.plate ? `<rect x="80.5" y="${y + 0.5}" width="119" height="71" fill="none" stroke="${C.ink}" stroke-width="1"/>` : '');
    tx({ x: 224, y: y + 26, size: 20, f: 'u400', text: `${c.n}  ${c.hex}`, id: `цвет ${c.n}` });
    tx({ x: 224, y: y + 54, size: 15, f: 'u300', text: c.note, id: `цвет прим ${i}` });
  });
  tx({ x: 80, y: 568, size: 15, f: 's400', text: 'Контраст: ink/plate 13,99 · ink на плашке (альфа 0,64) над худшим пикселем фото — от 6,0 · signal/plate 3,10 (нетекстовый) · signal/ink 4,51', id: 'контраст пар' });
  // шрифт
  const rows = [
    ['display', 'd200', 152 * 0.5, 'Имя · 200 · наклон 12° · 152'],
    ['h2', 'd250', 96 * 0.7, 'Проекты · 250 · наклон · 96'],
    ['statement', 'd250', 54 * 0.8, 'Около 70 % компонентов · 250 · наклон · 54'],
    ['subhead', 's300', 30, 'Embedded-разработчик · 300 · наклон · 30'],
    ['caption', 's400', 16, 'Подписи-голос, даты, статус · 400 · наклон · 16'],
    ['title', 'u400', 24, 'Название проекта · 400 · прямой · 24'],
    ['body', 'u300', 18, 'Абзац на плашке: рисую схему, развожу плату, пишу прошивку · 300 · 18'],
    ['value', 'u500', 19, '[УТОЧНИТЬ] · 500 · 19 — значение в бирке'],
    ['small', 'u400', 14, 'Шапка, теги, мета · 400 · 14'],
  ];
  let y = 660;
  tx({ x: 80, y: 630, size: 15, f: 's400', text: 'Commissioner (OFL-1.1), оси wght 100–900 и slnt от -12 до 0; моно — PT Mono только в логе прелоадера', id: 'шрифт прим' });
  for (const [k, f, size, label] of rows) {
    y += size * 1.15 + 18;
    tx({ x: 80, y, size, f, ls: k === 'display' || k === 'h2' ? -0.03 : 0, text: label, id: `шкала ${k}` });
  }
  y += 40;
  tx({ x: 80, y, size: 15, f: 'mono', text: '[412 ms] load: drone model ........ 62%', id: 'моно' });
  y += 34;
  tx({ x: 80, y, size: 15, f: 'u400', text: 'Абвгдеёжзийклмнопрстуфхцчшщъыьэюя  0123456789  ЖДЛФЩЯ', id: 'алфавит прямой' });
  y += 30;
  tx({ x: 80, y, size: 15, f: 's400', text: 'Абвгдеёжзийклмнопрстуфхцчшщъыьэюя  0123456789  ЖДЛФЩЯ', id: 'алфавит наклон' });
  // формы: угол 12°, бирка, стрелки, кольцо фокуса — справа на небе
  y += 70;
  tx({ x: 80, y, size: 15, f: 's400', text: 'Один угол — 12°: наклон шрифта = скос плашки = скос бирки', id: 'угол' });
  const ay = y + 40;
  shapes += `<line x1="100" y1="${ay + 110}" x2="${100 + slantDx(110)}" y2="${ay}" stroke="${C.signal}" stroke-width="3"/><line x1="100" y1="${ay + 110}" x2="100" y2="${ay}" stroke="${C.ink}" stroke-width="1" stroke-dasharray="4 4"/>`;
  tx({ x: 140, y: ay + 60, size: 46, f: 'd200', text: 'Терсков', id: 'угол образец' });
  const co = callout3({ x: 420, y: ay + 6, w: 200, h: 64, anchor: [700, ay + 150], label: 'Камера на подвесе', value: '[УТОЧНИТЬ]' });
  shapes += co.shapes; over += co.line; texts.push(...co.texts);
  shapes += arrow(780, ay + 50, 14, 'ne') + arrow(820, ay + 50, 12, 'down') + arrow(858, ay + 50, 12, 'up') + arrow(900, ay + 46, 14, 'ne', C.signal, 2);
  tx({ x: 780, y: ay + 84, size: 13, f: 'u400', text: 'покой · наведение', id: 'стрелки подпись' });
  // кольцо фокуса
  const fx = 780, fy = ay + 120;
  tx({ x: fx, y: fy + 24, size: 20, f: 'u400', text: 'github.com/kenopk', id: 'фокус образец' });
  const fw = measure({ f: 'u400', size: 20, text: 'github.com/kenopk' }).w;
  over += `<rect x="${fx - 8}" y="${fy - 4}" width="${fw + 16}" height="38" fill="none" stroke="${C.plate}" stroke-width="5"/><rect x="${fx - 5.5}" y="${fy - 1.5}" width="${fw + 11}" height="33" fill="none" stroke="${C.ink}" stroke-width="2"/>`;
  // справа на небе: бирки на трёх фонах (небо/облако/холм) — та же α
  const r = await compose({ W: PW, H: PH, base: ph.buf, shapes, overShapes: over, texts });
  writeFileSync(join(OUT, 'palette-type.png'), r.png);
  await save('palette-type', r.png, r.rows);
}

async function layerChecks() {
  const L = join(TMP, 'v3/layers');
  await sharp(join(L, 'debug-horizon.png')).extract({ left: 0, top: 1500, width: 4510, height: 1100 }).resize(1800).jpeg({ quality: 82 }).toFile(join(OUT, 'layers-horizon-line.jpg'));
  await sharp(join(L, 'check-shift.png')).resize(1400).jpeg({ quality: 82 }).toFile(join(OUT, 'layers-check-shift.jpg'));
  console.log('layer checks ok');
}

const ALL = { preloader, flyin: heroFlyIn, closeup: () => heroCloseup(), rest: () => heroRest(), restEn: () => heroRest('en', 'a4-hero-en-1440'), fact70, projects: () => projects(), skills, experience, education, contacts, mCloseup: mobileCloseup, mHero: mobileHero, mProjects: mobileProjects, overview, palette: paletteType, layers: layerChecks };
await ensureFonts();
const want = process.argv.slice(2);
for (const [k, fn] of Object.entries(ALL)) if (!want.length || want.includes(k)) await fn();

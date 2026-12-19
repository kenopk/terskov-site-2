#!/usr/bin/env node
/**
 * Экраны концепции «Чертёж на небе», раунд 1 (v2) — концептолог, 2026-12-18.
 * Правки по docs/review/round-0-concept.md и решениям R12–R17 (docs/plan.md).
 * Запуск: node scripts/design/screens-v2.mjs [имя ...]  → docs/design/screens/v2/*.png + ../contrast.md
 * Тексты — только из docs/copy/strings.json (исключения перечислены в COPY_PENDING и в docs/requests/concept.md).
 * Фото — кадр на секцию (photoFrame, R16). Дрон — рендеры с камерой по горизонту фото (DESIGN_TMP/render/out).
 */
import sharp from 'sharp';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { C, grid, measure, wrapText, compose, svgDoc, renderSvg, photoFrame, droneV2, groundShadow } from './lib.mjs';

const DOCS = process.env.DOCS_DIR || '/mnt/project-files/site-rezume-v2/docs';
const OUT = join(DOCS, 'design/screens/v2');
mkdirSync(OUT, { recursive: true });
const S = JSON.parse(readFileSync(join(DOCS, 'copy/strings.json'), 'utf8'));
let LANG = 'ru';
const t = (o) => o[LANG];

/** Строки, которых ещё нет в strings.json (заявка копирайтеру docs/requests/concept.md). На экране — предлагаемая формулировка. */
const COPY_PENDING = {
  sheet: { ru: 'Лист', en: 'Sheet' },
  sheets: { ru: 'Листов', en: 'Sheets' },
  menu: { ru: 'Меню', en: 'Menu' },
  esp_title: { ru: 'Драйверы и примеры для ESP32', en: 'ESP32 drivers and examples' }, // решение руководителя
  esp_tags: ['ESP-IDF', 'Arduino'], // решение руководителя
  esp_summary: { ru: 'Шесть репозиториев: ESP32 с кнопкой, датчиком, SD-картой и дисплеями. Четыре на ESP-IDF, два на Arduino.', en: 'Six repositories: ESP32 with a button, a sensor, an SD card and displays. Four use ESP-IDF, two use Arduino.' },
};

// ---------- примитивы ----------
/** Перенос по предложениям: каждое предложение с новой строки, если не помещается целиком в остаток строки. */
function wrapSentences(text, maxW, o) {
  const parts = text.split(/(?<=[.!?])\s+/);
  const out = [];
  for (const p of parts) {
    const last = out.length ? out[out.length - 1] : null;
    if (last && measure({ ...o, text: last + ' ' + p }).w <= maxW) { out[out.length - 1] = last + ' ' + p; continue; }
    out.push(...wrapText(p, maxW, o));
  }
  return out;
}
/** Сбалансированный перенос: столько же строк, что у жадного, но минимальная ширина — без висячих слов. */
function wrapBalanced(text, maxW, o) {
  const base = wrapText(text, maxW, o);
  if (base.length < 2) return base;
  if (measure({ ...o, text: base[base.length - 1] }).w > 0.5 * maxW) return base; // висячего слова нет — оставляем жадный
  // перебор ширин с тем же числом строк: берём самый ровный край (минимум разброса длин строк)
  let best = base, bestScore = Infinity;
  for (let k = 0; k <= 24; k++) {
    const w = maxW * (0.55 + 0.45 * k / 24);
    const ls = wrapText(text, w, o);
    if (ls.length !== base.length) continue;
    const ws = ls.map((l) => measure({ ...o, text: l }).w);
    const score = Math.max(...ws) - Math.min(...ws) + (ws[0] < ws[ws.length - 1] ? 0.15 * maxW : 0); // первая строка не короче последней
    if (score < bestScore) { bestScore = score; best = ls; }
  }
  return best;
}
/** Ручной перенос строки из strings.json: проверяем, что строки дают ровно исходный текст (иначе — ошибка, текст разошёлся). */
function splitAt(text, lines) {
  const norm = (s) => s.replace(/\u00a0/g, ' ');
  if (norm(lines.join(' ')) !== norm(text)) throw new Error(`текст разошёлся со strings.json: «${text}»`);
  return lines;
}
const rect = (x, y, w, h, fill = C.paper) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${fill}"/>`;
const hline = (x1, x2, y, w = 1, col = C.ink) => `<rect x="${x1}" y="${y}" width="${x2 - x1}" height="${w}" fill="${col}"/>`;
const vline = (x, y1, y2, w = 1, col = C.ink) => `<rect x="${x}" y="${y1}" width="${w}" height="${y2 - y1}" fill="${col}"/>`;
const frame2 = (x0, y0, x1, y1) => hline(x0, x1, y0, 2) + hline(x0, x1, y1 - 2, 2) + vline(x0, y0, y1, 2) + vline(x1 - 2, y0, y1, 2);
/** Кольцо фокуса: outline 2 px ink, offset 4, снаружи ореол paper 6 px (concept разд. 9). */
const focusRing = (x0, y0, x1, y1) => {
  const o = 4, halo = 6;
  return `<rect x="${x0 - o - 2 - halo + 3}" y="${y0 - o - 2 - halo + 3}" width="${x1 - x0 + 2 * (o + 2 + halo) - 6}" height="${y1 - y0 + 2 * (o + 2 + halo) - 6}" fill="none" stroke="${C.paper}" stroke-width="${halo}"/>` +
    `<rect x="${x0 - o - 1}" y="${y0 - o - 1}" width="${x1 - x0 + 2 * o + 2}" height="${y1 - y0 + 2 * o + 2}" fill="none" stroke="${C.ink}" stroke-width="2"/>`;
};

const H2 = 104; // R17
const OPT = -0.045; // оптический сдвиг крупных строк к колонке
const h2 = (x, y, text, extra = {}) => ({ x: x + OPT * H2, y, size: H2, weight: 300, ls: -0.03, text, id: `H2 ${text}`, ...extra });

/** Шапка: плашка 56 px без нижней линейки. На первом экране имени в шапке нет (оно крупно под ней). Одна ссылка на PDF (R17). */
function header(W, { active = null, showName = true, focus = null } = {}) {
  const g = grid(W);
  let shapes = rect(0, 0, W, 56);
  const texts = [];
  const add = (o) => { texts.push(o); return o; };
  if (showName) add({ x: g.x(1), y: 34, size: 15, weight: 500, text: t(S.person.name_short), id: 'шапка: имя' });
  const items = ['projects', 'skills', 'experience', 'education', 'contact'];
  let x = g.x(5);
  const boxes = {};
  for (const k of items) {
    const label = t(S.ui.nav[k]);
    const w = measure({ text: label, size: 15 }).w;
    const on = k === active;
    add({ x, y: 34, size: 15, text: label, fill: on || k === focus ? C.ink : C.inkSecondary, id: `шапка: ${label}` });
    if (on) shapes += hline(x, x + w, 52, 2, C.ink);
    boxes[k] = [x, 20, x + w, 39];
    x += w + 32;
  }
  const pdf = t(S.ui.download_cv) + '  ↓';
  const pw = measure({ text: pdf, size: 15 }).w;
  add({ x: g.end(12), y: 34, size: 15, anchor: 'end', text: pdf, id: 'шапка: PDF' });
  const ruOn = LANG === 'ru';
  add({ x: g.end(12) - pw - 64, y: 34, size: 15, anchor: 'end', text: 'EN', fill: ruOn ? C.inkSecondary : C.ink, id: 'шапка: EN' });
  add({ x: g.end(12) - pw - 64 - 32, y: 34, size: 15, anchor: 'end', text: 'RU', fill: ruOn ? C.ink : C.inkSecondary, id: 'шапка: RU' });
  if (focus && boxes[focus]) shapes += focusRing(...boxes[focus]);
  return { shapes, texts };
}

/**
 * Основная надпись — угловой блок внутри полей (R15): рамка основной линией 2 px, большая ячейка слева
 * (содержание листа) и две ячейки «Лист» / «Листов» справа (подпись сверху, значение снизу, как в форме 1).
 */
function stampBlock({ x0, x1, y0, h, n, total = 7, big = [], cellW = 88 }) {
  let shapes = rect(x0, y0, x1 - x0, h) + frame2(x0, y0, x0 + (x1 - x0), y0 + h);
  const texts = [];
  const cx = x1 - 2 * cellW;
  shapes += vline(cx, y0, y0 + h) + vline(x1 - cellW, y0, y0 + h) + hline(cx, x1, y0 + 32);
  [[COPY_PENDING.sheet[LANG], String(n)], [COPY_PENDING.sheets[LANG], String(total)]].forEach(([cap, val], i) => {
    const xl = cx + i * cellW;
    texts.push({ x: xl + 12, y: y0 + 22, size: 13, fill: C.inkSecondary, text: cap, id: `штамп: ${cap}` });
    const vs = Math.min(26, Math.round((h - 32) * 0.62));
    texts.push({ x: xl + 12, y: y0 + 32 + (h - 32) / 2 + vs * 0.36, size: vs, weight: 300, text: val, id: `штамп: ${cap} ${val}` });
  });
  texts.push(...big);
  return { shapes, texts, bigX: x0 + 24, bigW: cx - x0 - 48 };
}

async function save(name, W, H, parts) {
  const { png, rows } = await compose({ W, H, ...parts });
  await sharp(png).toFile(join(OUT, `${name}.png`));
  return { name, rows };
}

/** Выноска-примечание (ГОСТ 2.316): точка на детали → наклон 45° → полка длиной «надпись + 8», надпись над полкой. */
function noteLeader({ from, rise, dir = -1, label, size = 17 }) {
  const w = measure({ text: label, size, font: 'serif', italic: true }).w;
  const [fx, fy] = from;
  const ex = fx + dir * rise, ey = fy - rise;
  const sx = ex + dir * (w + 8);
  const shape = `<circle cx="${fx}" cy="${fy}" r="3.5" fill="${C.paper}" stroke="${C.ink}" stroke-width="1.5"/>` +
    `<path d="M${fx} ${fy} L${ex} ${ey} L${sx} ${ey}" fill="none" stroke="${C.ink}" stroke-width="1"/>`;
  const tx = dir < 0 ? sx + 4 : ex + 4;
  return { shape, text: { x: tx, y: ey - 8, size, font: 'serif', italic: true, text: label, id: `выноска «${label}»` } };
}

// ---------- кадры секций (R16): масштаб, кадрирование, параллакс холма ----------
const FRAMES = {
  hero: { s: 1.0, fx: 0.5, fy: 0.5 },
  fact: { s: 1.15, fx: 0.3, fy: 0.0, hillDy: 0.01 },
  projects: { s: 1.2, fx: 0.8, fy: 0.0, hillDy: 0.04 },
  skills: { s: 1.1, fx: 0.12, fy: 0.4, hillDy: 0.025 },
  experience: { s: 1.0, fx: 1.0, fy: 0.5, hillDy: 0.015 },
  education: { s: 1.2, fx: 0.3, fy: 0.75, hillDy: 0.02 },
  contacts: { s: 1.15, fx: 0.5, fy: 1.0 },
};

// ---------- a) герой ----------
async function heroScreen({ focusNav = null, name = 'a-hero-1440' } = {}) {
  const W = 1440, H = 900, g = grid(W);
  const ph = await photoFrame(W, H, FRAMES.hero);
  const d = await droneV2('drone-heroLow.png', { cx: 860, cy: 452, w: 450, haze: 0.07 });
  const hd = header(W, { showName: false, focus: focusNav });
  let shapes = hd.shapes;
  const texts = [...hd.texts];
  const ds = 144, opt = -0.045 * ds;
  const [n1, n2] = LANG === 'ru' ? ['Александр', 'Терсков'] : ['Aleksandr', 'Terskov'];
  texts.push({ x: g.x(1) + opt, y: 206, size: ds, weight: 200, ls: -0.035, text: n1, id: 'имя, строка 1' });
  texts.push({ x: g.x(1) + opt, y: 206 + 128, size: ds, weight: 200, ls: -0.035, text: n2, id: 'имя, строка 2' });
  // роль курсивом прямо под именем, на небе (пара гротеск + курсив, замечание 9)
  const role = LANG === 'ru' ? ['Embedded-разработчик', 'и проектировщик печатных\u00a0плат'] : ['Embedded developer', 'and PCB designer'];
  role.forEach((r, i) => texts.push({ x: g.x(1), y: 426 + i * 40, size: 32, font: 'serif', italic: true, text: r, id: `роль, строка ${i + 1}` }));
  // одна выноска-примечание «Модель временная» (R13): точка на корпусе, наклон вверх-влево, короткая полка
  const nl = noteLeader({ from: [d.box[0] + 0.46 * (d.box[2] - d.box[0]), d.box[1] + 0.42 * (d.box[3] - d.box[1])], rise: 40, dir: -1, label: t(S.ui.drone_temp_model) });
  shapes += nl.shape; texts.push(nl.text);
  // основная надпись: угловой блок в полях, в большой ячейке — лид
  const x0 = g.x(7) - 24, x1 = g.end(12), h = 128, y0 = H - 48 - h;
  const lead = wrapSentences(t(S.person.lead), x1 - 176 - x0 - 48, { size: 17, weight: 300 });
  const big = lead.map((s, i) => ({ x: x0 + 24, y: y0 + 34 + i * 26, size: 17, weight: 300, text: s, id: `лид, строка ${i + 1}` }));
  const st = stampBlock({ x0, x1, y0, h, n: 1, big });
  shapes += st.shapes; texts.push(...st.texts);
  return save(name, W, H, { base: ph.buf, layers: [d.layer], shapes, texts });
}
const hero = () => heroScreen();
async function heroEn() { LANG = 'en'; const r = await heroScreen({ name: 'a-hero-en-1440' }); LANG = 'ru'; return r; }
const focusHeader = () => heroScreen({ focusNav: 'projects', name: 'i-focus-header-1440' });

// ---------- b) 70 % — только типографика на небе, без плашки ----------
async function fact() {
  const W = 1440, H = 900, g = grid(W);
  const ph = await photoFrame(W, H, FRAMES.fact);
  const d = await droneV2('drone-rightLow.png', { cx: 1150, cy: 318, w: 360, haze: 0.09 });
  const hd = header(W);
  let shapes = hd.shapes; const texts = [...hd.texts];
  const lines = splitAt(t(S.key_fact.v1.big), ['Около 70% компонентов', 'на моих платах —', 'российского производства']);
  lines.forEach((s, i) => texts.push({ x: g.x(1) - 0.03 * 58, y: 276 + i * 64, size: 58, weight: 200, ls: -0.02, text: s, id: `факт, строка ${i + 1}` }));
  const note = splitAt(t(S.key_fact.v1.note), ['Например, ter-1 — отладочная плата', 'на российском микроконтроллере Миландр.']);
  note.forEach((s, i) => texts.push({ x: g.x(1), y: 460 + i * 30, size: 22, font: 'serif', italic: true, text: s, id: `примечание, строка ${i + 1}` }));
  // якоря к строкам проектов (UX a11y.md) — подчёркнутые ссылки на небе
  let lx = g.x(1);
  for (const s of ['ter-1  ↓', 'BSync  ↓']) {
    const w = measure({ text: s, size: 17 }).w;
    texts.push({ x: lx, y: 538, size: 17, text: s, id: `якорь ${s}` });
    shapes += hline(lx, lx + measure({ text: s.split(' ')[0], size: 17 }).w, 543);
    lx += w + 40;
  }
  return save('b-fact70-1440', W, H, { base: ph.buf, layers: [d.layer], shapes, texts, meta: { horizon: [ph.horizonAt(80), ph.horizonAt(600)] } });
}

// ---------- c) проекты: индекс на плашке до колонки 9, небо и дрон справа на всю высоту ----------
const HOME = ['flight-controller', 'esp-idf-drivers', 'fingerprint-login', 'ter-1', 'card-access', 'bsync-k1921vg015', 'ec-simulator'];
const projBy = Object.fromEntries(S.projects.map((p) => [p.slug, p]));
const clean = (v) => (typeof v === 'string' && v.startsWith('[') ? null : v);
const pTitle = (p) => (p.slug === 'esp-idf-drivers' ? COPY_PENDING.esp_title[LANG] : t(p.title));
const pTags = (p) => (p.slug === 'esp-idf-drivers' ? COPY_PENDING.esp_tags : p.tags);
const pSummary = (p) => (p.slug === 'esp-idf-drivers' ? COPY_PENDING.esp_summary[LANG] : t(p.summary));

async function projectsScreen({ hover = 'fingerprint-login', focus = null, name = 'c-projects-hover-1440' } = {}) {
  const W = 1440, H = 900, g = grid(W);
  const ph = await photoFrame(W, H, FRAMES.projects);
  const d = await droneV2('drone-highBelow.png', { cx: 1250, cy: 236, w: 230, haze: 0.12 });
  const hd = header(W, { active: 'projects' });
  let shapes = hd.shapes; const texts = [...hd.texts];
  texts.push(h2(g.x(1), 200, t(S.ui.projects_heading)));
  const px1 = g.end(9) + 64, py0 = 248;
  shapes += rect(0, py0, px1, H - py0) + hline(0, px1, py0, 2);
  const colMeta = g.x(7), right = g.end(9);
  let y = py0 + 16;
  // год скрыт: ни у одного проекта нет года (R14)
  const anyYear = HOME.some((s) => clean(projBy[s].year));
  for (const [i, slug] of HOME.entries()) {
    const p = projBy[slug];
    const hov = slug === hover, foc = slug === focus;
    const titleLines = wrapBalanced(pTitle(p), g.end(6) - g.x(1), { size: 26, ls: -0.01 });
    const sumLines = wrapBalanced(pSummary(p), g.end(6) - g.x(1), { size: 15, weight: 300 });
    const rowTop = y;
    if (i) shapes += hline(g.x(1), right, y + (hov ? -1 : 0), hov ? 2 : 1);
    let ty = y + 42;
    titleLines.forEach((s, j) => texts.push({ x: g.x(1), y: ty + j * 31, size: 26, ls: -0.01, text: s, id: `проект: ${s}` }));
    if (hov) titleLines.forEach((s, j) => { shapes += hline(g.x(1), g.x(1) + measure({ text: s, size: 26, ls: -0.01 }).w, ty + j * 31 + 7); });
    const sy = ty + (titleLines.length - 1) * 31 + 28;
    sumLines.forEach((s, j) => texts.push({ x: g.x(1), y: sy + j * 22, size: 15, weight: 300, fill: C.inkSecondary, text: s, id: `summary ${slug} ${j + 1}` }));
    // мета: статус словом (ink), под ним теги (inkSecondary) — R14
    const stt = clean(p.status);
    let my = ty;
    if (stt) { texts.push({ x: colMeta, y: my, size: 15, text: t(S.ui.status[stt]), id: `статус ${slug}` }); my += 24; }
    if (pTags(p).length) texts.push({ x: colMeta, y: my, size: 15, fill: C.inkSecondary, text: pTags(p).join(', '), id: `теги ${slug}` });
    // правый слот: ↗ / «Репозитории: N ↓» / «Репозиторий скоро»
    const nl = p.links?.length || 0;
    if (nl === 1) {
      texts.push({ x: right + (hov ? 4 : 0), y: ty - (hov ? 4 : 0), size: 26, anchor: 'end', text: '↗', fill: hov ? C.accent : C.ink, id: `стрелка ${slug}` });
      if (hov) texts.push({ x: right, y: sy, size: 15, anchor: 'end', fill: C.inkSecondary, text: p.links[0].url.replace('https://', ''), id: `адрес ${slug}` });
    } else if (nl > 1) {
      texts.push({ x: right, y: ty, size: 15, anchor: 'end', text: t(S.ui.repos_list_toggle).replace('{n}', nl) + '  ↓', id: `раскрытие ${slug}` });
    } else {
      texts.push({ x: right, y: ty, size: 15, anchor: 'end', fill: C.inkSecondary, text: t(S.ui.repo_soon), id: `скоро ${slug}` });
    }
    y = sy + (sumLines.length - 1) * 22 + 28;
    if (foc) shapes += focusRing(g.x(1) - 12, rowTop + 14, right + 12, y - 14);
    if (y > H) break;
  }
  return save(name, W, H, { base: ph.buf, layers: [d.layer], shapes, texts, meta: { anyYear } });
}
const projects = () => projectsScreen();
const focusRow = () => projectsScreen({ hover: null, focus: 'esp-idf-drivers', name: 'i-focus-row-1440' });

// ---------- d) навыки: плашка справа, дрон слева ----------
async function skills() {
  const W = 1440, H = 900, g = grid(W);
  const ph = await photoFrame(W, H, FRAMES.skills);
  const d = await droneV2('drone-leftLow.png', { cx: 350, cy: 352, w: 400, haze: 0.07 });
  const hd = header(W, { active: 'skills' });
  let shapes = hd.shapes; const texts = [...hd.texts];
  const px0 = g.x(7) - 64;
  texts.push(h2(g.x(7), 232, t(S.sections.skills.heading)));
  const py0 = 280;
  let y = py0 + 64;
  const rows = [];
  for (const it of S.sections.skills.items) {
    const vals = wrapBalanced(t(it.value), g.end(12) - g.x(9), { size: 18, weight: 300 });
    texts.push({ x: g.x(7), y, size: 19, font: 'serif', italic: true, text: t(it.label), id: `навык: ${t(it.label)}` });
    vals.forEach((v, j) => texts.push({ x: g.x(9), y: y + j * 28, size: 18, weight: 300, text: v, id: `значение: ${t(it.label)} ${j + 1}` }));
    y += vals.length * 28 + 20;
  }
  const py1 = y - 20 + 64 - 18;
  shapes = rect(px0, py0, W - px0, py1 - py0) + hline(px0, W, py0, 2) + shapes;
  return save('d-skills-1440', W, H, { base: ph.buf, layers: [d.layer], shapes, texts });
}

// ---------- e) опыт: длинная левая плашка, ось дат ----------
async function experience() {
  const W = 1440, H = 1060, g = grid(W);
  const ph = await photoFrame(W, H, FRAMES.experience);
  const d = await droneV2('drone-expBelow.png', { cx: 1170, cy: 340, w: 380, haze: 0.08 });
  const hd = header(W, { active: 'experience' });
  let shapes = hd.shapes; const texts = [...hd.texts];
  const E = S.sections.experience;
  texts.push(h2(g.x(1), 200, t(E.heading)));
  const px1 = g.end(7) + 64, py0 = 248;
  const axis = g.x(3) - 24; // ось времени: тонкая вертикаль между датами и содержанием
  let y = py0 + 64;
  texts.push({ x: g.x(3), y, size: 22, font: 'serif', italic: true, text: t(E.org), id: 'организация' });
  y += 64;
  const dots = [];
  for (const role of E.roles) {
    dots.push(y - 8);
    const tl = wrapBalanced(t(role.title), g.end(7) - g.x(3), { size: 24, ls: -0.01 });
    tl.forEach((s, j) => texts.push({ x: g.x(3), y: y + j * 30, size: 24, ls: -0.01, text: s, id: `должность: ${s}` }));
    // период столбиком у оси: «начало –» / «конец»
    const per = t(role.period).split(' – ');
    per.forEach((s, j) => texts.push({ x: axis - 24, y: y + j * 24, size: 18, font: 'serif', italic: true, anchor: 'end', text: j < per.length - 1 ? s + ' –' : s, id: `период ${s}` }));
    y += 40 + (tl.length - 1) * 30;
    for (const it of role.items) {
      const ls = wrapBalanced(t(it), g.end(7) - g.x(3), { size: 17, weight: 300 });
      ls.forEach((s, j) => texts.push({ x: g.x(3), y: y + j * 26, size: 17, weight: 300, text: s, id: `обязанность: ${s.slice(0, 24)}` }));
      y += ls.length * 26 + 12;
    }
    y += 44;
  }
  const yEnd = y - 44 - 12;
  shapes = rect(0, py0, px1, H - py0) + hline(0, px1, py0, 2) + shapes; // лист продолжается за кадр: секция ~120 vh
  shapes += vline(axis, dots[0] - 4, yEnd - 8);
  for (const dy of dots) shapes += `<circle cx="${axis + 0.5}" cy="${dy}" r="3.5" fill="${C.paper}" stroke="${C.ink}" stroke-width="1.5"/>`;
  return save('e-experience-1440', W, H, { base: ph.buf, layers: [d.layer], shapes, texts, meta: { plateBottom: yEnd + 64 } });
}

// ---------- f) образование: правая плашка по содержимому ----------
async function education() {
  const W = 1440, H = 900, g = grid(W);
  const ph = await photoFrame(W, H, FRAMES.education);
  const d = await droneV2('drone-eduLeft.png', { cx: 330, cy: 330, w: 340, haze: 0.08 });
  const hd = header(W, { active: 'education' });
  let shapes = hd.shapes; const texts = [...hd.texts];
  const Ed = S.sections.education;
  const hx = g.x(6);
  texts.push(h2(hx, 300, t(Ed.heading)));
  const px0 = hx - 64, py0 = 348;
  let y = py0 + 64;
  Ed.items.forEach((it, i) => {
    texts.push({ x: hx, y, size: 26, ls: -0.01, text: t(it.title), id: `образование: ${t(it.title)}` });
    const per = t(it.period);
    if (per) texts.push({ x: g.end(12), y, size: 18, font: 'serif', italic: true, anchor: 'end', text: per, id: `период ${per}` });
    y += 34;
    const ls = wrapBalanced(t(it.text), g.end(11) - hx, { size: 18, weight: 300 });
    ls.forEach((s, j) => texts.push({ x: hx, y: y + j * 28, size: 18, weight: 300, text: s, id: `текст: ${s.slice(0, 24)}` }));
    y += ls.length * 28 + 72;
  });
  const py1 = y - 72 - 18 + 64;
  shapes = rect(px0, py0, W - px0, py1 - py0) + hline(px0, W, py0, 2) + shapes;
  return save('f-education-1440', W, H, { base: ph.buf, layers: [d.layer], shapes, texts });
}

// ---------- g) контакты и подвал ----------
async function contacts() {
  const W = 1440, H = 900, g = grid(W);
  const ph = await photoFrame(W, H, FRAMES.contacts);
  const dcx = 740, dw = 380;
  const d = await droneV2('drone-land.png', { cx: dcx, cy: 690, w: dw, haze: 0.03, grain: 2.6 });
  const feet = d.box[3];
  const shadow = groundShadow(W, H, { cx: dcx + 6, cy: feet - 16, rx: dw * 0.47, ry: 22, dx: 46, opacity: 0.72 });
  const hd = header(W, { active: 'contact' });
  let shapes = hd.shapes; const texts = [...hd.texts];
  texts.push({ x: 720, y: 196, size: H2, weight: 300, ls: -0.03, anchor: 'middle', text: t(S.sections.contact.heading), id: 'H2 Контакты' });
  const links = S.sections.contact.links.filter((l) => !String(l.value).startsWith('['));
  const pairs = [...links.map((l) => [t(l.label), l.value + '  ↗']), ['', t(S.ui.download_cv) + '  ↓']];
  const y0 = 268, step = 46;
  pairs.forEach(([lab, val], i) => {
    const y = y0 + i * step;
    if (lab) texts.push({ x: 720 - 24, y, size: 24, font: 'serif', italic: true, anchor: 'end', text: lab, id: `контакт: ${lab}` });
    texts.push({ x: 720 + 24, y, size: 26, weight: 300, text: val, id: `контакт: ${val}` });
  });
  shapes += vline(720, y0 - 28, y0 + (pairs.length - 1) * step + 12);
  // подвал: полоса ватмана; справа угловой блок основной надписи последнего листа (R15)
  const fy = H - 96;
  shapes += rect(0, fy, W, H - fy) + hline(0, W, fy, 2);
  const cells = [t(S.ui.credits_link), S.ui.footer_copyright[LANG].replace('{year}', '2026'), t(S.ui.back_to_top) + '  ↑'];
  [g.x(1), g.x(4), g.x(7)].forEach((x, i) => texts.push({ x, y: fy + 54, size: 15, text: cells[i], id: `подвал: ${cells[i]}` }));
  const st = stampBlock({ x0: g.end(12) - 176, x1: g.end(12), y0: fy + 16, h: 64, n: 7 });
  shapes += st.shapes; texts.push(...st.texts);
  return save('g-contacts-footer-1440', W, H, { base: ph.buf, layers: [shadow, d.layer], shapes, texts });
}

// ---------- h) прелоадер: лог UART (моно только здесь, R12), угловой блок как в герое ----------
async function preloader() {
  const W = 1440, H = 900, g = grid(W);
  const base = await sharp({ create: { width: W, height: H, channels: 4, background: C.paper } }).png().toBuffer();
  const ms = [0, 6, 31, 118, 204, 251, 297, 412];
  const shown = S.preloader.lines.slice(0, 8);
  const texts = [];
  const lh = 26, y0 = H - 48 - 14 - shown.length * lh;
  shown.forEach((l, i) => texts.push({ x: g.x(1), y: y0 + i * lh, size: 15, font: 'mono', text: `[${String(ms[i]).padStart(5, ' ')} ms] ${l.text.replace('{lang}', 'ru')}`, id: `лог ${i + 1}` }));
  let shapes = '';
  const cyy = y0 + shown.length * lh;
  const adv = measure({ text: 'MMMMMMMMMM', size: 15, font: 'mono' }).w / 10;
  const pre = '[  455 ms] ';
  texts.push({ x: g.x(1), y: cyy, size: 15, font: 'mono', text: pre, id: 'лог: текущая строка' });
  shapes += rect(Math.round(g.x(1) + pre.length * adv), cyy - 13, Math.round(adv), 17, C.accent);
  const x0 = g.x(7) - 24, x1 = g.end(12), h = 128, sy = H - 48 - h;
  const skip = t(S.ui.a11y.preloader_skip);
  const sw = measure({ text: skip, size: 17 }).w;
  const st = stampBlock({ x0, x1, y0: sy, h, n: 1, big: [{ x: x0 + 24, y: sy + 34, size: 17, text: skip, id: 'Пропустить загрузку' }] });
  shapes += st.shapes + hline(x0 + 24, x0 + 24 + sw, sy + 39);
  texts.push(...st.texts);
  return save('h-preloader-1440', W, H, { base, layers: [], shapes, texts });
}

// ---------- m) телефон 390×844 ----------
async function mobileHero() {
  const W = 390, H = 844, g = grid(W);
  const ph = await photoFrame(W, H, { s: 1.0, fx: 0.42, fy: 0.5 });
  const d = await droneV2('drone-heroLow.png', { cx: 214, cy: 438, w: 270, haze: 0.07 });
  let shapes = rect(0, 0, W, 56);
  const texts = [
    { x: g.end(4), y: 34, size: 15, anchor: 'end', text: COPY_PENDING.menu.ru, id: 'шапка: Меню' },
    { x: g.end(4) - 80, y: 34, size: 15, anchor: 'end', text: 'EN', fill: C.inkSecondary, id: 'шапка: EN' },
    { x: g.end(4) - 80 - 32, y: 34, size: 15, anchor: 'end', text: 'RU', id: 'шапка: RU' },
  ];
  texts.push({ x: g.x(1) - 0.045 * 64, y: 150, size: 64, weight: 200, ls: -0.035, text: 'Александр', id: 'имя 1' });
  texts.push({ x: g.x(1) - 0.045 * 64, y: 150 + 58, size: 64, weight: 200, ls: -0.035, text: 'Терсков', id: 'имя 2' });
  ['Embedded-разработчик', 'и проектировщик печатных\u00a0плат'].forEach((s, i) => texts.push({ x: g.x(1), y: 254 + i * 28, size: 21, font: 'serif', italic: true, text: s, id: `роль ${i + 1}` }));
  const pdf = t(S.ui.download_cv) + '  ↓';
  texts.push({ x: g.x(1), y: 326, size: 15, text: pdf, id: 'PDF' });
  shapes += hline(g.x(1), g.x(1) + measure({ text: t(S.ui.download_cv), size: 15 }).w, 331);
  const nl = noteLeader({ from: [d.box[0] + 0.46 * (d.box[2] - d.box[0]), d.box[1] + 0.42 * (d.box[3] - d.box[1])], rise: 30, dir: -1, label: t(S.ui.drone_temp_model), size: 15 });
  shapes += nl.shape; texts.push(nl.text);
  // угловой блок: лид в большой ячейке, «Лист / Листов» столбиком справа; высота по содержимому
  const x0 = g.x(1), x1 = g.end(4), cw = 64;
  const leadL = wrapSentences(t(S.person.lead), x1 - cw - x0 - 32, { size: 15, weight: 300 });
  const h = Math.max(132, 32 + leadL.length * 23 + 12), y0 = H - 24 - h;
  shapes += rect(x0, y0, x1 - x0, h) + frame2(x0, y0, x1, y0 + h) + vline(x1 - cw, y0, y0 + h) + hline(x1 - cw, x1, y0 + h / 2);
  [[COPY_PENDING.sheet.ru, '1'], [COPY_PENDING.sheets.ru, '7']].forEach(([c, v], i) => {
    const cy = y0 + i * h / 2;
    texts.push({ x: x1 - cw + 10, y: cy + 20, size: 12, fill: C.inkSecondary, text: c, id: `штамп ${c}` });
    texts.push({ x: x1 - cw + 10, y: cy + 20 + 34, size: 24, weight: 300, text: v, id: `штамп ${c} ${v}` });
  });
  leadL.forEach((s, i) => texts.push({ x: x0 + 16, y: y0 + 32 + i * 23, size: 15, weight: 300, text: s, id: `лид ${i + 1}` }));
  return save('m1-mobile-hero-390', W, H, { base: ph.buf, layers: [d.layer], shapes, texts });
}
async function mobileProjects() {
  const W = 390, H = 844, g = grid(W);
  const ph = await photoFrame(W, H, { s: 1.1, fx: 0.15, fy: 0.25, hillDy: 0.04 });
  let shapes = rect(0, 0, W, 56);
  const texts = [
    { x: g.x(1), y: 34, size: 15, weight: 500, text: t(S.person.name_short), id: 'шапка: имя' },
    { x: g.end(4), y: 34, size: 15, anchor: 'end', text: COPY_PENDING.menu.ru, id: 'шапка: Меню' },
  ];
  texts.push({ x: g.x(1) - 0.045 * 56, y: 150, size: 56, weight: 200, ls: -0.03, text: t(S.ui.projects_heading), id: 'H2' });
  const py0 = 192;
  shapes += rect(0, py0, W, H - py0) + hline(0, W, py0, 2);
  let y = py0 + 8;
  for (const [i, slug] of HOME.entries()) {
    const p = projBy[slug];
    if (i) shapes += hline(g.x(1), g.end(4), y);
    const tl = wrapBalanced(pTitle(p), g.end(4) - g.x(1) - 28, { size: 20, ls: -0.01 });
    tl.forEach((s, j) => texts.push({ x: g.x(1), y: y + 34 + j * 25, size: 20, ls: -0.01, text: s, id: `${slug} ${j + 1}` }));
    const nl = p.links?.length || 0;
    if (nl === 1) texts.push({ x: g.end(4), y: y + 34, size: 22, anchor: 'end', text: '↗', id: `↗ ${slug}` });
    let my = y + 34 + (tl.length - 1) * 25 + 26;
    wrapBalanced(pSummary(p), g.end(4) - g.x(1), { size: 14, weight: 300 }).forEach((s, j) => { texts.push({ x: g.x(1), y: my, size: 14, weight: 300, fill: C.inkSecondary, text: s, id: `summary ${slug} ${j + 1}` }); my += 20; });
    my += 6;
    // мета: статус ink, теги inkSecondary, справа — репозиторий
    const stt = clean(p.status);
    let mx = g.x(1);
    if (stt) { const s = t(S.ui.status[stt]); texts.push({ x: mx, y: my, size: 13, text: s, id: `статус ${slug}` }); mx += measure({ text: s, size: 13 }).w + 16; }
    texts.push({ x: mx, y: my, size: 13, fill: C.inkSecondary, text: pTags(p).join(', '), id: `теги ${slug}` });
    const rs = nl > 1 ? t(S.ui.repos_list_toggle).replace('{n}', nl) + '  ↓' : nl === 0 ? t(S.ui.repo_soon) : null;
    if (rs) texts.push({ x: g.end(4), y: my, size: 13, anchor: 'end', fill: nl > 1 ? C.ink : C.inkSecondary, text: rs, id: `репозиторий ${slug}` });
    y = my + 22;
    if (y > H) break;
  }
  return save('m2-mobile-projects-390', W, H, { base: ph.buf, layers: [], shapes, texts });
}

const SCREENS = { hero, heroEn, fact, projects, skills, experience, education, contacts, preloader, focusRow, focusHeader, mobileHero, mobileProjects };
const want = process.argv.slice(2);
const results = [];
for (const [k, fn] of Object.entries(SCREENS)) if (!want.length || want.includes(k)) results.push(await fn());
for (const r of results) {
  const min = Math.min(...r.rows.map((x) => x.worst));
  console.log(`\n${r.name}  min ${min.toFixed(2)}`);
  for (const row of r.rows) if (row.worst < 7 || process.env.ALL) console.log(`  ${row.worst < 4.5 ? '✗' : '✓'} ${row.worst.toFixed(2)} (p5 ${row.p5.toFixed(2)})  ${row.id}  [${row.bbox}]`);
}
if (!want.length) writeFileSync(join(process.env.DESIGN_TMP || '/home/user/design-tmp', 'contrast-v2.json'), JSON.stringify(results, null, 1)); // таблица → docs/design/screens/contrast.md

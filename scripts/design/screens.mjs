#!/usr/bin/env node
/**
 * Статичные экраны концепции «Чертёж на небе» (концептолог, 2026-12-18).
 * Запуск: node scripts/design/screens.mjs [имя ...]  → docs/design/screens/*.png + contrast.md
 * Тексты — из docs/copy/strings.json (реальные), фото — слои make-layers, дрон — рендеры 3D.
 */
import sharp from 'sharp';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { C, grid, textEl, measure, wrapText, photo, drone, compose, leader, contrastTable, svgDoc, renderSvg } from './lib.mjs';

const DOCS = process.env.DOCS_DIR || '/mnt/project-files/site-rezume-v2/docs';
const OUT = join(DOCS, 'design/screens/v1'); // v1 — раунд 0, сохранён для сравнения
mkdirSync(OUT, { recursive: true });
const S = JSON.parse(readFileSync(join(DOCS, 'copy/strings.json'), 'utf8'));
const ru = (o) => o.ru;

// ---------- общие куски ----------
const rect = (x, y, w, h, fill = C.paper) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${fill}"/>`;
const hline = (x1, x2, y, w = 1, col = C.ink) => `<rect x="${x1}" y="${y - (w > 1 ? w / 2 : 0)}" width="${x2 - x1}" height="${w}" fill="${col}"/>`;
const vline = (x, y1, y2, w = 1, col = C.ink) => `<rect x="${x}" y="${y1}" width="${w}" height="${y2 - y1}" fill="${col}"/>`;

/** Шапка: плашка 56 px, тонкая линия снизу, активный пункт — 2 px акцента. */
function header(W, active, { mobile = false } = {}) {
  const g = grid(W);
  let shapes = rect(0, 0, W, 56) + hline(0, W, 55, 1);
  const texts = [];
  texts.push({ x: g.x(1), y: 34, size: 15, weight: 500, text: ru(S.person.name_short), id: 'шапка: имя' });
  if (mobile) {
    texts.push({ x: g.end(g.cols), y: 34, size: 15, anchor: 'end', text: 'Меню', id: 'шапка: Меню' });
    texts.push({ x: g.end(g.cols) - 72, y: 34, size: 15, anchor: 'end', text: 'RU  EN', id: 'шапка: RU EN' });
    return { shapes, texts };
  }
  const items = ['projects', 'skills', 'experience', 'education', 'contact'];
  let x = g.x(5);
  for (const k of items) {
    const label = ru(S.ui.nav[k]);
    const w = measure({ text: label, size: 15 }).w;
    const on = k === active;
    texts.push({ x, y: 34, size: 15, text: label, fill: on ? C.ink : C.inkSecondary, id: `шапка: ${label}` });
    if (on) shapes += hline(x, x + w, 54, 2, C.accent).replace('y="53"', 'y="53"');
    x += w + 32;
  }
  texts.push({ x: g.end(12) - 112, y: 34, size: 15, anchor: 'end', text: 'RU', id: 'шапка: RU' });
  texts.push({ x: g.end(12) - 80, y: 34, size: 15, anchor: 'end', text: 'EN', fill: C.inkSecondary, id: 'шапка: EN' });
  texts.push({ x: g.end(12), y: 34, size: 15, anchor: 'end', text: 'PDF ↓', id: 'шапка: PDF' });
  return { shapes, texts };
}

/** Основная надпись (штамп): ячейки «Лист N / Листов 7». x0..x1 — границы плашки, y — верх строки ячеек. */
function sheetCells({ xRight, y, n, total = 7, h = 40, size = 14 }) {
  const cells = [[`Лист`, String(n)], [`Листов`, String(total)]];
  let shapes = '', texts = [];
  let x = xRight;
  const widths = [96, 112];
  for (let i = cells.length - 1; i >= 0; i--) {
    const w = widths[i];
    const cx = x - w;
    shapes += vline(cx, y, y + h);
    texts.push({ x: cx + 12, y: y + 26, size, text: cells[i][0], fill: C.inkSecondary, id: `штамп: ${cells[i][0]}` });
    texts.push({ x: x - 12, y: y + 26, size, anchor: 'end', text: cells[i][1], id: `штамп: ${cells[i][0]} N` });
    x = cx;
  }
  return { shapes, texts, left: x };
}

async function save(name, W, H, parts) {
  const { png, rows } = await compose({ W, H, ...parts });
  await sharp(png).toFile(join(OUT, `${name}.png`));
  return { name, rows };
}

// ---------- a) герой 1440×900 ----------
async function hero() {
  const W = 1440, H = 900, g = grid(W);
  const base = await photo(W, H);
  const d = await drone('drone-hero.png', { cx: 720, cy: 470, w: 560 });
  const hd = header(W, null);
  let shapes = hd.shapes;
  const texts = [...hd.texts];
  // имя: два ряда display, оптический сдвиг −0.045em к колонке 1
  const ds = 144, opt = -0.045 * ds, nb = 212;
  texts.push({ x: g.x(1) + opt, y: nb, size: ds, weight: 200, ls: -0.035, text: 'Александр', id: 'имя, строка 1' });
  texts.push({ x: g.x(1) + opt, y: nb + 132, size: ds, weight: 200, ls: -0.035, text: 'Терсков', id: 'имя, строка 2' });
  // выноски: названия параметров без значений (R11); слева — к колонке 1, справа — к колонке 10
  const P = Object.fromEntries(S.drone_callouts.params.map((p) => [p.id, ru(p.label)]));
  // выноска: горизонтальная полка от колонки + наклон 45° к точке на детали
  const call = (id, pt, y, side) => {
    const label = P[id], w = measure({ text: label, size: 15 }).w;
    const ex = side === 'left' ? pt[0] - Math.abs(pt[1] - y) : pt[0] + Math.abs(pt[1] - y);
    const lx = side === 'left' ? g.x(1) : g.x(10);
    const sx = side === 'left' ? lx : lx + w;
    const ld = leader({ from: pt, elbow: [ex, y], shelfTo: sx, label });
    shapes += ld.shape; texts.push({ ...ld.text, x: lx });
  };
  call('props', d.pt(300, 438), 404, 'left');
  call('motors', d.pt(352, 478), 468, 'left');
  call('fc', d.pt(830, 432), 356, 'right');
  call('frame', d.pt(1080, 492), 500, 'right');
  // примечание над правой группой выносок (как «Примечание» на чертеже)
  texts.push({ x: g.x(10), y: 300, size: 17, font: 'serif', italic: true, text: ru(S.ui.drone_temp_model), id: 'Модель временная' });
  // основная надпись (штамп) — плашка справа снизу
  const px0 = g.x(7) - 24, py0 = 636;
  shapes += rect(px0, py0, W - px0, H - py0) + hline(px0, W, py0 + 1, 2);
  texts.push({ x: g.x(7), y: py0 + 24 + 30, size: 30, font: 'serif', italic: true, text: 'Embedded-разработчик и проектировщик', id: 'роль, строка 1' });
  texts.push({ x: g.x(7), y: py0 + 24 + 30 + 38, size: 30, font: 'serif', italic: true, text: 'печатных плат', id: 'роль, строка 2' });
  const lead = wrapText(ru(S.person.lead), g.span(7, 12) - 48, { size: 18, weight: 300 });
  lead.forEach((t, i) => texts.push({ x: g.x(7), y: py0 + 24 + 76 + 16 + 22 + i * 28, size: 18, weight: 300, text: t, id: `лид, строка ${i + 1}` }));
  const cy = H - 40;
  shapes += hline(px0, W, cy);
  const sc = sheetCells({ xRight: W, y: cy, n: 1 });
  shapes += sc.shapes; texts.push(...sc.texts);
  texts.push({ x: g.x(7), y: cy + 26, size: 14, text: ru(S.ui.download_cv) + '  ↓', id: 'штамп: Скачать резюме' });
  return save('a-hero-1440', W, H, { base, layers: [d.layer], shapes, texts: texts.filter((t) => !t.skip) });
}


/** Строка ячеек основной надписи по низу/верху плашки: [имя секции][Лист N][Листов 7]. */
function stampRow({ x0, x1, y, name, n, g }) {
  let shapes = hline(x0, x1, y);
  const sc = sheetCells({ xRight: x1, y, n });
  shapes += sc.shapes;
  const texts = [...sc.texts];
  if (name) texts.push({ x: g, y: y + 26, size: 14, text: name, id: `штамп: ${name}` });
  return { shapes, texts };
}

// ---------- b) 70 % — текст слева, дрон справа ----------
async function fact() {
  const W = 1440, H = 900, g = grid(W);
  const base = await photo(W, H, { hillDy: 0.01, skyDy: -0.003 });
  const d = await drone('drone-right.png', { cx: 1150, cy: 330, w: 430 });
  const hd = header(W, null);
  let shapes = hd.shapes; const texts = [...hd.texts];
  const lines = ['Около 70\u00a0% компонентов', 'на моих платах —', 'российского производства'];
  lines.forEach((t, i) => texts.push({ x: g.x(1) - 0.03 * 64, y: 312 + i * 68, size: 64, weight: 200, ls: -0.02, text: t, id: `факт, строка ${i + 1}` }));
  const px1 = g.end(7) + 24, py0 = 616;
  shapes += rect(0, py0, px1, H - py0) + hline(0, px1, py0 + 1, 2);
  const note = ['Например, ter-1 — отладочная плата', 'на российском микроконтроллере Миландр.'];
  note.forEach((t, i) => texts.push({ x: g.x(1), y: py0 + 48 + i * 28, size: 18, weight: 300, text: t, id: `пояснение, строка ${i + 1}` }));
  // ссылки-якоря к строкам проектов
  let lx = g.x(1);
  for (const t of ['ter-1 ↓', 'BSync ↓']) {
    const w = measure({ text: t, size: 18 }).w;
    texts.push({ x: lx, y: py0 + 48 + 2 * 28 + 24, size: 18, text: t, id: `якорь ${t}` });
    shapes += hline(lx, lx + w - 14, py0 + 48 + 2 * 28 + 24 + 5);
    lx += w + 32;
  }
  const st = stampRow({ x0: 0, x1: px1, y: H - 40, name: ru(S.sections.key_fact_heading_sr), n: 2, g: g.x(1) });
  shapes += st.shapes; texts.push(...st.texts);
  return save('b-fact70-1440', W, H, { base, layers: [d.layer], shapes, texts });
}

// ---------- c) проекты — индекс-список, строка под наведением ----------
const HOME = ['flight-controller', 'esp-idf-drivers', 'fingerprint-login', 'ter-1', 'card-access', 'bsync-k1921vg015', 'ec-simulator'];
const projBy = Object.fromEntries(S.projects.map((p) => [p.slug, p]));
const clean = (v) => (typeof v === 'string' && v.startsWith('[') ? null : v);
async function projects() {
  const W = 1440, H = 900, g = grid(W);
  const base = await photo(W, H, { hillDy: 0.04, skyDy: -0.006 });
  const d = await drone('drone-top.png', { cx: 1196, cy: 150, w: 250 });
  const hd = header(W, 'projects');
  let shapes = hd.shapes; const texts = [...hd.texts];
  texts.push({ x: g.x(1) - 0.045 * 144, y: 222, size: 144, weight: 200, ls: -0.035, text: ru(S.ui.projects_heading), id: 'H2 Проекты' });
  const py0 = 272;
  shapes += rect(0, py0, W, H - py0) + hline(0, W, py0 + 1, 2);
  // строка заголовков столбцов + штамп справа
  const cols = { title: g.x(1), year: g.x(8), status: g.x(9), tags: g.x(11), link: g.end(12) };
  const hy = py0 + 26;
  for (const [k, x] of [['title', cols.title], ['year', cols.year], ['status', cols.status], ['tags', cols.tags]])
    texts.push({ x, y: hy, size: 14, fill: C.inkSecondary, text: ru(S.ui.projects_columns[k]), id: `столбец ${k}` });
  let y = py0 + 40;
  const HOVER = 'fingerprint-login';
  for (const slug of HOME) {
    const p = projBy[slug];
    const hov = slug === HOVER;
    shapes += hline(0, W, y + (hov ? 1 : 0), hov ? 2 : 1);
    const ty = y + 44;
    texts.push({ x: cols.title, y: ty, size: 26, ls: -0.01, text: ru(p.title), id: `проект: ${ru(p.title)}` });
    if (hov) shapes += hline(cols.title, cols.title + measure({ text: ru(p.title), size: 26, ls: -0.01 }).w, ty + 7, 1);
    const yr = clean(p.year);
    texts.push({ x: cols.year, y: ty, size: 15, text: yr || '—', fill: yr ? C.ink : C.inkSecondary, id: `год ${slug}` });
    const stt = clean(p.status);
    texts.push({ x: cols.status, y: ty, size: 15, text: stt ? ru(S.ui.status[stt]) : '—', fill: stt ? C.ink : C.inkSecondary, id: `статус ${slug}` });
    texts.push({ x: cols.tags, y: ty, size: 15, text: p.tags.join(', '), id: `теги ${slug}` });
    const nl = p.links?.length || 0;
    // правый край: ↗ (одна ссылка) или ↓ (раскрытие); пояснение — во второй строке справа
    if (nl === 1) texts.push({ x: cols.link + (hov ? 4 : 0), y: ty - (hov ? 4 : 0), size: 26, anchor: 'end', text: '↗', fill: hov ? C.accent : C.ink, id: `стрелка ${slug}` });
    if (nl > 1) texts.push({ x: cols.link, y: ty, size: 26, anchor: 'end', text: '↓', id: `раскрытие ${slug}` });
    texts.push({ x: cols.title, y: ty + 30, size: 15, weight: 300, fill: C.inkSecondary, text: ru(p.summary), id: `summary ${slug}` });
    const right = hov ? p.links[0].url.replace('https://', '') : nl > 1 ? S.ui.repos_list_toggle.ru.replace('{n}', nl) : nl === 0 ? ru(S.ui.repo_soon) : null;
    if (right) texts.push({ x: cols.link, y: ty + 30, size: 15, anchor: 'end', fill: C.inkSecondary, text: right, id: `справа ${slug}` });
    y += 96;
  }
  const st = sheetCells({ xRight: W, y: py0 + 2, n: 3, h: 38 });
  shapes += st.shapes; texts.push(...st.texts.map((t) => ({ ...t, y: t.y - 2 })));
  return save('c-projects-hover-1440', W, H, { base, layers: [d.layer], shapes, texts });
}

// ---------- d) навыки — текст справа, дрон слева ----------
async function skills() {
  const W = 1440, H = 900, g = grid(W);
  const base = await photo(W, H, { hillDy: 0.025, skyDy: -0.009 });
  const d = await drone('drone-left.png', { cx: 360, cy: 360, w: 470 });
  const hd = header(W, 'skills');
  let shapes = hd.shapes; const texts = [...hd.texts];
  texts.push({ x: g.x(7) - 0.045 * 144, y: 384, size: 144, weight: 200, ls: -0.035, text: ru(S.sections.skills.heading), id: 'H2 Навыки' });
  const px0 = g.x(7) - 24, py0 = 432;
  shapes += rect(px0, py0, W - px0, H - py0) + hline(px0, W, py0 + 1, 2);
  let y = py0 + 2;
  const wrap = { 3: ['КОМПАС-3D и другие среды; печать корпусов', 'и деталей на 3D-принтере'], 5: ['выводной и SMD-монтаж, монтаж и демонтаж', 'элементов; IPC-A-600, IPC-A-610'] };
  S.sections.skills.items.forEach((it, i) => {
    if (i) shapes += hline(px0, W, y);
    const vals = wrap[i] || [ru(it.value)];
    texts.push({ x: g.x(7), y: y + 34, size: 15, text: ru(it.label), fill: C.inkSecondary, id: `навык: ${ru(it.label)}` });
    vals.forEach((v, j) => texts.push({ x: g.x(9), y: y + 34 + j * 26, size: 18, weight: 300, text: v, id: `значение: ${ru(it.label)} ${j + 1}` }));
    y += 52 + (vals.length - 1) * 26;
  });
  const st = stampRow({ x0: px0, x1: W, y: H - 40, name: ru(S.sections.skills.heading), n: 4, g: g.x(7) });
  shapes += st.shapes; texts.push(...st.texts);
  return save('d-skills-1440', W, H, { base, layers: [d.layer], shapes, texts });
}

// ---------- e) контакты и подвал ----------
async function contacts() {
  const W = 1440, H = 900, g = grid(W);
  const base = await photo(W, H);
  const d = await drone('drone-hero.png', { cx: 720, cy: 640, w: 250 });
  const hd = header(W, 'contact');
  let shapes = hd.shapes; const texts = [...hd.texts];
  texts.push({ x: 720, y: 296, size: 144, weight: 200, ls: -0.035, anchor: 'middle', text: ru(S.sections.contact.heading), id: 'H2 Контакты' });
  const links = S.sections.contact.links.filter((l) => !String(l.value).startsWith('['));
  const pairs = [...links.map((l) => [l.label.ru, l.value + '  ↗']), ['Резюме', 'PDF, русский  ↓']];
  pairs.forEach(([lab, val], i) => {
    const y = 376 + i * 44;
    texts.push({ x: 720 - 24, y, size: 24, font: 'serif', italic: true, anchor: 'end', text: lab, id: `контакт: ${lab}` });
    texts.push({ x: 720 + 24, y, size: 26, weight: 300, text: val, id: `контакт: ${val}` });
  });
  shapes += vline(720, 348, 376 + (pairs.length - 1) * 44 + 12);
  // подвал = полная основная надпись последнего листа
  const fy = H - 56;
  shapes += rect(0, fy, W, H - fy) + hline(0, W, fy + 1, 2);
  const cells = [ru(S.ui.credits_link), S.ui.footer_copyright.ru.replace('{year}', '2026'), ru(S.ui.back_to_top) + '  ↑'];
  let x = g.x(1);
  cells.forEach((c, i) => {
    texts.push({ x, y: fy + 34, size: 14, text: c, id: `подвал: ${c}` });
    x = [g.x(4), g.x(7)][i] ?? x;
    if (i < 2) shapes += vline(x - 24, fy, H);
  });
  const sc = sheetCells({ xRight: W, y: fy, n: 7, h: 56 });
  shapes += sc.shapes; texts.push(...sc.texts.map((t) => ({ ...t, y: t.y + 8 })));
  return save('e-contacts-footer-1440', W, H, { base, layers: [d.layer], shapes, texts });
}

// ---------- f) телефон 390×844 ----------
async function mobileHero() {
  const W = 390, H = 844, g = grid(W);
  const base = await photo(W, H);
  const d = await drone('drone-hero.png', { cx: 195, cy: 352, w: 300 });
  const hd = header(W, null, { mobile: true });
  let shapes = hd.shapes; const texts = [...hd.texts];
  texts.push({ x: g.x(1) - 0.045 * 64, y: 168, size: 64, weight: 200, ls: -0.035, text: 'Александр', id: 'имя 1' });
  texts.push({ x: g.x(1) - 0.045 * 64, y: 168 + 59, size: 64, weight: 200, ls: -0.035, text: 'Терсков', id: 'имя 2' });
  texts.push({ x: 195, y: 446, size: 15, font: 'serif', italic: true, anchor: 'middle', text: ru(S.ui.drone_temp_model), id: 'Модель временная' });
  const py0 = 560;
  shapes += rect(0, py0, W, H - py0) + hline(0, W, py0 + 1, 2);
  ['Embedded-разработчик и', 'проектировщик печатных плат'].forEach((t, i) => texts.push({ x: g.x(1), y: py0 + 46 + i * 28, size: 22, font: 'serif', italic: true, text: t, id: `роль ${i + 1}` }));
  wrapText(ru(S.person.lead), g.end(4) - g.x(1), { size: 16, weight: 300 }).forEach((t, i) => texts.push({ x: g.x(1), y: py0 + 46 + 56 + 16 + i * 25, size: 16, weight: 300, text: t, id: `лид ${i + 1}` }));
  const cy = H - 48;
  shapes += hline(0, W, cy);
  texts.push({ x: g.x(1), y: cy + 30, size: 14, text: 'Резюме (PDF)  ↓', id: 'PDF' });
  const sc = sheetCells({ xRight: W, y: cy, n: 1, h: 48 });
  shapes += sc.shapes; texts.push(...sc.texts.map((t) => ({ ...t, y: t.y + 4 })));
  return save('f1-mobile-hero-390', W, H, { base, layers: [d.layer], shapes, texts });
}
async function mobileProjects() {
  const W = 390, H = 844, g = grid(W);
  const base = await photo(W, H, { hillDy: 0.04 });
  const hd = header(W, null, { mobile: true });
  let shapes = hd.shapes + rect(0, 56, W, H - 56); const texts = [...hd.texts];
  texts.push({ x: g.x(1) - 0.045 * 64, y: 56 + 92, size: 64, weight: 200, ls: -0.035, text: ru(S.ui.projects_heading), id: 'H2' });
  texts.push({ x: g.end(4), y: 56 + 88, size: 14, anchor: 'end', fill: C.inkSecondary, text: 'Лист 3 / 7', id: 'штамп' });
  let y = 56 + 120;
  shapes += hline(0, W, y + 1, 2);
  const wraps = { 'flight-controller': ['Полётный контроллер на основе', 'схемотехники Pixhawk'], 'esp-idf-drivers': ['Драйверы и примеры для ESP32', 'на ESP-IDF'], 'fingerprint-login': ['Вход по отпечатку пальца'], 'ter-1': ['ter-1 — отладочная плата', 'на российском МК Миландр'], 'card-access': ['Доступ по карте'], 'bsync-k1921vg015': ['Прошивка модуля BSync', 'на российском МК К1921ВГ015'] };
  for (const slug of HOME.slice(0, 5)) {
    const p = projBy[slug];
    if (y !== 176) shapes += hline(0, W, y);
    const tl = wraps[slug];
    tl.forEach((t, i) => texts.push({ x: g.x(1), y: y + 36 + i * 25, size: 20, ls: -0.01, text: t, id: `${slug} ${i + 1}` }));
    const nl = p.links?.length || 0;
    if (nl === 1) texts.push({ x: g.end(4), y: y + 36, size: 22, anchor: 'end', text: '↗', id: `↗ ${slug}` });
    const stt = clean(p.status);
    const meta = [stt ? ru(S.ui.status[stt]) : null, p.tags.join(', '), nl > 1 ? `репозиториев: ${nl}  ↓` : nl === 0 ? 'репозиторий скоро' : null].filter(Boolean).join('     ');
    const my = y + 36 + (tl.length - 1) * 25 + 28;
    const sl = wrapText(ru(p.summary), g.end(4) - g.x(1), { size: 14, weight: 300 });
    sl.forEach((t, i) => texts.push({ x: g.x(1), y: my + i * 20, size: 14, weight: 300, fill: C.inkSecondary, text: t, id: `summary ${slug} ${i + 1}` }));
    const my2 = my + sl.length * 20 + 6;
    texts.push({ x: g.x(1), y: my2, size: 13, fill: C.ink, text: meta, id: `мета ${slug}` });
    y = my2 + 24;
  }
  return save('f2-mobile-projects-390', W, H, { base, layers: [], shapes, texts });
}

// ---------- g) прелоадер: лог UART ----------
async function preloader() {
  const W = 1440, H = 900, g = grid(W);
  const base = await sharp({ create: { width: W, height: H, channels: 4, background: C.paper } }).png().toBuffer();
  const ms = [0, 6, 31, 118, 204, 251, 297, 412];
  const shown = S.preloader.lines.slice(0, 8);
  const texts = [];
  const lh = 26, y0 = H - 40 - 48 - (shown.length) * lh;
  shown.forEach((l, i) => {
    const t = l.text.replace('{lang}', 'ru');
    texts.push({ x: g.x(1), y: y0 + i * lh, size: 15, font: 'mono', text: `[${String(ms[i]).padStart(5, ' ')} ms] ${t}`, id: `лог ${i + 1}` });
  });
  let shapes = '';
  const cyy = y0 + shown.length * lh;
  const adv = measure({ text: 'MMMMMMMMMM', size: 15, font: 'mono' }).w / 10; // моно: шаг символа
  const pre = '[  455 ms] ';
  texts.push({ x: g.x(1), y: cyy, size: 15, font: 'mono', text: pre, id: 'лог: текущая строка' });
  shapes += rect(Math.round(g.x(1) + pre.length * adv), cyy - 13, Math.round(adv), 17, C.accent);
  // низ листа — та же основная надпись, что в герое: при выходе лист сжимается в штамп героя
  shapes += hline(0, W, H - 40);
  const sc = sheetCells({ xRight: W, y: H - 40, n: 1 });
  shapes += sc.shapes; texts.push(...sc.texts);
  const sw = measure({ text: ru(S.ui.a11y.preloader_skip), size: 14 }).w;
  texts.push({ x: g.x(1), y: H - 14, size: 14, text: ru(S.ui.a11y.preloader_skip), id: 'Пропустить загрузку' });
  shapes += hline(g.x(1), g.x(1) + sw, H - 9);
  return save('g-preloader-1440', W, H, { base, layers: [], shapes, texts });
}

const SCREENS = { hero, fact, projects, skills, contacts, mobileHero, mobileProjects, preloader };
const want = process.argv.slice(2);
const results = [];
for (const [k, fn] of Object.entries(SCREENS)) if (!want.length || want.includes(k)) results.push(await fn());
for (const r of results) {
  console.log(`\n${r.name}`);
  for (const row of r.rows) console.log(`  ${row.worst < 4.5 ? '✗' : '✓'} ${row.worst.toFixed(2)} (p5 ${row.p5.toFixed(2)})  ${row.id}`);
}
if (!want.length) {
  const md = ['| Экран | Элемент | Кегль | Цвет | Худший пиксель | 5-й процентиль | ≥ 4,5 |', '|---|---|---|---|---|---|---|'];
  for (const r of results) md.push(contrastTable(r.name, r.rows));
  writeFileSync(join(OUT, 'contrast.md'), '# Контраст текста по пикселям экранов\n\nСчитает scripts/design/screens.mjs: для каждого текстового элемента — рамка глифов, худший пиксель фона (фото + дрон + плашки) под ней. 5-й процентиль — справочно.\n\n' + md.join('\n') + '\n');
}

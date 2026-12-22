/**
 * PDF-резюме в стиле сайта (R39): небо на рассвете (векторные градиенты, без фото), Commissioner с наклоном 12°,
 * ультрамарин #0B1E6B, сигнальный оранжевый #FF4F00 (HUD-уголки, передние кромки), стеклянные плашки,
 * портрет владельца (assets/images/owner/portrait.png, вырезан от фона), рендеры временных моделей проектов.
 *
 * Тексты — только из content/site.json и content/projects/<slug>/project.json (+ подписи контактов из них же).
 * Телефон не выводится. Текст селектируемый, Commissioner встраивается подмножеством (кириллица), ссылки кликабельны.
 *
 * Использование из сборки:  await renderStyledResume({ root, lang, outFile, siteUrl })
 * Отдельно:                 node scripts/resume/build-resume.ts [outDir] [siteUrl]
 */
import { createWriteStream, existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import PDFDocument from 'pdfkit';
import sharp from 'sharp';

type Lang = 'ru' | 'en';
type L = { ru: string; en: string };

export interface ResumeOptions {
  root: string;
  lang: Lang;
  outFile: string;
  /** Абсолютный адрес сайта с завершающим «/», например https://kenopk.github.io/terskov-site-2/ */
  siteUrl: string;
}

// ── токены (design-tokens.json v3 + сцена неба) ────────────────────────────────
const INK = '#0B1E6B';
const INK_SOFT = '#3A4A8C'; // вторичный текст: 7,9:1 к #F5F8FF
const SIGNAL = '#FF4F00';
const PLATE = '#F5F8FF';
const TINT = '#E9F0FF';
const SLANT = Math.tan((12 * Math.PI) / 180);
const PAGE = { w: 595.28, h: 841.89 };
const M = 40; // поля

const FEATURED = ['flight-controller', 'esp32-drivers', 'fingerprint-login', 'ter-1', 'card-access', 'bsync-firmware', 'qt-circuit-simulator'];

const UI = {
  temporary: { ru: 'Модель временная', en: 'Temporary model' },
};

function fontsFor(root: string) {
  const pkg = join(root, 'node_modules/@expo-google-fonts/commissioner');
  const f = (w: string) => join(pkg, `${w}/Commissioner_${w}.ttf`);
  const fonts = { light: f('300Light'), regular: f('400Regular'), medium: f('500Medium'), semibold: f('600SemiBold') };
  for (const p of Object.values(fonts)) if (!existsSync(p)) throw new Error(`PDF-резюме: нет шрифта ${p} (npm i -D @expo-google-fonts/commissioner)`);
  return fonts;
}

function readJson<T>(p: string): T {
  return JSON.parse(readFileSync(p, 'utf8')) as T;
}

interface Section {
  id: string;
  title: L;
  body: L[];
  org?: L;
  groups?: { label: L; value: L }[];
  entries?: { title: L; period: L | null; items: L[] }[];
}
interface Site {
  name: L;
  role: L;
  contacts: { email: { value: string }; telegram: { value: string } };
  links: { github: string; gitflic: string };
  sections: Section[];
  ui: Record<string, L>;
}
interface Project {
  slug: string;
  shortTitle?: L;
  title: L;
  summary: L;
  status: string;
  links: { label: L; url: string; kind: string }[];
}

async function thumb(file: string, width: number, palette = true): Promise<Buffer | null> {
  if (!existsSync(file)) return null;
  // palette: 8-битная палитра с альфой (≈ в 3–4 раза легче); портрет — полноцветный
  return sharp(file).trim({ threshold: 1 }).resize({ width, withoutEnlargement: true }).png({ compressionLevel: 9, palette, quality: 92, effort: 10 }).toBuffer();
}

export async function renderStyledResume(opts: ResumeOptions): Promise<void> {
  const { root, lang, outFile, siteUrl } = opts;
  const t = (x: L | null | undefined) => (x ? x[lang] : '');
  const site = readJson<Site>(join(root, 'content/site.json'));
  const sec = (id: string) => {
    const s = site.sections.find((x) => x.id === id);
    if (!s) throw new Error(`PDF-резюме: в content/site.json нет секции ${id}`);
    return s;
  };
  const projDir = join(root, 'content/projects');
  const projects: Project[] = FEATURED.filter((s) => readdirSync(projDir).includes(s)).map((slug) => ({
    slug,
    ...readJson<Omit<Project, 'slug'>>(join(projDir, slug, 'project.json')),
  }));
  const fonts = fontsFor(root);
  const portrait = await thumb(join(root, 'assets/images/owner/portrait.png'), 560, false);
  const thumbs = new Map<string, Buffer | null>();
  for (const p of projects) thumbs.set(p.slug, await thumb(join(root, `assets/models/projects/${p.slug}/render-hero.png`), 400));

  const name = t(site.name);
  const doc = new PDFDocument({
    size: 'A4',
    margin: 0,
    autoFirstPage: true,
    lang,
    displayTitle: true,
    pdfVersion: '1.7',
    info: { Title: `${name} — ${t(site.role)}`, Author: name, Subject: t(site.role), Keywords: 'embedded, ESP32, STM32, PCB' },
  });
  doc.registerFont('L', fonts.light);
  doc.registerFont('R', fonts.regular);
  doc.registerFont('M', fonts.medium);
  doc.registerFont('S', fonts.semibold);
  const done = new Promise<void>((resolve, reject) => {
    const stream = createWriteStream(outFile);
    stream.on('finish', resolve);
    stream.on('error', reject);
    doc.pipe(stream);
  });

  // ── примитивы ────────────────────────────────────────────────────────────────
  /** Перенос строк по ширине (жадно, по словам) текущим шрифтом. */
  const wrap = (str: string, width?: number) => {
    if (!width) return [str];
    const lines: string[] = [];
    let cur = '';
    for (const w of str.split(' ')) {
      const next = cur ? `${cur} ${w}` : w;
      if (cur && doc.widthOfString(next) > width) { lines.push(cur); cur = w; } else cur = next;
    }
    if (cur) lines.push(cur);
    return lines;
  };
  /** Текст с наклоном 12° (как font-style: oblique 12deg на сайте): каждая строка со своим сдвигом. y — верх. */
  const oblique = (s: string, x: number, y: number, o: { font: string; size: number; color?: string; width?: number; link?: string; lineGap?: number }) => {
    doc.font(o.font).fontSize(o.size);
    const lh = doc.currentLineHeight(true) + (o.lineGap ?? 0);
    const lines = wrap(s, o.width);
    lines.forEach((line, i) => {
      const top = y + i * lh;
      const baseline = top + o.size * 0.8;
      doc.save();
      doc.transform(1, 0, -SLANT, 1, SLANT * baseline, 0);
      doc.fillColor(o.color ?? INK).text(line, x, top, { lineBreak: false, link: o.link });
      doc.restore();
    });
    return lines.length * lh;
  };
  const para = (s: string, x: number, y: number, width: number, o: { font?: string; size?: number; color?: string; lineGap?: number } = {}) => {
    doc.font(o.font ?? 'R').fontSize(o.size ?? 9).fillColor(o.color ?? INK);
    doc.text(s, x, y, { width, lineGap: o.lineGap ?? 2.2 });
    return doc.heightOfString(s, { width, lineGap: o.lineGap ?? 2.2 });
  };
  /** Оранжевые HUD-уголки вокруг прямоугольника (R34). */
  const hud = (x: number, y: number, w: number, h: number, len = 12, lw = 1.4) => {
    doc.save().lineWidth(lw).strokeColor(SIGNAL).lineCap('butt');
    doc.moveTo(x, y + len).lineTo(x, y).lineTo(x + len, y).stroke();
    doc.moveTo(x + w - len, y).lineTo(x + w, y).lineTo(x + w, y + len).stroke();
    doc.moveTo(x, y + h - len).lineTo(x, y + h).lineTo(x + len, y + h).stroke();
    doc.moveTo(x + w - len, y + h).lineTo(x + w, y + h).lineTo(x + w, y + h - len).stroke();
    doc.restore();
  };
  /** Передняя кромка плашки: оранжевая полоса со скосом 12°. */
  const edge = (x: number, y: number, h: number, w = 2.2) => {
    doc.save().fillColor(SIGNAL);
    doc.polygon([x + SLANT * h, y], [x + SLANT * h + w, y], [x + w, y + h], [x, y + h]).fill();
    doc.restore();
  };
  /** Мягкое облако: радиальный градиент белого с прозрачным краем, растянутый в эллипс. */
  const cloud = (cx: number, cy: number, rx: number, ry: number, a: number) => {
    doc.save();
    doc.translate(cx, cy).scale(1, ry / rx);
    const g = doc.radialGradient(0, 0, 0, 0, 0, rx);
    g.stop(0, '#FFFFFF', a).stop(0.55, '#F7F4FF', a * 0.55).stop(1, '#F7F4FF', 0);
    doc.circle(0, 0, rx).fill(g);
    doc.restore();
  };
  const glow = (cx: number, cy: number, r: number, color: string, a: number) => {
    const g = doc.radialGradient(cx, cy, 0, cx, cy, r);
    g.stop(0, color, a).stop(0.45, color, a * 0.45).stop(1, color, 0);
    doc.circle(cx, cy, r).fill(g);
  };
  /** Небо на рассвете (как сцена сайта): солнце низко слева, синева справа-сверху, море облаков внизу. */
  const sky = (x: number, y: number, w: number, h: number, mode: 'dawn' | 'sunset') => {
    doc.save();
    doc.rect(x, y, w, h).clip();
    if (mode === 'dawn') {
      const g = doc.linearGradient(x, y + h, x + w, y);
      g.stop(0, '#FFC9A3').stop(0.28, '#E7C3E1').stop(0.55, '#9DB6F0').stop(1, '#4F82E6');
      doc.rect(x, y, w, h).fill(g);
      const v = doc.linearGradient(x, y, x, y + h);
      v.stop(0, '#3E6FD8', 0.35).stop(0.5, '#3E6FD8', 0).stop(1, '#FFFFFF', 0);
      doc.rect(x, y, w, h).fill(v);
      glow(x + w * 0.12, y + h * 0.62, h * 0.95, '#FFE6CC', 0.9);
      glow(x + w * 0.12, y + h * 0.62, h * 0.28, '#FFF6EA', 0.9);
      // редкие звёзды вверху справа
      const stars: Array<[number, number, number]> = [[0.62, 0.07, 0.7], [0.71, 0.15, 0.5], [0.83, 0.05, 0.6], [0.9, 0.19, 0.45], [0.77, 0.27, 0.35], [0.96, 0.1, 0.55]];
      for (const [sx, sy, a] of stars) doc.save().fillColor('#FFFFFF').fillOpacity(a).circle(x + w * sx, y + h * sy, 0.7).fill().restore();
      // море облаков
      const clouds: Array<[number, number, number, number, number]> = [
        [0.05, 0.98, 120, 26, 0.75], [0.28, 1.0, 150, 30, 0.7], [0.55, 0.97, 140, 24, 0.6], [0.8, 0.99, 170, 30, 0.65], [1.0, 0.95, 110, 22, 0.55],
        [0.18, 0.9, 90, 12, 0.45], [0.45, 0.88, 110, 13, 0.4], [0.7, 0.86, 100, 11, 0.35], [0.92, 0.84, 80, 9, 0.3],
      ];
      for (const [cx, cy, rx, ry, a] of clouds) cloud(x + w * cx, y + h * cy, rx, ry, a);
      // море облаков растворяется в листе
      const fadeH = Math.min(34, h * 0.4);
      const f = doc.linearGradient(x, y + h - fadeH, x, y + h);
      f.stop(0, '#FFFFFF', 0).stop(1, '#FFFFFF', 1);
      doc.rect(x, y + h - fadeH, w, fadeH).fill(f);
    } else {
      const g = doc.linearGradient(x, y, x, y + h);
      g.stop(0, '#0B1E6B').stop(0.55, '#24378F').stop(1, '#5B4BA8');
      doc.rect(x, y, w, h).fill(g);
      glow(x + w * 0.9, y + h * 1.05, h * 1.1, '#FF8A4C', 0.85);
      glow(x + w * 0.9, y + h * 1.05, h * 0.32, '#FFD7AE', 0.9);
      const stars: Array<[number, number, number]> = [[0.08, 0.12, 0.7], [0.2, 0.3, 0.4], [0.37, 0.09, 0.55], [0.52, 0.22, 0.35], [0.63, 0.06, 0.5], [0.74, 0.18, 0.4]];
      for (const [sx, sy, a] of stars) doc.save().fillColor('#FFFFFF').fillOpacity(a).circle(x + w * sx, y + h * sy, 0.7).fill().restore();
      const clouds: Array<[number, number, number, number, number]> = [[0.1, 1.0, 140, 18, 0.35], [0.4, 1.02, 160, 20, 0.3], [0.68, 0.99, 130, 16, 0.35]];
      for (const [cx, cy, rx, ry, a] of clouds) cloud(x + w * cx, y + h * cy, rx, ry, a);
    }
    doc.restore();
  };
  const plate = (x: number, y: number, w: number, h: number, a: number) => {
    // плашка со скосом 12° по правому краю (как на сайте) + оранжевая передняя кромка
    doc.save().fillColor(PLATE).fillOpacity(a);
    doc.polygon([x, y], [x + w + SLANT * h, y], [x + w, y + h], [x, y + h]).fill();
    doc.restore();
    edge(x + w - 1, y, h);
  };
  /** Стрелка «наружу» (в Commissioner нет ↗): рисуем вектором. */
  const arrowOut = (x: number, y: number, size: number, color = SIGNAL, lw = 0.9) => {
    doc.save().lineWidth(lw).strokeColor(color).lineCap('round').lineJoin('round');
    doc.moveTo(x, y + size).lineTo(x + size, y).stroke();
    doc.moveTo(x + size * 0.35, y).lineTo(x + size, y).lineTo(x + size, y + size * 0.65).stroke();
    doc.restore();
  };
  const link = (s: string, x: number, y: number, url: string, o: { font?: string; size?: number; color?: string; underline?: string } = {}) => {
    const size = o.size ?? 9;
    doc.font(o.font ?? 'M').fontSize(size).fillColor(o.color ?? INK);
    const w = doc.widthOfString(s);
    doc.text(s, x, y, { lineBreak: false, link: url });
    doc.save().lineWidth(0.8).strokeColor(o.underline ?? SIGNAL).moveTo(x, y + size * 1.08).lineTo(x + w, y + size * 1.08).stroke().restore();
    return w;
  };

  const contacts = [
    { label: lang === 'ru' ? 'E-mail' : 'Email', value: site.contacts.email.value, url: `mailto:${site.contacts.email.value}` },
    { label: 'Telegram', value: '@' + site.contacts.telegram.value.replace(/^https:\/\/t\.me\//, ''), url: site.contacts.telegram.value },
    { label: 'GitHub', value: site.links.github.replace(/^https:\/\//, ''), url: site.links.github },
    { label: 'GitFlic', value: site.links.gitflic.replace(/^https:\/\//, ''), url: site.links.gitflic },
  ];
  const siteHome = `${siteUrl}${lang}/`;
  const siteLabel = siteUrl.replace(/^https:\/\//, '').replace(/\/$/, '');

  // ════════════════════════ СТРАНИЦА 1 ════════════════════════
  const HEAD = 330;
  sky(0, 0, PAGE.w, HEAD, 'dawn');

  // Портрет в HUD-рамке справа
  const fr = { x: 392, y: 34, w: 163, h: 206 };
  if (portrait) {
    doc.save();
    doc.rect(fr.x, fr.y, fr.w, fr.h).clip();
    const ih = fr.h - 6;
    const meta = await sharp(portrait).metadata();
    const iw = (ih * (meta.width ?? 1)) / (meta.height ?? 1);
    doc.image(portrait, fr.x + (fr.w - iw) / 2, fr.y + fr.h - ih, { width: iw, height: ih });
    doc.restore();
  }
  hud(fr.x - 6, fr.y - 6, fr.w + 12, fr.h + 12, 14, 1.6);

  // Имя, роль
  const [first, ...rest] = name.split(' ');
  oblique(first ?? name, M - 2, 44, { font: 'L', size: 54 });
  oblique(rest.join(' '), M + 8, 104, { font: 'L', size: 54 });
  oblique(t(site.role), M, 176, { font: 'R', size: 12, width: 350 });

  // Лид на стеклянной плашке
  const lead = t(sec('hero').body[0]);
  const leadH = doc.font('R').fontSize(9.6).heightOfString(lead, { width: 292, lineGap: 2.4 });
  plate(0, 206, M + 300, leadH + 22, 0.62);
  para(lead, M, 217, 292, { size: 9.6, lineGap: 2.4 });

  // Контакты — строка на стеклянной полосе внизу шапки: подпись над значением, равные промежутки
  const cy = 262;
  doc.save().fillColor(PLATE).fillOpacity(0.72).rect(0, cy - 8, PAGE.w, 38).fill().restore();
  const row = [...contacts.map((c) => ({ ...c, label: c.label as string | null })), { label: null, value: siteLabel, url: siteHome }];
  doc.font('M').fontSize(8.4);
  const widths = row.map((c) => doc.widthOfString(c.value));
  const gap = (PAGE.w - 2 * M - widths.reduce((a2, b2) => a2 + b2, 0)) / (row.length - 1);
  let cx = M;
  row.forEach((c, i) => {
    if (c.label) doc.font('R').fontSize(6.8).fillColor(INK_SOFT).text(c.label, cx, cy, { lineBreak: false });
    link(c.value, cx, cy + 10, c.url, { size: 8.4 });
    cx += (widths[i] ?? 0) + gap;
  });

  // Ключевой факт
  let y = HEAD + 10;
  const fact = sec('fact70');
  edge(M - 14, y + 1, 40, 3);
  const fh = oblique(t(fact.title), M, y, { font: 'R', size: 17, width: PAGE.w - 2 * M - 10, lineGap: 1 });
  y += fh + 6;
  y += para(t(fact.body[0]), M, y, 420, { size: 9, color: INK_SOFT });

  // Проекты
  y += 22;
  oblique(t(sec('projects').title), M, y, { font: 'L', size: 24 });
  const status = t(site.ui.statusInProgress);
  y += 40;
  const colW = (PAGE.w - 2 * M - 22) / 2;
  const rowH = 88;
  const tw = 96, th = 66;
  const cells: Array<{ kind: 'project'; p: Project } | { kind: 'all' }> = [...projects.map((p) => ({ kind: 'project' as const, p })), { kind: 'all' as const }];
  cells.forEach((cell, i) => {
    const x = M + (i % 2) * (colW + 22);
    const yy = y + Math.floor(i / 2) * rowH;
    if (cell.kind === 'all') {
      const url = `${siteUrl}${lang}/projects/`;
      doc.save().fillColor(TINT).rect(x, yy, tw, th).fill().restore();
      hud(x, yy, tw, th, 8, 1);
      oblique(t(site.ui.allProjects), x + tw + 12, yy + 6, { font: 'R', size: 13, width: colW - tw - 14 });
      link(`${siteLabel}/${lang}/projects`, x + tw + 12, yy + 30, url, { size: 8.2, font: 'R' });
      // стрелка-«выход» внутри плитки
      doc.save().lineWidth(1.4).strokeColor(SIGNAL);
      doc.moveTo(x + tw / 2 - 10, yy + th / 2 + 10).lineTo(x + tw / 2 + 10, yy + th / 2 - 10).stroke();
      doc.moveTo(x + tw / 2 - 2, yy + th / 2 - 10).lineTo(x + tw / 2 + 10, yy + th / 2 - 10).lineTo(x + tw / 2 + 10, yy + th / 2 + 2).stroke();
      doc.restore();
      doc.link(x, yy, colW, th, url);
      return;
    }
    const p = cell.p;
    // плитка-«витрина» с временной моделью и HUD-уголками
    const g = doc.linearGradient(x, yy, x, yy + th);
    g.stop(0, '#F2F6FF').stop(1, '#DCE6FB');
    doc.rect(x, yy, tw, th).fill(g);
    const img = thumbs.get(p.slug);
    if (img) doc.image(img, x + 5, yy + 5, { fit: [tw - 10, th - 10], align: 'center', valign: 'center' });
    hud(x, yy, tw, th, 8, 1);
    doc.font('R').fontSize(5.6).fillColor(INK_SOFT).text(t(UI.temporary), x, yy + th + 3, { width: tw, align: 'center', lineBreak: false });

    const tx = x + tw + 12;
    const tW = colW - tw - 12;
    let ty = yy + 1;
    doc.font('S').fontSize(10.6).fillColor(INK);
    const title = t(p.shortTitle ?? p.title);
    doc.text(title, tx, ty, { width: tW, lineGap: 0 });
    ty += doc.heightOfString(title, { width: tW }) + 2;
    ty += para(t(p.summary), tx, ty, tW, { size: 8, lineGap: 1.4 }) + 4;
    // статус и репозиторий(и)
    doc.font('R').fontSize(7.2);
    const stW = doc.widthOfString(status) + 10;
    doc.save().fillColor(TINT).polygon([tx + SLANT * 11, ty - 1], [tx + stW + SLANT * 11, ty - 1], [tx + stW, ty + 10], [tx, ty + 10]).fill().restore();
    doc.fillColor(INK).text(status, tx + 5, ty + 0.6, { lineBreak: false });
    let lx = tx + stW + 10;
    const repos = p.links.filter((l) => l.kind === 'repo');
    if (repos.length === 0) {
      doc.font('R').fontSize(7.6).fillColor(INK_SOFT).text(t(site.ui.repoSoon), lx, ty + 0.6, { lineBreak: false });
    } else if (repos.length === 1 && repos[0]) {
      const url = repos[0].url;
      lx += link(t(site.ui.repo), lx, ty + 0.2, url, { size: 7.8 });
      arrowOut(lx + 3, ty + 1.4, 5);
      doc.link(lx, ty, 10, 10, url);
    } else {
      for (const r of repos) {
        const w = link(t(r.label), lx, ty + 0.2, r.url, { size: 7.8 });
        lx += w + 8;
        if (lx > tx + tW - 20) { lx = tx + stW + 10; ty += 12; }
      }
    }
  });

  // ════════════════════════ СТРАНИЦА 2 ════════════════════════
  doc.addPage({ size: 'A4', margin: 0 });
  sky(0, 0, PAGE.w, 46, 'dawn');
  oblique(name, M, 15, { font: 'R', size: 12 });
  doc.font('R').fontSize(8.4);
  const roleW = doc.widthOfString(t(site.role));
  oblique(t(site.role), PAGE.w - M - roleW - 4, 18, { font: 'R', size: 8.4 });

  const label = 128; // левая колонка
  const right = M + label;
  const rightW = PAGE.w - M - right;
  y = 66;
  const h2 = (s: string, first = false) => {
    if (!first) y += 8;
    oblique(s, M, y, { font: 'L', size: 22 });
    y += 36;
  };

  // Навыки — теги-параллелограммы (наклон 12°)
  const skills = sec('skills');
  h2(t(skills.title), true);
  for (const g of skills.groups ?? []) {
    doc.font('M').fontSize(8.6).fillColor(INK_SOFT).text(t(g.label), M, y + 2.6, { width: label - 10 });
    const tags = t(g.value).split(/[;,]/).map((s) => s.trim()).filter(Boolean);
    let tx = right;
    let ty = y;
    for (const tag of tags) {
      doc.font('R').fontSize(8.6);
      const w = doc.widthOfString(tag) + 14;
      if (tx + w > right + rightW) { tx = right; ty += 19; }
      doc.save().fillColor(TINT).polygon([tx + SLANT * 15, ty], [tx + w + SLANT * 15, ty], [tx + w, ty + 15], [tx, ty + 15]).fill().restore();
      doc.fillColor(INK).text(tag, tx + 7 + 1.5, ty + 3.4, { lineBreak: false });
      tx += w + 6;
    }
    y = ty + 21;
  }

  // Лента времени: опыт и образование
  const timeline = (s: Section, withOrg: boolean) => {
    h2(t(s.title));
    if (withOrg && s.org) {
      doc.font('M').fontSize(9.4).fillColor(INK).text(t(s.org), right, y - 8, { width: rightW });
      y += 10;
    }
    const lineX = right - 14;
    const top = y;
    for (const e of s.entries ?? []) {
      // узел ленты
      doc.save().fillColor(PLATE).circle(lineX, y + 6, 4.2).fill().restore();
      doc.save().fillColor(SIGNAL).circle(lineX, y + 6, 2.6).fill().restore();
      if (e.period && t(e.period)) oblique(t(e.period), M, y + 1.5, { font: 'R', size: 8.6, color: INK_SOFT, width: label - 22 });
      doc.font('S').fontSize(10.4).fillColor(INK).text(t(e.title), right, y, { width: rightW });
      y += doc.heightOfString(t(e.title), { width: rightW }) + 3;
      for (const it of e.items) {
        const txt = t(it);
        if (e.items.length > 1) doc.save().fillColor(SIGNAL).rect(right, y + 4.3, 4, 1.2).fill().restore();
        const ix = e.items.length > 1 ? right + 10 : right;
        y += para(txt, ix, y, rightW - (ix - right), { size: 8.8, lineGap: 1.8 }) + 3;
      }
      y += 5.5;
    }
    doc.save().lineWidth(0.8).strokeColor(INK).strokeOpacity(0.25).moveTo(lineX, top + 6).lineTo(lineX, y - 16).stroke().restore();
    // повторно рисуем узлы поверх линии
    y += 2;
  };
  timeline(sec('experience'), true);
  timeline(sec('education'), false);

  // Контакты — закат (как секция контактов сайта)
  const CT = Math.max(y + 12, PAGE.h - 172);
  if (CT + 160 > PAGE.h) throw new Error(`PDF-резюме (${lang}): страница 2 переполнена, контакты не помещаются (y=${Math.round(y)})`);
  const CH = PAGE.h - CT;
  sky(0, CT, PAGE.w, CH, 'sunset');
  oblique(t(sec('contacts').title), M, CT + 20, { font: 'L', size: 26, color: PLATE });
  let ry = CT + 64;
  for (const c of contacts) {
    doc.font('R').fontSize(8.6).fillColor('#DDE3FF').text(c.label, M, ry + 3, { lineBreak: false });
    link(c.value, M + 72, ry, c.url, { size: 12, font: 'M', color: PLATE });
    ry += 21;
  }
  // адрес сайта и копирайт справа
  doc.font('R').fontSize(8.6).fillColor('#C9D3FF');
  const sx = 330;
  link(siteLabel, sx, CT + 68, siteHome, { size: 10, font: 'M', color: PLATE });
  doc.font('R').fontSize(8).fillColor('#E6EAFF').text(t(site.ui.copyright).replace('{year}', String(new Date().getFullYear())), sx, CT + 90, { lineBreak: false });

  doc.end();
  return done;
}

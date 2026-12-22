/**
 * PDF-резюме в стиле листа v3.1 (docs/tz-v3/concept-v3.1.md, design-tokens-v3.json): лист А4 с рамкой
 * (поле подшивки 20 мм слева, 5 мм с остальных сторон, ГОСТ 2.301/2.104), основная надпись внизу листа
 * (форма 1 на первом листе, форма 2а — на следующих), линии ГОСТ 2.303 (основная и тонкая), один акцент
 * «красный карандаш» — только «сейчас» и номер текущего листа. Без градиентов, теней, плашек и HUD-уголков.
 *
 * Шрифты (концепт §3): OpenGost Type B — надписи, заголовки, таблицы; OpenGost Type A — подписи граф (label);
 * Commissioner Regular — абзацы длиннее двух строк. Все три — SIL OFL 1.1, встраиваются подмножеством
 * (pdfkit/fontkit: свои имена подмножеств, исходные файлы не меняются). Синтетического жирного и наклона нет.
 * Бумага в PDF белая (печать), линии и текст — `ink` дневной палитры.
 *
 * Тексты — только из content/ (site.json, projects/*, certificates.json) и подписей сайта (src/render/labels.ts).
 * Служебные поля certificates.json (note, todo) и номера документов в PDF не выводятся. Телефон не выводится.
 * Текст селектируемый, ссылки кликабельны. Фото владельца — assets/images/owner/portrait.png (вырезан от фона).
 *
 * Использование из сборки:  await renderStyledResume({ root, lang, outFile, siteUrl })
 * Отдельно:                 node scripts/resume/build-resume.ts [outDir] [siteUrl]
 */
import { createWriteStream, existsSync } from 'node:fs';
import { join } from 'node:path';
import PDFDocument from 'pdfkit';
import sharp from 'sharp';
import type { Certificate } from '../../src/content/schema.ts';
import { ribbonOrder } from '../../src/content/projects.ts';
import { LABELS } from '../../src/render/labels.ts';
import { certGroup, certPeriod } from '../../src/render/pages.ts';
import { readContent } from '../lib/content-fs.ts';

type Lang = 'ru' | 'en';
type L = { ru: string; en: string };

export interface ResumeOptions {
  root: string;
  lang: Lang;
  outFile: string;
  /** Абсолютный адрес сайта с завершающим «/», например https://kenopk.github.io/terskov-site-2/ */
  siteUrl: string;
}

// ── токены листа (design-tokens-v3.json, палитра «день») ───────────────────────────
const INK = '#1D2428';
const INK2 = '#4E575C';
const GRID = '#D8D2C2';
const ACCENT = '#C23B17';
const MM = 72 / 25.4;
const PAGE = { w: 595.28, h: 841.89 };
/** Рамка: поле подшивки 20 мм, остальные поля 5 мм */
const FR = { x0: 20 * MM, y0: 5 * MM, x1: PAGE.w - 5 * MM, y1: PAGE.h - 5 * MM };
const LINE_MAIN = 1.1; // S
const LINE_THIN = 0.45; // ≈ S/2…S/3
const PAD = 14; // от рамки до текста
const X0 = FR.x0 + PAD;
const X1 = FR.x1 - PAD;
const W = X1 - X0;
/** Высота основной надписи: форма 1 (лист 1) и форма 2а (последующие) — по ширине рамки 185 мм */
const STAMP1_H = 25 * MM;
const STAMP2_H = 12 * MM;

const UI = {
  sheets: { ru: 'Листов', en: 'Sheets' },
  resume: { ru: 'Резюме', en: 'CV' },
  site: { ru: 'Сайт', en: 'Website' },
  email: { ru: 'Почта', en: 'Email' },
} satisfies Record<string, L>;

function fontsFor(root: string) {
  const gost = (t: 'A' | 'B') => join(root, `assets/fonts/OpenGostType${t}-Regular.ttf`);
  const fonts = {
    B: gost('B'),
    A: gost('A'),
    C: join(root, 'node_modules/@expo-google-fonts/commissioner/400Regular/Commissioner_400Regular.ttf'),
  };
  for (const p of Object.values(fonts)) if (!existsSync(p)) throw new Error(`PDF-резюме: нет шрифта ${p}`);
  return fonts;
}

async function portraitPng(file: string): Promise<Buffer | null> {
  if (!existsSync(file)) return null;
  return sharp(file).trim({ threshold: 1 }).resize({ width: 520, withoutEnlargement: true }).png({ compressionLevel: 9 }).toBuffer();
}

export async function renderStyledResume(opts: ResumeOptions): Promise<void> {
  const { root, lang, outFile, siteUrl } = opts;
  const t = (x: L | null | undefined) => (x ? x[lang] : '');
  const lbl = (k: keyof typeof LABELS) => LABELS[k][lang];
  const content = readContent(root);
  const { site } = content;
  const sec = (id: string) => {
    const s = site.sections.find((x) => x.id === id);
    if (!s) throw new Error(`PDF-резюме: в content/site.json нет секции ${id}`);
    return s;
  };
  const person = site.person;
  if (!person) throw new Error('PDF-резюме: в content/site.json нет person');
  const fullName = `${person.surname[lang]} ${person.givenNames[lang]}`;
  const [by, bm, bd] = person.birthDate.split('-');
  const birth = `${bd}.${bm}.${by}`;
  const fonts = fontsFor(root);
  const portrait = await portraitPng(join(root, 'assets/images/owner/portrait.png'));

  const doc = new PDFDocument({
    size: 'A4',
    margin: 0,
    autoFirstPage: true,
    lang,
    displayTitle: true,
    pdfVersion: '1.7',
    info: { Title: `${fullName} — ${t(site.role)}`, Author: fullName, Subject: t(site.role), Keywords: 'embedded, ESP32, STM32, PCB' },
  });
  doc.registerFont('B', fonts.B);
  doc.registerFont('A', fonts.A);
  doc.registerFont('C', fonts.C);
  const done = new Promise<void>((resolve, reject) => {
    const stream = createWriteStream(outFile);
    stream.on('finish', resolve);
    stream.on('error', reject);
    doc.pipe(stream);
  });

  // ── примитивы ────────────────────────────────────────────────────────────────
  const hline = (x0: number, x1: number, y: number, w = LINE_THIN, color = INK) =>
    doc.save().lineWidth(w).strokeColor(color).moveTo(x0, y).lineTo(x1, y).stroke().restore();
  const vline = (x: number, y0: number, y1: number, w = LINE_THIN, color = INK) =>
    doc.save().lineWidth(w).strokeColor(color).moveTo(x, y0).lineTo(x, y1).stroke().restore();
  const box = (x: number, y: number, w: number, h: number, lw = LINE_THIN) => doc.save().lineWidth(lw).strokeColor(INK).rect(x, y, w, h).stroke().restore();
  /** Текст по ширине; возвращает высоту. */
  const text = (s: string, x: number, y: number, o: { font?: string; size?: number; color?: string; width?: number; lineGap?: number; align?: 'left' | 'right' | 'center'; link?: string } = {}) => {
    doc.font(o.font ?? 'B').fontSize(o.size ?? 10).fillColor(o.color ?? INK);
    const opt = { width: o.width, lineGap: o.lineGap ?? 1, align: o.align, link: o.link, lineBreak: o.width !== undefined };
    doc.text(s, x, y, opt);
    return o.width !== undefined ? doc.heightOfString(s, opt) : doc.currentLineHeight(true);
  };
  const height = (s: string, width: number, font: string, size: number, lineGap = 1) => doc.font(font).fontSize(size).heightOfString(s, { width, lineGap });
  /** Ссылка: текст + тонкое подчёркивание акцентом. */
  const link = (s: string, x: number, y: number, url: string, o: { font?: string; size?: number } = {}) => {
    const size = o.size ?? 9.5;
    doc.font(o.font ?? 'B').fontSize(size).fillColor(INK);
    const w = doc.widthOfString(s);
    doc.text(s, x, y, { lineBreak: false, link: url });
    hline(x, x + w, y + size * 1.02, 0.5, ACCENT);
    return w;
  };

  const tg = site.contacts.telegram.value;
  const contacts = [
    { label: t(UI.email), value: site.contacts.email.value, url: `mailto:${site.contacts.email.value}` },
    ...(tg ? [{ label: 'Telegram', value: '@' + tg.replace(/^https:\/\/t\.me\//, ''), url: tg }] : []),
    { label: 'GitHub', value: site.links.github.replace(/^https:\/\//, ''), url: site.links.github },
    { label: 'GitFlic', value: site.links.gitflic.replace(/^https:\/\//, ''), url: site.links.gitflic },
  ];
  const siteHome = `${siteUrl}${lang}/`;
  const siteLabel = siteUrl.replace(/^https:\/\//, '').replace(/\/$/, '');

  // ── лист: рамка, шапка, основная надпись ─────────────────────────────────────
  const TOTAL = 2;
  let sheet = 0;
  let y = 0;
  let bottom = 0;

  /** Основная надпись, форма 1: ФИО, роль, дата рождения, образование, лист/листов, масштаб. */
  const stamp1 = () => {
    const x0 = FR.x0;
    const x1 = FR.x1;
    const y0 = FR.y1 - STAMP1_H;
    const colR = x1 - 70 * MM; // правая часть 70 мм — графы
    doc.save().lineWidth(LINE_MAIN).strokeColor(INK).moveTo(x0, y0).lineTo(x1, y0).stroke().moveTo(colR, y0).lineTo(colR, FR.y1).stroke().restore();
    // слева: ФИО крупно, роль
    text(fullName, x0 + 10, y0 + 12, { font: 'B', size: 24, width: colR - x0 - 20, lineGap: 0 });
    text(t(site.role), x0 + 10, y0 + 46, { font: 'B', size: 11, color: INK2, width: colR - x0 - 20 });
    // справа: 3 строки граф
    const rh = STAMP1_H / 3;
    for (let i = 1; i < 3; i++) hline(colR, x1, y0 + rh * i, i === 2 ? LINE_MAIN : LINE_THIN);
    const cw = (x1 - colR) / 3;
    const cell = (label: string, value: string, cx: number, cy: number, w: number, accent = false) => {
      text(label, cx + 4, cy + 2.5, { font: 'A', size: 6.5, color: INK2, width: w - 8 });
      text(value, cx + 4, cy + 11, { font: 'B', size: 9.5, color: accent ? ACCENT : INK, width: w - 8 });
    };
    vline(colR + (x1 - colR) * 0.42, y0, y0 + rh * 2);
    cell(lbl('stamp.birth'), birth, colR, y0, (x1 - colR) * 0.42);
    cell(lbl('stamp.education'), t(person.education), colR + (x1 - colR) * 0.42, y0, (x1 - colR) * 0.58);
    cell(lbl('spec.colDoc'), t(UI.resume), colR, y0 + rh, (x1 - colR) * 0.42);
    cell(lbl('stamp.scale'), '1:1', colR + (x1 - colR) * 0.42, y0 + rh, (x1 - colR) * 0.58);
    vline(colR + cw, y0 + rh * 2, FR.y1);
    vline(colR + cw * 2, y0 + rh * 2, FR.y1);
    cell(lbl('sheet.label'), String(sheet), colR, y0 + rh * 2, cw, true);
    cell(t(UI.sheets), String(TOTAL), colR + cw, y0 + rh * 2, cw);
    cell(t(UI.site), siteLabel.split('/')[0] ?? siteLabel, colR + cw * 2, y0 + rh * 2, cw);
    return y0;
  };
  /** Основная надпись, форма 2а: ФИО и номер листа. */
  const stamp2 = () => {
    const y0 = FR.y1 - STAMP2_H;
    const cr = FR.x1 - 15 * MM;
    doc.save().lineWidth(LINE_MAIN).strokeColor(INK).moveTo(FR.x0, y0).lineTo(FR.x1, y0).stroke().moveTo(cr, y0).lineTo(cr, FR.y1).stroke().restore();
    text(`${fullName} · ${t(site.role)}`, FR.x0 + 10, y0 + 11, { font: 'B', size: 11, width: cr - FR.x0 - 20 });
    text(lbl('sheet.label'), cr + 4, y0 + 3, { font: 'A', size: 6.5, color: INK2 });
    text(String(sheet), cr + 4, y0 + 13, { font: 'B', size: 12, color: ACCENT });
    return y0;
  };
  const newSheet = () => {
    if (sheet > 0) doc.addPage({ size: 'A4', margin: 0 });
    sheet++;
    doc.save().lineWidth(LINE_MAIN).strokeColor(INK).rect(FR.x0, FR.y0, FR.x1 - FR.x0, FR.y1 - FR.y0).stroke().restore();
    // поле подшивки: номер листа и «Лист N»
    text(`${lbl('sheet.label')} ${sheet}`, 6, FR.y0 + 8, { font: 'A', size: 7, color: INK2, width: FR.x0 - 12 });
    bottom = (sheet === 1 ? stamp1() : stamp2()) - 10;
    y = FR.y0 + PAD;
  };
  const need = (h: number) => {
    if (y + h > bottom) {
      if (sheet >= TOTAL) throw new Error(`PDF-резюме (${lang}): не помещается на ${TOTAL} листа (y=${Math.round(y)}, нужно ${Math.round(h)})`);
      newSheet();
    }
  };
  /** Заголовок этажа: квадрат с номером листа сайта + название (h2) */
  const h2 = (n: number, title: string) => {
    need(60);
    const s = 18;
    box(X0, y + 2, s, s, LINE_MAIN);
    text(String(n), X0, y + 6.5, { font: 'B', size: 11, width: s, align: 'center' });
    text(title, X0 + s + 10, y, { font: 'B', size: 22, lineGap: 0 });
    y += 32;
    hline(X0, X1, y - 4, LINE_THIN, GRID);
    y += 6;
  };
  const h3 = (title: string, sub = '') => {
    need(40);
    doc.font('B').fontSize(13);
    const w = doc.widthOfString(title);
    text(title, X0, y, { font: 'B', size: 13 });
    if (sub) text(sub, X0 + w + 6, y + 3.5, { font: 'A', size: 8, color: INK2 });
    y += 19;
  };

  // ════════════════════════ ЛИСТ 1 ════════════════════════
  newSheet();
  // шапка-визитка: имя слева, сайт справа, нижняя граница — основная линия
  text(fullName, X0, y, { font: 'B', size: 12 });
  doc.font('B').fontSize(9.5);
  const slw = doc.widthOfString(siteLabel);
  link(siteLabel, X1 - slw, y + 2, siteHome);
  y += 18;
  hline(FR.x0, FR.x1, y, LINE_MAIN);
  y += 16;

  // Лист 1 «Кто»: фото справа в рамке, слева — о себе и технические требования
  const ph = { w: 118, h: 150 };
  const phX = X1 - ph.w;
  const phY = y + 4;
  if (portrait) {
    const meta = await sharp(portrait).metadata();
    const ih = ph.h - 8;
    const iw = Math.min(ph.w - 8, (ih * (meta.width ?? 1)) / (meta.height ?? 1));
    doc.save().rect(phX, phY, ph.w, ph.h).clip();
    doc.image(portrait, phX + (ph.w - iw) / 2, phY + ph.h - ih, { width: iw, height: ih });
    doc.restore();
  }
  box(phX, phY, ph.w, ph.h, LINE_MAIN);
  const colW = phX - 18 - X0;
  h2(1, lbl('sheet.who'));
  const about = sec('hero').body.map((b) => t(b)).join(' ');
  y += text(about, X0, y, { font: 'C', size: 9.5, width: colW, lineGap: 2.6 }) + 14;

  h3(lbl('techreq.title'), lbl('techreq.sub'));
  const groups = sec('skills').groups ?? [];
  groups.forEach((g, i) => {
    const wNow = y > phY + ph.h + 6 ? W : colW;
    const s = `${t(g.label)}: ${t(g.value)}.`;
    const h = height(s, wNow - 18, 'B', 9.8, 1.6);
    need(h + 4);
    text(`${i + 1}.`, X0, y, { font: 'B', size: 9.8, color: INK2 });
    y += text(s, X0 + 18, y, { font: 'B', size: 9.8, width: wNow - 18, lineGap: 1.6 }) + 4;
  });
  y = Math.max(y, phY + ph.h) + 18;

  // Лист 2 «Образование»: колледж + краткий перечень документов
  const edu = sec('education');
  h2(2, t(edu.title));
  const college = edu.entries?.[0];
  if (college) {
    text(t(college.title), X0, y, { font: 'B', size: 13 });
    if (college.period) text(t(college.period), X0, y + 1.5, { font: 'A', size: 8.5, color: INK2, width: W, align: 'right' });
    y += 18;
    for (const it of college.items) y += text(t(it), X0, y, { font: 'C', size: 9, width: W, lineGap: 2.2 }) + 4;
    y += 8;
  }
  // перечень документов: Поз. · Наименование (вид — строкой label ниже) · Период / дата
  const certs: Certificate[] = content.certificates ?? [];
  if (certs.length) {
    h3(lbl('route.docs'));
    const cPos = 26;
    const cDate = 78;
    const cName = W - cPos - cDate;
    const head = () => {
      hline(X0, X1, y, LINE_MAIN);
      text(lbl('spec.colPos'), X0 + 3, y + 3, { font: 'A', size: 7, color: INK2 });
      text(lbl('projects.colName'), X0 + cPos + 4, y + 3, { font: 'A', size: 7, color: INK2 });
      text(lbl('spec.colDate').split(' · ')[0] ?? '', X0 + cPos + cName + 4, y + 3, { font: 'A', size: 7, color: INK2 });
      y += 13;
      hline(X0, X1, y, LINE_THIN);
    };
    need(60);
    head();
    let group = '';
    let top = y - 13;
    const closeCols = () => {
      vline(X0 + cPos, top, y);
      vline(X0 + cPos + cName, top, y);
      hline(X0, X1, y, LINE_MAIN);
    };
    certs.forEach((c, i) => {
      const g = certGroup(c);
      const title = t(c.title);
      const kind = t(c.kind);
      const rowH = height(title, cName - 8, 'B', 8.8, 0.8) + height(kind, cName - 8, 'A', 7, 0.4) + 7;
      const groupH = g !== group ? 14 : 0;
      if (y + rowH + groupH > bottom) {
        closeCols();
        newSheet();
        head();
        top = y - 13;
      }
      if (g !== group) {
        group = g;
        text(lbl(`spec.group.${g}` as keyof typeof LABELS), X0 + cPos + 4, y + 3.5, { font: 'B', size: 8.8, color: INK2 });
        y += 14;
        hline(X0, X1, y, LINE_THIN, GRID);
      }
      text(String(i + 1), X0, y + 3, { font: 'B', size: 8.8, width: cPos, align: 'center' });
      let ty = y + 3;
      ty += text(title, X0 + cPos + 4, ty, { font: 'B', size: 8.8, width: cName - 8, lineGap: 0.8 });
      text(kind, X0 + cPos + 4, ty, { font: 'A', size: 7, color: INK2, width: cName - 8, lineGap: 0.4 });
      text(certPeriod(c), X0 + cPos + cName + 4, y + 3, { font: 'B', size: 8.8, width: cDate - 8 });
      y += rowH;
      hline(X0, X1, y, LINE_THIN);
    });
    closeCols();
    y += 22;
  }

  // Лист 3 «Опыт»: техник → заведующий («сейчас»), одна линия маршрута с узлами
  const exp = sec('experience');
  const entries = [...(exp.entries ?? [])].reverse(); // от раннего к текущему: «от образования к практике»
  h2(3, t(exp.title));
  if (exp.org) {
    y += text(t(exp.org), X0, y, { font: 'B', size: 11, color: INK2 }) + 6;
  }
  const lineX = X0 + 5;
  const tx = X0 + 22;
  entries.forEach((e, i) => {
    const current = i === entries.length - 1;
    const itemsH = e.items.reduce((s, it) => s + height(t(it), W - 22 - 10, 'C', 8.8, 1.8) + 3, 0);
    need(Math.min(itemsH + 40, 160));
    const top = y;
    text(t(e.title), tx, y, { font: 'B', size: 12, width: W - 22 - 110 });
    if (e.period) text(t(e.period), tx, y + 2, { font: 'A', size: 8.5, color: INK2, width: W - 22, align: 'right' });
    if (current) {
      doc.font('A').fontSize(8.5);
      const pw = e.period ? doc.widthOfString(t(e.period)) : 0;
      const nowW = doc.widthOfString(t(site.ui.now));
      text(t(site.ui.now), X1 - pw - nowW - 10, y + 2, { font: 'A', size: 8.5, color: ACCENT });
    }
    y += height(t(e.title), W - 22 - 110, 'B', 12) + 5;
    for (const it of e.items) {
      need(14);
      if (e.items.length > 1) hline(tx, tx + 5, y + 5.5, 0.8, INK2);
      const ix = e.items.length > 1 ? tx + 10 : tx;
      y += text(t(it), ix, y, { font: 'C', size: 8.8, width: X1 - ix, lineGap: 1.8 }) + 3;
    }
    // узел линии маршрута: кружок ⌀ 7; текущий — залит акцентом
    if (i < entries.length - 1) doc.save().lineWidth(LINE_MAIN).strokeColor(INK).moveTo(lineX, top + 9).lineTo(lineX, y + 10).stroke().restore();
    doc.save().lineWidth(LINE_MAIN).strokeColor(current ? ACCENT : INK).fillColor(current ? ACCENT : '#FFFFFF').circle(lineX, top + 6, 3.5).fillAndStroke().restore();
    y += 10;
  });
  y += 10;

  // Лист 4 «Пет-проекты»: перечень Поз. · Наименование · Статус; есть репозиторий — наименование ссылкой
  const projects = ribbonOrder(content.projects);
  h2(4, lbl('projects.title'));
  {
    const cPos = 26;
    const cSt = 90;
    const cName = W - cPos - cSt;
    need(30);
    hline(X0, X1, y, LINE_MAIN);
    const top = y;
    text(lbl('spec.colPos'), X0 + 3, y + 3, { font: 'A', size: 7, color: INK2 });
    text(lbl('projects.colName'), X0 + cPos + 4, y + 3, { font: 'A', size: 7, color: INK2 });
    text(lbl('projects.colStatus'), X0 + cPos + cName + 4, y + 3, { font: 'A', size: 7, color: INK2 });
    y += 13;
    hline(X0, X1, y, LINE_THIN);
    const statusOf = (s: string) => t(s === 'done' ? site.ui.statusDone : s === 'idea' ? site.ui.statusIdea : site.ui.statusInProgress);
    projects.forEach((p, i) => {
      const title = t(p.title);
      const h = height(title, cName - 8, 'B', 9.2, 0.8) + 6;
      text(String(i + 1), X0, y + 3, { font: 'B', size: 9.2, width: cPos, align: 'center' });
      const repo = p.links.find((l) => l.kind === 'repo') ?? p.links[0];
      text(title, X0 + cPos + 4, y + 3, { font: 'B', size: 9.2, width: cName - 8, lineGap: 0.8, link: repo?.url });
      if (repo) {
        doc.font('B').fontSize(9.2);
        const lw = Math.min(doc.widthOfString(title), cName - 8);
        if (h < 18) hline(X0 + cPos + 4, X0 + cPos + 4 + lw, y + 3 + 9.6, 0.5, ACCENT);
      }
      text(statusOf(p.status), X0 + cPos + cName + 4, y + 4, { font: 'A', size: 8, color: INK2 });
      y += h;
      hline(X0, X1, y, LINE_THIN);
    });
    vline(X0 + cPos, top, y);
    vline(X0 + cPos + cName, top, y);
    hline(X0, X1, y, LINE_MAIN);
    y += 6;
    const allUrl = `${siteUrl}${lang}/projects/`;
    link(`${siteLabel}/${lang}/projects`, X0 + cPos + 4, y, allUrl, { size: 8.5 });
    y += 26;
  }

  // Лист 5 «Контакты»
  h2(5, lbl('sheet.contacts'));
  const rows = [...contacts, { label: t(UI.site), value: siteLabel, url: siteHome }].filter((r): r is { label: string; value: string; url: string } => Boolean(r.value));
  const half = Math.ceil(rows.length / 2);
  need(half * 17);
  rows.forEach((c, i) => {
    const cx = i < half ? X0 : X0 + W / 2;
    const cy = y + (i % half) * 17;
    text(c.label, cx, cy + 1.5, { font: 'A', size: 8, color: INK2 });
    link(c.value, cx + 58, cy, c.url, { size: 10 });
  });
  y += half * 17;

  doc.end();
  return done;
}

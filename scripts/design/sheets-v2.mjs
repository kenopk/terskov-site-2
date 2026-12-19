#!/usr/bin/env node
/**
 * Листы-обзоры раунда 1 (концептолог, 2026-12-18):
 *  overview-desktop.png — все десктоп-экраны v2 в порядке страницы, одной колонкой (ритм страницы целиком);
 *  palette-type.png     — палитра с hex и контрастом, шрифты с образцами кириллицы/латиницы, шкала кеглей.
 * Запуск после screens-v2.mjs: node scripts/design/sheets-v2.mjs
 */
import sharp from 'sharp';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { C, measure, svgDoc, renderSvg, textEl } from './lib.mjs';
import tokens from '../../design-tokens.json' with { type: 'json' };

const DOCS = process.env.DOCS_DIR || '/mnt/project-files/site-rezume-v2/docs';
const V2 = join(DOCS, 'design/screens/v2');
const S = JSON.parse(readFileSync(join(DOCS, 'copy/strings.json'), 'utf8'));

// ---------- обзор ----------
async function overview() {
  const order = [
    ['h-preloader-1440', 'Прелоадер'], ['a-hero-1440', 'Герой'], ['b-fact70-1440', 'Факт 70%'],
    ['c-projects-hover-1440', 'Проекты'], ['d-skills-1440', 'Навыки'], ['e-experience-1440', 'Опыт'],
    ['f-education-1440', 'Образование'], ['g-contacts-footer-1440', 'Контакты и подвал'],
  ];
  const SW = 720, k = SW / 1440, L = 260, gap = 40, top = 160;
  const items = [];
  let y = top;
  for (const [f, label] of order) {
    const m = await sharp(join(V2, f + '.png')).metadata();
    const h = Math.round(m.height * k);
    items.push({ f, label, y, h });
    y += h + gap;
  }
  const W = L + SW + 120, H = y + 40;
  let svg = '';
  svg += textEl({ x: 64, y: 84, size: 40, weight: 300, ls: -0.02, text: 'Страница целиком, 1440 px' });
  svg += textEl({ x: 64, y: 120, size: 17, font: 'serif', italic: true, fill: C.inkSecondary, text: 'Раунд 1 концепта «Чертёж на небе». Экраны уменьшены вдвое, высота секций — как в макетах.' });
  for (const it of items) {
    svg += textEl({ x: L - 32, y: it.y + 26, size: 17, anchor: 'end', text: it.label });
    svg += textEl({ x: L - 32, y: it.y + 50, size: 13, anchor: 'end', fill: C.inkSecondary, text: it.f + '.png' });
    svg += `<rect x="${L - 0.5}" y="${it.y - 0.5}" width="${SW + 1}" height="${it.h + 1}" fill="none" stroke="${C.ink}" stroke-width="1"/>`;
  }
  const base = await sharp({ create: { width: W, height: H, channels: 4, background: C.paper } }).png().toBuffer();
  const comps = [];
  for (const it of items) comps.push({ input: await sharp(join(V2, it.f + '.png')).resize(SW).png().toBuffer(), left: L, top: it.y });
  comps.push({ input: renderSvg(svgDoc(W, H, svg)), left: 0, top: 0 });
  await sharp(base).composite(comps).png().toFile(join(V2, 'overview-desktop.png'));
  console.log('overview-desktop.png', W, H);
}

// ---------- палитра и шрифты ----------
const lin = (c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
const L_ = (h) => 0.2126 * lin(parseInt(h.slice(1, 3), 16)) + 0.7152 * lin(parseInt(h.slice(3, 5), 16)) + 0.0722 * lin(parseInt(h.slice(5, 7), 16));
const cr = (a, b) => { const x = L_(a), y = L_(b); return ((Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)).toFixed(2).replace('.', ','); };

async function paletteType() {
  const W = 1440;
  let svg = '';
  let y = 96;
  const T = (o) => { svg += textEl(o); };
  T({ x: 80, y, size: 40, weight: 300, ls: -0.02, text: 'Палитра и шрифты' });
  T({ x: 80, y: y + 36, size: 17, font: 'serif', italic: true, fill: C.inkSecondary, text: 'Два нейтральных цвета, один акцент и производный тон туши. Тексты образцов — из strings.json.' });
  y += 96;
  const sw = [
    ['ink', 'Тушь', C.ink, 'текст на небе и на плашке, линии чертежа, кольцо фокуса', `к paper ${cr(C.ink, C.paper)} : 1`],
    ['paper', 'Ватман', C.paper, 'плашки, шапка, основная надпись, прелоадер', `к ink ${cr(C.paper, C.ink)} : 1`],
    ['accent', 'Сигнальный красный', C.accent, 'отклик «здесь»: ↗ под наведением, курсор лога, нос дрона', `к paper ${cr(C.accent, C.paper)} : 1`],
    ['inkSecondary', 'Тон туши', C.inkSecondary, 'вторичный текст только на плашке', `к paper ${cr(C.inkSecondary, C.paper)} : 1`],
  ];
  const cw = 296, gap = 24;
  sw.forEach(([tok, name, hex, role, c], i) => {
    const x = 80 + i * (cw + gap);
    svg += `<rect x="${x}" y="${y}" width="${cw}" height="160" fill="${hex}"/>` + (tok === 'paper' ? `<rect x="${x + 0.5}" y="${y + 0.5}" width="${cw - 1}" height="159" fill="none" stroke="${C.ink}" stroke-width="1"/>` : '');
    T({ x, y: y + 196, size: 20, text: name });
    T({ x, y: y + 222, size: 15, fill: C.inkSecondary, text: `${tok}  ${hex.toUpperCase()}` });
    T({ x, y: y + 246, size: 15, fill: C.inkSecondary, text: c });
    const words = role.split(' ');
    let line = '', ly = y + 276;
    for (const w of words) { const t2 = line ? line + ' ' + w : w; if (measure({ text: t2, size: 15, weight: 300 }).w > cw) { T({ x, y: ly, size: 15, weight: 300, text: line }); ly += 22; line = w; } else line = t2; }
    if (line) T({ x, y: ly, size: 15, weight: 300, text: line });
  });
  y += 360;
  svg += `<rect x="80" y="${y}" width="1280" height="1" fill="${C.ink}"/>`;
  y += 72;
  // шрифты
  const name = S.person.name_short, role = S.person.role;
  const fonts = [
    ['Geologica', 'гротеск: имя, заголовки, интерфейс, текст · OFL-1.1', [[200, 64, name.ru], [300, 64, name.en], [400, 22, 'Съешь же ещё этих мягких французских булок · The quick brown fox jumps 0123456789']]],
    ['PT Serif Italic', 'курсив-голос: роль, даты, подписи, примечания · OFL-1.1, ParaType', [[400, 34, role.ru], [400, 34, role.en]]],
    ['PT Mono', 'только лог прелоадера (R12) · OFL-1.1, ParaType', [[400, 22, '[  204 ms] ' + S.preloader.lines[4].text]]],
  ];
  for (const [fam, note, rows] of fonts) {
    T({ x: 80, y, size: 20, text: fam });
    { const ws = note.replace(/ · /g, '. ').split(' '); let line = '', ly = y + 26;
      for (const w of ws) { const t2 = line ? line + ' ' + w : w; if (measure({ text: t2, size: 15 }).w > 270) { T({ x: 80, y: ly, size: 15, fill: C.inkSecondary, text: line }); ly += 21; line = w; } else line = t2; }
      if (line) T({ x: 80, y: ly, size: 15, fill: C.inkSecondary, text: line }); }
    let ry = y - 34;
    for (const [wgt, sz, txt] of rows) {
      ry += Math.round(sz * 1.15);
      const font = fam.startsWith('PT Serif') ? 'serif' : fam === 'PT Mono' ? 'mono' : 'sans';
      T({ x: 400, y: ry, size: sz, weight: wgt, font, italic: font === 'serif', ls: sz > 40 && font === 'sans' ? -0.03 : 0, text: txt.replace(/ · /g, '   ') });
      if (font === 'sans' && sz > 40) T({ x: 1360, y: ry, size: 13, anchor: 'end', fill: C.inkSecondary, text: `${wgt}` });
      ry += 16;
    }
    y = Math.max(ry, y + 60) + 48;
  }
  svg += `<rect x="80" y="${y}" width="1280" height="1" fill="${C.ink}"/>`;
  y += 72;
  T({ x: 80, y, size: 20, text: 'Шкала кеглей на 1440' });
  T({ x: 80, y: y + 26, size: 15, fill: C.inkSecondary, text: '390 → 1440 → 1920, линейно, потолок' });
  const ty = tokens.type;
  const scale = [
    ['display', ty.display, 'Терсков', 'sans', 200],
    ['h2', ty.h2, S.sections.skills.heading.ru, 'sans', 300],
    ['statement', ty.statement, 'Около 70% компонентов', 'sans', 200],
    ['subhead', ty.subhead, 'Embedded-разработчик', 'serif', 400],
    ['title', ty.title, S.projects[0].title.ru, 'sans', 400],
    ['caption', ty.caption, S.sections.experience.roles[0].period.ru, 'serif', 400],
    ['body', ty.body, S.sections.experience.roles[1].items[0].ru, 'sans', 300],
    ['small', ty.small, S.ui.repo_soon.ru, 'sans', 400],
    ['mono', ty.mono, S.preloader.lines[0].text, 'mono', 400],
  ];
  let sy = y;
  for (const [tok, tt, sample, font, wgt] of scale) {
    const sz = tt.size.at1440;
    sy += Math.round(Math.max(sz, 18) * 1.1) + 18;
    T({ x: 80, y: sy, size: 15, text: tok });
    T({ x: 200, y: sy, size: 15, fill: C.inkSecondary, text: `${tt.size.min} / ${sz} / ${tt.size.max}` });
    T({ x: 400, y: sy, size: sz, weight: wgt, font, italic: font === 'serif', ls: sz > 40 ? -0.03 : 0, text: sample });
  }
  const H = sy + 96;
  const base = await sharp({ create: { width: W, height: H, channels: 4, background: C.paper } }).png().toBuffer();
  await sharp(base).composite([{ input: renderSvg(svgDoc(W, H, svg)), left: 0, top: 0 }]).png().toFile(join(V2, 'palette-type.png'));
  console.log('palette-type.png', W, H);
}

await overview();
await paletteType();

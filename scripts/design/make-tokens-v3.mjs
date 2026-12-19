#!/usr/bin/env node
/**
 * design-tokens.json v3 «Лётные испытания» (концептолог, 2026-12-19). Запуск: node scripts/design/make-tokens-v3.mjs
 * Числа контраста — по реальным пикселям фото (scripts/design/screens-v3.mjs пишет таблицу в docs/design/screens/v3/contrast.md).
 * Прежние токены v2 — в истории (design-tokens v2 сохранён концептологом в $DESIGN_TMP/v3/design-tokens-v2-backup.json).
 */
import { writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const lin = (c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
const L = (h) => { const [r, g, b] = [1, 3, 5].map((i) => lin(parseInt(h.slice(i, i + 2), 16))); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const cr = (a, b) => { const [x, y] = [L(a), L(b)].sort((p, q) => q - p); return +((x + 0.05) / (y + 0.05)).toFixed(2); };
const linHex = (h) => [1, 3, 5].map((i) => +lin(parseInt(h.slice(i, i + 2), 16)).toFixed(4));
// clamp(min px @390, max px @1920), линейно через at1440
const fluid = (min, at, max) => {
  const slope = (at - min) / (1440 - 390);
  const b = min - slope * 390;
  return `clamp(${(min / 16).toFixed(4).replace(/0+$/, '').replace(/\.$/, '')}rem, ${(b / 16).toFixed(4)}rem + ${(slope * 100).toFixed(4)}vw, ${(max / 16).toFixed(4).replace(/0+$/, '').replace(/\.$/, '')}rem)`;
};
const ts = (o) => ({ ...o, size: { min: o.s[0], at1440: o.s[1], max: o.s[2], css: fluid(...o.s) }, s: undefined });

const ink = '#0B1E6B', plate = '#F5F8FF', signal = '#FF4F00';
const tokens = {
  $meta: {
    owner: 'концептолог', date: '2026-12-19', version: 3,
    $changes: 'v3 по правкам владельца к КТ1 (R18–R23): яркая палитра (ультрамарин + облачный белый + международный оранжевый), плашки полупрозрачные без размытия (α 0,64 по худшему пикселю всех кадров), шрифт Commissioner с наклоном 12° вместо Geologica + PT Serif, скос плашек 12°, штамп «Лист/Листов» снят, выноски-бирки с полкой, кадры фото под оригинал 4510×3627.',
    idea: 'Лётные испытания: сайт — опытный образец на испытаниях. Всё, что ещё в разработке, честно помечено как ещё измеряемое; оранжевый — цвет испытательной маркировки, наклон 12° — набегающий поток.',
    doc: 'docs/design/concept.md, раздел 19',
    units: 'px, если не указано иное; размеры шрифта — clamp() 390 → 1440 → 1920',
  },
  color: {
    ink, plate, signal,
    plateAlpha: 0.64,
    halo: plate,
    photoFallback: '#2F6EDB',
    preloaderSky: ['#2A63D6', '#6F9BEA', '#B9D0F5'],
    $roles: {
      ink: 'Ультрамарин. Весь текст (на плашке, на небе, на дымке имени), сердцевина линий и точек, кольцо фокуса. Не чёрный: тёмно-синий родня небу, легче чёрного и остаётся ≥ 4,5:1.',
      plate: 'Облачный белый. Плашки, бирки, шапка, дымка имени — всегда с альфой (plateAlpha), без размытия и тени. Он же — ореол линий (halo) и фон прелоадера-плашки.',
      signal: 'Международный оранжевый (испытательная маркировка самолётов, ветроуказатель). Нетекстовые сигналы: передняя кромка плашки, сердцевина точки-якоря, полоса под активным пунктом, ↗ под наведением, «полоса ВПП» прогресса в прелоадере, кили и законцовки дрона. Никогда не текст и никогда не единственный носитель состояния.',
      halo: 'не отдельный цвет: plate непрозрачный, 1 px ореол вокруг линий и колец',
    },
    $contrast: {
      'ink/plate (непрозрачная)': cr(ink, plate),
      'ink/плашка α 0,64 по худшему пикселю всех кадров': 'см. docs/design/screens/v3/contrast.md (минимум по экранам)',
      'signal/plate': cr(signal, plate),
      'signal/ink': cr(signal, ink),
      'minPlateAlpha (ink, 4,5:1, худший пиксель 7 кадров десктопа и 3 кадров телефона)': 0.58,
    },
    selection: { bg: ink, fg: plate },
    droneMaterial: { accent: signal, accentLinear: linHex(signal), $note: 'Материал accent модели (законцовки крыла, полоса на крыле, кили и рули направления, кольца моторов, метка ГНСС) — международный оранжевый: испытательная маркировка. Корпус остаётся светлым.' },
  },
  font: {
    family: { sans: "'Commissioner', 'Trebuchet MS', Arial, sans-serif", mono: "'PT Mono', 'Courier New', monospace" },
    files: {
      sans: {
        file: 'assets/fonts/commissioner-{latin,cyrillic}-standard.woff2',
        axes: 'wght 100–900, slnt −12…0 (оси FLAR и VOLM в файле standard отсутствуют); используются wght 200/250/300/400/500 и slnt 0/−12',
        css: "font-style: oblique 0deg 12deg; наклон включать через font-style: oblique 12deg (или font-variation-settings: 'slnt' -12)",
        source: 'npm @fontsource-variable/commissioner 5.3.1, файлы без изменений',
        license: 'OFL-1.1 (© 2019 The Commissioner Project Authors), assets/fonts/OFL-Commissioner.txt',
        sizeKB: 98.6,
      },
      mono: { file: 'assets/fonts/pt-mono-latin-400.woff2', note: 'только лог прелоадера (R12)', license: 'OFL-1.1 (RFN «ParaType»)' },
      pdf: { note: 'PDF-резюме — вопрос full-stack: статические TTF Commissioner (npm @expo-google-fonts/commissioner) вместо Geologica; до замены PDF остаётся на Geologica' },
      $retired: 'Geologica, PT Serif Italic, файл стрелок — v2, в v3 не подключаются (файлы остаются в assets/fonts до решения full-stack)',
    },
    slant: { upright: 0, fast: -12, $note: 'Наклон — главный носитель «скорости»: заголовки, имя, роль, подписи-голос. Абзацы, названия проектов, интерфейс — прямые.' },
    fontDisplay: 'swap',
  },
  type: {
    display: ts({ family: 'sans', weight: 200, slant: -12, s: [60, 152, 184], lineHeight: 0.9, tracking: '-0.03em', use: 'только имя в герое; не перекрывается ничем (R23)' }),
    h2: ts({ family: 'sans', weight: 250, slant: -12, s: [46, 96, 116], lineHeight: 0.95, tracking: '-0.025em', use: 'заголовки секций, на плашке' }),
    statement: ts({ family: 'sans', weight: 250, slant: -12, s: [30, 54, 64], lineHeight: 1.12, tracking: '-0.015em', use: 'факт 70 %' }),
    subhead: ts({ family: 'sans', weight: 300, slant: -12, s: [19, 30, 34], lineHeight: 1.25, tracking: '0', use: 'роль под именем, организация в «Опыте», примечание к факту (22)' }),
    caption: ts({ family: 'sans', weight: 400, slant: -12, s: [14, 16, 17], lineHeight: 1.35, tracking: '0', use: 'подписи-голос: группы навыков, даты, подписи контактов, подпись бирки, статус проекта' }),
    title: ts({ family: 'sans', weight: 400, slant: 0, s: [19, 24, 27], lineHeight: 1.2, tracking: '-0.005em', use: 'название проекта, должность, значение контакта' }),
    body: ts({ family: 'sans', weight: 300, slant: 0, s: [16, 18, 19], lineHeight: 1.55, tracking: '0', measure: '62ch max', use: 'абзацы на плашке, лид' }),
    value: ts({ family: 'sans', weight: 500, slant: 0, s: [17, 19, 20], lineHeight: 1.2, tracking: '0.01em', use: 'значение характеристики в бирке: «[УТОЧНИТЬ]» / «[TBC]»' }),
    small: ts({ family: 'sans', weight: 400, slant: 0, s: [13, 14, 15], lineHeight: 1.4, tracking: '0.01em', use: 'шапка, теги, мета строки' }),
    mono: ts({ family: 'mono', weight: 400, slant: 0, s: [13, 15, 16], lineHeight: 1.6, tracking: '0', use: 'только лог прелоадера' }),
    $rules: 'Без капса (кроме RU/EN, PDF, IPC-A-610, [УТОЧНИТЬ]/[TBC]); иерархия — размером, весом и наклоном, не тоном (вторичного серого нет: на полупрозрачной плашке он стоил бы +0,1…0,25 альфы, plates-v2); неразрывный пробел «70 %», после слов из 1–2 букв.',
  },
  shape: {
    slantDeg: 12,
    $note: 'Один угол на всю систему: наклон шрифта = скос внутреннего края плашки = скос бирки. Верх правее низа (движение вперёд-вправо). Плашка касается своего края экрана, скошена только сторона к дрону; у центральной — обе.',
    radius: 0,
  },
  line: {
    thin: { width: 1, color: 'ink' },
    main: { width: 2, color: 'ink', use: 'полка бирки, строка под наведением' },
    lead: 3,
    leadColor: 'signal',
    $lead: 'Передняя кромка: 3 px signal по скошенному краю плашки — как кромка крыла; единственное постоянное оранжевое на экране вместе с дроном',
    halo: { width: 1, color: 'halo', $note: 'все линии поверх фото и дрона — двойные: сердцевина ink + ореол 1 px plate (≥ 3:1 к любому пикселю, plates-v2 разд. 5)' },
  },
  plate: {
    color: 'plate', alpha: 0.64, alphaMin: 0.58, blur: 0, shadow: 'none',
    padding: { desktop: 64, mobile: 24 },
    edge: 'внутренний край скошен на shape.slantDeg, по нему line.lead',
    $note: 'Альфа одна для всех плашек, бирок и шапки. 0,64 = минимум 0,58 (ink 4,5:1 над самым тёмным пикселем всех кадров) + запас. Вторичного цвета текста нет.',
  },
  haze: { color: 'plate', alphaCore: 0.5, alphaEdge: 0, blur: 40, shape: 'вытянутая по горизонтали полоса под именем (как перистое облако), края растушёваны в 0; под каждой буквой α ≥ 0,30', use: 'имя в герое, «Контакты» на телефоне не нужно' },
  callout: {
    tag: { width: { desktopColumn: 176, desktopSingle: 204, mobile: 163 }, height: 64, padding: 16, gap: 14, plate: 'plate α', slant: 'shape.slantDeg' },
    label: 'caption 14 (s400, наклон)', value: 'value 19',
    shelf: 'нижний край бирки — полка line.main (ГОСТ 2.316: надпись над полкой)',
    leader: 'отвес: полка (нижний край бирки) продлевается вбок до x якоря, оттуда вертикаль к якорю; ink 1,25 + ореол plate 1; все отвесы параллельны и не пересекаются', mobileLeader: 'нет линий: номер в кружке r 10 (ink, цифра plate 12/500) у детали и у бирки',
    anchor: { radius: 4.5, core: 'signal', ring: 'ink 1', halo: 'plate 1.5' },
    placement: 'десктоп 1440×900: колонка 4 бирок справа (x 1170–1360, y 96–394: ГНСС, камера, проводка, подъёмные моторы — сверху вниз по возрастанию x якоря), «Крыло» слева под ролью (x 80, y 476), «Толкающий винт» под дроном (y 822); телефон: сетка 2 колонки под дроном, y 560+',
  },
  plateMobile: { width: 'во всю ширину', lead: 'засечка signal 6 × 18 со скосом 12° у верхнего левого угла (x 24)' },
  states: {
    linkExternal: { rest: 'ink, ↗ ink 1,5', hover: 'подчёркивание 1 px, ↗ signal 2 px со сдвигом (+4, −4)', focus: 'кольцо focus' },
    linkInternal: { rest: 'подчёркивание 1 px, без стрелки', hover: 'подчёркивание 2 px', focus: 'кольцо focus' },
    projectRow: { rest: 'линия ink 1 px сверху', hover: 'линия 2 px, подчёркивание названия, засечка signal 4 px слева на высоту строки (скос 12°), ↗ signal со сдвигом, адрес репозитория строкой под описанием (small)', focus: 'то же + кольцо', noLink: '«Репозиторий скоро» caption справа, не в порядке фокуса' },
    navItem: { rest: 'ink 400', active: 'ink 500 + 2 px signal под словом', hover: 'подчёркивание 1 px', focus: 'кольцо focus' },
    callout: { appear: 'точка → отвес → бирка (motion drone.v2.callouts); бирка только opacity, линии следуют за якорем' },
  },
  hero: { height: '100svh − 64 px: снизу видна голова плашки следующей секции (эстафета, R23)', name: 'display на дымке haze', lead: 'на плашке слева, скос к дрону' },
  focus: { ring: '2px solid ink', offset: 3, halo: 'box-shadow: 0 0 0 5px plate', $contrast: 'ink/plate 14,9:1; ореол отделяет кольцо от тёмного дрона и холма' },
  icon: { allowed: ['↗', '↓', '↑'], source: 'в Commissioner нет глифов стрелок (проверено рендером) — три inline-SVG: штрих 1,5 px currentColor, квадрат 0,62em, концы square; aria-hidden', hoverShift: 4, hoverColor: 'signal (вместе со сдвигом, не вместо)' },
  space: { base: 8, scale: { 0: 0, 1: 4, 2: 8, 3: 16, 4: 24, 5: 32, 6: 48, 7: 64, 8: 96, 9: 128, 10: 192 } },
  grid: {
    desktop: { min: 1024, columns: 12, margin: 80, gutter: 24 }, wide: { min: 1680, columns: 12, margin: 120, gutter: 32 },
    tablet: { min: 768, columns: 8, margin: 48, gutter: 24 }, mobile: { min: 0, columns: 4, margin: 24, gutter: 16 },
  },
  z: { photoSky: 0, photoHill: 1, scene: 2, plate: 10, callouts: 15, content: 20, header: 50, menu: 60, preloader: 90, skipLink: 100 },
  breakpoint: { mobile: 0, tablet: 768, desktop: 1024, wide: 1680 },
  header: {
    height: 60, form: 'скошенная плашка-«язычок» у правого края (plate α, без нижней линии), левый край скошен', heroShowsName: false,
    active: '2 px signal под пунктом + ink 500', pdf: 'одна ссылка «Резюме (PDF) ↓» (R17)',
  },
  titleBlock: { removed: true, $why: 'Штамп «Лист/Листов» снят в v3: рамка из ячеек — самый тяжёлый элемент v2 и противоречит «воздушно»; порядок секций и так виден в шапке. Ключи ui.sheet* не используются.' },
  preloader: { background: 'color.preloaderSky — вертикальный CSS-градиент неба (верх → 62 % → низ), поверх плашка plate α с логом', progress: 'пунктир осевой линии ВПП, signal, 3 px, штрих 24 / просвет 16, растёт слева направо', exit: 'плашка лога остаётся и становится плашкой лида героя; фото проявляется под ней' },
  photoFrames: {
    $note: 'Кадр фото на секцию под оригинал 4510×3627 (соотношение 1,24): k — масштаб поверх cover, px/py — object-position (0…1). Совпадает с UX scroll-scenario-v2 разд. 3; переход между кадрами — непрерывная интерполяция (R23). На 1440×900 cover = 0,319 исходника, поэтому k до 3 без апскейла.',
    desktop: { hero: { k: 1.0, px: 0.5, py: 0.4 }, fact70: { k: 1.08, px: 0.3, py: 0.3 }, projects: { k: 1.0, px: 0.5, py: 0 }, skills: { k: 1.1, px: 0.75, py: 0.2 }, experience: { k: 1.1, px: 0.25, py: 0.25 }, education: { k: 1.05, px: 0.6, py: 0.35 }, contacts: { k: 1.0, px: 0.5, py: 1.0 } },
    mobile: { hero: { k: 1.3, px: 0, py: 0.5 }, sections: { k: 1.15, px: 0.4, py: 0 }, contacts: { k: 1.0, px: 0.55, py: 0.5 } },
  },
  photoLayers: { sky: 'assets/images/layers/sky.webp', hill: 'assets/images/layers/hill.webp', size: '4510×3627', script: 'scripts/design/make-layers.mjs', $note: 'полный размер; производные 1440/2560/3840 и AVIF — scripts/images.ts (full-stack, R6)' },
  favicon: { file: 'assets/images/favicon.svg', $v3: 'заявка себе на следующий шаг: точка-якорь (signal + ink) на облачном фоне; пока v2' },
};
writeFileSync(join(ROOT, 'design-tokens.json'), JSON.stringify(tokens, null, 2) + '\n');
console.log('design-tokens.json v3', { 'ink/plate': cr(ink, plate), 'signal/plate': cr(signal, plate), 'signal/ink': cr(signal, ink) });

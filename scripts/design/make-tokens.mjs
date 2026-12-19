#!/usr/bin/env node
/** Генерирует design-tokens.json (концептолог). Правка значений — здесь, потом `node scripts/design/make-tokens.mjs`. */
import { writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

// [px при 390, px при 1440, потолок px при 1920]; между 390 и 1440 — линейно, дальше тот же наклон до потолка
function fluid(a, b, max) {
  const slope = (b - a) / 1050, icpt = a - slope * 390;
  const r = (n) => +n.toFixed(4);
  return { min: a, at1440: b, max, css: `clamp(${r(a / 16)}rem, ${r(icpt / 16)}rem + ${r(slope * 100)}vw, ${r(max / 16)}rem)` };
}

const tokens = {
  $meta: {
    owner: 'концептолог', date: '2026-12-18', version: 2, $changes: 'v2 (раунд 1): H2 отдельным токеном 104 px (R17), statement 58, моно только лог (R12), основная надпись — угловой блок (R15), кадр фото на секцию (R16), активный пункт шапки — 2 px ink, шапка без нижней линейки',
    idea: 'Чертёж на небе: сайт оформлен как лист конструкторской документации на изделие в разработке — небо служит полем чертежа, дрон изделием, текст выносками и основной надписью.',
    doc: 'docs/design/concept.md',
    units: 'px, если не указано иное; размеры шрифта — clamp() для 390→1440→1920',
  },
  color: {
    ink: '#000000',
    paper: '#F0F1EE',
    accent: '#C8321E',
    inkSecondary: '#575A58',
    $roles: {
      ink: 'Тушь. Весь текст на небе и основной текст на плашке, линии чертежа, кольцо фокуса. Только чистый чёрный: на небе тёмный текст проходит 4,5:1 лишь при ≤ #080808 (замер UX).',
      paper: 'Ватман. Плотная плашка, шапка, прелоадер, основная надпись. Непрозрачность 1.0, без размытия и тени.',
      accent: 'Сигнальный красный = отклик «здесь/вперёд»: стрелка ↗ под наведением, курсор лога, точка фавикона, носовые кольца моторов дрона. Активный пункт шапки — уже не красный (v2: 2 px ink), чтобы на экране было не больше одного красного пятна. Не для текста на небе.',
      inkSecondary: 'Производный тон туши (не третий цвет палитры): вторичный текст ТОЛЬКО на плашке (заголовки столбцов, summary, неактивные пункты меню). На небе не использовать.',
    },
    $contrast: {
      'ink/paper': 18.52, 'inkSecondary/paper': 6.16, 'accent/paper': 4.71, 'ink/sky (полоса 27–53 % H)': 'см. concept.md, таблица по пикселям',
    },
    selection: { bg: '#000000', fg: '#F0F1EE' },
    droneMaterial: {
      accent: '#C8321E',
      $note: 'Материал accent модели — сигнальный красный, но только на передних кольцах моторов (носовая маркировка, как у реальных дронов). Поясок корпуса и полоса на аккумуляторе — paper #F0F1EE. Заявка 3D.',
      accentLinear: [0.578, 0.0319, 0.0130],
      beltAndStripe: '#F0F1EE',
    },
    photoFallback: '#7FA6E6',
  },
  font: {
    family: {
      sans: "'Geologica', 'Golos Text', Arial, sans-serif",
      serif: "'PT Serif', Georgia, serif",
      mono: "'PT Mono', 'Courier New', monospace",
    },
    files: {
      sans: { file: 'assets/fonts/geologica-{latin,cyrillic}-wght.woff2', axis: 'wght 100–900 (используются 200, 300, 400, 500)', license: 'OFL-1.1' },
      serif: { file: 'assets/fonts/pt-serif-{latin,cyrillic}-400-italic.woff2', style: 'italic 400', license: 'OFL-1.1 (RFN «PT Serif», файлы Fontsource без изменений)' },
      arrows: { file: 'assets/fonts/geologica-arrows-300.woff2', unicodeRange: 'U+2190-2199', note: 'в latin-сабсете Fontsource нет ↗' },
      mono: { file: 'assets/fonts/pt-mono-latin-400.woff2', note: 'только прелоадер (лог на английском)', license: 'OFL-1.1 (RFN «ParaType»)' },
      pdf: { regular: 'assets/fonts/pdf/Regular.ttf', bold: 'assets/fonts/pdf/Bold.ttf', family: 'Geologica 400 / 700 (статические, latin + cyrillic)' },
    },
    weight: { thin: 200, light: 300, regular: 400, medium: 500 },
    fontDisplay: 'swap',
  },
  type: {
    display: { family: 'sans', weight: 200, size: fluid(64, 144, 176), lineHeight: 0.92, tracking: '-0.035em', use: 'только имя в герое (R17)' },
    h2: { family: 'sans', weight: 300, size: fluid(56, 104, 128), lineHeight: 0.95, tracking: '-0.03em', use: 'заголовки секций; вес 300 — оптическая компенсация: штрих 300 на 104 ≈ штрих 200 на 144' },
    statement: { family: 'sans', weight: 200, size: fluid(32, 58, 72), lineHeight: 1.1, tracking: '-0.02em', use: 'ключевой факт 70 %, строки в колонках 1–7' },
    subhead: { family: 'serif', style: 'italic', weight: 400, size: fluid(21, 32, 36), lineHeight: 1.25, tracking: '0', use: 'роль под именем (на небе), примечание к факту (22), организация в «Опыте» (22)' },
    caption: { family: 'serif', style: 'italic', weight: 400, size: fluid(15, 18, 19), lineHeight: 1.35, tracking: '0', use: 'подписи-голос: группы навыков (19), даты и периоды, подписи контактов (24), выноска «Модель временная» (17)' },
    title: { family: 'sans', weight: 400, size: fluid(20, 26, 30), lineHeight: 1.2, tracking: '-0.01em', use: 'название проекта в строке, ссылки контактов' },
    body: { family: 'sans', weight: 300, size: fluid(16, 18, 19), lineHeight: 1.55, tracking: '0', measure: '60ch max', use: 'абзацы на плашке' },
    small: { family: 'sans', weight: 400, size: fluid(13, 14, 15), lineHeight: 1.4, tracking: '0.01em', use: 'шапка, ячейки основной надписи, выноски, мета строки проекта' },
    mono: { family: 'mono', weight: 400, size: fluid(13, 15, 16), lineHeight: 1.6, tracking: '0', use: 'ТОЛЬКО лог прелоадера (R12). Никаких моно-меток в остальном сайте.' },
    $rules: [
      'Без капса (кроме RU/EN, PDF, IPC-A-610 и т. п. — как пишется).',
      'Без выделения одного слова в заголовке цветом/курсивом/жирным.',
      'Оптическое выравнивание display: margin-left −0.06em у строк, начинающихся с прямой вертикали (А, Т, Н, П), чтобы штрих совпал с колонкой; в макетах — −0.045em.',
      'Неразрывный пробел между числом и %, «—» с неразрывным пробелом перед ним.',
    ],
  },
  space: {
    base: 8,
    scale: { '0': 0, '1': 4, '2': 8, '3': 16, '4': 24, '5': 32, '6': 48, '7': 64, '8': 96, '9': 128, '10': 192 },
    $note: 'Все отступы кратны 8 (4 — только внутри строк текста и иконок).',
  },
  grid: {
    desktop: { min: 1024, columns: 12, margin: 80, gutter: 24, maxContent: null },
    wide: { min: 1680, columns: 12, margin: 120, gutter: 32 },
    tablet: { min: 768, columns: 8, margin: 48, gutter: 24 },
    mobile: { min: 0, columns: 4, margin: 24, gutter: 16 },
  },
  line: {
    thin: { width: 1, color: 'ink', use: 'тонкая сплошная (ГОСТ 2.303): разделители строк, выноски, ячейки' },
    main: { width: 2, color: 'ink', use: 'основная сплошная: верхний край плашки, строка под наведением, шапка таблицы' },
    leaderDot: { radius: 3.5, fill: 'paper', stroke: 'ink 1.5', use: 'точка выноски на детали' },
  },
  radius: { none: 0, $note: 'Радиусов нет нигде. Единственное круглое — точка выноски.' },
  plate: {
    color: 'paper', opacity: 1, blur: 0, shadow: 'none', topRule: 'line.main',
    enter: 'translateX(∓101%) → 0 от своего края экрана (левая плашка слева, правая справа); сначала main-линия scaleX 0→1 (0,6 с), затем плашка (0,9 с), кривые — motion-tokens enter',
    heightByContent: true,
    padding: { desktop: 64, mobile: 24 },
    $note: 'Высота плашки — по содержимому (или до низа кадра, если секция продолжается). Внутренний отступ одинаковый для левых и правых плашек.',
  },
  focus: {
    ring: '2px solid ink', halo: 'box-shadow: 0 0 0 6px paper (снаружи кольца, кольцо с outline-offset 4)', offset: 4,
    $contrast: 'ink/paper 18.5:1; ink/небо ≥ 4.5:1 в полосе неба; ореол paper отделяет кольцо от тёмных деталей дрона и холма',
  },
  icon: { allowed: ['↗', '↓', '↑'], source: 'глифы Geologica (без иконочных наборов)', hoverShift: 4 },
  z: { photoSky: 0, photoHill: 1, scene: 2, plate: 10, content: 20, header: 50, menu: 60, preloader: 90, skipLink: 100 },
  breakpoint: { mobile: 0, tablet: 768, desktop: 1024, wide: 1680 },
  header: { height: 56, background: 'paper', borderBottom: 'none', activeMarker: '2px ink под пунктом (красный оставлен для отклика на действие: ↗ под наведением, курсор лога)', heroShowsName: false, pdfLinks: 'одна ссылка «Скачать резюме (PDF) ↓» в шапке (R17); вторая — в «Контактах»' },
  titleBlock: {
    where: ['прелоадер', 'герой', 'подвал'],
    position: 'угловой блок в правом нижнем углу внутри полей сетки: правый край = конец колонки 12 (x 1360 на 1440), низ = H − 48',
    frame: 'line.main 2 px', cells: 'line.thin 1 px', cellWidth: 88, captionRow: 32, caption: 'small 13 / inkSecondary', value: 'Geologica 300, 26 (в подвале 20)',
    heroBigCell: 'лид (body 17/26)', preloaderBigCell: '«Пропустить загрузку»', mobile: 'тот же блок во всю ширину колонок, ячейки «Лист/Листов» столбиком 64 px',
  },
  photoFrames: {
    $note: 'Кадр фото на секцию (R16): s — масштаб от cover (≤ 1,2 = не крупнее исходника 1920 на 1440), fx/fy — точка кадрирования 0…1, hillDy — параллакс холма в долях H. Смена кадра — один плавный переход (motion).',
    hero: { s: 1.0, fx: 0.5, fy: 0.5 }, fact70: { s: 1.15, fx: 0.3, fy: 0.0, hillDy: 0.01 }, projects: { s: 1.2, fx: 0.8, fy: 0.0, hillDy: 0.04 },
    skills: { s: 1.1, fx: 0.12, fy: 0.4, hillDy: 0.025 }, experience: { s: 1.0, fx: 1.0, fy: 0.5, hillDy: 0.015 }, education: { s: 1.2, fx: 0.3, fy: 0.75, hillDy: 0.02 }, contacts: { s: 1.15, fx: 0.5, fy: 1.0 },
  },
  favicon: { file: 'assets/images/favicon.svg (заявка full-stack: подключить вместо public/favicon.svg)', idea: 'выноска с полкой: красная точка, чёрная наклонная и полка на ватмане' },
};
writeFileSync(join(root, 'design-tokens.json'), JSON.stringify(tokens, null, 2) + '\n');
console.log('design-tokens.json written');

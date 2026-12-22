/**
 * Лист v3.1 (docs/tz-v3/concept-v3.1.md): запреты «ИИ-примет» в CSS, шрифты OpenGost (файлы без изменений,
 * @font-face со swap, без синтетики, лицензии), палитра по времени суток, прогресс полёта для окна «Вид А»,
 * самолётик линии маршрута, графы спецификации документов.
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { planeTarget } from '../src/client/sheet/route-line.ts';
import { buildDictionaries } from '../src/render/dictionary.ts';
import { BOOT_SCRIPT, LICENSE_FILES, certGroup, certPeriod, fmtDate } from '../src/render/pages.ts';
import { FLIGHT_KEYS, SHEET_IDS, altitudeAt, flightAt } from '../src/shared/flight.ts';
import { themeAt } from '../src/shared/theme.ts';
import { sheetContent } from './fixtures.ts';

const root = process.cwd();
const css = readFileSync(join(root, 'src/styles/main.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

describe('CSS без «ИИ-примет» (концепт v3.1 §2.1, §5)', () => {
  it('нет размытия фона, теней, свечений и скосов', () => {
    expect(css).not.toMatch(/backdrop-filter/);
    expect(css).not.toMatch(/box-shadow/);
    expect(css).not.toMatch(/text-shadow/);
    expect(css).not.toMatch(/drop-shadow/);
    expect(css).not.toMatch(/filter:\s*blur/);
    expect(css).not.toMatch(/skew/);
  });

  it('скругления не больше 2 px (кроме кружков узлов — 50 %)', () => {
    const radii = [...css.matchAll(/border-radius:\s*([^;}]+)/g)].map((m) => m[1]!.trim());
    for (const r of radii) {
      if (r === '50%') continue;
      const px = [...r.matchAll(/([\d.]+)px/g)].map((m) => Number(m[1]));
      expect(px.every((v) => v <= 2), r).toBe(true);
    }
  });

  it('градиенты — только штриховка и миллиметровка (повтор с жёсткими стопами), без плавных заливок и радиальных', () => {
    expect(css).not.toMatch(/radial-gradient|conic-gradient/);
    const lin = [...css.matchAll(/(?<!repeating-)linear-gradient\(([^;]+?)\)\s*[,;]/g)].map((m) => m[1]!);
    // linear-gradient разрешён только для линий сетки: «цвет 1px, transparent 1px»
    for (const g of lin) expect(g, g).toMatch(/1px,\s*transparent 1px/);
  });

  it('полупрозрачных плашек нет: фоны — сплошные цвета листа (rgb с альфой только у подложки диалогов)', () => {
    const alpha = [...css.matchAll(/rgba?\([^)]*\/\s*0?\.\d+\)/g)].map((m) => m[0]);
    expect(alpha.every((a) => /0\.92/.test(a)), alpha.join(' ')).toBe(true);
  });
});

describe('шрифты OpenGost (R49)', () => {
  it('TTF скопированы без изменений (sha256 из R49), с текстом лицензии', () => {
    const sha = (f: string) => createHash('sha256').update(readFileSync(join(root, 'assets/fonts', f))).digest('hex');
    expect(sha('OpenGostTypeB-Regular.ttf').startsWith('98b28a48')).toBe(true);
    expect(sha('OpenGostTypeA-Regular.ttf').startsWith('f5c539d4')).toBe(true);
    for (const f of ['OpenGostTypeB-Regular.LICENSE.txt', 'OpenGostTypeA-Regular.LICENSE.txt']) {
      expect(readFileSync(join(root, 'assets/fonts', f), 'utf8')).toContain('SIL Open Font License');
    }
  });

  it('@font-face: Type B и Type A, font-display: swap; синтетика запрещена; полужирного и курсива в CSS нет', () => {
    const faces = [...css.matchAll(/@font-face\s*\{([^}]*)\}/g)].map((m) => m[1]!);
    for (const name of ['OpenGost Type B', 'OpenGost Type A']) {
      const f = faces.find((x) => x.includes(`'${name}'`));
      expect(f, name).toBeDefined();
      expect(f).toMatch(/font-display:\s*swap/);
      expect(f).toMatch(/font-weight:\s*400/);
    }
    expect(css).toMatch(/:root\s*\{[^}]*font-synthesis:\s*none/);
    const rules = css.replace(/@font-face\s*\{[^}]*\}/g, '');
    expect(rules).not.toMatch(/font-weight:\s*(bold|[6-9]00)/);
    expect(rules).not.toMatch(/font-style:\s*(italic|oblique)/);
  });

  it('тексты лицензий шрифтов идут в dist/licenses; шрифт есть в «Авторах»', () => {
    expect(LICENSE_FILES).toContain('OpenGostTypeB-Regular.LICENSE.txt');
    expect(LICENSE_FILES).toContain('OpenGostTypeA-Regular.LICENSE.txt');
    for (const f of LICENSE_FILES.filter((x) => x !== 'third-party.md')) expect(existsSync(join(root, 'assets/fonts', f)), f).toBe(true);
    const site = JSON.parse(readFileSync(join(root, 'content/site.json'), 'utf8'));
    expect(site.credits.some((c: { item: { ru: string } }) => c.item.ru.includes('OpenGost'))).toBe(true);
  });
});

describe('палитра по местному времени (ТЗ v3 п. 4, концепт v3 §5.1)', () => {
  it('зима (ноя–фев): ночь до 08:00, сумерки 08–09, день 09–16, сумерки 16–17:30, ночь после', () => {
    expect(themeAt(11, 7 * 60 + 59)).toBe('night');
    expect(themeAt(11, 8 * 60 + 30)).toBe('twilight');
    expect(themeAt(0, 12 * 60)).toBe('day');
    expect(themeAt(1, 16 * 60 + 10)).toBe('twilight');
    expect(themeAt(10, 17 * 60 + 30)).toBe('night');
  });
  it('лето (май–авг) и межсезонье', () => {
    expect(themeAt(5, 5 * 60)).toBe('twilight');
    expect(themeAt(6, 21 * 60)).toBe('twilight');
    expect(themeAt(7, 22 * 60 + 5)).toBe('night');
    expect(themeAt(2, 6 * 60 + 30)).toBe('twilight');
    expect(themeAt(9, 18 * 60 + 30)).toBe('twilight');
    expect(themeAt(3, 12 * 60)).toBe('day');
  });
  it('ранний скрипт: та же функция, перепроверка раз в 10 минут, без prefers-color-scheme', () => {
    // В4: перепроверка зовёт window.__applyTheme (страница оборачивает его сохранением позиции прокрутки)
    expect(BOOT_SCRIPT).toContain('setInterval(function(){(window.__applyTheme||apply)()},600000)');
    expect(BOOT_SCRIPT).not.toContain('prefers-color-scheme');
    // скрипт исполняется сам по себе (функция встроена через toString)
    const html = { classList: new Set<string>(), attrs: {} as Record<string, string> };
    const doc = {
      classList: { add: (...c: string[]) => c.forEach((x) => html.classList.add(x)), remove: (...c: string[]) => c.forEach((x) => html.classList.delete(x)) },
      setAttribute: (k: string, v: string) => { html.attrs[k] = v; },
    };
    const fn = new Function('document', 'sessionStorage', 'localStorage', 'matchMedia', 'window', 'setInterval', BOOT_SCRIPT.replace('(document.documentElement)', '(document)'));
    fn(doc, { getItem: () => null }, { getItem: () => null }, () => ({ matches: false }), {}, () => 0);
    expect([...html.classList].some((c) => /^theme-(day|twilight|night)$/.test(c))).toBe(true);
    expect(html.attrs['data-theme-mode']).toBe('auto');
  });
});

describe('прогресс полёта (окно «Вид А», концепт v3.1 §7)', () => {
  const starts = [0, 1000, 3000, 4000, 6000];
  it('каждый лист — ровно свой отрезок ключей, прогресс монотонен и зажат в [0; 1]', () => {
    expect(flightAt(0, starts, 7000).progress).toBe(0);
    expect(flightAt(1000, starts, 7000).progress).toBeCloseTo(0.18);
    expect(flightAt(3000, starts, 7000)).toMatchObject({ index: 2, p: 0 });
    expect(flightAt(3500, starts, 7000).progress).toBeCloseTo(0.56);
    expect(flightAt(7000, starts, 7000).progress).toBe(1);
    expect(flightAt(-50, starts, 7000).progress).toBe(0);
    expect(flightAt(9000, starts, 7000).progress).toBe(1);
    let prev = -1;
    for (let y = 0; y <= 7000; y += 37) {
      const p = flightAt(y, starts, 7000).progress;
      expect(p).toBeGreaterThanOrEqual(prev);
      prev = p;
    }
  });
  it('подвал короче экрана: начало зажимается в limit, последний лист проходится в конце', () => {
    const s = flightAt(5000, [0, 1000, 2000, 3000, 9000], 5000);
    expect(s.index).toBe(SHEET_IDS.length - 1);
    expect(s.progress).toBe(1);
  });
  it('высота: 2 → 40 → 280 → 750 → 1500 → 2000 м на границах листов', () => {
    expect(FLIGHT_KEYS.map((k) => k.from)).toEqual([0, 0.18, 0.48, 0.64, 0.9]);
    expect(altitudeAt(0)).toBe(2);
    expect(altitudeAt(0.18)).toBeCloseTo(40);
    expect(altitudeAt(0.48)).toBeCloseTo(280);
    expect(altitudeAt(0.64)).toBeCloseTo(750);
    expect(altitudeAt(0.9)).toBeCloseTo(1500);
    expect(altitudeAt(1)).toBe(2000);
  });
});

describe('самолётик линии маршрута (О8)', () => {
  const g = { nodes: [0, 300, 700, 1000], length: 1000 };
  it('прогресс зажат: выше линии — первый узел, ниже — «сейчас»', () => {
    expect(planeTarget(-500, g, false)).toBe(0);
    expect(planeTarget(5000, g, false)).toBe(1000);
  });
  it('магнит ±4 % у узла, между узлами во время прокрутки — по линии чтения', () => {
    expect(planeTarget(330, g, false)).toBe(300);
    expect(planeTarget(500, g, false)).toBe(500);
  });
  it('после остановки прокрутки не висит между узлами — ближайший узел', () => {
    expect(planeTarget(480, g, true)).toBe(300);
    expect(planeTarget(520, g, true)).toBe(700);
  });
});

describe('спецификация документов (R51)', () => {
  const c = sheetContent();
  it('разделы по виду документа', () => {
    expect(c.certificates.map(certGroup)).toEqual(['main', 'pk', 'other']);
    expect(certGroup({ ...c.certificates[0]!, slug: 'po-x' })).toBe('prof');
    expect(certGroup({ ...c.certificates[0]!, slug: 'dop-x' })).toBe('add');
  });
  it('графа «Период / дата»: период ММ.ГГГГ–ММ.ГГГГ, иначе дата, иначе «—»', () => {
    expect(c.certificates.map(certPeriod)).toEqual(['03.07.2026', '09.2023–12.2023', '—']);
    expect(fmtDate('2026')).toBe('2026');
  });
  it('примечание: только на русском и без служебных пометок; EN — без русского текста', () => {
    const d = buildDictionaries(c);
    expect(d.ru['cert.0.note']).toBe('Решение ГЭК от 19.06.2026');
    expect(d.ru['cert.2.note']).toBe('');
    expect(d.en['cert.0.note']).toBe('');
    expect(d.en['cert.1.alt']).toBe('Kind 2: Document 2, College');
  });
  it('реальные данные: 14 документов, диплом публикуется, служебных полей с номерами нет', () => {
    const real = JSON.parse(readFileSync(join(root, 'content/certificates.json'), 'utf8')) as Array<Record<string, unknown>>;
    expect(real).toHaveLength(14);
    expect(real[0]!.slug).toBe('diploma-spo-petrovsky-college-2026');
    for (const r of real) {
      expect(r).not.toHaveProperty('pdfShows');
      for (const f of ['pdf', '-p1.webp', '-thumb.webp']) {
        const file = f === 'pdf' ? `${r.slug}.pdf` : `${r.slug}${f}`;
        expect(existsSync(join(root, 'assets/certificates', file)), file).toBe(true);
      }
    }
  });
});

/**
 * Раунд 1 (R33/R35, QA B3/B6/B14): токены витрины совпадают с CSS, короткие названия — только из слов
 * полного названия, горизонтальной прокрутки нет (страховка на html, причины обрезаны), слои выносок вне потока.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { foreignShortWords, loadProjects, shortTitleOf, titleSubOf } from '../src/content/projects.ts';
import type { ContentError } from '../src/content/validate.ts';
import { SHOWCASE_INDEX_OVERLAP_SVH, SHOWCASE_LAYOUT, SHOWCASE_WIDE_QUERY } from '../src/shared/layout.ts';
import { showcaseVars } from '../src/render/pages.ts';
import { validProject } from './fixtures.ts';

const css = readFileSync(new URL('../src/styles/main.css', import.meta.url), 'utf8');
const rule = (sel: string) => {
  const i = css.indexOf(`${sel} {`);
  expect(i, `нет правила ${sel}`).toBeGreaterThanOrEqual(0);
  return css.slice(i, css.indexOf('}', i));
};

describe('витрина: токены высоты и перекрытия', () => {
  it('запрос широкого окна в CSS тот же, что в SHOWCASE_WIDE_QUERY', () => {
    expect(css).toContain(`@media ${SHOWCASE_WIDE_QUERY} {`);
  });
  it('шаг между проектами в широком окне ≈ 65 % прежних 180 svh (R33), перекрытие ≥ 0,5 экрана', () => {
    const { heightSvh, overlapSvh } = SHOWCASE_LAYOUT.wide;
    expect(heightSvh - overlapSvh).toBeCloseTo(180 * 0.65, 0);
    expect(overlapSvh).toBeGreaterThanOrEqual(50);
    expect(heightSvh).toBeGreaterThan(100 + overlapSvh / 2); // кадр успевает закрепиться
    expect(SHOWCASE_LAYOUT.stacked.heightSvh).toBeCloseTo(180 * 0.65, 0);
    expect(SHOWCASE_INDEX_OVERLAP_SVH).toBeLessThan(overlapSvh);
  });
  it('переменные секции и запасные значения в CSS совпадают с токенами', () => {
    const v = showcaseVars();
    expect(v).toContain(`--exhibit-h-wide:${SHOWCASE_LAYOUT.wide.heightSvh}`);
    expect(v).toContain(`--exhibit-overlap-stacked:${SHOWCASE_LAYOUT.stacked.overlapSvh}`);
    expect(css).toContain(`var(--exhibit-h-wide, ${SHOWCASE_LAYOUT.wide.heightSvh})`);
    expect(css).toContain(`var(--exhibit-overlap-wide, ${SHOWCASE_LAYOUT.wide.overlapSvh})`);
    expect(css).toContain(`var(--exhibit-h-stacked, ${SHOWCASE_LAYOUT.stacked.heightSvh})`);
    expect(css).toContain(`var(--showcase-index-overlap, ${SHOWCASE_INDEX_OVERLAP_SVH})`);
  });
  it('наезжающие секции не перехватывают клики: кликабельна только плашка', () => {
    expect(rule('.exhibit')).toContain('pointer-events: none');
    expect(rule('.exhibit__copy')).toContain('pointer-events: auto');
  });
});

describe('shortTitle (R35)', () => {
  const file = 'content/projects/p/project.json';
  const errorsOf = (data: unknown) => {
    try { loadProjects([{ file, data }]); return []; } catch (e) { return (e as ContentError).messages; }
  };
  it('только слова полного названия, регистр и ё не важны', () => {
    expect(foreignShortWords('Драйверы и примеры для ESP32', 'Драйверы ESP32')).toEqual([]);
    expect(foreignShortWords('ter-1 — отладочная плата на российском МК Миландр', 'ter-1')).toEqual([]);
    expect(foreignShortWords('Полётный контроллер на основе', 'Полетный контроллер')).toEqual([]);
    expect(foreignShortWords('Вход по отпечатку пальца', 'Быстрый вход')).toEqual(['быстрый']);
  });
  it('лишнее слово — понятная ошибка сборки', () => {
    const p = validProject({ title: { ru: 'Вход по отпечатку пальца', en: 'Fingerprint login' }, shortTitle: { ru: 'Вход', en: 'Fast login' } });
    expect(errorsOf(p)).toEqual([`${file}: shortTitle.en — только слова из title.en, лишние: «fast»`]);
  });
  it('подзаголовок — полное название, если короткое отличается; иначе пусто', () => {
    const p = { title: { ru: 'Доступ по карте', en: 'Card access' }, shortTitle: { ru: 'Доступ по карте', en: 'Card access' } };
    expect(titleSubOf(p, 'ru')).toBe('');
    expect(titleSubOf({ title: { ru: 'Вход по отпечатку пальца', en: 'x' }, shortTitle: { ru: 'Вход по отпечатку', en: 'x' } }, 'ru')).toBe('Вход по отпечатку пальца');
    expect(shortTitleOf({ title: { ru: 'Полное', en: 'Full' } }, 'en')).toBe('Full');
  });
  it('у всех 7 проектов главной короткое название заполнено и укладывается в 2 строки', () => {
    const dir = new URL('../content/projects/', import.meta.url);
    const featured = readdirSync(dir).filter((d) => !d.startsWith('_'))
      .map((d) => JSON.parse(readFileSync(new URL(`${d}/project.json`, dir), 'utf8')))
      .filter((p) => p.featured);
    expect(featured).toHaveLength(7);
    for (const p of featured) {
      expect(p.shortTitle, p.title.ru).toBeTruthy();
      for (const lang of ['ru', 'en'] as const) {
        // не длиннее двух строк по ≈ 16 знаков (кегль считается от ширины плашки на 7,6 em)
        expect(p.shortTitle[lang].length, `${p.title[lang]}`).toBeLessThanOrEqual(32);
      }
    }
  });
});

describe('нет горизонтальной прокрутки и сдвигов раскладки', () => {
  it('html режет по горизонтали (иначе overflow body уходит на окно и scrollTo двигает вбок)', () => {
    expect(css).toMatch(/\nhtml \{[^}]*overflow-x: clip/);
    expect(rule('main')).toContain('overflow-x: clip');
  });
  it('причины обрезаны на месте: дымка героя, шапка со скошенным фоном', () => {
    expect(rule('.hero')).toContain('overflow-x: clip');
    expect(rule('.site-header')).toContain('overflow-x: clip');
  });
  it('слои выносок и бирок — фиксированные, вне потока', () => {
    expect(rule('.leaders')).toMatch(/position: fixed/);
    expect(rule('.leaders > :not(svg)')).toContain('position: absolute');
    // С-ФС16: hidden и live — одна геометрия (фиксированный корень, бирки absolute в 0,0), смена режима ничего не сдвигает
    expect(rule('.js .callouts:not(.is-static)')).toMatch(/position: fixed; inset: 0/);
    expect(rule('.js .callouts:not(.is-static) .callout')).toMatch(/position: absolute; left: 0; top: 0; opacity: 0/);
    expect(rule('.callouts.is-live .callout.is-on')).toContain('opacity: 1');
    // в hidden бирки остаются диктору: не visibility/display/clip
    expect(rule('.js .callouts:not(.is-static) .callout')).not.toMatch(/visibility|display: none|clip/);
    expect(css).not.toMatch(/\.callouts\.is-live \{[^}]*position/);
  });
  it('крупный план (С-ФС10/11): текст героя гаснет без сдвига раскладки, «Вернуть» — фиксированно в нижней полосе', () => {
    const fade = rule('.hero.is-drone-closeup :is(.hero__name, .hero__role, .hero__haze, .hero__plate .plate__body)');
    expect(fade).toContain('opacity: 0');
    expect(fade).not.toMatch(/display|height|margin|position/);
    // opacity у предков с backdrop-filter не трогаем (backdrop root): ни .hero__head, ни .hero__plate, ни .plate__bg
    expect(css).not.toMatch(/\.hero\.is-drone-closeup (\.hero__head|\.hero__plate|\.hero__plate \.plate__bg) \{[^}]*opacity/);
    expect(rule('.hero.is-drone-closeup .hero__head')).toContain('visibility: hidden');
    const btn = rule(".drone[data-state='closeup'] .drone__closeup");
    expect(btn).toContain('position: fixed');
    expect(btn).toMatch(/bottom: calc\(var\(--closeup-bottom, 32px\)/);
    expect(rule('.drone__caption')).toBeTruthy();
    expect(css).toContain('.drone__caption { min-height: 44px; }');
  });
});

// @vitest-environment happy-dom
/**
 * Раунд 2 живой проверки: N2 — на стыке проектов одна плашка (следующая въезжает после ухода предыдущей),
 * N7 — первая плашка не стопкой под заголовком «Проекты», N6 — запасные кадры грузятся только по требованию.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { armStills, HEAD_CLEAR, INDEX_ENTER, PLATE_GAP, plateFocus, showcaseJoints, type TrackGeom } from '../src/client/showcase.ts';
import { showcaseJoints as sceneJoints } from '../src/scene/core/showcase.ts';
import { SHOWCASE_INDEX_OVERLAP_SVH, SHOWCASE_LAYOUT } from '../src/shared/layout.ts';

const vh = 900;
const svh = (x: number) => (x * vh) / 100;
const { heightSvh, overlapSvh } = SHOWCASE_LAYOUT.wide;
// 7 треков внахлёст, как в разметке: первый наезжает на заголовок на половину нахлёста
const headBottom = 2000;
const tracks: TrackGeom[] = Array.from({ length: 7 }, (_, i) => ({
  top: headBottom - svh(overlapSvh / 2) + i * svh(heightSvh - overlapSvh),
  height: svh(heightSvh),
}));
const last = tracks[6]!;
const indexTop = last.top + last.height - svh(SHOWCASE_INDEX_OVERLAP_SVH);
const g = { tracks, vh, headBottom, indexTop };

describe('N2: одна плашка на экране', () => {
  it('стыки страницы и сцены совпадают (плашка и модель меняются в одной точке)', () => {
    expect(showcaseJoints(tracks, vh)).toEqual(sceneJoints(tracks, vh));
  });

  it('вокруг стыка ± PLATE_GAP плашек нет; до и после — плашка своего проекта', () => {
    const joints = showcaseJoints(tracks, vh);
    joints.forEach((j, i) => {
      expect(plateFocus(j, g)).toBe(-1);
      expect(plateFocus(j - PLATE_GAP * vh * 0.9, g)).toBe(-1);
      expect(plateFocus(j - PLATE_GAP * vh - 1, g)).toBe(i);
      expect(plateFocus(j + PLATE_GAP * vh + 1, g)).toBe(i + 1);
    });
  });

  it('на пине любой секции — её плашка; на всём пути не больше одной', () => {
    tracks.forEach((t, i) => {
      // у последней конец пина уже под «Все проекты» (плашка уходит за PLATE_GAP до конца пина — см. тест ниже)
      for (const k of i === 6 ? [0, 0.25, 0.5, 0.75] : [0, 0.25, 0.5, 0.75, 1]) expect(plateFocus(t.top + k * (t.height - vh), g)).toBe(i);
    });
  });

  it('владелец от сцены (showcaseTurn): плашка, только когда сцена и прокрутка согласны; пауза у стыка и границы остаются', () => {
    const j = showcaseJoints(tracks, vh);
    const y = j[2]! + svh(10);
    expect(plateFocus(y, g)).toBe(3);
    expect(plateFocus(y, g, 2)).toBe(-1); // сцена ещё держит предыдущий кадр — ни одной плашки, без мигания
    expect(plateFocus(y, g, 3)).toBe(3);
    expect(plateFocus(j[2]!, g, 3)).toBe(-1);
    expect(plateFocus(headBottom - vh, g, 0)).toBe(-1);
  });

  it('N7: первая плашка — только когда заголовок «Проекты» ушёл выше HEAD_CLEAR окна', () => {
    expect(plateFocus(headBottom - HEAD_CLEAR * vh - 1, g)).toBe(-1);
    expect(plateFocus(headBottom - HEAD_CLEAR * vh + 1, g)).toBe(0);
  });

  it('последняя уходит до конца пина (− PLATE_GAP), пока кадр ещё закреплён и «Все проекты» ещё не въехали (С-ФС19)', () => {
    const leave = last.top + last.height - vh - PLATE_GAP * vh;
    expect(plateFocus(leave - 1, g)).toBe(6);
    expect(plateFocus(leave + 1, g)).toBe(-1);
    expect(leave).toBeLessThanOrEqual(indexTop - INDEX_ENTER * vh);
    expect(indexTop).toBe(last.top + last.height); // нахлёста нет: индекс въезжает после пина
    // если бы индекс наезжал (старые 24 svh) — уход по нему, раньше конца пина
    const early = { ...g, indexTop: last.top + last.height - svh(24) };
    expect(plateFocus(early.indexTop - INDEX_ENTER * vh + 1, early)).toBe(-1);
    expect(plateFocus(early.indexTop - INDEX_ENTER * vh - 1, early)).toBe(6);
  });

  it('без заголовка и «Все проекты» — границы по трекам', () => {
    expect(plateFocus(tracks[0]!.top - vh + 1, { tracks, vh })).toBe(0);
    expect(plateFocus(last.top + last.height + 1, { tracks, vh })).toBe(-1);
    expect(plateFocus(0, { tracks: [], vh })).toBe(-1);
  });
});

describe('N6: запасные кадры по требованию', () => {
  it('data-src → src только при armStills, повторно ничего не делает', () => {
    document.body.innerHTML = `<article data-exhibit="a"><div data-exhibit-stage>
      <img data-exhibit-still="hero" data-src="/h.webp" width="1200" height="800">
      <img data-exhibit-still="exploded" data-src="/e.webp" width="1200" height="800"></div></article>`;
    const el = document.querySelector('article')!;
    const imgs = [...el.querySelectorAll('img')];
    expect(imgs.every((i) => !i.hasAttribute('src'))).toBe(true);
    expect(armStills(el)).toBe(true);
    expect(imgs.map((i) => i.getAttribute('src'))).toEqual(['/h.webp', '/e.webp']);
    expect(imgs.every((i) => !i.hasAttribute('data-src'))).toBe(true);
    expect(armStills(el)).toBe(false);
  });
});

describe('CSS раунда 2', () => {
  const css = readFileSync(join(import.meta.dirname, '../src/styles/main.css'), 'utf8');
  it('ушедшая плашка — translate у фона и текста (не opacity, не сам [data-plate]); атрибут секции не data-plate', () => {
    expect(css).toMatch(/\[data-plate-state='off'\] \.exhibit__plate > :is\(\.plate__bg, \.plate__body\) \{\s*translate:/);
    expect(css).not.toMatch(/\.exhibit\[data-plate=/);
  });
  it('прелоадер прозрачный: под ним мир, лог — панель в углу', () => {
    const i = css.indexOf('.js .preloader {');
    const rule = css.slice(i, css.indexOf('}', i));
    expect(rule).not.toMatch(/background/);
    expect(css).toMatch(/\.preloader__plate \{\s*position: absolute; left: var\(--margin\); bottom:/);
  });
  it('шов fact70 → «Проекты» без отступов, строка-суть без обрезки', () => {
    expect(css).toContain('#fact70 { padding-bottom: 0; }');
    expect(css).not.toMatch(/\.exhibit__lead \{[^}]*line-clamp/);
  });
});

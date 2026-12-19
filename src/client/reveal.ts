/**
 * Появления «набегающим потоком» (motion storyboard-v2 B9, B10; tokens text.flowIn,
 * text.paragraphFlow, blocks.itemFlow, projects.rowFlow):
 *  - заголовки [data-flow=words]: слова влетают по горизонтали на 0,6em с наклоном skewX 10° → 0;
 *  - абзацы [data-flow=lines]: построчно, сдвиг 24 px, без наклона;
 *  - пункты [data-flow=item] и строки проектов: сдвиг 32/24 px с очередью;
 *  - плашки входят со своего края по прокрутке (фон плашки стоит с первой отрисовки, R23);
 * направление = направление перелёта дрона в эту секцию (src/shared/layout.ts → flowDir).
 * Разбиение SplitText живёт только на время анимации (потом revert) — смена языка его не ломает.
 * Только transform и opacity. reduced motion: opacity 0 → 1 за 0,24 с, без сдвига.
 */
import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { SplitText } from 'gsap/SplitText';
import type { SectionId } from '../content/schema.ts';
import { flowDir } from '../shared/layout.ts';
import { M, stagger } from './motion/eases.ts';

const active = new Set<SplitText>();

/** Остановить и вернуть все текущие разбиения (перед подменой текста при смене языка). */
export function settleSplits() {
  active.forEach((s) => {
    gsap.killTweensOf([...s.words, ...s.lines, ...s.chars]);
    s.revert();
  });
  active.clear();
}

function dirOf(el: Element, order: SectionId[]): 1 | -1 {
  const id = el.closest<HTMLElement>('[data-section]')?.dataset.section as SectionId | undefined;
  return id ? flowDir(order, id) : 1;
}

const show = (el: HTMLElement) => el.classList.add('is-in');

/** Слова заголовка «потоком». Возвращает твин (для таймлайнов первого экрана). */
export function flowWords(el: HTMLElement, dir: 1 | -1, reduced: boolean): gsap.core.Animation {
  if (reduced) {
    show(el);
    return gsap.fromTo(el, { opacity: 0 }, { opacity: 1, duration: M.micro, ease: 'enter' });
  }
  const split = SplitText.create(el, { type: 'words', aria: 'auto' });
  active.add(split);
  gsap.set(split.words, { x: `${-dir * M.words.x}em`, skewX: -dir * M.words.skew, opacity: 0, display: 'inline-block' });
  show(el);
  return gsap.to(split.words, {
    x: 0, skewX: 0, opacity: 1, duration: M.flow, ease: 'gust',
    stagger: stagger(M.words.each, M.words.max, split.words.length),
    onComplete: () => { split.revert(); active.delete(split); },
  });
}

/** Абзац построчно. */
export function flowLines(el: HTMLElement, dir: 1 | -1, reduced: boolean): gsap.core.Animation {
  if (reduced) {
    show(el);
    return gsap.fromTo(el, { opacity: 0 }, { opacity: 1, duration: M.micro, ease: 'enter' });
  }
  const split = SplitText.create(el, { type: 'lines', aria: 'auto' });
  active.add(split);
  gsap.set(split.lines, { x: -dir * M.lines.x, opacity: 0 });
  show(el);
  return gsap.to(split.lines, {
    x: 0, opacity: 1, duration: M.flow, ease: 'gust',
    stagger: stagger(M.lines.each, M.lines.max, split.lines.length),
    onComplete: () => { split.revert(); active.delete(split); },
  });
}

function flowBlocks(els: HTMLElement[], dir: 1 | -1, reduced: boolean, kind: 'items' | 'rows') {
  els.forEach(show);
  if (reduced) return gsap.fromTo(els, { opacity: 0 }, { opacity: 1, duration: M.micro, ease: 'enter' });
  const p = M[kind];
  return gsap.fromTo(els, { x: -dir * p.x, opacity: 0 }, {
    x: 0, opacity: 1, duration: M.flow, ease: 'gust', stagger: stagger(p.each, p.max, els.length),
    clearProps: 'transform',
  });
}

/** Разовые появления по прокрутке для всего, что вне первого экрана. */
export function initReveals(opts: { order: SectionId[]; reduced: boolean; root?: ParentNode }) {
  const { order, reduced } = opts;
  const root = opts.root ?? document;
  const skip = (el: Element) => Boolean(el.closest('[data-section="hero"]'));

  root.querySelectorAll<HTMLElement>('[data-flow="words"]').forEach((el) => {
    if (skip(el)) return;
    ScrollTrigger.create({ trigger: el, start: 'top 86%', once: true, onEnter: () => flowWords(el, dirOf(el, order), reduced) });
  });
  root.querySelectorAll<HTMLElement>('[data-flow="lines"]').forEach((el) => {
    if (skip(el)) return;
    ScrollTrigger.create({ trigger: el, start: 'top 88%', once: true, onEnter: () => flowLines(el, dirOf(el, order), reduced) });
  });
  const items = [...root.querySelectorAll<HTMLElement>('[data-flow="item"]')].filter((el) => !skip(el));
  if (items.length) {
    ScrollTrigger.batch(items, {
      start: 'top 84%', once: true,
      onEnter: (batch) => { flowBlocks(batch as HTMLElement[], dirOf(batch[0]!, order), reduced, 'items'); },
    });
  }
  const rows = [...root.querySelectorAll<HTMLElement>('.project:not([hidden])')].filter((el) => !skip(el));
  if (rows.length) {
    ScrollTrigger.batch(rows, {
      start: 'top 85%', once: true,
      onEnter: (batch) => { flowBlocks(batch as HTMLElement[], dirOf(batch[0]!, order), reduced, 'rows'); },
    });
  }

  // Плашки въезжают со своего края по прокрутке (UX scroll-scenario-v2 разд. 5, «эстафета»)
  if (!reduced) {
    // заголовок «Проекты» сращён с плашкой fact70 (B13) — свой сдвиг дал бы ступеньку на шве
    root.querySelectorAll<HTMLElement>('.section:not(.hero) .plate:not(.showcase__plate)').forEach((plate) => {
      const side = plate.dataset.plate;
      const bg = plate.querySelector<HTMLElement>('.plate__bg');
      if (!bg || side === 'center') return;
      const from = side === 'right' ? 12 : -12;
      gsap.fromTo(bg, { xPercent: from }, {
        xPercent: 0, ease: 'none',
        scrollTrigger: { trigger: plate, start: 'top bottom', end: 'top 72%', scrub: true },
      });
    });
  }
}

/** Скрыть всё, что появится потоком (до первой отрисовки анимаций; CSS: .motion-ready [data-flow]:not(.is-in)). */
export function armReveals() {
  document.documentElement.classList.add('motion-ready');
}

/** Первый экран после прелоадера (motion timelines-v2 разд. 1, от H). */
export function heroEntrance(reduced: boolean): gsap.core.Timeline {
  const tl = gsap.timeline();
  const role = document.querySelector<HTMLElement>('.hero__role');
  const lead = [...document.querySelectorAll<HTMLElement>('.hero [data-flow="lines"]')];
  const plateBg = document.querySelector<HTMLElement>('.hero__plate .plate__bg');
  const nav = [...document.querySelectorAll<HTMLElement>('.site-nav__list > li, .lang-switch, .site-header__pdf, .site-header__menu:not([hidden])')];
  if (reduced) {
    if (role) tl.add(flowWords(role, 1, true), 0);
    lead.forEach((el) => tl.add(flowLines(el, 1, true), 0));
    return tl;
  }
  if (role) tl.add(flowWords(role, 1, false), 0.48);
  // фон плашки — только сдвигом: opacity предка отключила бы размытие (backdrop root)
  if (plateBg) tl.fromTo(plateBg, { xPercent: -30 }, { xPercent: 0, duration: M.flow * 1.4, ease: 'gust' }, 0.5);
  lead.forEach((el) => tl.add(flowLines(el, 1, false), 0.6));
  tl.fromTo('.site-header__bg', { xPercent: 101 }, { xPercent: 0, duration: M.flow, ease: 'gust' }, 1.1);
  tl.fromTo(nav, { x: 24, opacity: 0 }, { x: 0, opacity: 1, duration: M.flow, ease: 'enter', stagger: stagger(0.06, 0.3, nav.length), clearProps: 'transform' }, 1.2);
  return tl;
}

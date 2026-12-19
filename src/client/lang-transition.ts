/**
 * Анимация смены языка (motion timelines.md разд. 4 + langSwitch.inV2):
 * видимые в окне тексты уходят пословно вверх (0,24 с, exit), на 0,36 с — подмена,
 * ScrollTrigger.refresh и возврат прокрутки к якорю (видимый текст остаётся на месте, без скачка),
 * новые слова «влетают» на 0,2em слева (0,48 с, gust). Тексты вне окна меняются мгновенно.
 * reduced motion: перекрёстное затухание 0,08 + 0,08 с.
 */
import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { SplitText } from 'gsap/SplitText';
import { M, stagger } from './motion/eases.ts';
import { settleSplits } from './reveal.ts';

interface Anchor { el: HTMLElement; top: number }

const inView = (el: HTMLElement) => {
  const r = el.getBoundingClientRect();
  return r.bottom > 0 && r.top < window.innerHeight && r.width > 0 && r.height > 0;
};

function visibleTexts(): HTMLElement[] {
  return [...document.querySelectorAll<HTMLElement>('[data-i18n]')].filter(
    (el) => el.offsetParent !== null && inView(el) && !el.closest('title, [aria-hidden="true"], .visually-hidden, .callouts:not(.is-live):not(.is-static)'),
  );
}

function anchorNow(): Anchor | null {
  const blocks = document.querySelectorAll<HTMLElement>('main section, .site-footer');
  for (const el of blocks) {
    const top = el.getBoundingClientRect().top;
    if (el.getBoundingClientRect().bottom > 0) return { el, top };
  }
  return null;
}

export function createLangTransition(opts: {
  reduced: boolean;
  scrollBy: (dy: number) => void;
  onSwapped?: () => void;
}) {
  let busy: gsap.core.Timeline | null = null;

  return (swap: () => void) => {
    busy?.progress(1);
    settleSplits();
    const els = visibleTexts();
    const anchor = anchorNow();
    const doSwap = () => {
      splits.forEach((s) => s.revert());
      swap();
      if (anchor) {
        const dy = anchor.el.getBoundingClientRect().top - anchor.top;
        if (Math.abs(dy) > 0.5) opts.scrollBy(dy);
      }
      ScrollTrigger.refresh();
      opts.onSwapped?.();
    };
    const splits: SplitText[] = [];

    if (opts.reduced || !els.length) {
      busy = gsap.timeline({ onComplete: () => { busy = null; } })
        .to(els, { opacity: 0, duration: 0.08, ease: 'exit' })
        .add(doSwap)
        .to(els, { opacity: 1, duration: 0.08, ease: 'enter', clearProps: 'opacity' });
      return;
    }

    const words = els.flatMap((el) => {
      const s = SplitText.create(el, { type: 'words', aria: 'auto' });
      splits.push(s);
      return s.words as HTMLElement[];
    });
    gsap.set(words, { display: 'inline-block' });
    busy = gsap.timeline({ onComplete: () => { busy = null; } });
    busy.to(words, { y: '-0.2em', opacity: 0, duration: M.micro, ease: 'exit', stagger: stagger(M.lang.outEach, M.lang.outMax, words.length) }, 0)
      .add(() => {
        doSwap();
        const inSplits = visibleTexts().map((el) => SplitText.create(el, { type: 'words', aria: 'auto' }));
        const nw = inSplits.flatMap((s) => s.words as HTMLElement[]);
        gsap.set(nw, { display: 'inline-block' });
        gsap.fromTo(nw, { x: '-0.2em', opacity: 0 }, {
          x: 0, opacity: 1, duration: M.lang.in, ease: 'gust', delay: 0.04,
          stagger: stagger(M.lang.inEach, M.lang.inMax, nw.length),
          onComplete: () => inSplits.forEach((s) => s.revert()),
        });
      }, M.lang.swapAt);
  };
}

/**
 * Прокрутка: Lenis (плавная, motion lenis.*) на одном цикле кадров gsap.ticker,
 * синхронизация ScrollTrigger, переходы по якорям, сигнал «прерывания» хореографии (B4).
 * reduced motion — нативная прокрутка без Lenis.
 */
import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import Lenis from 'lenis';
import type { ScrollState } from './scene-contract.ts';
import { M } from './motion/eases.ts';

export interface ScrollApi {
  lenis: Lenis | null;
  getScroll(): ScrollState;
  stop(): void;
  start(): void;
  scrollTo(target: HTMLElement | number, opts?: { immediate?: boolean }): void;
  onAbort(fn: (reason: 'wheel' | 'touch' | 'key' | 'anchor' | 'escape') => void): void;
}

const SCROLL_KEYS = new Set(['PageDown', 'PageUp', ' ', 'Spacebar', 'ArrowDown', 'ArrowUp', 'End', 'Home']);

export function initScroll(reduced: boolean): ScrollApi {
  gsap.registerPlugin(ScrollTrigger);
  gsap.ticker.lagSmoothing(500, 33);
  let direction: 1 | -1 | 0 = 0;
  let lastY = window.scrollY;
  const abortFns: Array<(r: 'wheel' | 'touch' | 'key' | 'anchor' | 'escape') => void> = [];
  const abort = (r: 'wheel' | 'touch' | 'key' | 'anchor' | 'escape') => abortFns.forEach((f) => f(r));

  let lenis: Lenis | null = null;
  if (!reduced) {
    lenis = new Lenis({
      lerp: M.lenis.lerp,
      smoothWheel: true,
      syncTouch: false,
      wheelMultiplier: 1,
      touchMultiplier: 1,
      autoRaf: false,
      anchors: false,
      stopInertiaOnNavigate: true,
    });
    lenis.on('scroll', () => ScrollTrigger.update());
    gsap.ticker.add((time) => lenis!.raf(time * 1000));
  }

  // v3.1: отступ от верха — scroll-padding-top (шапка; на телефоне ещё полоса окна «Вид А»)
  const headerOffset = () => {
    const pad = parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop);
    return -(Number.isFinite(pad) ? pad : ((document.querySelector('[data-header]') as HTMLElement | null)?.offsetHeight ?? 0));
  };

  const scrollTo = (target: HTMLElement | number, { immediate = false } = {}) => {
    if (lenis) {
      lenis.scrollTo(target, {
        offset: typeof target === 'number' ? 0 : headerOffset(),
        duration: M.lenis.anchorDuration,
        easing: gsap.parseEase('traverse'),
        immediate,
        force: true,
      });
    } else {
      const y = typeof target === 'number' ? target : target.getBoundingClientRect().top + window.scrollY + headerOffset();
      window.scrollTo({ top: y, behavior: 'auto' });
    }
  };

  // Якоря внутри страницы: плавно и с фокусом на цели (клавиатура продолжает с неё)
  document.addEventListener('click', (e) => {
    const a = (e.target as Element | null)?.closest?.<HTMLAnchorElement>('a[href^="#"]');
    if (!a || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const id = decodeURIComponent(a.getAttribute('href')!.slice(1));
    const target = id ? document.getElementById(id) : null;
    if (!target) return;
    e.preventDefault();
    abort('anchor');
    const top = id === 'main' ? 0 : target;
    scrollTo(top);
    try { history.replaceState(history.state, '', `#${id}`); } catch { /* песочница */ }
    if (!target.hasAttribute('tabindex') && !/^(A|BUTTON|INPUT|SELECT|TEXTAREA)$/.test(target.tagName)) target.setAttribute('tabindex', '-1');
    target.focus({ preventScroll: true });
    target.dispatchEvent(new CustomEvent('anchor-arrive', { bubbles: true }));
  });

  // Намерение прокрутки — для прерывания хореографии
  let touchY = 0;
  let wheelAcc = 0;
  window.addEventListener('wheel', (e) => {
    wheelAcc += Math.abs(e.deltaY);
    if (wheelAcc > 8) { wheelAcc = 0; abort('wheel'); }
  }, { passive: true });
  window.addEventListener('touchstart', (e) => { touchY = e.touches[0]?.clientY ?? 0; }, { passive: true });
  window.addEventListener('touchmove', (e) => {
    if (Math.abs((e.touches[0]?.clientY ?? 0) - touchY) > 8) abort('touch');
  }, { passive: true });
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') abort('escape');
    else if (SCROLL_KEYS.has(e.key) && !(e.target as Element | null)?.closest?.('input, textarea, select, button')) abort('key');
  });
  window.addEventListener('scroll', () => {
    const y = window.scrollY;
    if (y !== lastY) direction = y > lastY ? 1 : -1;
    lastY = y;
  }, { passive: true });

  return {
    lenis,
    getScroll: () => ({
      y: lenis ? lenis.animatedScroll : window.scrollY,
      velocity: lenis ? lenis.velocity : 0,
      direction: lenis ? ((Math.sign(lenis.direction) as 1 | -1 | 0) || direction) : direction,
      limit: lenis ? lenis.limit : document.documentElement.scrollHeight - window.innerHeight,
    }),
    stop: () => lenis?.stop(),
    start: () => lenis?.start(),
    scrollTo,
    onAbort: (fn) => { abortFns.push(fn); },
  };
}

/**
 * Интерфейс дрона в первом экране: кнопка «Рассмотреть ближе» / «Вернуть» (motion B5),
 * подпись «Модель временная» (видна только в покое), режимы списка выносок,
 * запасной режим без сцены (статичные рендеры 3D + статичный список характеристик).
 */
import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import type { CalloutItem, CalloutsMode, DroneState, SceneApi } from './scene-contract.ts';

/** Доля прокрутки первого экрана, после которой кнопки героя гаснут */
export const HERO_AWAY_AT = 0.15;

export interface DroneUi {
  items: CalloutItem[];
  root: HTMLElement;
  setMode(mode: CalloutsMode): void;
  setState(state: DroneState): void;
  attach(api: SceneApi): void;
  /** Сцены нет или она не смогла — статичный кадр */
  fallback(): void;
  /** Прелоадер передал страницу (для влёта статичного кадра) */
  handover(): void;
  /** Снять запасной режим перед повторным запуском сцены («Включить анимацию», R31) */
  reset(): void;
  /**
   * С-ФС11 (контракт v4 report.modelRect('drone')): экранный габарит дрона на крупном плане, px окна; null — крупный план
   * закончился. Кнопка «Вернуть» стоит в нижней полосе справа; если габарит её задевает — опускается ниже.
   */
  setModelRect(rect: ModelRect | null): void;
}

export interface ModelRect { left: number; top: number; width: number; height: number }

/** Отступ кнопки «Вернуть» от низа окна на крупном плане (px) и минимальный зазор до габарита дрона */
export const CLOSEUP_BTN_BOTTOM = 32;
const CLOSEUP_BTN_GAP = 8;

/**
 * С-ФС11: отступ снизу для кнопки «Вернуть» (fixed; right — справа), чтобы она не лежала на дроне.
 * btn — прямоугольник кнопки при отступе CLOSEUP_BTN_BOTTOM. Нет наложения — CLOSEUP_BTN_BOTTOM;
 * иначе кнопка опускается под габарит, но не ниже 8 px от края окна.
 */
export function closeupButtonBottom(drone: ModelRect, btn: { left: number; width: number; height: number }, viewH: number): number {
  const top = viewH - CLOSEUP_BTN_BOTTOM - btn.height;
  const dRight = drone.left + drone.width;
  const dBottom = drone.top + drone.height;
  const overlapX = dRight > btn.left - CLOSEUP_BTN_GAP && drone.left < btn.left + btn.width + CLOSEUP_BTN_GAP;
  const overlapY = dBottom > top - CLOSEUP_BTN_GAP && drone.top < viewH - CLOSEUP_BTN_BOTTOM + CLOSEUP_BTN_GAP;
  if (!overlapX || !overlapY) return CLOSEUP_BTN_BOTTOM;
  return Math.max(8, Math.min(CLOSEUP_BTN_BOTTOM, Math.floor(viewH - dBottom - btn.height - CLOSEUP_BTN_GAP)));
}

export function initDroneUi(reduced: boolean, t: (key: string) => string): DroneUi | null {
  const fig = document.querySelector<HTMLElement>('[data-drone-figure]');
  const root = document.querySelector<HTMLElement>('[data-scene-callouts]');
  if (!fig || !root) return null;
  const btn = fig.querySelector<HTMLButtonElement>('[data-closeup]');
  const label = btn?.querySelector<HTMLElement>('[data-closeup-label]');
  const still = fig.querySelector<HTMLImageElement>('[data-drone-still]');
  const heroSection = fig.closest<HTMLElement>('.hero');
  const items: CalloutItem[] = [...root.querySelectorAll<HTMLElement>('.callout')].map((el) => ({
    id: el.dataset.callout!, anchor: el.dataset.anchor!, el,
  }));
  let api: SceneApi | null = null;
  let state: DroneState = 'idle';
  let staticOpen = false;
  const heroSrc = still?.getAttribute('src') ?? '';
  const closeSrc = still?.dataset.closeSrc ?? '';

  // Выход из «живого» режима (QA B14, CLS): сначала бирки гаснут на месте (opacity 0,24 с в фиксированном слое),
  // и только потом слой перестаёт быть фиксированным и сбрасываются transform — видимая бирка не прыгает в поток.
  let leaveT = 0;
  const LEAVE_MS = 300;
  const settle = (mode: CalloutsMode) => {
    root.classList.remove('is-live');
    root.classList.toggle('is-static', mode === 'static');
    items.forEach((i) => { i.el.style.transform = ''; });
  };
  const setMode = (mode: CalloutsMode) => {
    window.clearTimeout(leaveT);
    if (mode === 'live') {
      root.classList.remove('is-static');
      root.classList.add('is-live');
      return;
    }
    items.forEach((i) => i.el.classList.remove('is-on'));
    if (root.classList.contains('is-live') && items.some((i) => i.el.style.transform)) {
      leaveT = window.setTimeout(() => settle(mode), LEAVE_MS);
    } else settle(mode);
  };

  const setButton = (open: boolean) => {
    if (!btn || !label) return;
    const key = open ? 'ui.closeUpBack' : 'ui.closeUp';
    label.dataset.i18n = key;
    label.textContent = t(key);
    btn.setAttribute('aria-pressed', String(open));
  };

  // С-ФС10: текст первого экрана гаснет на крупном плане (CSS .hero.is-drone-closeup), возвращается на returning/rest
  const setHeroCloseup = (on: boolean) => heroSection?.classList.toggle('is-drone-closeup', on);

  let lastRect: ModelRect | null = null;
  const placeButton = () => {
    if (!btn) return;
    if (!lastRect || state !== 'closeup') { fig.style.removeProperty('--closeup-bottom'); return; }
    const r = btn.getBoundingClientRect();
    const vw = window.innerWidth;
    // кнопка ещё не перешла в фиксированную полосу — оценка по правилу CSS (right: 5vw)
    const w = r.width || 160;
    const left = r.width && r.bottom > 0 ? r.left : vw - Math.max(vw * 0.05, 20) - w;
    const bottom = closeupButtonBottom(lastRect, { left, width: w, height: r.height || 44 }, window.innerHeight);
    if (bottom === CLOSEUP_BTN_BOTTOM) fig.style.removeProperty('--closeup-bottom');
    else fig.style.setProperty('--closeup-bottom', `${bottom}px`);
  };

  const setState = (s: DroneState) => {
    state = s;
    fig.dataset.state = s;
    setHeroCloseup(s === 'closeup');
    if (s === 'failed') { fallback(); return; }
    placeButton();
    setButton(s === 'closeup');
    if (btn && s !== 'idle') btn.hidden = false;
  };

  // Статичный крупный план (без сцены или reduced motion): crossfade 0,24 с
  const toggleStatic = (open: boolean) => {
    staticOpen = open;
    setButton(open);
    setMode(open ? 'static' : 'hidden');
    fig.classList.toggle('is-closeup', open);
    if (still && closeSrc) {
      gsap.to(still, {
        opacity: 0, duration: 0.12, ease: 'exit',
        onComplete: () => {
          still.src = open ? closeSrc : heroSrc;
          gsap.to(still, { opacity: 1, duration: 0.24, ease: 'enter' });
        },
      });
    }
  };

  // Влёт статичного кадра (без сцены: телефон, нет WebGL) — mobile-v2 разд. 1: из глубины справа сверху
  // по дуге, с намёком на крен; затем покачивание ±5 px, которое гаснет само через ≈ 5 с (WCAG 2.2.2).
  let handedOver = false;
  let introDone = false;
  const intro = () => {
    if (introDone || !still || !handedOver || state !== 'failed') return;
    introDone = true;
    if (reduced) { gsap.fromTo(still, { opacity: 0 }, { opacity: 1, duration: 0.24, ease: 'enter' }); return; }
    gsap.timeline()
      .fromTo(still, { xPercent: 90, yPercent: -70, scale: 0.15, rotation: 8, opacity: 0 }, {
        xPercent: 0, yPercent: 0, scale: 1, rotation: 0, opacity: 1, duration: 0.9, ease: 'gust',
      })
      .to(still, { y: -5, duration: 1.2, ease: 'daylight', yoyo: true, repeat: 3 }, '>-0.1')
      .to(still, { y: 0, duration: 0.6, ease: 'enter' });
  };

  const fallback = () => {
    if (document.documentElement.classList.contains('no-scene')) return;
    document.documentElement.classList.add('no-scene');
    state = 'failed';
    setHeroCloseup(false);
    fig.dataset.state = 'failed';
    if (btn && still) btn.hidden = false;
    setMode('hidden');
    if (still && !handedOver) gsap.set(still, { opacity: 0 });
    intro();
  };

  btn?.addEventListener('click', () => {
    if (api && state !== 'failed') {
      if (state === 'closeup') api.release();
      else api.closeUp();
    } else toggleStatic(!staticOpen);
  });
  window.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (staticOpen) toggleStatic(false);
    else if (api && state === 'closeup') api.release();
  });

  if (reduced) fig.classList.add('is-reduced');

  // QA B6 / АД 13: кнопки героя уходят вместе с героем — гаснут, когда первый экран прокручен больше чем на 15 %
  // (пока на них фокус, остаются видимыми — CSS :focus-within).
  const caption = fig.querySelector<HTMLElement>('[data-drone-caption]');
  const hero = fig.closest<HTMLElement>('.hero');
  if (caption && hero) {
    ScrollTrigger.create({
      trigger: hero,
      start: 'top top',
      end: 'bottom top',
      onUpdate: (self) => caption.classList.toggle('is-away', self.progress > HERO_AWAY_AT),
      onRefresh: (self) => caption.classList.toggle('is-away', self.progress > HERO_AWAY_AT),
    });
  }

  return {
    items, root, setMode, setState, fallback,
    setModelRect(rect) { lastRect = rect; placeButton(); },
    attach(a) { api = a; },
    handover() { handedOver = true; intro(); },
    reset() {
      document.documentElement.classList.remove('no-scene');
      if (staticOpen) toggleStatic(false);
      fig.classList.remove('is-reduced');
      state = 'idle';
      fig.dataset.state = 'idle';
      lastRect = null;
      placeButton();
      setHeroCloseup(false);
      if (btn) btn.hidden = true;
      setMode('hidden');
    },
  };
}

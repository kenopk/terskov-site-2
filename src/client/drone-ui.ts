/**
 * Интерфейс дрона в первом экране: кнопка «Рассмотреть ближе» / «Вернуть» (motion B5),
 * подпись «Модель временная» (видна только в покое), режимы списка выносок,
 * запасной режим без сцены (статичные рендеры 3D + статичный список характеристик).
 */
import { gsap } from 'gsap';
import type { CalloutItem, CalloutsMode, DroneState, SceneApi } from './scene-contract.ts';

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
}

export function initDroneUi(reduced: boolean, t: (key: string) => string): DroneUi | null {
  const fig = document.querySelector<HTMLElement>('[data-drone-figure]');
  const root = document.querySelector<HTMLElement>('[data-scene-callouts]');
  if (!fig || !root) return null;
  const btn = fig.querySelector<HTMLButtonElement>('[data-closeup]');
  const label = btn?.querySelector<HTMLElement>('[data-closeup-label]');
  const still = fig.querySelector<HTMLImageElement>('[data-drone-still]');
  const items: CalloutItem[] = [...root.querySelectorAll<HTMLElement>('.callout')].map((el) => ({
    id: el.dataset.callout!, anchor: el.dataset.anchor!, el,
  }));
  let api: SceneApi | null = null;
  let state: DroneState = 'idle';
  let staticOpen = false;
  const heroSrc = still?.getAttribute('src') ?? '';
  const closeSrc = still?.dataset.closeSrc ?? '';

  const setMode = (mode: CalloutsMode) => {
    root.classList.toggle('is-live', mode === 'live');
    root.classList.toggle('is-static', mode === 'static');
    if (mode !== 'live') items.forEach((i) => { i.el.style.transform = ''; i.el.classList.remove('is-on'); });
  };

  const setButton = (open: boolean) => {
    if (!btn || !label) return;
    const key = open ? 'ui.closeUpBack' : 'ui.closeUp';
    label.dataset.i18n = key;
    label.textContent = t(key);
    btn.setAttribute('aria-pressed', String(open));
  };

  const setState = (s: DroneState) => {
    state = s;
    fig.dataset.state = s;
    if (s === 'failed') { fallback(); return; }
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

  return {
    items, root, setMode, setState, fallback,
    attach(a) { api = a; },
    handover() { handedOver = true; intro(); },
    reset() {
      document.documentElement.classList.remove('no-scene');
      if (staticOpen) toggleStatic(false);
      fig.classList.remove('is-reduced');
      state = 'idle';
      fig.dataset.state = 'idle';
      if (btn) btn.hidden = true;
      setMode('hidden');
    },
  };
}

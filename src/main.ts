/**
 * Клиентская точка входа: улучшения поверх готового HTML (R2).
 * Один цикл кадров — gsap.ticker (Lenis и сцена подписаны на него).
 * Сцена (src/scene/index.ts) подключается лениво по контракту src/client/scene-contract.ts;
 * без неё страница работает: постер/градиент неба, тексты, все UI-анимации, статичный рендер дрона.
 */
import './styles/main.css';
import { gsap } from 'gsap';
import { CustomEase } from 'gsap/CustomEase';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { SplitText } from 'gsap/SplitText';
import type { PreloaderEvent, SectionId } from './content/schema.ts';
import { initDisclosures } from './client/disclosure.ts';
import { initDroneUi } from './client/drone-ui.ts';
import { Emitter } from './client/emitter.ts';
import { initI18n } from './client/i18n.ts';
import { createLangTransition } from './client/lang-transition.ts';
import { CURVES } from './client/motion/eases.ts';
import { initNav } from './client/nav.ts';
import { initPointer } from './client/pointer.ts';
import { type Preloader, startPreloader } from './client/preloader.ts';
import { armReveals, flowLines, heroEntrance, initReveals } from './client/reveal.ts';
import type { SceneContext, SceneEvents, SceneModule } from './client/scene-contract.ts';
import { initScroll } from './client/scroll.ts';
import { readSiteData } from './client/site-data.ts';
import { SECTION_LAYOUT } from './shared/layout.ts';

gsap.registerPlugin(ScrollTrigger, SplitText, CustomEase);
for (const [name, path] of Object.entries(CURVES)) CustomEase.create(name, path);

const root = document.documentElement;
root.classList.add('js');
const data = readSiteData();
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const fine = matchMedia('(hover: hover) and (pointer: fine)').matches;
const live = document.querySelector<HTMLElement>('[data-live]');
const announce = (text: string) => {
  if (!live || !text) return;
  live.textContent = '';
  window.setTimeout(() => { live.textContent = text; }, 60);
};

initDisclosures();

if (data) boot();

function boot() {
  const d = data!;
  const scroll = initScroll(reduced);
  const i18n = initI18n(document, {
    transition: (swap) => langTransition(swap),
  });
  const langTransition = createLangTransition({
    reduced,
    scrollBy: (dy) => {
      if (scroll.lenis) scroll.lenis.scrollTo(scroll.lenis.animatedScroll + dy, { immediate: true, force: true });
      else window.scrollBy(0, dy);
    },
    onSwapped: () => announce(i18n.t('ui.langChanged')),
  });
  initNav();
  initPreviewExtras(scroll.scrollTo);
  // переход по якорю к строке проекта (fact70 → ter-1, BSync): строка «подсвечивается» состоянием наведения на 1,2 с
  document.addEventListener('anchor-arrive', (e) => {
    const row = (e.target as Element).closest<HTMLElement>('.project');
    if (!row) return;
    window.setTimeout(() => {
      row.classList.add('is-hover');
      window.setTimeout(() => row.classList.remove('is-hover'), 1200);
    }, reduced ? 0 : 1000);
  });

  if (d.route !== 'home') {
    armReveals();
    initReveals({ order: d.sections, reduced });
    return;
  }

  // ---------- главная ----------
  const events = new Emitter<SceneEvents>();
  const loaders = import.meta.glob<SceneModule>('./scene/index.ts');
  const loadScene = loaders['./scene/index.ts'];
  const drone = initDroneUi(reduced, (k) => i18n.t(k));
  const poster = document.querySelector<HTMLImageElement>('[data-sky-poster]');
  const pre = document.querySelector<HTMLElement>('[data-preloader]');
  const rows = document.querySelectorAll('.project').length;

  const required: PreloaderEvent[] = ['content', 'fonts', 'projects', 'scroll', ...(poster ? ['sky' as const] : [])];
  const preloader: Preloader | null = pre
    ? startPreloader({
      root: pre,
      lines: d.preloader,
      required,
      expectModel: Boolean(loadScene),
      reduced,
      repeat: root.classList.contains('repeat'),
      vars: { lang: d.lang, count: d.projectsCount },
      announce,
      label: i18n.t('ui.preloaderLabel'),
    })
    : null;
  const report = (name: PreloaderEvent, vars?: Record<string, string | number>) => preloader?.event(name, vars);

  // события загрузки — в момент, когда они случились
  report('content');
  const fontsDone = () => report('fonts');
  Promise.all([
    document.fonts?.load('300 1em Commissioner'),
    document.fonts?.load('300 italic 1em Commissioner'),
    document.fonts?.ready,
  ]).then(fontsDone, fontsDone);
  if (poster) {
    const ok = () => report('sky');
    if (poster.complete && poster.naturalWidth) ok();
    else {
      poster.addEventListener('load', ok, { once: true });
      poster.addEventListener('error', () => { poster.remove(); ok(); }, { once: true });
    }
  }
  report('projects', { count: rows });
  scroll.stop();
  report('scroll');

  armReveals();
  const handover = (preloader?.handover ?? Promise.resolve({ skipped: false })).then((h) => {
    root.classList.add('is-ready');
    drone?.handover();
    scroll.start();
    heroEntrance(reduced);
    initReveals({ order: d.sections, reduced });
    events.emit('handover', h);
    return h;
  });

  // события страницы для сцены
  scroll.onAbort((reason) => events.emit('abort', { reason }));
  document.addEventListener('langchange', (e) => events.emit('langchange', e.detail));
  document.addEventListener('visibilitychange', () => {
    // пауза в скрытой вкладке: единый цикл кадров спит (Lenis и сцена вместе с ним)
    if (document.hidden) gsap.ticker.sleep();
    else gsap.ticker.wake();
    events.emit('visibility', { hidden: document.hidden });
  });
  let resizeT = 0;
  window.addEventListener('resize', () => {
    window.clearTimeout(resizeT);
    resizeT = window.setTimeout(() => events.emit('resize', { width: innerWidth, height: innerHeight }), 120);
  });
  initPointer({
    fine,
    onProjectHover: (x) => events.emit('projecthover', x),
    onPointer: fine ? (p) => events.emit('pointer', p) : undefined,
  });

  if (!loadScene || !drone) {
    drone?.fallback();
    return;
  }

  const sections: Partial<Record<SectionId, HTMLElement>> = {};
  for (const id of d.sections) {
    const el = document.getElementById(id);
    if (el) sections[id] = el;
  }
  let firstVisit = true;
  try { firstVisit = !sessionStorage.getItem('drone.closeup.seen'); } catch { /* песочница */ }
  const ctx: SceneContext = {
    version: 2,
    data: d,
    getLang: () => i18n.lang,
    t: (k) => i18n.t(k),
    assetUrl: (path) => d.base + path,
    canvasHost: document.querySelector<HTMLElement>('[data-scene-mount]')!,
    mountEl: document.querySelector<HTMLElement>('[data-scene-mount]')!,
    layer: document.querySelector<HTMLElement>('[data-scene-layer]')!,
    layout: {
      heroName: document.querySelector<HTMLElement>('[data-hero-name]')!,
      droneSlot: document.querySelector<HTMLElement>('[data-drone-slot]')!,
      sections,
      droneX: Object.fromEntries(Object.entries(SECTION_LAYOUT).map(([k, v]) => [k, v.droneX])) as SceneContext['layout']['droneX'],
    },
    callouts: { root: drone.root, items: drone.items, setMode: drone.setMode },
    motion: {
      reduced,
      finePointer: fine,
      firstVisit,
      openedAtTop: !location.hash && window.scrollY < 0.25 * window.innerHeight,
    },
    ticker: { add: (fn) => gsap.ticker.add(fn), remove: (fn) => gsap.ticker.remove(fn) },
    getScroll: scroll.getScroll,
    on: (type, fn) => events.on(type, fn),
    handover,
    report: {
      event: (name, vars) => report(name, vars),
      progress: (f, kb) => preloader?.progress(f, kb),
      state: (s) => {
        drone.setState(s);
        if (s === 'closeup') { try { sessionStorage.setItem('drone.closeup.seen', '1'); } catch { /* песочница */ } }
      },
      firstFrame: () => root.classList.add('scene-ready'),
    },
  };

  loadScene()
    .then((m) => m.mount(ctx))
    .then((api) => { if (api) drone.attach(api); })
    .catch((err) => {
      console.error('scene:', err);
      report('webgl_fail');
      drone.fallback();
    });
}

/** Превью-артефакт: «Все проекты» раскрываются на месте, «Авторы» — панель в подвале. */
function initPreviewExtras(scrollTo: (t: HTMLElement) => void) {
  const more = document.querySelector<HTMLButtonElement>('[data-reveal-projects]');
  more?.addEventListener('click', () => {
    const extra = [...document.querySelectorAll<HTMLElement>('.project[data-extra]')];
    extra.forEach((el) => { el.hidden = false; el.classList.add('is-in'); });
    more.closest('p')?.remove();
    if (extra[0]) {
      extra[0].querySelector<HTMLElement>('a, button')?.focus({ preventScroll: true });
      if (!reduced) gsap.fromTo(extra, { x: -24, opacity: 0 }, { x: 0, opacity: 1, duration: 0.6, ease: 'gust', stagger: 0.05, clearProps: 'transform' });
      ScrollTrigger.refresh();
    }
  });
  const credits = document.querySelector<HTMLButtonElement>('[data-disclosure="credits"]');
  credits?.addEventListener('click', () => {
    if (credits.getAttribute('aria-expanded') !== 'true') return;
    const panel = document.getElementById('credits-panel');
    if (!panel) return;
    ScrollTrigger.refresh();
    requestAnimationFrame(() => scrollTo(panel));
    panel.querySelectorAll<HTMLElement>('p, li').forEach((el) => { if (!reduced) flowLines(el, 1, false); });
  });
}

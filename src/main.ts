/**
 * Клиентская точка входа: улучшения поверх готового HTML (R2). Концепт v3.1 — лист КД: текст статичен
 * (никаких «въездов» блоков), движутся только камера и дрон в окне «Вид А» и голова линии маршрута.
 * Один цикл кадров — gsap.ticker (Lenis, сцена, линия маршрута подписаны на него).
 * Сцена (src/scene/index.ts) подключается лениво по контракту src/client/scene-contract.ts + поля v3.1
 * (src/client/sheet/view-contract.ts); без неё в окне — статичный кадр: небо, площадка, рендер дрона.
 */
import './styles/main.css';
import { gsap } from 'gsap';
import { CustomEase } from 'gsap/CustomEase';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { SplitText } from 'gsap/SplitText';
import type { PreloaderEvent, SectionId } from './content/schema.ts';
import { initDisclosures } from './client/disclosure.ts';
import { Emitter } from './client/emitter.ts';
import { initI18n } from './client/i18n.ts';
import { createLangTransition } from './client/lang-transition.ts';
import { CURVES } from './client/motion/eases.ts';
import { type Preloader, startPreloader } from './client/preloader.ts';
import { initMotionControls, readMotionPrefs } from './client/motion-prefs.ts';
import type { CalloutItem, CalloutsMode, SceneApi, SceneContext, SceneEvents, SceneModule, ShowcaseItem } from './client/scene-contract.ts';
import { initScroll } from './client/scroll.ts';
import { readSiteData } from './client/site-data.ts';
import { initLightbox } from './client/sheet/lightbox.ts';
import { initRouteLine } from './client/sheet/route-line.ts';
import { initCardSheet, initSheetState, initThemeButton } from './client/sheet/sheet-ui.ts';
import { PROJECT_SELECT_EVENT, SHEET_CHANGE_EVENT, type SceneContextV31 } from './client/sheet/view-contract.ts';
import { SHEET_IDS, type SheetId } from './shared/flight.ts';
import { SECTION_LAYOUT } from './shared/layout.ts';

gsap.registerPlugin(ScrollTrigger, SplitText, CustomEase);
for (const [name, path] of Object.entries(CURVES)) CustomEase.create(name, path);

const root = document.documentElement;
root.classList.add('js');
const data = readSiteData();
// R31: итог = система просит меньше движения И пользователь не нажал «Включить анимацию»
const motionPrefs = readMotionPrefs();
const reduced = motionPrefs.reduced;
const fine = matchMedia('(hover: hover) and (pointer: fine)').matches;
const live = document.querySelector<HTMLElement>('[data-live]');
const announce = (text: string) => {
  if (!live || !text) return;
  live.textContent = '';
  window.setTimeout(() => { live.textContent = text; }, 60);
};

initDisclosures();
initCardSheet();

if (data) boot();

function boot() {
  const d = data!;
  const scroll = initScroll(reduced);
  const i18n = initI18n(document, {
    transition: (swap) => langTransition(swap),
  });
  // мгновенный сдвиг прокрутки (Lenis знает о нём) — смена языка и палитры без прыжка страницы
  const scrollBy = (dy: number) => {
    if (scroll.lenis) scroll.lenis.scrollTo(scroll.lenis.animatedScroll + dy, { immediate: true, force: true });
    else window.scrollBy(0, dy);
  };
  const langTransition = createLangTransition({
    reduced,
    scrollBy,
    onSwapped: () => announce(i18n.t('ui.langChanged')),
  });
  const t = (k: string) => i18n.t(k);
  const headerH = () => document.querySelector<HTMLElement>('.stamp-header')?.getBoundingClientRect().bottom ?? 0;
  initThemeButton(t, announce, { scrollBy, top: () => Math.max(0, headerH()) });
  initPreviewCredits(scroll.scrollTo);
  if (d.route !== 'home') return;

  // ---------- главная ----------
  // v7 (заявка сцены, docs/requests/scene.md): событие 'projectselect' — выбранная строка перечня проектов
  type PageEvents = SceneEvents & { projectselect: { slug: string | null } };
  const events = new Emitter<PageEvents>();
  const loaders = import.meta.glob<SceneModule>('./scene/index.ts');
  const loadScene = loaders['./scene/index.ts'];
  const view = document.querySelector<HTMLElement>('[data-view-col]');
  const win = document.querySelector<HTMLElement>('[data-scene-view]')!;
  const poster = document.querySelector<HTMLImageElement>('[data-sky-poster]');
  const pre = document.querySelector<HTMLElement>('[data-preloader]');
  const rows = document.querySelectorAll('[data-project]').length;

  const sheet = initSheetState({ t, getScroll: scroll.getScroll });
  gsap.ticker.add(() => sheet.tick());
  let measureT = 0;
  const remeasure = () => { window.clearTimeout(measureT); measureT = window.setTimeout(() => { sheet.measure(); ScrollTrigger.refresh(); }, 120); };
  new ResizeObserver(remeasure).observe(document.body);
  document.addEventListener('langchange', remeasure);
  initRouteLine({ reduced, ticker: gsap.ticker });
  initLightbox({ t, onOpen: () => scroll.stop(), onClose: () => scroll.start() });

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
  const assetUrl = (path: string) => d.base + path;

  // R31: «Включить анимацию» / «Пауза анимации»
  let sceneApi: SceneApi | null = null;
  let paused = motionPrefs.paused && !reduced;
  let remount: (() => void) | null = null;
  initMotionControls({
    prefs: motionPrefs,
    t,
    onEnable: () => {
      if (sceneApi?.enableMotion) void sceneApi.enableMotion();
      else remount?.();
    },
    onPause: (p) => {
      paused = p;
      events.emit('motionpause', { paused: p });
      if (sceneApi?.setPaused) sceneApi.setPaused(p);
      else root.classList.toggle('scene-frozen', p);
    },
    onResume: () => {
      if (paused) { paused = false; root.classList.remove('scene-frozen'); events.emit('motionpause', { paused: false }); }
      remount?.();
    },
  });
  if (paused) root.classList.add('scene-frozen');

  // события загрузки — в момент, когда они случились
  report('content');
  const fontsDone = () => report('fonts');
  Promise.all([
    document.fonts?.load('1em "OpenGost Type B"'),
    document.fonts?.load('1em "OpenGost Type A"'),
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

  const handover = (preloader?.handover ?? Promise.resolve({ skipped: false })).then((h) => {
    root.classList.add('is-ready');
    scroll.start();
    sheet.measure();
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
  if (fine) {
    window.addEventListener('pointermove', (e) => events.emit('pointer', { x: (e.clientX / innerWidth) * 2 - 1, y: (e.clientY / innerHeight) * 2 - 1 }), { passive: true });
  }

  // проекты: строка перечня → модель в окне (контракт v3: showcase.items со stage = окно)
  const showcaseItems: ShowcaseItem[] = (d.showcase ?? []).map((m) => {
    const el = document.getElementById(`project-${m.slug}`) ?? win;
    const on = () => sheet.active() && sheet.selected() === m.slug;
    return {
      slug: m.slug,
      el,
      frame: win,
      stage: win,
      side: 1,
      model: m.model ? { url: assetUrl(m.model), temporary: m.temporary } : null,
      progress: () => (on() ? 0.5 : 0),
      enter: () => (on() ? 1 : 0),
      visible: on,
      label: () => i18n.t(`project.${m.slug}.shortTitle`),
    };
  });
  let shownSlug: string | null = null;
  const syncShowcase = () => {
    const now = sheet.active() ? sheet.selected() : null;
    if (now === shownSlug) return;
    if (shownSlug) events.emit('showcase', { slug: shownSlug, active: false });
    shownSlug = now;
    if (now) events.emit('showcase', { slug: now, active: true });
  };
  type ApiV7 = SceneApi & { showProject?(slug: string | null): void };
  document.addEventListener(PROJECT_SELECT_EVENT, () => {
    const slug = sheet.selected();
    events.emit('projectselect', { slug });
    (sceneApi as ApiV7 | null)?.showProject?.(slug);
    syncShowcase();
  });
  document.addEventListener(SHEET_CHANGE_EVENT, syncShowcase);

  const stillOf = (slug: string) => document.querySelector<HTMLElement>(`[data-project-still="${CSS.escape(slug)}"]`);
  const setModelState = (slug: string, state: string) => {
    document.getElementById(`project-${slug}`)?.setAttribute('data-model-state', state);
    const still = stillOf(slug);
    if (!still) return;
    still.classList.toggle('is-fallback', state === 'failed');
    // статичный рендер вместо модели (телефон без моделей, модель не загрузилась): грузим только сейчас
    if (state === 'failed' && still instanceof HTMLImageElement && !still.src && still.dataset.src) {
      if (still.dataset.srcset) still.srcset = still.dataset.srcset;
      still.src = still.dataset.src;
    }
  };
  /** v7: область модели в окне (px окна браузера) — статичный рендер встаёт ровно туда, где была бы модель */
  const placeStill = (slug: string, rect: { left: number; top: number; width: number; height: number } | null) => {
    const still = stillOf(slug);
    if (!still) return;
    if (!rect) { still.style.removeProperty('left'); still.style.removeProperty('top'); still.style.removeProperty('width'); still.style.removeProperty('height'); still.style.removeProperty('transform'); return; }
    const w = win.getBoundingClientRect();
    Object.assign(still.style, {
      left: `${rect.left - w.left}px`, top: `${rect.top - w.top}px`, width: `${rect.width}px`, height: `${rect.height}px`, transform: 'none',
    });
  };

  if (!loadScene) {
    report('webgl_fail');
    return;
  }
  // тики сцены через обёртку: пауза без setPaused сцены просто не вызывает их
  const wrapped = new Map<(t: number, dt: number, f: number) => void, (t: number, dt: number, f: number) => void>();
  const frozen = () => paused && !sceneApi?.setPaused;

  const sections: Partial<Record<SectionId, HTMLElement>> = {};
  for (const id of d.sections) {
    const el = document.getElementById(id);
    if (el) sections[id] = el;
  }
  const sheets: Partial<Record<SheetId, HTMLElement>> = {};
  for (const id of SHEET_IDS) {
    const el = document.getElementById(id);
    if (el) sheets[id] = el;
  }
  const calloutsRoot = win.querySelector<HTMLElement>('[data-scene-callouts]')!;
  const callouts: CalloutItem[] = [...calloutsRoot.querySelectorAll<HTMLElement>('[data-callout]')].map((el) => ({ id: el.dataset.callout!, anchor: el.dataset.anchor!, el }));
  const setCallouts = (mode: CalloutsMode) => {
    calloutsRoot.classList.toggle('visually-hidden', mode === 'hidden');
    calloutsRoot.classList.toggle('is-live', mode === 'live');
    calloutsRoot.classList.toggle('is-static', mode === 'static');
  };
  const sceneFailed = () => {
    view?.classList.remove('has-scene');
    root.classList.remove('scene-ready');
  };

  const ctx: SceneContext & SceneContextV31 = {
    version: 4,
    data: d,
    getLang: () => i18n.lang,
    t,
    assetUrl,
    canvasHost: win.querySelector<HTMLElement>('[data-scene-mount]')!,
    mountEl: win.querySelector<HTMLElement>('[data-scene-mount]')!,
    layer: win.querySelector<HTMLElement>('[data-scene-layer]')!,
    layout: {
      heroName: document.querySelector<HTMLElement>('[data-hero-name]') ?? win,
      droneSlot: win.querySelector<HTMLElement>('[data-drone-slot]')!,
      sections,
      droneX: Object.fromEntries(Object.entries(SECTION_LAYOUT).map(([k, v]) => [k, v.droneX])) as SceneContext['layout']['droneX'],
      // текст никогда не заходит в окно — обходить сцене нечего
      plates: [],
      droneStations: {},
      view: win,
      sheets,
    },
    showcase: { items: showcaseItems },
    callouts: { root: calloutsRoot, items: callouts, setMode: setCallouts },
    motion: {
      reduced,
      systemReduced: motionPrefs.systemReduced,
      paused,
      finePointer: fine,
      firstVisit: true,
      openedAtTop: !location.hash && window.scrollY < 0.25 * window.innerHeight,
    },
    ticker: {
      add: (fn) => {
        const w = (time: number, dt: number, f: number) => { if (!frozen()) fn(time, dt, f); };
        wrapped.set(fn, w);
        gsap.ticker.add(w);
      },
      remove: (fn) => {
        const w = wrapped.get(fn);
        if (w) { gsap.ticker.remove(w); wrapped.delete(fn); }
      },
    },
    getScroll: scroll.getScroll,
    on: (type, fn) => events.on(type, fn),
    handover,
    flight: { progress: sheet.progress, sheet: sheet.sheet },
    projects: { selected: sheet.selected, active: sheet.active },
    report: {
      event: (name, vars) => report(name, vars),
      progress: (f, kb) => preloader?.progress(f, kb),
      state: (s) => { if (s === 'failed') sceneFailed(); },
      firstFrame: () => { root.classList.add('scene-ready'); view?.classList.add('has-scene'); },
      exhibit: (slug, state) => setModelState(slug, state),
      modelRect: (target, rect) => { if (target !== 'drone') placeStill(target, rect); },
    },
  };

  const mount = (c: SceneContext) => loadScene()
    .then((m) => m.mount(c))
    .then((api) => {
      if (!api) return;
      sceneApi = api;
      if (api.setPaused) { root.classList.remove('scene-frozen'); if (paused) api.setPaused(true); }
    })
    .catch((err) => {
      console.error('scene:', err);
      report('webgl_fail');
      sceneFailed();
    });
  void mount(ctx);
  // «Включить анимацию», а сцена в статичном режиме без enableMotion: запустить её заново без reduced
  remount = () => {
    sceneApi?.destroy?.();
    sceneApi = null;
    sceneFailed();
    void mount({ ...ctx, motion: { ...ctx.motion, reduced: false, paused: false } } as SceneContext);
  };
}

/** Превью-артефакт: «Авторы» — панель в подвале. */
function initPreviewCredits(scrollTo: (t: HTMLElement) => void) {
  const credits = document.querySelector<HTMLButtonElement>('[data-disclosure="credits"]');
  credits?.addEventListener('click', () => {
    if (credits.getAttribute('aria-expanded') !== 'true') return;
    const panel = document.getElementById('credits-panel');
    if (!panel) return;
    ScrollTrigger.refresh();
    requestAnimationFrame(() => scrollTo(panel));
  });
}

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
import { initMotionControls, readMotionPrefs } from './client/motion-prefs.ts';
import type { SceneApi, SceneContext, SceneEvents, SceneModule } from './client/scene-contract.ts';
import { SKILLS_ORBIT_QUERY, initLower } from './client/lower.ts';
import { initShowcase } from './client/showcase.ts';
import { initScroll } from './client/scroll.ts';
import { type ClimbScroller, initClimb, pinToBottom } from './client/climb.ts';
import { readSiteData } from './client/site-data.ts';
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

if (data) boot();

function boot() {
  const d = data!;
  const home = d.route === 'home';
  const scroll = initScroll(reduced, home);
  // v3.2: главная — снизу вверх; старт у спавна, «вниз» поднимает
  let unpin = () => {};
  if (home) {
    const docLimit = () => Math.max(0, document.documentElement.scrollHeight - innerHeight);
    const scroller: ClimbScroller = {
      y: () => (scroll.lenis ? scroll.lenis.targetScroll : window.scrollY),
      limit: () => (scroll.lenis ? Math.max(scroll.lenis.limit, 0) : docLimit()),
      to: (y, immediate = false) => {
        if (scroll.lenis) {
          if (immediate) { scroll.lenis.resize(); window.scrollTo(0, Math.min(y, docLimit())); }
          scroll.lenis.scrollTo(Math.min(y, docLimit()), { immediate, force: true, lerp: immediate ? undefined : 0.12 });
        } else window.scrollTo({ top: Math.min(y, docLimit()), behavior: 'auto' });
      },
    };
    initClimb({ scroller, invertWheel: !scroll.lenis });
    unpin = pinToBottom(scroller);
  }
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
  const assetUrl = (path: string) => d.base + path;

  // витрина проектов (R29): прогресс секций для сцены и CSS, состояние моделей
  const showcase = initShowcase({
    models: d.showcase ?? [],
    assetUrl,
    onActive: (slug, active) => events.emit('showcase', { slug, active }),
    t: (k) => i18n.t(k),
  });

  // R31: «Включить анимацию» / «Пауза анимации»
  let sceneApi: SceneApi | null = null;
  // С-ФС29: наведение на узел орбиты навыков — дрон «смотрит» на него (метод сцены или событие)
  const droneLook = (p: { x: number; y: number } | null) => {
    if (sceneApi?.lookAt && sceneApi.lookAway) { if (p) sceneApi.lookAt(p.x, p.y); else sceneApi.lookAway(); }
    else events.emit('dronelook', p);
  };
  let paused = motionPrefs.paused && !reduced;
  let remount: (() => void) | null = null;
  initMotionControls({
    prefs: motionPrefs,
    t: (k) => i18n.t(k),
    onEnable: () => {
      if (sceneApi?.enableMotion) void sceneApi.enableMotion();
      else remount?.();
    },
    onPause: (p) => {
      paused = p;
      events.emit('motionpause', { paused: p });
      if (sceneApi?.setPaused) sceneApi.setPaused(p);
      // сцена без setPaused: её тики не вызываются (кадр замирает), витрина — на запасных кадрах
      else { root.classList.toggle('scene-frozen', p); if (p) showcase.useStills(); }
    },
    // С-ФС33: сцена ушла в статику по низкому fps (scene:lowfps) → «Продолжить анимацию»: перезапуск сцены
    // (setPaused погашенной сцены ничего не делает); сцена сама поймёт, что это повтор, и больше не выключится
    onResume: () => {
      if (paused) { paused = false; root.classList.remove('scene-frozen'); events.emit('motionpause', { paused: false }); }
      remount?.();
    },
  });
  if (paused) { root.classList.add('scene-frozen'); showcase.useStills(); }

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
    window.setTimeout(unpin, 1500); // раскладка устоялась — дальше прокруткой управляет пользователь
    heroEntrance(reduced);
    // нижние секции (R41): до initReveals — орбиты и маршрут сами ведут свои бирки и карточки
    initLower({ reduced, fine, look: droneLook });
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
    showcase.useStills(); // N6: сцены нет — запасные кадры витрины нужны (грузятся лениво, по мере прокрутки)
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
  let firstVisit = true;
  try { firstVisit = !sessionStorage.getItem('drone.closeup.seen'); } catch { /* песочница */ }
  const ctx: SceneContext = {
    version: 4,
    data: d,
    getLang: () => i18n.lang,
    t: (k) => i18n.t(k),
    assetUrl,
    canvasHost: document.querySelector<HTMLElement>('[data-scene-mount]')!,
    mountEl: document.querySelector<HTMLElement>('[data-scene-mount]')!,
    layer: document.querySelector<HTMLElement>('[data-scene-layer]')!,
    layout: {
      heroName: document.querySelector<HTMLElement>('[data-hero-name]')!,
      droneSlot: document.querySelector<HTMLElement>('[data-drone-slot]')!,
      sections,
      droneX: Object.fromEntries(Object.entries(SECTION_LAYOUT).map(([k, v]) => [k, v.droneX])) as SceneContext['layout']['droneX'],
      // v4: плашки текста — дрон их обходит (сцена меряет rect в тике; набор плашек на странице постоянен).
      // Орбиты навыков: бирки вокруг дрона — не плашка для обхода (станция в центре, С-ФС27); на узком экране —
      // и кнопки героя (С-ФС25), чтобы дрон в покое не вставал на них.
      plates: platesForScene(),
      // v6 (С-ФС27): станция дрона в навыках — центр орбит (слот в липком кадре; в режиме списка — в мини-приборе)
      droneStations: stationsForScene(),
    },
    showcase: { items: showcase.items },
    callouts: { root: drone.root, items: drone.items, setMode: drone.setMode },
    motion: {
      reduced,
      systemReduced: motionPrefs.systemReduced,
      paused,
      finePointer: fine,
      firstVisit,
      // v3.2: «открыли у начала пути» — у спавна, внизу страницы (имя поля — из контракта v3)
      openedAtTop: !location.hash && Math.max(0, document.documentElement.scrollHeight - innerHeight) - window.scrollY < 0.25 * window.innerHeight,
    },
    ticker: {
      add: (fn) => {
        const w = (t: number, dt: number, f: number) => { if (!frozen()) fn(t, dt, f); };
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
    report: {
      event: (name, vars) => report(name, vars),
      progress: (f, kb) => preloader?.progress(f, kb),
      state: (s) => {
        drone.setState(s);
        if (s === 'closeup') { try { sessionStorage.setItem('drone.closeup.seen', '1'); } catch { /* песочница */ } }
      },
      firstFrame: () => root.classList.add('scene-ready'),
      exhibit: (slug, state) => showcase.setState(slug, state),
      // v4 (С-ФС11): габарит дрона на крупном плане → кнопка «Вернуть» вне его
      modelRect: (target, rect) => { if (target === 'drone') drone.setModelRect(rect); },
      // v5 (N2): «чей кадр» — на экране только плашка этого проекта, и не у самого стыка
      showcaseTurn: (_slug, index) => showcase.setTurn(index),
    },
  };

  const mount = (c: SceneContext) => loadScene()
    .then((m) => m.mount(c))
    .then((api) => {
      if (!api) return;
      sceneApi = api;
      drone.attach(api);
      if (api.setPaused) { root.classList.remove('scene-frozen'); if (paused) api.setPaused(true); }
    })
    .catch((err) => {
      console.error('scene:', err);
      report('webgl_fail');
      drone.fallback();
      showcase.releaseFocus();
      showcase.useStills();
    });
  void mount(ctx);
  // «Включить анимацию», а сцена в статичном режиме без enableMotion: запустить её заново без reduced
  remount = () => {
    sceneApi?.destroy?.();
    sceneApi = null;
    drone.reset();
    void mount({ ...ctx, motion: { ...ctx.motion, reduced: false, paused: false } });
  };
}

function platesForScene(): HTMLElement[] {
  const orbit = matchMedia(SKILLS_ORBIT_QUERY).matches;
  const plates = [...document.querySelectorAll<HTMLElement>('[data-plate]')]
    .filter((el) => !(orbit && el.classList.contains('skills-orbit__groups')));
  const caption = document.querySelector<HTMLElement>('[data-drone-caption]');
  if (caption && matchMedia('(max-width: 1023.98px)').matches) plates.push(caption);
  return plates;
}

function stationsForScene(): SceneContext['layout']['droneStations'] {
  const skills = document.querySelector<HTMLElement>('[data-drone-station="skills"]');
  return skills ? { skills } : {};
}

/** Превью-артефакт: «Авторы» — панель в подвале (все проекты — компактный индекс на главной). */
function initPreviewExtras(scrollTo: (t: HTMLElement) => void) {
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

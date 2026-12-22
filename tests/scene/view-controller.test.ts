// @vitest-environment happy-dom
/**
 * Окно «Вид А» целиком, кроме WebGL: настоящий контроллер, настоящий мир (ViewWorld: камеры, дрон из drone.glb,
 * модель проекта), рендер — заглушка. Проверяет: рисуем только в окне; дрон после загрузки виден на всех блоках;
 * высота растёт с прокруткой; нет разлёта, подписей частей, кнопки и автокрупного плана; прокрутку не трогаем.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import droneConfig from '../../content/drone.config.json';
import type { DroneState, SceneApi, SceneContext, SceneEvents } from '../../src/client/scene-contract.ts';
import { altitudeAt, MODEL_GAP_PX, overlapsWithGap, REDUCED_ALT, reservedZones } from '../../src/scene/core/flight.ts';
import { PALETTES } from '../../src/scene/core/sky-mode.ts';
import { mountView, type ViewController } from '../../src/scene/view-controller.ts';
import type { ViewStageLike, ViewStageOpts } from '../../src/scene/webgl/view-stage.ts';
import { type ViewPose, ViewWorld } from '../../src/scene/webgl/view-world.ts';
import { projectModelJson } from './helpers/project-model.ts';

const glb = readFileSync(join(import.meta.dirname, '../../assets/models/drone.glb'));
const projectText = JSON.stringify(projectModelJson({ explode: false }));
const VH = 900;
const VW = 1440;

class FakeStage implements ViewStageLike {
  readonly canvas = document.createElement('canvas');
  readonly world = new ViewWorld();
  readonly viewport = { x: 0, y: 0, w: 1, h: 1 };
  isFailed = false;
  sizes: Array<[number, number, number]> = [];
  renders: ViewPose[] = [];
  palettes = 0;
  constructor(o: ViewStageOpts) {
    o.host.appendChild(this.canvas);
  }
  setSize(w: number, h: number, dpr: number) {
    this.sizes.push([w, h, dpr]);
    this.viewport.w = Math.round(w);
    this.viewport.h = Math.round(h);
  }
  setPalette(p: Parameters<ViewWorld['setPalette']>[0]) {
    this.palettes++;
    this.world.setPalette(p);
  }
  precompile() {}
  render(pose: ViewPose) {
    this.world.apply(pose);
    this.renders.push(pose);
  }
  destroy() {
    this.canvas.remove();
  }
}

const rect = (left: number, top: number, width: number, height: number) =>
  ({ left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON() {} }) as DOMRect;

interface Env {
  ctx: SceneContext;
  view: HTMLElement;
  mountEl: HTMLElement;
  log: { events: string[]; states: DroneState[]; exhibits: string[]; firstFrame: number; regions: Array<[string, unknown]> };
  run(secs: number, each?: () => void): void;
  emit<K extends keyof SceneEvents>(type: K, d: SceneEvents[K]): void;
  setScroll(y: number): void;
  setProgress(p: number | null): void;
}

function makeEnv(o: { win?: [number, number]; withProjects?: boolean; reduced?: boolean; progress?: boolean } = {}): Env {
  const [ww, wh] = o.win ?? [600, 570];
  const ticks: Array<(t: number, d: number, f: number) => void> = [];
  const listeners = new Map<string, Set<(d: unknown) => void>>();
  const log: Env['log'] = { events: [], states: [], exhibits: [], firstFrame: 0, regions: [] };
  let scrollY = 0;
  let progress: number | null = null;
  const limit = 9000;
  // листы: Кто 0–1400, Образование 1400–4200, Опыт 4200–5200, Проекты 5200–8400, Подвал 8400–9900
  const sheetTops: Array<[string, number, number]> = [['hero', 0, 1400], ['education', 1400, 4200], ['experience', 4200, 5200], ['projects', 5200, 8400], ['contacts', 8400, 9900]];
  const sheets: Record<string, HTMLElement> = {};
  for (const [id, top, bottom] of sheetTops) {
    const el = document.createElement('section');
    el.dataset.sheetBlock = id;
    el.getBoundingClientRect = () => rect(0, top - scrollY, 800, bottom - top);
    document.body.appendChild(el);
    sheets[id] = el;
  }
  const view = document.createElement('figure');
  view.dataset.sceneView = '';
  // окно sticky: колонка 7–12, верх под шапкой
  view.getBoundingClientRect = () => rect(780, 96, ww, wh);
  const mountEl = document.createElement('div');
  mountEl.dataset.sceneMount = '';
  mountEl.getBoundingClientRect = () => rect(780, 96, ww, wh);
  const layer = document.createElement('div');
  view.append(mountEl, layer);
  document.body.appendChild(view);
  const items = droneConfig.callouts.map((c) => ({ id: String(c.anchor).replace(/^anchor_/, ''), anchor: String(c.anchor), el: document.createElement('div') }));
  const projects = o.withProjects === false ? [] : [
    { slug: 'ter-1', model: 'assets/models/ter-1.gltf.json', temporary: true },
    { slug: 'bsync-firmware', model: 'assets/models/bsync.gltf.json', temporary: true },
  ];
  const ctx: SceneContext = {
    version: 4,
    data: {
      lang: 'ru', route: 'home', base: '/', siteUrl: 'http://localhost', preview: false,
      dict: { ru: {}, en: {} } as never,
      drone: droneConfig as never,
      background: { mode: 'procedural', poster: 'assets/images/sky/sky-1920.webp', note: { ru: 'x', en: 'x' } },
      sections: ['hero', 'projects', 'experience', 'education', 'contacts'], preloader: {}, projectsCount: 2,
      showcase: projects,
    } as never,
    getLang: () => 'ru',
    t: (k) => k,
    assetUrl: (p) => `http://localhost/${p}`,
    canvasHost: mountEl,
    mountEl,
    layer,
    layout: {
      heroName: document.createElement('div'),
      droneSlot: document.createElement('div'),
      sections: {},
      droneX: { hero: 0, fact70: 1, projects: 1, skills: -1, experience: 1, education: -1, contacts: 0 },
      plates: [],
      view,
      sheets: sheets as never,
    },
    callouts: { root: document.createElement('dl'), items, setMode: (m) => log.events.push(`callouts:${m}`) },
    motion: { reduced: Boolean(o.reduced), systemReduced: Boolean(o.reduced), finePointer: true, firstVisit: true, openedAtTop: true },
    ticker: { add: (fn) => ticks.push(fn), remove: (fn) => ticks.splice(ticks.indexOf(fn), 1) },
    getScroll: () => ({ y: scrollY, velocity: 0, direction: 0, limit }),
    on: <K extends keyof SceneEvents>(type: K, fn: (d: SceneEvents[K]) => void) => {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type)!.add(fn as (d: unknown) => void);
      return () => listeners.get(type)!.delete(fn as (d: unknown) => void);
    },
    handover: Promise.resolve({ skipped: false }),
    report: {
      event: (n) => log.events.push(n),
      progress: () => {},
      state: (s) => log.states.push(s),
      firstFrame: () => { log.firstFrame++; },
      exhibit: (slug, s) => log.exhibits.push(`${slug}:${s}`),
      modelRect: (t, r) => log.regions.push([t, r]),
    },
  };
  if (o.progress) ctx.flight = { progress: () => progress ?? 0 };
  let time = 0;
  const run = (secs: number, each?: () => void) => {
    const n = Math.round(secs * 60);
    for (let i = 0; i < n; i++) {
      time += 1 / 60;
      [...ticks].forEach((fn) => fn(time, 1000 / 60, i));
      each?.();
    }
  };
  const emit = <K extends keyof SceneEvents>(type: K, d: SceneEvents[K]) => listeners.get(type)?.forEach((fn) => fn(d));
  return { ctx, view, mountEl, log, run, emit, setScroll: (y) => { scrollY = y; vi.stubGlobal('scrollY', y); }, setProgress: (p) => { progress = p; } };
}

async function boot(o: Parameters<typeof makeEnv>[0] & { profile?: 'desktop' | 'lite'; frames?: boolean } = {}) {
  const env = makeEnv(o);
  let stage: FakeStage | null = null;
  let ctrl: ViewController | null = null;
  const api = (await mountView(env.ctx, env.view, {
    createStage: (s) => (stage = new FakeStage(s)),
    onController: (c) => { ctrl = c; },
    profile: o.profile ?? 'desktop',
    frames: o.frames,
  })) as SceneApi;
  for (let i = 0; i < 300 && !env.log.events.includes('model') && !env.log.events.includes('model_fail'); i++) await new Promise((r) => setTimeout(r, 10));
  await Promise.resolve();
  return { ...env, api, stage: stage! as FakeStage, ctrl: ctrl! as ViewController };
}

const last = (s: FakeStage) => s.renders[s.renders.length - 1]!;

beforeAll(() => {
  vi.stubGlobal('innerWidth', VW);
  vi.stubGlobal('innerHeight', VH);
  vi.stubGlobal('fetch', async (u: string) => {
    if (String(u).includes('drone.glb')) return new Response(glb, { headers: { 'Content-Length': String(glb.length) } });
    return new Response(projectText, { headers: { 'Content-Type': 'application/json' } });
  });
});
afterEach(() => {
  document.body.innerHTML = '';
  document.documentElement.className = '';
  document.documentElement.removeAttribute('data-sky');
});

describe('окно «Вид А»: рисуем только в окне (О3)', () => {
  it('холст — внутри окна ([data-scene-mount]), буфер и viewport — по прямоугольнику окна', async () => {
    const { stage, view, mountEl, run, log } = await boot();
    expect(view.contains(stage.canvas)).toBe(true);
    expect(stage.canvas.parentElement).toBe(mountEl);
    run(0.6);
    expect(stage.sizes[0]!.slice(0, 2)).toEqual([600, 570]);
    expect(stage.viewport).toMatchObject({ w: 600, h: 570 });
    expect(stage.sizes[0]![2]).toBeLessThanOrEqual(1.5);
    expect(last(stage).W).toBe(600);
    expect(last(stage).H).toBe(570);
    // выноски сцены — тоже в окне, ничего в document.body вне окна
    expect(view.querySelector('[data-scene-leaders]')).not.toBeNull();
    expect(log.events).toContain('callouts:hidden');
    expect(log.firstFrame).toBe(1);
  });

  it('окно поменяло размер — буфер следом (телефон: полоса 390 × 200)', async () => {
    const env = await boot({ win: [390, 200], profile: 'lite' });
    env.run(0.1);
    expect(env.stage.sizes.at(-1)!.slice(0, 2)).toEqual([390, 200]);
    expect(env.stage.sizes.at(-1)![2]).toBeLessThanOrEqual(1.25);
  });

  it('окно вне экрана — кадры не рисуются', async () => {
    const env = await boot();
    env.run(0.2);
    const n = env.stage.renders.length;
    env.view.getBoundingClientRect = () => rect(780, -2000, 600, 570);
    env.mountEl.getBoundingClientRect = () => rect(780, -2000, 600, 570);
    env.run(0.5);
    expect(env.stage.renders.length).toBe(n);
  });
});

describe('взлёт по прокрутке (R47) и дрон всегда в кадре (О5)', () => {
  it('дрон загружен — стоит на «H»; после передачи — один взлёт, без автокрупного плана', async () => {
    const { stage, run, log, ctrl } = await boot();
    run(0.05);
    const d0 = last(stage).drone;
    expect(d0.visible).toBe(true);
    // ещё не взлетел или только начал: висит не выше площадки + 1,2 м
    expect(stage.world.drone.root.position.y).toBeLessThanOrEqual(1.25);
    run(3);
    expect(last(stage).drone.lift).toBe(1);
    expect(stage.world.drone.root.position.y).toBeGreaterThan(1.1);
    expect(log.states).toEqual(['flyin', 'rest']);
    expect(log.events.filter((e) => e === 'fly_in')).toHaveLength(1);
    expect(log.states).not.toContain('closeup');
    expect(ctrl.lastFrame?.droneRect).not.toBeNull();
  });

  it.each([[600, 570, 'desktop'], [820, 780, 'desktop'], [390, 200, 'lite']] as const)('до взлёта дрон стоит на «H» в кадре %i × %i', async (ww, wh, profile) => {
    const env = makeEnv({ win: [ww, wh] });
    // передача прелоадера ещё не случилась — дрон стоит
    env.ctx.handover = new Promise(() => {});
    let ctrl: ViewController | null = null;
    let stage: FakeStage | null = null;
    await mountView(env.ctx, env.view, { createStage: (s) => (stage = new FakeStage(s)), onController: (c) => { ctrl = c; }, profile });
    for (let i = 0; i < 300 && !env.log.events.includes('model'); i++) await new Promise((r) => setTimeout(r, 10));
    env.run(0.5);
    const f = (ctrl as unknown as ViewController).lastFrame!;
    expect(f.pose.drone.lift).toBe(0);
    const w = (stage as unknown as FakeStage).world;
    // стоит на земле, над площадкой «H»
    const p = w.drone.root.position;
    expect(p.y).toBeGreaterThan(0);
    expect(p.y).toBeLessThan(0.6);
    expect(Math.hypot(p.x - w.pad.x, p.z - w.pad.z)).toBeLessThan(0.05);
    const r = f.droneRect!;
    expect(r.top).toBeGreaterThanOrEqual(-2);
    expect(r.bottom).toBeLessThanOrEqual(wh + 2);
    expect(r.left).toBeGreaterThanOrEqual(-2);
    expect(r.right).toBeLessThanOrEqual(ww + 2);
    // не под подписью высоты и кнопками движения (ФС-С33)
    for (const z of reservedZones(ww, wh)) expect(overlapsWithGap(r, z, 0)).toBe(false);
    expect(env.log.states).toEqual([]);
  });

  it.each([[600, 570, 'desktop'], [820, 780, 'desktop'], [390, 200, 'lite']] as const)('на всех блоках дрон в окне %i × %i (проекция настоящей камеры), масштаб не из нуля', async (ww, wh, profile) => {
    const env = await boot({ win: [ww, wh], profile });
    env.run(3);
    const ys = Array.from({ length: 46 }, (_, i) => i * 200);
    for (const y of ys) {
      env.setScroll(y);
      env.run(1.2);
      const f = env.ctrl.lastFrame!;
      expect(f.pose.drone.visible).toBe(true);
      expect(f.pose.drone.scale).toBeGreaterThanOrEqual(0.4 - 1e-6);
      const r = f.droneRect!;
      expect(r).not.toBeNull();
      expect(r.left).toBeGreaterThanOrEqual(-2);
      expect(r.top).toBeGreaterThanOrEqual(-2);
      expect(r.right).toBeLessThanOrEqual(ww + 2);
      expect(r.bottom).toBeLessThanOrEqual(wh + 2);
      expect(r.right - r.left).toBeGreaterThan(30);
      for (const z of reservedZones(ww, wh)) expect(overlapsWithGap(r, z, 0)).toBe(false);
    }
  });

  it('высота камеры монотонно растёт по прокрутке, пружина без перелёта', async () => {
    const env = await boot();
    env.run(3);
    let prev = 0;
    for (let y = 0; y <= 9000; y += 150) {
      env.setScroll(y);
      env.run(0.1, () => {
        const a = env.ctrl.lastFrame!.pose.alt;
        expect(a).toBeGreaterThanOrEqual(prev - 1e-6);
        prev = a;
      });
    }
    env.run(3);
    expect(env.ctrl.lastFrame!.pose.alt).toBeCloseTo(2000, 0);
    // туман — только в облачном слое
    env.setScroll(4250 - 450 + 500);
    env.run(3);
    expect(env.ctrl.lastFrame!.pose.mist).toBeGreaterThan(0.2);
  });

  it('прогресс страницы (ctx.flight) — та же высота, что и подпись страницы', async () => {
    const env = await boot({ progress: true });
    env.run(3);
    env.setProgress(0.56);
    env.run(3);
    expect(env.ctrl.lastFrame!.pose.alt).toBeCloseTo(altitudeAt(2.5), 0);
  });

  it('прокрутку сцена не трогает и не держит (О2)', async () => {
    const spy = vi.spyOn(window, 'scrollTo');
    const spyBy = vi.spyOn(window, 'scrollBy');
    const env = await boot();
    env.run(4);
    env.api.closeUp();
    env.run(0.5);
    expect(env.log.states).toContain('closeup');
    env.setScroll(40);
    env.run(1);
    expect(env.log.states.at(-1)).toBe('rest');
    expect(spy).not.toHaveBeenCalled();
    expect(spyBy).not.toHaveBeenCalled();
  });
});

describe('проекты в окне (О3, R50): без разлёта, подписей и кнопки', () => {
  it('модель выбранного проекта в центре, дрон в углу, зазор рамок ≥ 24 px', async () => {
    const env = await boot();
    env.run(3);
    env.setScroll(6400);
    env.run(2);
    for (let i = 0; i < 100 && !env.log.exhibits.includes('ter-1:ready'); i++) {
      await new Promise((r) => setTimeout(r, 10));
      env.run(0.05);
    }
    expect(env.log.exhibits).toContain('ter-1:loading');
    expect(env.log.exhibits).toContain('ter-1:ready');
    env.run(2);
    const f = env.ctrl.lastFrame!;
    expect(f.pose.model?.slug).toBe('ter-1');
    expect(f.pose.drone.scale).toBeCloseTo(0.4, 2);
    expect(f.modelRect).not.toBeNull();
    expect(overlapsWithGap(f.modelRect!, f.droneRect!, MODEL_GAP_PX - 1)).toBe(false);
    // область для постера/подписи — странице
    expect(env.log.regions.some(([t, r]) => t === 'ter-1' && r != null)).toBe(true);
    // выбор другой строки — модель меняется плавно
    env.api.showProject?.('bsync-firmware');
    for (let i = 0; i < 100 && !env.log.exhibits.includes('bsync-firmware:ready'); i++) {
      await new Promise((r) => setTimeout(r, 10));
      env.run(0.05);
    }
    env.run(1.5);
    expect(env.ctrl.lastFrame!.pose.model?.slug).toBe('bsync-firmware');
    // уход из блока — модели нет, область снята
    env.setScroll(8900);
    env.run(2);
    expect(env.ctrl.lastFrame!.pose.model).toBeNull();
    expect(env.log.regions.at(-1)![1]).toBeNull();
  });

  it('ничего от витрины прежней сцены: нет разнесённого вида, подписей частей, HUD и кнопки', async () => {
    const env = await boot();
    env.run(3);
    env.setScroll(6400);
    env.run(2);
    expect(document.querySelector('.part-label, [data-part-label], .hud, [data-hud], .exhibit-btn, [data-explode]')).toBeNull();
    const src = ['view-controller.ts', 'webgl/view-world.ts', 'webgl/view-stage.ts', 'overlay/leaders.ts'].map((f) => readFileSync(join(import.meta.dirname, '../../src/scene', f), 'utf8')).join('\n');
    expect(src).not.toMatch(/from '\.\/(showcase-director|overlay\/part-labels|overlay\/hud|core\/choreo)/);
    expect(src).not.toMatch(/explode/i);
    // R48: без HUD-уголков, скан-линии и свечений
    expect(src).not.toMatch(/scanline|bracket|bloom|UnrealBloom/i);
  });

  it('телефон/планшет (lite): модели — постеры страницы, сразу failed', async () => {
    const env = await boot({ profile: 'lite', win: [390, 200] });
    expect(env.log.exhibits).toEqual(expect.arrayContaining(['ter-1:failed', 'bsync-firmware:failed']));
    env.run(3);
    env.setScroll(6400);
    env.run(2);
    expect(env.ctrl.lastFrame!.pose.model).toBeNull();
    expect(env.ctrl.lastFrame!.pose.drone.scale).toBeCloseTo(0.5, 2);
  });
});

describe('палитра по времени суток и reduced motion', () => {
  it('класс theme-night на <html> — плавный переход к ночи', async () => {
    const env = await boot();
    env.run(1);
    document.documentElement.classList.add('theme-night');
    await new Promise((r) => setTimeout(r, 0));
    env.run(2);
    const leaders = env.view.querySelector<SVGElement>('[data-scene-leaders]')!;
    expect(leaders.style.color.replace(/\s/g, '').toLowerCase()).toMatch(/e4edf5|228,237,245/);
    expect(env.stage.world.lightsLevel).toBeCloseTo(PALETTES.night.navLights, 2);
  });

  it('reduced motion: статичные кадры по блокам, без взлёта; рисуем только при смене', async () => {
    const env = await boot({ frames: true, reduced: true });
    env.run(1);
    expect(env.log.states).toEqual(['rest']);
    expect(env.log.events).not.toContain('fly_in');
    expect(last(env.stage).drone.lift).toBe(1);
    expect(last(env.stage).alt).toBeCloseTo(REDUCED_ALT[0]);
    const n = env.stage.renders.length;
    env.run(1);
    expect(env.stage.renders.length).toBe(n);
    env.setScroll(2500);
    env.run(0.2);
    expect(last(env.stage).alt).toBe(REDUCED_ALT[1]);
    expect(last(env.stage).drone.bob).toBe(0);
    // «Включить анимацию» — полёт без перезапуска
    await env.api.enableMotion?.();
    env.run(0.5);
    expect(env.stage.renders.length).toBeGreaterThan(n + 10);
  });
});

describe('index.mount: выбор режима по окну', () => {
  it('окно есть и reduced motion — грузится модуль окна (статичные кадры), а не статика без сцены', async () => {
    const { mount } = await import('../../src/scene/index.ts');
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.stubGlobal('WebGL2RenderingContext', class {});
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation((() => ({ getExtension: () => null })) as never);
    const env = makeEnv({ reduced: true });
    await mount(env.ctx);
    const s = (globalThis as unknown as { __scene: { status: string; reason: string; details: string; events: Array<{ details: string }> } }).__scene;
    // в Node настоящий WebGLRenderer не создаётся — но до него дошло именно окно «Вид А»
    expect(s.events.some((e) => /окно «Вид А»/.test(e.details))).toBe(true);
    expect(env.log.events).not.toContain('reduced_motion');
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.stubGlobal('innerWidth', VW);
    vi.stubGlobal('innerHeight', VH);
    vi.stubGlobal('fetch', async (u: string) => (String(u).includes('drone.glb') ? new Response(glb) : new Response(projectText)));
  });

  it('окна нет — прежний путь (статика при reduced motion)', async () => {
    const { mount } = await import('../../src/scene/index.ts');
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.stubGlobal('WebGL2RenderingContext', class {});
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation((() => ({ getExtension: () => null })) as never);
    const env = makeEnv({ reduced: true });
    env.view.remove();
    delete (env.ctx.layout as { view?: unknown }).view;
    await mount(env.ctx);
    expect(env.log.events).toContain('reduced_motion');
    expect(env.log.states).toEqual(['failed']);
    vi.restoreAllMocks();
  });
});

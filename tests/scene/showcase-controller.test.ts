// @vitest-environment happy-dom
/**
 * Витрина в настоящем контроллере (рендер — заглушка, в Node нет WebGL2): прокрутка через трек проекта →
 * загрузка модели (встроенный glTF JSON), разнесённый вид, подписи частей в DOM-слое, смена языка,
 * сопровождение дрона, затемнение неба; проект без модели и с 404 — без ошибок; отказ модели дрона
 * не гасит сцену; исключения в кадре → запасной режим с причиной.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PerspectiveCamera, Scene, Vector2, Vector3 } from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import droneConfig from '../../content/drone.config.json';
import type { ExhibitState, SceneApi, SceneContext, SceneEvents, ShowcaseItem } from '../../src/client/scene-contract.ts';
import type { SectionId } from '../../src/content/schema.ts';
import { mountFull } from '../../src/scene/controller.ts';
import { StatusBoard } from '../../src/scene/status.ts';
import { DroneRig } from '../../src/scene/webgl/drone.ts';
import type { OverlayPass, Stage } from '../../src/scene/webgl/stage.ts';
import { modelBytesCache } from '../../src/scene/webgl/load-model.ts';
import { projectModelJson } from './helpers/project-model.ts';

const W = 1440;
const H = 900;
const SECTIONS: SectionId[] = ['hero', 'fact70', 'projects', 'skills', 'experience', 'education', 'contacts'];
const glb = readFileSync(join(import.meta.dirname, '../../assets/models/drone.glb'));
const projectText = JSON.stringify(projectModelJson());

class FakeStage {
  canvas = document.createElement('canvas');
  camera = new PerspectiveCamera(35, W / H, 0.05, 200);
  scene = new Scene();
  moods: Array<[number, number]> = [];
  hazes: number[] = [];
  alts: number[] = [];
  sky = {
    flow: new Vector2(),
    size: { w: 576, h: 360 },
    setMood: (b: number, d: number) => this.moods.push([b, d]),
    setHaze: (h: number) => this.hazes.push(h),
    setAltitude: (a: number) => this.alts.push(a),
  };
  drone = new DroneRig();
  overlays: OverlayPass[] = [];
  dpr = 1;
  skyEvery = 1;
  width = W;
  height = H;
  isFailed = false;
  renders = 0;
  overlayRenders = 0;
  throwOnRender = false;
  constructor() {
    this.camera.position.set(0, 0, 5);
    this.scene.add(this.drone.root);
    this.drone.root.visible = false;
  }
  resize(w: number, h: number, dpr = 1) {
    this.width = w;
    this.height = h;
    this.dpr = dpr;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }
  setQuality() {}
  setSky() {}
  precompile() {}
  updateSkyBasis() {}
  render() {
    if (this.throwOnRender) throw new Error('boom');
    this.renders++;
    for (const p of this.overlays) if (p.active()) this.overlayRenders++;
  }
  project(p: Vector3, out: { x: number; y: number }) {
    const v = p.clone().project(this.camera);
    out.x = (v.x * 0.5 + 0.5) * this.width;
    out.y = (-v.y * 0.5 + 0.5) * this.height;
    return out;
  }
  destroy() {}
}

const rect = (left: number, top: number, width: number, height: number) =>
  ({ left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON() {} }) as DOMRect;

const TRACK_H = 1.8 * H;
const firstTop = 7 * H;

function makeEnv(opts: { droneOk?: boolean } = {}) {
  const ticks: Array<(t: number, d: number, f: number) => void> = [];
  const listeners = new Map<string, Set<(d: unknown) => void>>();
  const exhibits: Array<[string, ExhibitState]> = [];
  const states: string[] = [];
  const fetches: string[] = [];
  let scrollY = 0;
  let lang: 'ru' | 'en' = 'ru';
  // rect-заглушки считаются от этой прокрутки — window.scrollY должен совпадать (контроллер меряет по нему)
  Object.defineProperty(window, 'scrollY', { get: () => scrollY, configurable: true });
  (window as unknown as { happyDOM?: { setViewport(v: { width: number; height: number }): void } }).happyDOM?.setViewport({ width: W, height: H });
  // happy-dom считает холст нулевого размера невидимым — контроллер перестал бы рисовать
  delete (window as unknown as { IntersectionObserver?: unknown }).IntersectionObserver;
  const sections: Partial<Record<SectionId, HTMLElement>> = {};
  SECTIONS.forEach((id, i) => {
    const el = document.createElement('section');
    el.getBoundingClientRect = () => rect(0, i * H - scrollY, W, H);
    sections[id] = el;
  });
  const heroName = document.createElement('div');
  heroName.getBoundingClientRect = () => rect(W * 0.0556, H * 0.1067 - scrollY, W * 0.514, H * 0.351);
  const droneSlot = document.createElement('div');
  droneSlot.getBoundingClientRect = () => rect(W * 0.3889, H * 0.6056 - scrollY, W * 0.2222, H * 0.1222);
  const host = document.createElement('div');
  const layer = document.createElement('div');
  document.body.append(host, layer);

  const mkItem = (slug: string, i: number, model: ShowcaseItem['model']): ShowcaseItem => {
    const top = firstTop + i * TRACK_H;
    const el = document.createElement('article');
    const frame = document.createElement('div');
    const stage = document.createElement('div');
    el.append(frame);
    frame.append(stage);
    el.getBoundingClientRect = () => rect(0, top - scrollY, W, TRACK_H);
    // липкий кадр: стоит у верха окна, пока трек не кончился
    const frameTop = () => Math.min(Math.max(top - scrollY, 0), top + TRACK_H - H - scrollY);
    frame.getBoundingClientRect = () => rect(0, frameTop(), W, H);
    stage.getBoundingClientRect = () => rect(W * 0.5, frameTop() + 90, W * 0.45, H * 0.5);
    return {
      slug, el, frame, stage, side: i % 2 ? -1 : 1, model,
      progress: () => 0, enter: () => 0, visible: () => true,
    };
  };
  const items = [
    mkItem('ter-1', 0, { url: 'https://site.test/assets/models/projects/ter-1/model.gltf.json', temporary: true }),
    mkItem('bsync-firmware', 1, { url: 'https://site.test/assets/models/projects/bsync-firmware/model.glb', temporary: true }),
    mkItem('flight-controller', 2, null),
  ];

  // кэш байтов моделей (R3-4) — модульный; каждый тест со своим «сервером»
  modelBytesCache().clear();
  vi.stubGlobal('fetch', async (u: string) => {
    const url = String(u);
    fetches.push(url);
    if (url.includes('drone')) return opts.droneOk === false ? new Response('', { status: 404 }) : new Response(glb, { headers: { 'Content-Length': String(glb.length) } });
    if (url.includes('ter-1')) return new Response(projectText);
    return new Response('', { status: 404 });
  });

  const ctx: SceneContext = {
    version: 3,
    data: {
      lang: 'ru', route: 'home', base: '/', siteUrl: 'https://site.test', preview: false,
      dict: { ru: {}, en: {} } as never,
      drone: droneConfig as never,
      background: { mode: 'procedural', poster: 'assets/images/sky/sky-1920.webp', note: { ru: 'x', en: 'x' } },
      sections: SECTIONS, preloader: {}, projectsCount: 7,
    } as never,
    getLang: () => lang,
    t: (k) => k,
    assetUrl: (p) => `https://site.test/${p}`,
    canvasHost: host,
    mountEl: host,
    layer,
    layout: { heroName, droneSlot, sections, droneX: { hero: 0, fact70: 1, projects: 1, skills: -1, experience: 1, education: -1, contacts: 0 } },
    showcase: { items },
    callouts: { root: document.createElement('dl'), items: [], setMode: () => {} },
    motion: { reduced: false, systemReduced: false, finePointer: true, firstVisit: false, openedAtTop: true },
    ticker: { add: (fn) => ticks.push(fn), remove: (fn) => ticks.splice(ticks.indexOf(fn), 1) },
    getScroll: () => ({ y: scrollY, velocity: 0, direction: 0, limit: 20 * H }),
    on: <K extends keyof SceneEvents>(type: K, fn: (d: SceneEvents[K]) => void) => {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type)!.add(fn as (d: unknown) => void);
      return () => listeners.get(type)!.delete(fn as (d: unknown) => void);
    },
    handover: Promise.resolve({ skipped: false }),
    report: {
      event: () => {},
      progress: () => {},
      state: (s) => states.push(s),
      firstFrame: () => document.documentElement.classList.add('scene-ready'),
      exhibit: (slug, s) => exhibits.push([slug, s]),
    },
  };
  let time = 0;
  const run = async (secs: number) => {
    const n = Math.round(secs * 60);
    for (let i = 0; i < n; i++) {
      time += 1 / 60;
      [...ticks].forEach((fn) => fn(time, 1000 / 60, i));
      if (i % 6 === 0) await new Promise((r) => setTimeout(r, 0));
    }
  };
  const emit = <K extends keyof SceneEvents>(type: K, d: SceneEvents[K]) => listeners.get(type)?.forEach((fn) => fn(d));
  return {
    ctx, run, emit, items, exhibits, states, layer, fetches,
    setScroll: (y: number) => { scrollY = y; },
    setLang: (l: 'ru' | 'en') => { lang = l; },
    pinY: (i: number, q: number) => firstTop + i * TRACK_H + q * (TRACK_H - H),
  };
}

async function boot(opts: { droneOk?: boolean } = {}) {
  const env = makeEnv(opts);
  const stage = new FakeStage();
  const status = new StatusBoard();
  const api = (await mountFull(env.ctx, { createStage: () => stage as unknown as Stage, status })) as SceneApi;
  await env.run(0.5);
  return { ...env, stage, api, status };
}

afterEach(() => {
  document.body.innerHTML = '';
  document.documentElement.classList.remove('scene-ready');
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('витрина в контроллере', () => {
  it('N2: «чей кадр» — dataset.showcaseTurn и report.showcaseTurn меняются на стыке; HUD-таб — препятствие подписям', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const env = makeEnv();
    const turns: Array<[string, number]> = [];
    env.ctx.report.showcaseTurn = (slug, i) => turns.push([slug, i]);
    const stage = new FakeStage();
    await mountFull(env.ctx, { createStage: () => stage as unknown as Stage, status: new StatusBoard() });
    env.setScroll(env.pinY(0, 0.4));
    await env.run(1.2);
    expect(env.items[0]!.frame.dataset.showcaseTurn).toBe('current');
    expect(env.items[1]!.frame.dataset.showcaseTurn).toBe('before');
    expect(turns.at(-1)).toEqual(['ter-1', 0]);
    // подписи не на ярлыке HUD (N5): прямоугольник таба и бирок не пересекаются
    const tabG = [...env.layer.querySelectorAll<SVGGElement>('[data-hud="ter-1"] > g')].find((g) => g.querySelector('text'))!;
    const tm = /translate\(([-\d.]+) ([-\d.]+)\)/.exec(tabG.getAttribute('transform')!)!;
    const tabR = { left: Number(tm[1]), top: Number(tm[2]), right: Number(tm[1]) + Number(tabG.querySelector('rect')!.getAttribute('width')), bottom: Number(tm[2]) + 20 };
    const tags = [...env.layer.querySelectorAll<HTMLElement>('.scene-part')].filter((t) => Number(t.style.opacity) > 0.3);
    expect(tags.length).toBeGreaterThan(0);
    for (const t of tags) {
      const m = /translate3d\(([-\d.]+)px, ([-\d.]+)px/.exec(t.style.transform)!;
      const x = Number(m[1]);
      const y = Number(m[2]);
      const w = Math.max(90, t.textContent!.length * 8.4 + 26);
      const over = x < tabR.right && x + w > tabR.left && y < tabR.bottom && y + 32 > tabR.top;
      expect(over, `${t.textContent} над табом`).toBe(false);
    }
    // за стык: второй проект владеет кадром
    env.setScroll(env.pinY(1, 0.2));
    await env.run(0.5);
    expect(env.items[0]!.frame.dataset.showcaseTurn).toBe('after');
    expect(env.items[1]!.frame.dataset.showcaseTurn).toBe('current');
    expect(turns.at(-1)).toEqual(['bsync-firmware', 1]);
  });

  it('проект без модели — сразу failed (страница держит запасной кадр), без исключений', async () => {
    const { exhibits, status } = await boot();
    expect(exhibits).toContainEqual(['flight-controller', 'failed']);
    expect(status.s.status).toBe('running');
  });

  it('прокрутка через трек: загрузка → появление → разнесённый вид с подписями → сборка → уход', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const env = await boot();
    const { run, setScroll, pinY, stage, exhibits, layer, status } = env;
    // подходим к витрине: грузится текущий и следующий
    setScroll(firstTop - 1.2 * H);
    await run(0.6);
    expect(exhibits).toContainEqual(['ter-1', 'loading']);
    expect(exhibits).toContainEqual(['ter-1', 'ready']);
    expect(exhibits).toContainEqual(['bsync-firmware', 'failed']); // 404 → запасной кадр
    expect(status.s.showcase['bsync-firmware']).toMatch(/^missing/);

    // разнесённый вид, подписи (q 0,4)
    setScroll(pinY(0, 0.4));
    await run(1.2);
    const host = env.items[0]!.frame!;
    expect(host.dataset.showcasePhase).toBe('labels');
    expect(stage.overlayRenders).toBeGreaterThan(0);
    const tags = [...layer.querySelectorAll<HTMLElement>('.scene-part')];
    expect(tags.map((t) => t.textContent)).toEqual(['Микроконтроллер', 'Разъём']);
    expect(Number(tags[0]!.style.opacity)).toBeGreaterThan(0.4);
    expect(tags[0]!.style.transform).toMatch(/translate3d/);
    // бирки в пределах окна
    const m = /translate3d\(([-\d.]+)px, ([-\d.]+)px/.exec(tags[0]!.style.transform)!;
    expect(Number(m[1])).toBeGreaterThanOrEqual(0);
    expect(Number(m[2])).toBeLessThan(H);
    // небо затемнено/размыто под витрину
    const [blur, dim] = stage.moods.at(-1)!;
    expect(blur).toBeGreaterThan(1);
    expect(dim).toBeGreaterThan(0.2);

    // язык — подписи меняются без пересоздания
    env.setLang('en');
    env.emit('langchange', { lang: 'en', previous: 'ru' });
    await run(0.1);
    expect(tags[0]!.textContent).toBe('Microcontroller');

    // HUD: уголки-трекер и ярлык с названием и «модель временная»
    const hud = layer.querySelector<SVGGElement>('[data-hud="ter-1"]')!;
    expect(hud).toBeTruthy();
    expect(Number(hud.getAttribute('opacity'))).toBeGreaterThan(0.5);
    expect(hud.textContent).toContain('ui.droneTemporary');
    // подписи не налезают друг на друга
    const boxes = tags.filter((t) => Number(t.style.opacity) > 0.3).map((t) => {
      const mm = /translate3d\(([-\d.]+)px, ([-\d.]+)px/.exec(t.style.transform)!;
      return { l: Number(mm[1]), t: Number(mm[2]), r: Number(mm[1]) + 120, b: Number(mm[2]) + 32 };
    });
    for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i]!;
      const b = boxes[j]!;
      expect(a.l < b.r && a.r > b.l && a.t < b.b && a.b > b.t).toBe(false);
    }
    // небо у кромки облаков
    expect(stage.alts.at(-1)!).toBeLessThan(0.6);

    // сборка и «действие» к концу пина — подписи гаснут
    setScroll(pinY(0, 0.97));
    await run(1);
    expect(host.dataset.showcasePhase).toBe('action');
    expect(Number(tags[0]!.style.opacity || 0)).toBeLessThan(0.01);

    // уход: кадр уехал вверх
    setScroll(pinY(0, 1) + H + 10);
    await run(0.6);
    expect(host.dataset.showcasePhase).toBe('hidden');
    expect(status.s.status).toBe('running');
  });

  it('разнесённый вид двигает части модели и возвращает их', async () => {
    const env = await boot();
    env.setScroll(firstTop - 0.5 * H);
    await env.run(0.6);
    // доступ к модели через сцену витрины (единственный оверлей)
    const scene = env.stage.overlays[0]!.scene;
    const chip = () => scene.getObjectByName('chip')!;
    await env.run(0.3);
    const base = chip().position.clone();
    env.setScroll(env.pinY(0, 0.5));
    await env.run(1.2);
    expect(chip().position.y - base.y).toBeGreaterThan(0.3);
    env.setScroll(env.pinY(0, 0.97));
    await env.run(1.2);
    expect(chip().position.distanceTo(base)).toBeLessThan(1e-3);
  });

  it('дрон сопровождает витрину: маленький, в верхней полосе над моделью (не над плашкой); на стыке перелетает; после — возвращается', async () => {
    const env = await boot();
    const { stage } = env;
    const sp = () => stage.project(stage.drone.root.position, { x: 0, y: 0 });
    // влёт после загрузки закончился — дрон в покое
    for (let k = 0; k < 40 && env.states.at(-1) !== 'rest'; k++) await env.run(0.25);
    expect(env.states.at(-1)).toBe('rest');
    env.setScroll(env.pinY(0, 0.5));
    await env.run(2.5);
    const p = sp();
    expect(p.x).toBeGreaterThan(W * 0.55); // модель справа (side 1) → дрон над ней, справа
    expect(p.y).toBeLessThan(H * 0.2);
    expect(stage.drone.root.position.z).toBeLessThan(-2.5); // далеко = маленький
    env.setScroll(0);
    await env.run(2.5);
    expect(stage.drone.root.position.z).toBeGreaterThan(-2.5);
  });

  it('стык проектов: дымка (проход сквозь облака), дрон сопровождения перелетает на сторону следующей модели без скачков', async () => {
    const env = await boot();
    const { stage } = env;
    for (let k = 0; k < 40 && env.states.at(-1) !== 'rest'; k++) await env.run(0.25);
    const joint = firstTop + TRACK_H - 0.5 * H;
    env.setScroll(joint - 0.6 * H);
    await env.run(2);
    const xs: number[] = [];
    let hazeMax = 0;
    for (let y = joint - 0.6 * H; y <= joint + 0.6 * H; y += 0.02 * H) {
      env.setScroll(y);
      await env.run(1 / 15);
      xs.push(stage.project(stage.drone.root.position, { x: 0, y: 0 }).x);
      hazeMax = Math.max(hazeMax, stage.hazes.at(-1) ?? 0);
    }
    await env.run(2);
    const xEnd = stage.project(stage.drone.root.position, { x: 0, y: 0 }).x;
    expect(xs[0]!).toBeGreaterThan(W * 0.55); // над моделью справа
    expect(xEnd).toBeLessThan(W * 0.45); // следующая модель слева — дрон над ней
    let maxJump = 0;
    for (let i = 1; i < xs.length; i++) maxJump = Math.max(maxJump, Math.abs(xs[i]! - xs[i - 1]!));
    expect(maxJump).toBeLessThan(W * 0.12);
    expect(hazeMax).toBeGreaterThan(0.5);
    // вдали от стыка дымки нет
    env.setScroll(env.pinY(0, 0.3));
    await env.run(1);
    expect(stage.hazes.at(-1)!).toBeLessThan(0.01);
  });

  it('модель дрона не загрузилась — небо и витрина работают, страница получает failed для дрона', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const env = await boot({ droneOk: false });
    expect(env.states).toContain('failed');
    expect(env.status.s.drone).toBe('failed');
    expect(env.status.s.status).toBe('running');
    const before = env.stage.renders;
    env.setScroll(env.pinY(0, 0.5));
    await env.run(1);
    expect(env.stage.renders).toBeGreaterThan(before);
    expect(env.exhibits).toContainEqual(['ter-1', 'ready']);
  });

  it('исключения в кадре: одно — пропуск кадра, три подряд — запасной режим с причиной, постер возвращается', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const env = await boot();
    await env.run(0.5);
    expect(document.documentElement.classList.contains('scene-ready')).toBe(true);
    env.stage.throwOnRender = true;
    await env.run(0.1);
    expect(env.status.s.status).toBe('failed');
    expect(env.status.s.reason).toBe('exception');
    expect(env.status.s.details).toContain('boom');
    expect(env.states.at(-1)).toBe('failed');
    expect(document.documentElement.classList.contains('scene-ready')).toBe(false);
    expect(warn).toHaveBeenCalled();
  });

  it('пауза анимации: облака стоят', async () => {
    const env = await boot();
    env.api.setPaused!(true);
    const f0 = env.stage.sky.flow.clone();
    await env.run(1);
    expect(env.stage.sky.flow.distanceTo(f0)).toBe(0);
    env.api.setPaused!(false);
    await env.run(0.5);
    expect(env.stage.sky.flow.distanceTo(f0)).toBeGreaterThan(0);
  });
});

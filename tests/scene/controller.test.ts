// @vitest-environment happy-dom
/**
 * Сцена целиком, кроме WebGL: настоящий контроллер, настоящая модель GLB (через подменённый fetch),
 * настоящие хореография и выноски; рендер — заглушка (в Node нет WebGL2). Проверяет связку со страницей
 * по контракту: события лога, состояния кнопки, режимы выносок, прерывание, повтор по кнопке.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Box3, PerspectiveCamera, Scene, Vector2, Vector3 } from 'three';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import droneConfig from '../../content/drone.config.json';
import type { CalloutsMode, DroneState, SceneApi, SceneContext, SceneEvents } from '../../src/client/scene-contract.ts';
import type { SectionId } from '../../src/content/schema.ts';
import { mountFull } from '../../src/scene/controller.ts';
import { DroneRig } from '../../src/scene/webgl/drone.ts';
import type { Stage } from '../../src/scene/webgl/stage.ts';

let W = 1440;
let H = 900;
const setView = (w: number, h: number) => {
  W = w;
  H = h;
  (window as unknown as { happyDOM?: { setViewport(v: { width: number; height: number }): void } }).happyDOM?.setViewport({ width: w, height: h });
};
const SECTIONS: SectionId[] = ['hero', 'fact70', 'projects', 'skills', 'experience', 'education', 'contacts'];
const glb = readFileSync(join(import.meta.dirname, '../../assets/models/drone.glb'));

class FakeStage {
  canvas = document.createElement('canvas');
  camera = new PerspectiveCamera(35, W / H, 0.05, 200);
  scene = new Scene();
  sky = { flow: new Vector2(), size: { w: 576, h: 360 } };
  drone = new DroneRig();
  dpr = 1;
  width = W;
  height = H;
  isFailed = false;
  renders = 0;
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
  setSky() {}
  precompile() {}
  updateSkyBasis() {}
  shadows: Array<{ rect: { left: number; top: number; right: number; bottom: number } | null; k: number }> = [];
  setDroneShadow(rect: { left: number; top: number; right: number; bottom: number } | null, k: number) {
    this.shadows.push({ rect, k });
  }
  render() {
    this.renders++;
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

function makeCtx() {
  const ticks: Array<(t: number, d: number, f: number) => void> = [];
  const listeners = new Map<string, Set<(d: unknown) => void>>();
  const log = { events: [] as string[], states: [] as DroneState[], modes: [] as CalloutsMode[], firstFrame: 0, progress: 0 };
  let scrollY = 0;
  const sections: Partial<Record<SectionId, HTMLElement>> = {};
  SECTIONS.forEach((id, i) => {
    const el = document.createElement('section');
    el.getBoundingClientRect = () => rect(0, i * H, W, H);
    sections[id] = el;
  });
  const heroName = document.createElement('div');
  // доли раскладки UX v2 (1440×900): имя+роль x 80–820, y 96–412; место покоя — центр (720; 600), размах 320
  heroName.getBoundingClientRect = () => rect(W * 0.0556, H * 0.1067, W * 0.514, H * 0.351);
  const droneSlot = document.createElement('div');
  droneSlot.getBoundingClientRect = () => rect(W * 0.3889, H * 0.6056, W * 0.2222, H * 0.1222);
  const items = droneConfig.callouts.map((c) => {
    const el = document.createElement('div');
    el.className = 'callout';
    document.body.appendChild(el);
    return { id: (c.anchor as string).replace(/^anchor_/, ''), anchor: c.anchor as string, el };
  });
  const host = document.createElement('div');
  const layer = document.createElement('div');
  document.body.append(host, layer);
  const ctx: SceneContext = {
    version: 2,
    data: {
      lang: 'ru', route: 'home', base: '/', siteUrl: 'http://localhost', preview: false,
      dict: { ru: {}, en: {} } as never,
      drone: droneConfig as never,
      background: { mode: 'procedural', poster: 'assets/images/sky/sky-1920.webp', note: { ru: 'x', en: 'x' } },
      sections: SECTIONS, preloader: {}, projectsCount: 7,
    },
    getLang: () => 'ru',
    t: (k) => k,
    assetUrl: (p) => `http://localhost/${p}`,
    canvasHost: host,
    mountEl: host,
    layer,
    layout: {
      heroName, droneSlot, sections,
      droneX: { hero: 0, fact70: 1, projects: 1, skills: -1, experience: 1, education: -1, contacts: 0 },
    },
    callouts: { root: document.createElement('dl'), items, setMode: (m) => log.modes.push(m) },
    motion: { reduced: false, finePointer: true, firstVisit: true, openedAtTop: true },
    ticker: { add: (fn) => ticks.push(fn), remove: (fn) => ticks.splice(ticks.indexOf(fn), 1) },
    getScroll: () => ({ y: scrollY, velocity: 0, direction: 0, limit: H * 6 }),
    on: <K extends keyof SceneEvents>(type: K, fn: (d: SceneEvents[K]) => void) => {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type)!.add(fn as (d: unknown) => void);
      return () => listeners.get(type)!.delete(fn as (d: unknown) => void);
    },
    handover: Promise.resolve({ skipped: false }),
    report: {
      event: (n) => log.events.push(n),
      progress: (f) => { log.progress = f; },
      state: (s) => log.states.push(s),
      firstFrame: () => { log.firstFrame++; },
    },
  };
  let time = 0;
  const run = (secs: number, each?: (t: number) => void, dtMs = 1000 / 60) => {
    const n = Math.round((secs * 1000) / dtMs);
    for (let i = 0; i < n; i++) {
      time += dtMs / 1000;
      [...ticks].forEach((fn) => fn(time, dtMs, i));
      each?.(time);
    }
  };
  const emit = <K extends keyof SceneEvents>(type: K, d: SceneEvents[K]) => listeners.get(type)?.forEach((fn) => fn(d));
  return { ctx, log, run, emit, items, setScroll: (y: number) => { scrollY = y; }, now: () => time };
}

async function boot(deps: { profile?: 'desktop' | 'lite'; keepAlive?: boolean } = {}) {
  const env = makeCtx();
  const stage = new FakeStage();
  const opts: Array<{ lite?: boolean }> = [];
  const api = (await mountFull(env.ctx, { createStage: (o) => (opts.push(o), stage as unknown as Stage), profile: deps.profile, keepAlive: deps.keepAlive })) as SceneApi;
  for (let i = 0; i < 200 && !env.log.events.includes('model') && !env.log.events.includes('model_fail'); i++) {
    await new Promise((r) => setTimeout(r, 10));
  }
  return { ...env, stage, api, opts };
}

beforeAll(() => {
  setView(1440, 900);
  vi.stubGlobal('fetch', async () => new Response(glb, { headers: { 'Content-Length': String(glb.length), 'Content-Type': 'model/gltf-binary' } }));
});
afterEach(() => {
  document.body.innerHTML = '';
});

describe('контроллер сцены (без WebGL)', () => {
  it('загружает модель и сообщает странице о ходе загрузки', async () => {
    const { log, stage } = await boot();
    expect(log.events).toEqual(expect.arrayContaining(['webgl', 'model_start', 'model', 'light']));
    expect(log.progress).toBe(1);
    expect(stage.drone.hasModel).toBe(true);
    expect(stage.drone.span).toBeCloseTo(1, 1);
  });

  it('полный подлёт: влёт → крупный план с выносками → отход → покой у места в hero', async () => {
    const { log, run, stage, items } = await boot();
    let sawOn = false;
    let maxSpan = 0;
    run(16, () => {
      const p = stage.drone.root.position;
      expect(Number.isFinite(p.x + p.y + p.z)).toBe(true);
      if (items.some((i) => i.el.classList.contains('is-on'))) sawOn = true;
      maxSpan = Math.max(maxSpan, p.z);
    });
    expect(log.states).toEqual(['flyin', 'closeup', 'returning', 'rest']);
    expect(log.events).toEqual(expect.arrayContaining(['fly_in', 'close_up', 'return', 'parked']));
    expect(log.modes).toEqual(['live', 'hidden']);
    expect(sawOn).toBe(true);
    expect(items[0]!.el.style.transform).toMatch(/translate3d/);
    expect(log.firstFrame).toBe(1);
    expect(stage.renders).toBeGreaterThan(900);
    // крупный план ближе к камере, чем станция hero
    const heroZ = stage.drone.root.position.z;
    expect(maxSpan).toBeGreaterThan(heroZ + 1.5);
    // покой: центр дрона на экране — в центре блока droneSlot (720; 600) ± покачивание
    const sp = stage.project(stage.drone.root.position, { x: 0, y: 0 });
    expect(Math.abs(sp.x - 720)).toBeLessThan(12);
    expect(Math.abs(sp.y - 600)).toBeLessThan(12);
  });

  // R32: крупный план по габариту модели — целиком в кадре, под шапкой, над полосой кнопки «Вернуть»,
  // и крупно: по высоте 60–70 % окна или (широкий дрон) по ширине почти всё окно. Имя страница гасит на крупном плане.
  for (const [vw, vh] of [[1920, 953], [1440, 900], [1280, 720], [834, 1194], [390, 844], [2560, 1080]] as const) {
    it(`${vw}×${vh}: крупный план — дрон целиком в кадре, крупно, кнопочная полоса свободна, габарит уходит странице`, async () => {
      setView(vw, vh);
      const env = await boot();
      const rects: Array<{ left: number; top: number; width: number; height: number } | null> = [];
      env.ctx.report.modelRect = (_t, r) => rects.push(r);
      const { run, stage, log, api } = env;
      // узкий экран — автоматического крупного плана нет: дождаться покоя и нажать «Рассмотреть ближе»
      run(9);
      if (!log.events.includes('close_up')) {
        for (let i = 0; i < 30 && log.states.at(-1) !== 'rest'; i++) run(0.5);
        api.closeUp();
        run(3);
      }
      expect(log.events).toContain('close_up');
      // габарит модели в осях корня
      const root = stage.drone.root;
      const p0 = root.position.clone();
      const q0 = root.quaternion.clone();
      root.position.set(0, 0, 0);
      root.quaternion.identity();
      root.updateMatrixWorld(true);
      const lb = new Box3().setFromObject(stage.drone.holder);
      root.position.copy(p0);
      root.quaternion.copy(q0);
      root.updateMatrixWorld(true);
      const corners: Vector3[] = [];
      for (const x of [lb.min.x, lb.max.x]) for (const y of [lb.min.y, lb.max.y]) for (const z of [lb.min.z, lb.max.z]) corners.push(new Vector3(x, y, z));
      let worst = { l: Infinity, t: Infinity, r: -Infinity, b: -Infinity };
      let maxH = 0;
      let maxW = 0;
      run(1.2, () => {
        if (!log.states.includes('closeup') || log.states.at(-1) !== 'closeup') return;
        let l = Infinity;
        let t = Infinity;
        let r = -Infinity;
        let b = -Infinity;
        for (const c of corners) {
          const sp = stage.project(c.clone().applyMatrix4(root.matrixWorld), { x: 0, y: 0 });
          l = Math.min(l, sp.x);
          r = Math.max(r, sp.x);
          t = Math.min(t, sp.y);
          b = Math.max(b, sp.y);
        }
        worst = { l: Math.min(worst.l, l), t: Math.min(worst.t, t), r: Math.max(worst.r, r), b: Math.max(worst.b, b) };
        maxH = Math.max(maxH, b - t);
        maxW = Math.max(maxW, r - l);
      });
      setView(1440, 900);
      // целиком в кадре: под шапкой (72), над полосой кнопки (112 снизу), поля по бокам
      expect(worst.l).toBeGreaterThanOrEqual(0);
      expect(worst.r).toBeLessThanOrEqual(vw);
      expect(worst.t).toBeGreaterThanOrEqual(72 - vh * 0.01);
      expect(worst.b).toBeLessThanOrEqual(vh - 112 + vh * 0.01);
      // крупно: упёрлись в высоту 65 % или в ширину области
      const byH = maxH / vh;
      const byW = maxW / (vw * 0.92);
      expect(Math.max(byH / 0.65, byW)).toBeGreaterThan(0.85);
      expect(byH).toBeLessThanOrEqual(0.7);
      // странице — прямоугольник модели (для кнопки «Вернуть»)
      const last = rects.filter(Boolean).at(-1)!;
      expect(last).toBeTruthy();
      expect(last.top + last.height).toBeLessThanOrEqual(vh - 112 + vh * 0.015);
    });
  }

  it('прокрутка во время крупного плана прерывает без рывка и уводит к станции прокрутки', async () => {
    const { log, run, emit, stage, setScroll } = await boot();
    run(6.5);
    expect(log.states.at(-1)).toBe('closeup');
    const before = stage.drone.root.position.clone();
    setScroll(H);
    emit('abort', { reason: 'wheel' });
    run(1 / 60);
    expect(stage.drone.root.position.distanceTo(before)).toBeLessThan(0.08);
    run(1.4);
    expect(log.states.at(-1)).toBe('rest');
    expect(log.modes.at(-1)).toBe('hidden');
    // станция fact70 — справа
    const sp = stage.project(stage.drone.root.position, { x: 0, y: 0 });
    expect(sp.x).toBeGreaterThan(W * 0.65);
  });

  it('дрон не уходит под плашку текста (п. 7): поза прокрутки сдвигается к ближайшему свободному месту', async () => {
    setView(1440, 900);
    const env = await boot();
    const { run, emit, stage, setScroll, log } = env;
    run(9);
    setScroll(H);
    emit('abort', { reason: 'wheel' });
    run(2);
    expect(log.states.at(-1)).toBe('rest');
    const sp0 = stage.project(stage.drone.root.position, { x: 0, y: 0 });
    // плашка ровно там, где стоит дрон у «70 %»
    const plate = document.createElement('div');
    const pr = { left: sp0.x - 260, top: sp0.y - 160, right: sp0.x + 200, bottom: sp0.y + 160 };
    plate.getBoundingClientRect = () => rect(pr.left, pr.top, pr.right - pr.left, pr.bottom - pr.top);
    env.ctx.layout.plates = [plate];
    emit('resize', { width: W, height: H });
    run(3);
    const c = stage.project(stage.drone.root.position, { x: 0, y: 0 });
    const depth = 5 - stage.drone.root.position.z;
    const ppu = H / (2 * Math.tan((35 * Math.PI) / 360) * depth);
    const box = { left: c.x - 0.5 * ppu, right: c.x + 0.5 * ppu, top: c.y - 0.12 * ppu, bottom: c.y + 0.12 * ppu };
    const hit = box.left < pr.right && box.right > pr.left && box.top < pr.bottom && box.bottom > pr.top;
    expect(hit).toBe(false);
    expect(log.states.at(-1)).toBe('rest');
  });

  it('кнопка «Рассмотреть ближе» повторяет крупный план, «Вернуть» прерывает', async () => {
    const { log, run, api } = await boot();
    run(16);
    expect(log.states.at(-1)).toBe('rest');
    api.closeUp();
    run(0.1);
    expect(log.states.at(-1)).toBe('closeup');
    run(2);
    api.release();
    run(1.5);
    expect(log.states.at(-1)).toBe('rest');
  });

  // ---------------------------------------------------------------- раунд 3

  it('R40: телефон 390×844 — полная сцена в профиле lite (без концевых следов), подлёт и покой работают', async () => {
    setView(390, 844);
    const { log, run, stage, opts } = await boot({ profile: 'lite' });
    expect(opts[0]!.lite).toBe(true);
    run(10);
    setView(1440, 900);
    expect(log.states).toContain('rest');
    expect(stage.drone.trails.length).toBe(0);
    expect(stage.renders).toBeGreaterThan(500);
  });

  it('Ф2: таб «VTOL · модель временная» — у дрона на крупном плане, после отхода гаснет; destroy убирает HUD', async () => {
    const { log, run, stage, api, ctx } = await boot();
    let tabNearDrone = false;
    let tabSeen = false;
    run(16, () => {
      const g = ctx.layer.querySelector<SVGGElement>('[data-hud="drone"]');
      if (!g || Number(g.getAttribute('opacity')) < 0.5) return;
      const tab = [...g.querySelectorAll<SVGGElement>(':scope > g')].find((x) => x.querySelector('text'))!;
      const m = /translate\(([-\d.]+) ([-\d.]+)\)/.exec(tab.getAttribute('transform') ?? '');
      if (!m || tab.getAttribute('opacity') !== '1') return;
      tabSeen = true;
      expect(tab.textContent).toContain('VTOL');
      const c = stage.project(stage.drone.root.position, { x: 0, y: 0 });
      // таб над левым верхним уголком габарита дрона — рядом с дроном, не в углу экрана
      if (Math.abs(Number(m[1]) - c.x) < W * 0.45 && Math.abs(Number(m[2]) - c.y) < H * 0.6) tabNearDrone = true;
    });
    expect(log.states).toContain('rest');
    expect(tabSeen).toBe(true);
    expect(tabNearDrone).toBe(true);
    // в покое HUD дрона скрыт
    expect(Number(ctx.layer.querySelector('[data-hud="drone"]')!.getAttribute('opacity'))).toBe(0);
    api.destroy?.();
    expect(ctx.layer.querySelector('.scene-hud')).toBeNull();
  });

  it('Ф1: 17 кадров/с (Intel UHD 610) — глубокий ярус: профиль lite, render scale < 1, панели без размытия; статики нет', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const focus = vi.spyOn(document, 'hasFocus').mockReturnValue(true);
    const { log, run, stage } = await boot();
    run(60, undefined, 58);
    const s = (globalThis as unknown as { __scene: { status: string; reason: string; q: { dpr: number; fx: number } } }).__scene;
    expect(s.status).toBe('running');
    expect(log.events).not.toContain('webgl_fail');
    expect(stage.dpr).toBeLessThan(1);
    expect(stage.dpr).toBeGreaterThanOrEqual(0.6);
    expect(s.q.fx).toBe(2);
    expect(document.documentElement.classList.contains('is-lowfx')).toBe(true);
    focus.mockRestore();
  });

  it('Ф1: 8 кадров/с — нижняя ступень, затем статичный режим (low-fps); HUD и is-lowfx убраны', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const focus = vi.spyOn(document, 'hasFocus').mockReturnValue(true);
    const seen: string[] = [];
    const onLow = (e: Event) => seen.push((e as CustomEvent<{ reason: string }>).detail.reason);
    document.addEventListener('scene:lowfps', onLow);
    const { log, run, ctx } = await boot();
    run(60, undefined, 125);
    const s = (globalThis as unknown as { __scene: { status: string; reason: string } }).__scene;
    expect(s.reason).toBe('low-fps');
    expect(s.status).toBe('static');
    expect(log.events).toContain('webgl_fail');
    expect(log.states.at(-1)).toBe('failed');
    expect(seen.length).toBe(1);
    expect(sessionStorage.getItem('scene.lowFps')).toBe('1');
    // Ф2: ни уголков, ни таба «VTOL · модель временная» над статикой
    expect(ctx.layer.querySelector('.scene-hud')).toBeNull();
    expect(document.documentElement.classList.contains('is-lowfx')).toBe(false);
    document.removeEventListener('scene:lowfps', onLow);
    sessionStorage.clear();
    focus.mockRestore();
  });

  it('Ф1: keepAlive (анимацию вернули после авто-статики) — 8 кадров/с не выключают сцену', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const focus = vi.spyOn(document, 'hasFocus').mockReturnValue(true);
    const { log, run, stage } = await boot({ keepAlive: true });
    run(90, undefined, 125);
    expect(log.events).not.toContain('webgl_fail');
    expect((globalThis as unknown as { __scene: { status: string } }).__scene.status).toBe('running');
    expect(stage.dpr).toBe(0.6);
    focus.mockRestore();
  });

  it('R40: окно не в фокусе (фоновое) — низкий fps статичный режим не включает', async () => {
    const focus = vi.spyOn(document, 'hasFocus').mockReturnValue(false);
    const { log, run } = await boot();
    run(16, undefined, 66);
    expect(log.events).not.toContain('webgl_fail');
    focus.mockRestore();
  });

  it('R3-2: скачок прокрутки (меню) — дрон гаснет, не пролетает через экран, и проявляется на станции', async () => {
    setView(1440, 900);
    const { log, run, emit, stage, setScroll } = await boot();
    run(16);
    expect(log.states.at(-1)).toBe('rest');
    expect(stage.drone.root.visible).toBe(true);
    setScroll(4 * H);
    emit('abort', { reason: 'anchor' });
    run(1 / 60);
    expect(stage.drone.root.visible).toBe(false);
    run(0.15);
    expect(stage.drone.root.visible).toBe(false);
    run(1);
    expect(stage.drone.root.visible).toBe(true);
    expect(stage.drone.root.scale.x).toBeCloseTo(1, 3);
    // на станции experience (справа), без следа через весь экран
    const sp = stage.project(stage.drone.root.position, { x: 0, y: 0 });
    expect(sp.x).toBeGreaterThan(W * 0.55);
  });

  it('R42: тень дрона на облаках — передаётся сцене габарит дрона и сила; во время телепорта — нет', async () => {
    const { run, stage, setScroll } = await boot();
    run(16);
    const last = stage.shadows.at(-1)!;
    expect(last.rect).not.toBeNull();
    expect(last.k).toBeGreaterThan(0.5);
    setScroll(4 * H);
    run(3 / 60);
    expect(stage.shadows.at(-1)!.rect).toBeNull();
  });

  it('R3-9: большая плашка по центру (контакты) — дрон уходит из-под неё, даже если рядом места нет', async () => {
    setView(1440, 900);
    const env = await boot();
    const { run, emit, stage, setScroll } = env;
    run(9);
    setScroll(H);
    emit('abort', { reason: 'wheel' });
    run(2);
    const sp0 = stage.project(stage.drone.root.position, { x: 0, y: 0 });
    const plate = document.createElement('div');
    const pr = { left: Math.max(0, sp0.x - 560), top: Math.max(80, sp0.y - 330), right: Math.min(W, sp0.x + 520), bottom: Math.min(H, sp0.y + 300) };
    plate.getBoundingClientRect = () => rect(pr.left, pr.top, pr.right - pr.left, pr.bottom - pr.top);
    env.ctx.layout.plates = [plate];
    emit('resize', { width: W, height: H });
    run(3);
    const c = stage.project(stage.drone.root.position, { x: 0, y: 0 });
    const inside = c.x > pr.left && c.x < pr.right && c.y > pr.top && c.y < pr.bottom;
    expect(inside).toBe(false);
  });

  // ---- R45: навыки — дрон в центре орбит (слот страницы), взгляд на узел
  /** слот станции навыков: центр орбит 50 % / 57,8 % кадра, размах 470 px (масштаб 1,3) — «липкий» кадр */
  const skillsSlot = (shown = { v: true }) => {
    const el = document.createElement('i');
    el.getBoundingClientRect = () => (shown.v ? rect(W / 2 - 235, 0.578 * H - 40, 470, 80) : rect(0, 0, 0, 0));
    return el;
  };
  async function atSkills(slot: HTMLElement, viaAttr = false) {
    setView(1440, 900);
    const env = await boot();
    if (viaAttr) {
      slot.dataset.droneStation = 'skills';
      document.body.appendChild(slot);
    } else env.ctx.layout.droneStations = { skills: slot };
    env.run(9);
    env.emit('resize', { width: W, height: H });
    env.setScroll(3 * H);
    env.emit('abort', { reason: 'anchor' });
    env.run(4);
    return env;
  }

  it('R45: навыки — дрон стоит в центре орбит по слоту страницы (центр и размах), обход плашек выключен', async () => {
    const env = await atSkills(skillsSlot());
    const { stage, run, emit, api } = env;
    expect(env.log.states.at(-1)).toBe('rest');
    const c = stage.project(stage.drone.root.position, { x: 0, y: 0 });
    expect(Math.abs(c.x - W / 2)).toBeLessThan(14);
    expect(Math.abs(c.y - 0.578 * H)).toBeLessThan(14);
    const depth = 5 - stage.drone.root.position.z;
    const ppu = H / (2 * Math.tan((35 * Math.PI) / 360) * depth);
    expect(ppu).toBeGreaterThan(470 * 0.95);
    expect(ppu).toBeLessThan(470 * 1.05);
    // droneScreen отдаёт ту же точку (для подстройки центра орбит)
    const ds = api.droneScreen!()!;
    expect(Math.abs(ds.x - c.x)).toBeLessThan(2);
    expect(Math.abs(ds.y - c.y)).toBeLessThan(2);
    expect(ds.span).toBeGreaterThan(100);
    // бирка-плашка поверх центра не сдвигает дрон со станции
    const plate = document.createElement('div');
    plate.getBoundingClientRect = () => rect(c.x - 200, c.y - 120, 400, 240);
    env.ctx.layout.plates = [plate];
    emit('resize', { width: W, height: H });
    run(3);
    const c2 = stage.project(stage.drone.root.position, { x: 0, y: 0 });
    // (покачивание висения ≈ ±10 px; обход сдвинул бы на ≥ 200 px — полширины плашки)
    expect(Math.hypot(c2.x - W / 2, c2.y - 0.578 * H)).toBeLessThan(24);
  });

  it('R45: слот через разметку [data-drone-station="skills"] тоже работает', async () => {
    const { stage } = await atSkills(skillsSlot(), true);
    const c = stage.project(stage.drone.root.position, { x: 0, y: 0 });
    expect(Math.abs(c.x - W / 2)).toBeLessThan(14);
  });

  it('R45: слот спрятан (режим «список») — станция из drone.config со стороной layout.droneX (слева)', async () => {
    const shown = { v: true };
    const env = await atSkills(skillsSlot(shown));
    shown.v = false;
    env.run(3);
    const c = env.stage.project(env.stage.drone.root.position, { x: 0, y: 0 });
    expect(c.x).toBeLessThan(W * 0.45);
  });

  it('R45: lookAt — дрон доворачивает нос к узлу (≤ 8°) и плавно возвращается по lookAway; событие dronelook — то же', async () => {
    const env = await atSkills(skillsSlot());
    const { stage, run, api, emit } = env;
    run(1);
    const yaw0 = stage.drone.root.rotation.y / (Math.PI / 180);
    api.lookAt!(W * 0.92, 0.578 * H);
    run(3);
    const yawR = stage.drone.root.rotation.y / (Math.PI / 180);
    expect(yawR - yaw0).toBeGreaterThan(4);
    expect(yawR - yaw0).toBeLessThan(10.5);
    api.lookAway!();
    run(4);
    expect(Math.abs(stage.drone.root.rotation.y / (Math.PI / 180) - yaw0)).toBeLessThan(1.5);
    emit('dronelook', { x: W * 0.05, y: 0.578 * H });
    run(3);
    expect(stage.drone.root.rotation.y / (Math.PI / 180) - yaw0).toBeLessThan(-4);
    emit('dronelook', null);
    run(4);
    expect(Math.abs(stage.drone.root.rotation.y / (Math.PI / 180) - yaw0)).toBeLessThan(1.5);
  });

  it('R45: на «Паузе анимации» lookAt не действует', async () => {
    const env = await atSkills(skillsSlot());
    const { stage, run, api, emit } = env;
    emit('motionpause', { paused: true });
    run(1);
    const yaw0 = stage.drone.root.rotation.y / (Math.PI / 180);
    api.lookAt!(W * 0.92, 0.578 * H);
    run(3);
    expect(Math.abs(stage.drone.root.rotation.y / (Math.PI / 180) - yaw0)).toBeLessThan(1);
  });
});

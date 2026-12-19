// @vitest-environment happy-dom
/**
 * Сцена целиком, кроме WebGL: настоящий контроллер, настоящая модель GLB (через подменённый fetch),
 * настоящие хореография и выноски; рендер — заглушка (в Node нет WebGL2). Проверяет связку со страницей
 * по контракту: события лога, состояния кнопки, режимы выносок, прерывание, повтор по кнопке.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PerspectiveCamera, Scene, Vector2, Vector3 } from 'three';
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
  const run = (secs: number, each?: (t: number) => void) => {
    const n = Math.round(secs * 60);
    for (let i = 0; i < n; i++) {
      time += 1 / 60;
      ticks.forEach((fn) => fn(time, 1000 / 60, i));
      each?.(time);
    }
  };
  const emit = <K extends keyof SceneEvents>(type: K, d: SceneEvents[K]) => listeners.get(type)?.forEach((fn) => fn(d));
  return { ctx, log, run, emit, items, setScroll: (y: number) => { scrollY = y; }, now: () => time };
}

async function boot() {
  const env = makeCtx();
  const stage = new FakeStage();
  const api = (await mountFull(env.ctx, { createStage: () => stage as unknown as Stage })) as SceneApi;
  for (let i = 0; i < 200 && !env.log.events.includes('model') && !env.log.events.includes('model_fail'); i++) {
    await new Promise((r) => setTimeout(r, 10));
  }
  return { ...env, stage, api };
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

  for (const [vw, vh] of [[1440, 900], [1280, 720], [1024, 768], [1920, 1080], [2560, 1080]] as const) {
    it(`${vw}×${vh}: дрон не заходит на блок имени ни в одной фазе подлёта, крупного плана и отхода`, async () => {
      setView(vw, vh);
      const { run, stage } = await boot();
      const name = { left: W * 0.0556 - 16, top: H * 0.1067 - 16, right: W * 0.5695 + 16, bottom: H * 0.4578 + 16 };
      let hits = 0;
      let first = '';
      run(15, (t) => {
        if (!stage.drone.root.visible) return;
        const p = stage.drone.root.position;
        const c = stage.project(p, { x: 0, y: 0 });
        const depth = 5 - p.z;
        const ppu = H / (2 * Math.tan((35 * Math.PI) / 360) * depth);
        const box = { left: c.x - 0.5 * ppu, right: c.x + 0.5 * ppu, top: c.y - 0.16 * ppu, bottom: c.y + 0.16 * ppu };
        if (box.left < name.right && box.right > name.left && box.top < name.bottom && box.bottom > name.top) {
          hits++;
          first ||= `t ${t.toFixed(2)} box ${JSON.stringify(box)}`;
        }
      });
      setView(1440, 900);
      expect(first).toBe('');
      expect(hits).toBe(0);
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
});

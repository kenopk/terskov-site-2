/**
 * Окно «Вид А» (концепт v3.1 §2.3, §7; R47, R50; О2, О3, О5): сцена рисует только внутри [data-scene-view].
 * Прокрутка вниз — камера набирает высоту: площадка «H» → облака → чистое небо. Дрон появляется один раз
 * (стоит на площадке → взлёт) и дальше всегда в окне; в «Пет-проектах» перелетает в верхний левый угол,
 * модель проекта — в центре окна (на телефоне — постер страницы в той же области). Прокрутку сцена не трогает.
 * Чистая логика — core/flight.ts, core/sky-mode.ts; мир — webgl/view-world.ts; рендерер — webgl/view-stage.ts.
 */
import { drone as droneTokens, performance as perfTokens } from '../../motion-tokens.json';
import type { DroneState, SceneApi, SceneContext } from '../client/scene-contract.ts';
import { damp } from './core/attitude.ts';
import {
  altitudeAt,
  BLOCK_IDS,
  blockCoord,
  blockIndex,
  type BlockId,
  type BlockRect,
  blockSpans,
  type BlockSpan,
  cameraToWorld,
  conceptSpans,
  CritSpring,
  depthForSize,
  DRONE_SPAN_M,
  droneBox,
  MODEL_GAP_PX,
  mistAt,
  modelRegion,
  overlapsWithGap,
  padPitch,
  pitchAt,
  placementAt,
  progressToU,
  reducedAltitude,
  RESERVE_BOTTOM_PX,
  type ScreenRect,
  screenToCamera,
  smoothstep,
  takeoffAt,
  TAKEOFF,
  VIEW_VFOV,
  yawAt,
} from './core/flight.ts';
import type { Quality, SceneProfile } from './core/mode.ts';
import { LowFpsWatch, QualityGovernor, type QualityState } from './core/quality.ts';
import { mixPalette, PALETTES, readSkyMode, type SkyMode, transitionSeconds, type ViewPalette } from './core/sky-mode.ts';
import { clamp, type V3 } from './core/vec.ts';
import { DebugOverlay } from './debug.ts';
import { LeaderOverlay, type LeaderSpec } from './overlay/leaders.ts';
import { LOW_FPS_KEY, StatusBoard, type FailReason } from './status.ts';
import { ViewStage, type ViewStageLike, type ViewStageOpts } from './webgl/view-stage.ts';
import type { ViewPose } from './webgl/view-world.ts';

const R = droneTokens.v2.rotors;
/** DPR холста окна: ПК ≤ 1,5, телефон ≤ 1,25 (концепт §7) */
export const VIEW_DPR_MAX = { desktop: 1.5, lite: 1.25 } as const;
const LOW_FPS = 24;
const LOW_FPS_LITE = 20;
const ALT0 = 1.6;
/** Акцент дрона в окне — «красный карандаш» листа (концепт v3.1 §4.4), а не оранжевый signal прежнего неба. */
const DRONE_ACCENT = '#C23B17';

/** Старое имя секции страницы → блок окна (если страница ещё не размечает data-scene-block). */
const SECTION_TO_BLOCK: Record<string, BlockId> = { hero: 'who', skills: 'who', education: 'education', experience: 'experience', projects: 'projects', contacts: 'footer' };
/** Где окно на странице: холст — в ctx.canvasHost, если он внутри окна (вёрстка v3.1: [data-scene-mount]), иначе в окне. */
const inside = (el: HTMLElement | null | undefined, view: HTMLElement): el is HTMLElement => Boolean(el && el !== view && view.contains(el));

const LEADER_TEXT: Record<string, { ru: string; en: string }> = {
  pad: { ru: 'площадка', en: 'helipad' },
  cloudBase: { ru: 'нижняя кромка облаков 300 м', en: 'cloud base 300 m' },
  cloudTop: { ru: 'верхняя кромка облаков 700 м', en: 'cloud tops 700 m' },
};

export interface ViewDeps {
  /** тесты: заглушка рендерера (в Node нет WebGL2) */
  createStage?: (o: ViewStageOpts) => ViewStageLike;
  status?: StatusBoard;
  quality?: Quality;
  profile?: SceneProfile;
  keepAlive?: boolean;
  /** reduced motion: статичные кадры по блокам (без взлёта, без покачивания, смена — затухание 200 мс) */
  frames?: boolean;
  /** тесты и отладка: сам контроллер (lastFrame) */
  onController?: (c: ViewController) => void;
  /** первый кадр холста показан (подложка запасных кадров может уходить) */
  onFirstFrame?: () => void;
  /** сцена отказала после запуска (низкий fps, контекст, исключение) — включить запасные кадры */
  onFail?: (reason: string) => void;
}

interface ProjectRef {
  slug: string;
  url: string | null;
}

export { findViewElement } from './view-controller-find.ts';

export async function mountView(ctx: SceneContext, view: HTMLElement, deps: ViewDeps = {}): Promise<SceneApi | void> {
  const c = new ViewController(ctx, view, deps);
  deps.onController?.(c);
  return (await c.init()) ? c.api : undefined;
}

export class ViewController {
  private readonly ctx: SceneContext;
  private readonly view: HTMLElement;
  /** элемент, в котором лежит холст (окно или его [data-scene-mount]) — его прямоугольник = буфер */
  private host!: HTMLElement;
  private readonly deps: ViewDeps;
  private readonly status: StatusBoard;
  private readonly lite: boolean;
  private frames: boolean;
  private stage!: ViewStageLike;
  private leaders: LeaderOverlay | null = null;
  private debug: DebugOverlay | null = null;
  private governor: QualityGovernor | null = null;
  private lowFps: LowFpsWatch | null = null;
  private readonly offs: Array<() => void> = [];
  private readonly tickFn = (t: number, d: number) => this.tick(t, d);
  private dead = false;
  private paused: boolean;
  private onScreen = true;

  // раскладка
  private W = 0;
  private H = 0;
  private dpr = 1;
  private dprCap = 1.5;
  private fx = 0;
  private spans: BlockSpan[] = [];
  private spansAt = -Infinity;
  private spansKey = '';
  private measureDirty = true;

  // полёт
  private readonly uSpring = new CritSpring();
  private u = 0;
  private alt = ALT0;
  private pitch0 = 0;
  private now = 0;
  private lastFrameAt = NaN;
  private handoverAt = NaN;
  private droneAt = NaN;
  private takeoffAt0 = NaN;
  private reported: DroneState = 'idle';
  private roll = 0;
  private climb = 0;
  private prevX = NaN;
  private prevAlt = NaN;
  private closeupTarget = 0;
  private closeupW = 0;
  private closeupY = 0;
  private lastDroneRectKey = '';

  // проекты
  private projects: ProjectRef[] = [];
  private chosen: string | null | undefined = undefined;
  private modelSlug: string | null = null;
  private modelFade = 0;
  private readonly modelFit = new Map<string, number>();
  private readonly exhibit = new Map<string, 'loading' | 'ready' | 'failed'>();
  private regionKey = '';
  private regionSlug: string | null = null;

  // палитра
  private mode: SkyMode = 'day';
  private palFrom: ViewPalette = PALETTES.day;
  private palTo: ViewPalette = PALETTES.day;
  private palT = 1;
  private palDur = 1.2;
  private palette: ViewPalette = PALETTES.day;

  // кадр
  private dirty = true;
  private firstFrameAt = NaN;
  private firstFrameReported = false;
  private lastBlock = -1;
  private snap: HTMLCanvasElement | null = null;
  private lastPose: ViewPose | null = null;
  private tickErrors = 0;
  private qualityTick = 0;
  private screenDrone: { x: number; y: number; span: number } | null = null;
  private lastRect: ScreenRect | null = null;
  /** для тестов и отладки: последний кадр */
  lastFrame: { pose: ViewPose; u: number; droneRect: ScreenRect | null; modelRect: ScreenRect | null; rendered: boolean } | null = null;

  constructor(ctx: SceneContext, view: HTMLElement, deps: ViewDeps) {
    this.ctx = ctx;
    this.view = view;
    this.deps = deps;
    this.status = deps.status ?? new StatusBoard();
    this.lite = deps.profile === 'lite';
    this.frames = Boolean(deps.frames);
    this.paused = Boolean(ctx.motion.paused);
  }

  get api(): SceneApi {
    return {
      closeUp: () => this.closeUp(),
      release: () => this.release(),
      destroy: () => this.destroy(),
      setPaused: (p: boolean) => {
        this.paused = p;
        this.dirty = true;
      },
      enableMotion: () => {
        if (!this.frames) return;
        this.frames = false;
        this.uSpring.snap(this.u);
        this.dirty = true;
      },
      lookAt: () => undefined,
      lookAway: () => undefined,
      droneScreen: () => (this.screenDrone ? { ...this.screenDrone } : null),
      showProject: (slug: string | null) => this.choose(slug),
    };
  }

  async init(): Promise<boolean> {
    const { ctx } = this;
    try {
      this.host = inside(ctx.canvasHost, this.view) ? ctx.canvasHost : this.view;
      const o: ViewStageOpts = { host: this.host, lite: this.lite, onFail: (r) => this.fail(r) };
      this.stage = this.deps.createStage ? this.deps.createStage(o) : new ViewStage(o);
    } catch (e) {
      this.status.set('failed', 'renderer', `окно «Вид А»: WebGLRenderer не создан: ${String(e)}`);
      ctx.report.event('webgl_fail');
      ctx.report.state('failed');
      for (const it of this.projectList()) ctx.report.exhibit?.(it.slug, 'failed');
      return false;
    }
    this.view.dataset.sceneView = this.view.dataset.sceneView || '';
    this.view.dataset.sceneState = 'loading';
    this.dprCap = this.lite ? VIEW_DPR_MAX.lite : VIEW_DPR_MAX.desktop;
    this.dpr = Math.min(window.devicePixelRatio || 1, this.dprCap);
    const A = perfTokens.adaptiveDpr;
    const low = this.deps.quality === 'low';
    this.governor = new QualityGovernor({
      dprStart: this.dpr, minDpr: A.minDpr, step: A.step, frameMsThreshold: A.frameMsThreshold,
      framesWindow: this.lite ? 30 : Math.max(45, A.framesWindow), low, desktop: !this.lite, lite: this.lite,
      deepFrameMs: 1000 / (this.lite ? LOW_FPS_LITE : LOW_FPS),
    });
    this.lowFps = new LowFpsWatch({ fps: this.lite ? LOW_FPS_LITE : LOW_FPS, noStatic: Boolean(this.deps.keepAlive) });
    this.applyQuality(this.governor.state);
    this.status.patch({ mode: 'full', quality: low ? 'low' : 'high', profile: this.deps.profile, qualityLevel: this.governor.state.level });

    // палитра по времени суток (data-sky на <html>), переходы — плавно
    const html = document.documentElement;
    this.mode = readSkyMode(html);
    this.palette = this.palFrom = this.palTo = PALETTES[this.mode];
    this.stage.setPalette(this.palette, 0);

    this.projects = this.projectList();
    // телефон и планшет: модели проектов — постеры страницы (без подмены фото → 3D посреди просмотра)
    if (this.lite) for (const p of this.projects) this.setExhibit(p.slug, 'failed');
    else for (const p of this.projects) if (!p.url) this.setExhibit(p.slug, 'failed');

    ctx.callouts.setMode('hidden');
    this.leaders = new LeaderOverlay(inside(ctx.layer, this.view) ? ctx.layer : this.view);
    this.measure(true);
    this.stage.precompile();
    if (this.stage.isFailed) return false;
    ctx.report.event('webgl');
    this.status.set('running', 'ok', `окно «Вид А»${this.frames ? ', статичные кадры (reduced motion)' : ''}${low ? ', качество low' : ''}`);
    if (new URLSearchParams(location.search).has('debug')) this.debug = new DebugOverlay();

    this.offs.push(
      ctx.on('abort', () => this.release()),
      ctx.on('resize', () => this.measure(true)),
      ctx.on('motionpause', ({ paused }) => {
        this.paused = paused;
        this.dirty = true;
      }),
      ctx.on('visibility', () => {
        this.lastFrameAt = NaN;
      }),
      ctx.on('langchange', () => {
        this.dirty = true;
      }),
    );
    this.offs.push(ctx.on('projectselect', (d) => this.choose(d && typeof d.slug === 'string' ? d.slug : null)));
    if ('IntersectionObserver' in window) {
      const io = new IntersectionObserver((es) => {
        this.onScreen = es.some((e) => e.isIntersecting);
      });
      io.observe(this.view);
      this.offs.push(() => io.disconnect());
    }
    if ('ResizeObserver' in window) {
      const ro = new ResizeObserver(() => {
        this.measureDirty = true;
      });
      ro.observe(document.body);
      ro.observe(this.view);
      this.offs.push(() => ro.disconnect());
    }
    if ('MutationObserver' in window) {
      const mo = new MutationObserver(() => this.checkSky());
      mo.observe(html, { attributes: true, attributeFilter: ['data-sky', 'class'] });
      this.offs.push(() => mo.disconnect());
    }
    const clock = setInterval(() => this.checkSky(), 5 * 60 * 1000);
    this.offs.push(() => clearInterval(clock));
    ctx.ticker.add(this.tickFn);

    // дрон: виден сразу после загрузки — стоит на «H»; взлёт после передачи прелоадера (один раз)
    const cfg = ctx.data.drone.model;
    ctx.report.event('model_start');
    this.status.patch({ drone: 'loading' });
    this.stage.world
      .loadDrone(ctx.assetUrl(cfg.src), cfg, DRONE_ACCENT, (f, kb) => ctx.report.progress(f, kb))
      .then(() => {
        if (this.dead) return;
        ctx.report.progress(1);
        this.stage.precompile();
        if (this.dead || this.stage.isFailed) return;
        ctx.report.event('model');
        ctx.report.event('light');
        this.status.patch({ drone: 'ready' });
        this.droneAt = this.now;
        this.dirty = true;
        this.maybeTakeoff();
      })
      .catch((e) => {
        if (this.dead) return;
        this.status.patch({ drone: 'failed' });
        this.status.note('model', `модель дрона не загрузилась: ${e instanceof Error ? e.message : String(e)}`);
        ctx.report.event('model_fail');
        ctx.report.state('failed');
      });
    void ctx.handover.then(() => {
      this.handoverAt = this.now;
      this.maybeTakeoff();
    });
    return true;
  }

  // ---------------------------------------------------------------- данные страницы

  private projectList(): ProjectRef[] {
    const items = this.ctx.showcase?.items;
    if (items && items.length) return items.map((it) => ({ slug: it.slug, url: it.model?.url ?? null }));
    const list = this.ctx.data.showcase ?? [];
    return list.map((s) => ({ slug: s.slug, url: s.model ? this.ctx.assetUrl(s.model) : null }));
  }

  /** Блоки страницы: ctx.layout.blocks → [data-scene-block] → секции прежней разметки. */
  private blockRects(sy: number): BlockRect[] {
    const out: BlockRect[] = [];
    const own = this.ctx.layout.blocks;
    const push = (id: BlockId, el: Element) => {
      const r = el.getBoundingClientRect();
      if (r.height <= 0 && r.width <= 0) return;
      const prev = out.find((b) => b.id === id);
      if (prev) {
        prev.top = Math.min(prev.top, r.top + sy);
        prev.bottom = Math.max(prev.bottom, r.bottom + sy);
      } else out.push({ id, top: r.top + sy, bottom: r.bottom + sy });
    };
    const sheets = this.ctx.layout.sheets;
    if (own) {
      for (const id of BLOCK_IDS) if (own[id]) push(id, own[id]!);
    } else if (sheets && Object.keys(sheets).length) {
      for (const [sid, el] of Object.entries(sheets)) if (el && SECTION_TO_BLOCK[sid]) push(SECTION_TO_BLOCK[sid]!, el);
    } else {
      const doc = typeof document !== 'undefined' ? document : null;
      for (const el of doc ? doc.querySelectorAll<HTMLElement>('[data-scene-block]') : []) {
        const id = el.dataset.sceneBlock as BlockId;
        if (BLOCK_IDS.includes(id)) push(id, el);
      }
      if (!out.length) for (const el of doc ? doc.querySelectorAll<HTMLElement>('[data-sheet-block]') : []) {
        const id = SECTION_TO_BLOCK[el.dataset.sheetBlock ?? ''];
        if (id) push(id, el);
      }
      if (!out.length) {
        for (const [sid, el] of Object.entries(this.ctx.layout.sections)) {
          const id = SECTION_TO_BLOCK[sid];
          if (id && el) push(id, el);
        }
      }
    }
    return out;
  }

  private measure(force = false): void {
    if (!force && !this.measureDirty) return;
    this.measureDirty = false;
    const sc = this.ctx.getScroll();
    const sy = typeof window !== 'undefined' ? window.scrollY : sc.y;
    const rects = this.blockRects(sy);
    const vh = typeof innerHeight === 'number' ? innerHeight : 900;
    const spans = rects.length ? blockSpans(rects, vh, sc.limit) : conceptSpans(sc.limit);
    const key = spans.map((b) => `${b.id}:${Math.round(b.start)}-${Math.round(b.end)}`).join('|');
    if (key !== this.spansKey) this.dirty = true;
    this.spansKey = key;
    this.spans = spans;
    this.spansAt = this.now;
  }

  // ---------------------------------------------------------------- старт, API

  private maybeTakeoff(): void {
    if (!Number.isNaN(this.takeoffAt0) || Number.isNaN(this.handoverAt) || Number.isNaN(this.droneAt) || this.dead) return;
    if (this.frames) {
      this.takeoffAt0 = -Infinity;
      this.report('rest');
      this.ctx.report.event('parked');
      return;
    }
    this.takeoffAt0 = Math.max(this.handoverAt, this.droneAt) + TAKEOFF.delay;
    this.report('flyin');
    this.ctx.report.event('fly_in');
  }

  private closeUp(): void {
    if (this.dead || !this.stage.world.hasDrone) return;
    this.closeupTarget = 1;
    this.closeupY = this.ctx.getScroll().y;
    this.report('closeup');
    this.ctx.report.event('close_up');
    this.dirty = true;
  }

  private release(): void {
    if (this.closeupTarget === 0) return;
    this.closeupTarget = 0;
    this.report('returning');
    this.ctx.report.event('return');
    this.dirty = true;
  }

  private choose(slug: string | null): void {
    this.chosen = slug;
    this.dirty = true;
  }

  private selected(): string | null {
    if (this.chosen !== undefined) return this.chosen && this.projects.some((p) => p.slug === this.chosen) ? this.chosen : null;
    const has = (v: string | null | undefined): v is string => Boolean(v && this.projects.some((p) => p.slug === v));
    const page = this.ctx.projects?.selected();
    if (has(page)) return page;
    const attr = this.view.dataset.sceneProject ?? this.view.dataset.project;
    if (has(attr)) return attr;
    return this.projects[0]?.slug ?? null;
  }

  private report(s: DroneState): void {
    if (s === this.reported) return;
    this.reported = s;
    this.ctx.report.state(s);
  }

  private setExhibit(slug: string, s: 'loading' | 'ready' | 'failed'): void {
    if (this.exhibit.get(slug) === s) return;
    this.exhibit.set(slug, s);
    this.ctx.report.exhibit?.(slug, s);
    this.status.showcase(slug, s);
  }

  private checkSky(): void {
    const html = document.documentElement;
    const m = readSkyMode(html);
    if (m === this.mode) return;
    this.mode = m;
    this.palFrom = this.palette;
    this.palTo = PALETTES[m];
    this.palDur = transitionSeconds(html);
    this.palT = this.palDur > 0 ? 0 : 1;
    this.dirty = true;
  }

  private fail(reason = ''): void {
    if (this.dead) return;
    const kind: FailReason = reason.startsWith('low-fps')
      ? 'low-fps'
      : reason.startsWith('shader') ? 'shader' : reason.startsWith('context lost') ? 'context-lost' : reason.startsWith('exception') ? 'exception' : 'renderer';
    this.status.set(kind === 'low-fps' ? 'static' : 'failed', kind, reason);
    if (kind === 'low-fps') {
      try {
        sessionStorage.setItem(LOW_FPS_KEY, '1');
      } catch {
        /* песочница */
      }
      document.dispatchEvent(new CustomEvent('scene:lowfps', { detail: { reason } }));
    }
    this.ctx.report.event('webgl_fail');
    this.ctx.report.state('failed');
    for (const it of this.projects) this.ctx.report.exhibit?.(it.slug, 'failed');
    this.destroy();
    document.documentElement.classList.remove('scene-ready');
    this.deps.onFail?.(reason);
  }

  private destroy(): void {
    if (this.dead) return;
    this.dead = true;
    this.ctx.ticker.remove(this.tickFn);
    this.offs.forEach((f) => f());
    this.leaders?.destroy();
    this.snap?.remove();
    this.debug?.destroy();
    this.ctx.report.modelRect?.('drone', null);
    if (this.regionSlug) this.ctx.report.modelRect?.(this.regionSlug, null);
    if (this.view.dataset.sceneState) this.view.dataset.sceneState = 'off';
    document.documentElement.classList.remove('is-lowfx');
    this.stage?.destroy();
  }

  // ---------------------------------------------------------------- качество

  private applyQuality(q: QualityState): void {
    this.dpr = Math.min(q.dpr, this.dprCap);
    this.fx = q.fx ?? 0;
    if (this.W > 0) this.stage?.setSize(this.W, this.H, this.dpr);
    // окно небольшое, страница без размытия (v3.1 запрещает blur) — класс оставлен для совместимости CSS
    document.documentElement.classList.toggle('is-lowfx', Boolean(q.lowfx));
    this.dirty = true;
  }

  private adaptQuality(deltaMs: number): void {
    const g = this.governor;
    if (!g || this.frames || this.paused) return;
    let q = g.frame(deltaMs, document.hidden);
    const focused = typeof document.hasFocus === 'function' ? document.hasFocus() : true;
    const verdict = this.lowFps?.frame(deltaMs, document.hidden || !focused, g.exhausted) ?? 'ok';
    if (verdict === 'deeper') q = g.deeper() ?? q;
    else if (verdict === 'static') {
      this.fail(`low-fps: fps < 12 дольше 6 с на нижней ступени качества окна (render scale ${g.state.dpr})`);
      return;
    }
    if (++this.qualityTick % 30 === 0) this.status.patch({ q: { dpr: this.dpr, sky: 1, skyEvery: 1, fps: Math.round(g.stats.fps ?? 0), fx: this.fx } });
    if (!q) return;
    this.applyQuality(q);
    this.status.patch({ qualityLevel: q.level });
    this.status.note('ok', `окно «Вид А»: качество уровень ${q.level}, ${q.dpr < 1 ? 'render scale' : 'dpr'} ${this.dpr}${q.fx ? `, эффекты ${q.fx === 1 ? 'облегчены' : 'минимум'}` : ''}`);
  }

  // ---------------------------------------------------------------- кадр

  private tick(time: number, deltaMs: number): void {
    if (this.dead || this.stage.isFailed) return;
    if (typeof document !== 'undefined' && document.hidden) return;
    try {
      this.frame(time, deltaMs);
      this.tickErrors = 0;
    } catch (e) {
      this.tickErrors++;
      if (this.tickErrors === 1) console.warn('scene: исключение в кадре окна «Вид А»', e);
      if (this.tickErrors >= 3) this.fail(`exception: ${e instanceof Error ? `${e.message}\n${e.stack ?? ''}` : String(e)}`);
    }
  }

  private frame(time: number, deltaMs: number): void {
    const t0 = performance.now();
    this.now = time;
    const dt = clamp(deltaMs / 1000, 0, perfTokens.dtClampMax);
    const rect = this.host.getBoundingClientRect();
    const vw = typeof innerWidth === 'number' ? innerWidth : rect.right;
    const vh = typeof innerHeight === 'number' ? innerHeight : rect.bottom;
    const inView = rect.width > 1 && rect.height > 1 && rect.bottom > 0 && rect.top < vh && rect.right > 0 && rect.left < vw;
    if (!this.onScreen || !inView) return;
    // окно поменяло размер — буфер и viewport/scissor под него
    if (Math.abs(rect.width - this.W) >= 1 || Math.abs(rect.height - this.H) >= 1) {
      this.W = Math.round(rect.width);
      this.H = Math.round(rect.height);
      this.stage.setSize(this.W, this.H, this.dpr);
      this.dirty = true;
    }
    const W = this.W;
    const H = this.H;
    if (this.measureDirty || time - this.spansAt > 1) this.measure(true);

    // ---- прокрутка → u → высота
    const sc = this.ctx.getScroll();
    const fp = this.ctx.flight?.progress();
    const uRaw = typeof fp === 'number' && Number.isFinite(fp) ? progressToU(fp) : blockCoord(sc.y, this.spans);
    if (this.closeupTarget > 0 && Math.abs(sc.y - this.closeupY) > 8) this.release();
    const live = !this.frames;
    let u: number;
    if (live) u = Number.isFinite(this.uSpring.x) ? this.uSpring.step(uRaw, dt) : this.uSpring.snap(uRaw);
    else u = uRaw;
    if (Math.abs(u - this.u) > 1e-6) this.dirty = true;
    this.u = u;
    const alt = live ? altitudeAt(u) : reducedAltitude(u);
    this.alt = alt;
    const block = blockIndex(u);

    // ---- палитра
    if (this.palT < 1) {
      this.palT = this.palDur > 0 ? Math.min(1, this.palT + dt / this.palDur) : 1;
      const k = this.palT;
      this.palette = mixPalette(this.palFrom, this.palTo, k * k * (3 - 2 * k));
      this.stage.setPalette(this.palette, time);
      this.dirty = true;
    }

    // ---- дрон: точка в окне, взлёт
    this.closeupW = live ? damp(this.closeupW, this.closeupTarget, 4, dt) : this.closeupTarget;
    if (this.reported === 'returning' && this.closeupW < 0.02) this.report('rest');
    if (Math.abs(this.closeupW - this.closeupTarget) > 1e-3) this.dirty = true;
    const hasProjects = this.projects.length > 0;
    const pl = placementAt(u, W, H, { project: hasProjects, closeup: this.closeupW });
    const d0 = depthForSize(DRONE_SPAN_M, pl.spanPx, H, VIEW_VFOV);
    const local = screenToCamera(pl.x, pl.y, d0, W, H, VIEW_VFOV);
    // площадка: под точкой висения дрона на старте (камера на 1,6 м смотрит так, чтобы «H» была под дроном)
    const plWho = placementAt(0, W, H, { project: hasProjects });
    const dWho = depthForSize(DRONE_SPAN_M, plWho.spanPx, H, VIEW_VFOV);
    const lWho = screenToCamera(plWho.x, plWho.y, dWho, W, H, VIEW_VFOV);
    this.pitch0 = padPitch(lWho[1], dWho, ALT0, TAKEOFF.height);
    const padW = cameraToWorld(lWho, ALT0, this.pitch0, 0);
    this.stage.world.pad.x = padW[0];
    this.stage.world.pad.z = padW[2];
    this.stage.world.hoverM = TAKEOFF.height;

    const started = Number.isFinite(this.takeoffAt0) || this.takeoffAt0 === -Infinity;
    const tk = !live || this.takeoffAt0 === -Infinity ? { spin: 1, lift: 1, done: true } : takeoffAt(started ? time - this.takeoffAt0 : NaN);
    if (tk.done && this.reported === 'flyin') {
      this.report('rest');
      this.ctx.report.event('parked');
    }
    if (live && started && !tk.done) this.dirty = true;
    // крен по горизонтальному перелёту (≤ 8°), тангаж при наборе (≤ 6°)
    if (live) {
      const vx = Number.isFinite(this.prevX) && dt > 0 ? (pl.x - this.prevX) / dt / Math.max(1, W) : 0;
      this.roll = damp(this.roll, clamp(-vx * 18, -8, 8), 6, dt);
      const va = Number.isFinite(this.prevAlt) && dt > 0 ? (alt - this.prevAlt) / dt : 0;
      this.climb = damp(this.climb, clamp(va / 60, 0, 1) * 6, 4, dt);
    } else {
      this.roll = 0;
      this.climb = 0;
    }
    this.prevX = pl.x;
    this.prevAlt = alt;
    const moving = live && !this.paused;
    const bob = moving ? 0.03 * Math.sin(2 * Math.PI * 0.4 * time) * tk.lift : 0;
    const sway = moving ? 3 * Math.sin(time * 0.35) * tk.lift : 0;
    const droneVisible = this.stage.world.hasDrone;

    // ---- модель проекта
    const sel = hasProjects ? this.selected() : null;
    const proj = this.modelPose(u, W, H, sel, pl.scale, dt, live);

    const pose: ViewPose = {
      W, H, time: moving ? time : 0,
      alt,
      pitchDeg: pitchAt(alt, this.pitch0),
      yawDeg: yawAt(alt),
      drone: {
        visible: droneVisible,
        local,
        lift: tk.lift,
        scale: pl.scale,
        yawDeg: 30 + sway,
        pitchDeg: this.climb + (live ? 0 : 0),
        rollDeg: this.roll,
        bob,
      },
      model: proj,
      mist: mistAt(alt),
      flow: alt / 160,
      fx: this.fx,
    };
    // винты: стоят → раскрутка → висение; на «Паузе» — замирают
    if (droneVisible) {
      const lift = tk.spin > 0 ? R.lift.hoverRadPerSec : 'parked';
      this.stage.world.drone.updateRotors(moving ? dt : !live ? 1 : 0, lift, R.pusher.windmillRadPerSec, R);
    }

    // ---- рисуем, только если что-то меняется (концепт §7: «грязный» кадр)
    const need = this.dirty || moving;
    let rendered = false;
    if (need) {
      if (!live && block !== this.lastBlock && this.lastBlock >= 0 && this.lastPose) this.crossfade(this.lastPose);
      this.stage.render(pose);
      rendered = true;
      this.dirty = false;
      this.lastPose = pose;
      this.lastBlock = block;
    }
    const dr = droneVisible ? this.stage.world.droneRect(W, H) : null;
    const mr = proj ? this.stage.world.modelRect(W, H) : null;
    // страховка О3/§2.3: рамка модели не ближе 24 px к рамке дрона — иначе уменьшить модель
    if (proj && mr && dr && overlapsWithGap(mr, dr, MODEL_GAP_PX)) {
      this.modelFit.set(proj.slug, Math.max(0.4, (this.modelFit.get(proj.slug) ?? 1) * 0.92));
      this.dirty = true;
    }
    this.lastRect = dr;
    this.screenDrone = dr ? { x: rect.left + (dr.left + dr.right) / 2, y: rect.top + (dr.top + dr.bottom) / 2, span: dr.right - dr.left } : null;
    this.lastFrame = { pose, u, droneRect: dr, modelRect: mr, rendered };
    if (this.closeupTarget > 0 && dr) {
      const key = [dr.left, dr.top, dr.right, dr.bottom].map((v) => Math.round(v / 3)).join(',');
      if (key !== this.lastDroneRectKey) {
        this.lastDroneRectKey = key;
        this.ctx.report.modelRect?.('drone', { left: rect.left + dr.left, top: rect.top + dr.top, width: dr.right - dr.left, height: dr.bottom - dr.top });
      }
    } else if (this.lastDroneRectKey) {
      this.lastDroneRectKey = '';
      this.ctx.report.modelRect?.('drone', null);
    }
    this.reportRegion(u, W, H, rect, pl.scale, sel);
    if (rendered) this.updateLeaders(W, H, alt, proj?.opacity ?? 0);

    // ---- первый кадр: холст проявляется поверх постера окна
    if (rendered && Number.isNaN(this.firstFrameAt)) {
      this.firstFrameAt = time;
      this.stage.canvas.style.opacity = '1';
      this.view.dataset.sceneState = 'live';
      this.deps.onFirstFrame?.();
    } else if (!this.firstFrameReported && !Number.isNaN(this.firstFrameAt) && time - this.firstFrameAt > 0.4) {
      this.firstFrameReported = true;
      this.ctx.report.firstFrame();
    }

    if (Number.isFinite(this.lastFrameAt)) this.adaptQuality(deltaMs);
    this.lastFrameAt = time;
    this.debug?.update({
      fps: deltaMs > 0 ? 1000 / deltaMs : 0,
      cpuMs: performance.now() - t0,
      phase: this.reported,
      section: `${BLOCK_IDS[block]} u ${u.toFixed(2)}`,
      wP: 0,
      speed: 0,
      dpr: this.dpr,
      sky: `${W}×${H}`,
      extra: `Вид А: высота ${alt.toFixed(0)} м · наклон ${pose.pitchDeg.toFixed(1)}° · туман ${pose.mist.toFixed(2)} · ${this.mode} · модель ${proj?.slug ?? '—'} ${proj ? proj.opacity.toFixed(2) : ''} · fx ${this.fx}`,
    });
  }

  /** Модель проекта в окне: загрузка по выбору, проявление после перелёта дрона в угол, плавная смена. */
  private modelPose(u: number, W: number, H: number, sel: string | null, droneScale: number, dt: number, live: boolean): ViewPose['model'] {
    if (this.lite || !sel) {
      this.modelSlug = null;
      return null;
    }
    const ref = this.projects.find((p) => p.slug === sel);
    const near = u > 2.5 && u < 4.2;
    if (ref?.url && near && !this.stage.world.hasProject(sel) && this.exhibit.get(sel) !== 'failed' && this.exhibit.get(sel) !== 'loading') {
      this.setExhibit(sel, 'loading');
      this.stage.world
        .loadProject(sel, ref.url)
        .then(() => {
          if (this.dead) return;
          this.setExhibit(sel, 'ready');
          this.dirty = true;
        })
        .catch((e) => {
          if (this.dead) return;
          this.setExhibit(sel, 'failed');
          this.status.note('model', `модель проекта ${sel} не загрузилась: ${e instanceof Error ? e.message : String(e)}`);
        });
    }
    // смена проекта: старая гаснет, новая проявляется (не масштабированием из нуля)
    const ready = this.stage.world.hasProject(sel);
    if (this.modelSlug !== sel) {
      const prev = this.modelSlug;
      if (prev && live && this.modelFade > 0 && this.stage.world.hasProject(prev)) {
        this.modelFade = Math.max(0, this.modelFade - dt / 0.25);
        this.dirty = true;
      } else {
        this.modelSlug = ready ? sel : null;
        this.modelFade = 0;
        if (this.modelSlug !== prev) this.dirty = true;
      }
    } else if (ready) {
      const f = live ? Math.min(1, this.modelFade + dt / 0.35) : 1;
      if (f !== this.modelFade) this.dirty = true;
      this.modelFade = f;
    }
    const slug = this.modelSlug;
    if (!slug) return null;
    const blockW = smoothstep(3.06, 3.14, u) * (1 - smoothstep(3.94, 4.04, u));
    const opacity = blockW * this.modelFade;
    if (opacity <= 0.001) return null;
    // область: по рамке дрона в углу (цель перелёта), а не по промежуточной — модель не прыгает
    const corner = placementAt(3.5, W, H, { project: true });
    const region = modelRegion(W, H, droneBox(corner));
    void droneScale;
    const fit = this.modelFit.get(slug) ?? 1;
    const size = 0.9 * fit * Math.min(region.right - region.left, region.bottom - region.top);
    const dm = 8;
    const tanV = Math.tan((VIEW_VFOV * Math.PI) / 360);
    const radius = (size / 2) * ((2 * tanV * dm) / H);
    const local: V3 = screenToCamera((region.left + region.right) / 2, (region.top + region.bottom) / 2, dm, W, H, VIEW_VFOV);
    const yaw = live ? 35 + (u - 3) * 200 + (this.paused ? 0 : this.now * 4) : 35;
    return { slug, local, radius, yawDeg: yaw, opacity };
  }

  /** Странице: область модели/постера проекта в окне (px окна браузера) — для постера на телефоне и подписи. */
  private reportRegion(u: number, W: number, H: number, rect: DOMRect, scale: number, sel: string | null): void {
    const inBlock = u >= 3.06 && u < 4.04 && sel != null;
    void scale;
    if (!inBlock) {
      if (this.regionSlug) {
        this.ctx.report.modelRect?.(this.regionSlug, null);
        this.regionSlug = null;
        this.regionKey = '';
      }
      return;
    }
    const corner = placementAt(3.5, W, H, { project: true });
    const r = modelRegion(W, H, droneBox(corner));
    const box = { left: rect.left + r.left, top: rect.top + r.top, width: r.right - r.left, height: r.bottom - r.top };
    const key = `${sel}|${[box.left, box.top, box.width, box.height].map((v) => Math.round(v / 2)).join(',')}`;
    if (key === this.regionKey) return;
    if (this.regionSlug && this.regionSlug !== sel) this.ctx.report.modelRect?.(this.regionSlug, null);
    this.regionKey = key;
    this.regionSlug = sel;
    this.ctx.report.modelRect?.(sel!, box);
  }

  private leaderText(id: string): string {
    const key = `scene.leader.${id}`;
    const v = this.ctx.t(key);
    if (v && v !== key) return v;
    const lang = this.ctx.getLang();
    return LEADER_TEXT[id]?.[lang === 'en' ? 'en' : 'ru'] ?? id;
  }

  private updateLeaders(W: number, H: number, alt: number, modelOpacity: number): void {
    if (!this.leaders) return;
    const w = this.stage.world;
    const pose = this.lastPose;
    if (!pose) return;
    const hide = 1 - modelOpacity;
    const ahead = (distM: number, y: number, azDeg: number): V3 => {
      const a = ((pose.yawDeg + azDeg) * Math.PI) / 180;
      return [-Math.sin(a) * distM, y, -Math.cos(a) * distM];
    };
    const list: LeaderSpec[] = [
      { id: 'pad', at: w.project([w.pad.x - 7.6, 0, w.pad.z + 2], W, H), text: this.leaderText('pad'), opacity: (1 - smoothstep(16, 32, alt)) * hide, side: -1 },
      { id: 'cloudBase', at: w.project(ahead(2400, 300, 16), W, H), text: this.leaderText('cloudBase'), opacity: smoothstep(150, 215, alt) * (1 - smoothstep(282, 298, alt)) * hide, side: -1 },
      { id: 'cloudTop', at: w.project(ahead(2600, 700, 14), W, H), text: this.leaderText('cloudTop'), opacity: smoothstep(704, 718, alt) * (1 - smoothstep(745, 752, alt)) * hide, side: -1 },
    ];
    // вне окна или под дроном — не показывать
    const dr = this.lastRect;
    for (const l of list) {
      if (!l.at) continue;
      // в поле окна, выше нижней полосы (подпись высоты справа, кнопки движения слева — ФС-С33)
      if (l.at.x < 8 || l.at.x > W - 8 || l.at.y < 24 || l.at.y > H - RESERVE_BOTTOM_PX) l.at = null;
      else if (dr && l.at.x > dr.left - 8 && l.at.x < dr.right + 8 && l.at.y > dr.top - 8 && l.at.y < dr.bottom + 8) l.at = null;
    }
    this.leaders.update(list, W, H, this.palette.ink);
  }

  /** reduced motion: смена кадра блока — перекрёстное затухание 200 мс (снимок прежнего кадра поверх). */
  private crossfade(prev: ViewPose): void {
    const gl = this.stage.canvas;
    if (!this.snap) {
      this.snap = document.createElement('canvas');
      this.snap.setAttribute('aria-hidden', 'true');
      Object.assign(this.snap.style, { position: 'absolute', left: '0', top: '0', width: '100%', height: '100%', pointerEvents: 'none', opacity: '0' });
      gl.after(this.snap);
    }
    const s = this.snap;
    // прежний кадр перерисовать и сразу скопировать (буфер WebGL без preserveDrawingBuffer живёт до конца задачи)
    this.stage.render(prev);
    s.width = gl.width || 1;
    s.height = gl.height || 1;
    const c2 = s.getContext?.('2d');
    if (!c2) return;
    try {
      c2.drawImage(gl, 0, 0);
    } catch {
      return;
    }
    s.style.transition = 'none';
    s.style.opacity = '1';
    requestAnimationFrame(() => {
      s.style.transition = 'opacity 0.2s linear';
      s.style.opacity = '0';
    });
  }
}

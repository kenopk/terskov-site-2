/**
 * Полный режим сцены: один тик (ctx.ticker = gsap.ticker) двигает всё — небо, дрон, камеру, выноски.
 * Чистая логика — в core/ (тесты), здесь только связка со страницей и three.js.
 */
import { Box3, Color, Euler, Quaternion, Vector3 } from 'three';
import { color as designColor } from '../../design-tokens.json';
import { curves, drone as droneTokens, performance as perfTokens } from '../../motion-tokens.json';
import type { DroneState, SceneApi, SceneContext } from '../client/scene-contract.ts';
import type { SectionId } from '../content/schema.ts';
import { damp, FlightAttitude } from './core/attitude.ts';
import { Choreographer, chooseJointShift, closeHoldPosition, computeCloseScale, type ChoreoFrame, type ChoreoTokens, type Phase } from './core/choreo.ts';
import { makeEases } from './core/easing.ts';
import { autoCloseUpEligible, type Quality, type SceneProfile } from './core/mode.ts';
import { LowFpsWatch, QualityGovernor, type QualityState } from './core/quality.ts';
import { TransitGate } from './core/transit.ts';
import { avoidOffset } from './core/avoid.ts';
import { gazeOffsets, LOOK, liveStationPosition, pinWeight } from './core/look.ts';
import { boxCorners, closeupSpec, fitDistance, HEADER_PX } from './core/framing.ts';
import { boundsOf, fromDom, intersects, type Rect as SRect } from './core/rect.ts';
import { stationTransition, worldPose } from './core/world.ts';
import { HudOverlay } from './overlay/hud.ts';
import { NARROW_PX, scrollPose, sectionProgress, stationsFromConfig, type Station } from './core/stations.ts';
import { clamp, DEG, type V3 } from './core/vec.ts';
import { DebugOverlay } from './debug.ts';
import { CalloutOverlay, type Rect } from './overlay/callouts.ts';
import { PartLabels } from './overlay/part-labels.ts';
import { ShowcaseDirector, type DirectorFrame } from './showcase-director.ts';
import { LOW_FPS_KEY, StatusBoard, type FailReason } from './status.ts';
import { SHOWCASE } from './core/showcase.ts';
import { ShowcaseRig } from './webgl/showcase.ts';
import { mixPresets, presetFor, type SkyUniforms } from './sky/sky-model.ts';
import { Stage, type StageOpts } from './webgl/stage.ts';

const V2 = droneTokens.v2;
const VFOV = V2.camera.vfovDeg;
const CAM0: V3 = [0, 0, 5];
const TAN_H = Math.tan((VFOV * Math.PI) / 360);
const HOVER = droneTokens.hover;
const FIRST_FRAME_FADE = 0.6;
/** Ф1: ниже — глубже по лестнице качества (десктоп / профиль lite), кадров/с */
const LOW_FPS = 24;
const LOW_FPS_LITE = 20;


type Lift = number | 'parked';

export interface ControllerDeps {
  /** Для тестов: подмена WebGL-сцены (в Node нет WebGL2). */
  createStage?: (o: StageOpts) => Stage;
  /** window.__scene и плашка причины (index.ts) */
  status?: StatusBoard;
  /** стартовое качество (core/mode.ts) */
  quality?: Quality;
  /** R40: профиль (lite — телефон/планшет) */
  profile?: SceneProfile;
  /**
   * Ф1: посетитель уже вернул анимацию после авто-статики (низкий fps) в этом сеансе — больше не выключаться
   * самим: качество опускается до нижней ступени, но статичного режима нет.
   */
  keepAlive?: boolean;
}

export async function mountFull(ctx: SceneContext, deps: ControllerDeps = {}): Promise<SceneApi | void> {
  const c = new Controller(ctx, deps);
  const ok = await c.init();
  return ok ? c.api : undefined;
}

class Controller {
  private readonly ctx: SceneContext;
  private stage!: Stage;
  private readonly eases = makeEases(curves);
  private readonly choreo: Choreographer;
  private readonly attitude = new FlightAttitude(V2);
  private overlay: CalloutOverlay | null = null;
  private debug: DebugOverlay | null = null;
  private readonly skyEnabled: boolean;

  private stations: Station[] = [];
  private centers: number[] = [];
  private heroDepth = 5;
  private heroSpanPx = 280;
  private nameRectDoc: Rect | null = null;

  private now = 0;
  private started = false;
  private handoverAt = NaN;
  private modelAt = NaN;
  private startAt = NaN;
  private phase: Phase | 'idle' = 'idle';
  private reported: DroneState = 'idle';
  private firstFrameAt = NaN;
  private firstFrameReported = false;
  private dead = false;
  private onScreen = true;

  private velPrev: V3 = [0, 0, 0];
  private acc: V3 = [0, 0, 0];
  private hoverW = 0;
  private pointer = { x: 0, y: 0 };
  private pointerS = { x: 0, y: 0 };
  private pointerPx = { x: -1, y: -1 };
  private lookW = 0;
  private projectX: number | null = null;
  private yawExtra = 0;
  private flowVel: [number, number] = [0, 0.3];
  private trailOpacity = 0;
  private slowFrames = 0;
  private scrollAtStart = 0;
  private calloutsLive = false;
  private skyCache = '';
  private lastSky: SkyUniforms | null = null;
  private readonly offs: Array<() => void> = [];
  private readonly tickFn = (time: number, deltaMs: number) => this.tick(time, deltaMs);

  private readonly deps: ControllerDeps;
  private readonly status: StatusBoard;
  private governor: QualityGovernor | null = null;
  private rig: ShowcaseRig | null = null;
  private director: ShowcaseDirector | null = null;
  private labels: PartLabels | null = null;
  private show: DirectorFrame = { mood: 0, escort: 0, side: 1, transition: 0, haze: 0, focus: null, modelRects: [], topReserve: 0, tabRects: [] };
  private hud: HudOverlay | null = null;
  /** габарит модели дрона в осях корня (для кадрирования крупного плана, R32) */
  private droneBox: [V3, V3] | null = null;
  private hudDroneW = 0;
  private lastDroneRect = '';
  /** мир (R33): сглаженные высота, разворот и крен неба */
  private skyAlt = 1;
  private skyYaw = 0;
  private skyYawPrev = 0;
  private skyRoll = 0;
  private skyPitch = 0;
  /** обход плашек (п. 7): сглаженный сдвиг позы, px */
  private avoid = { dx: 0, dy: 0 };
  private avoidTarget: { dx: number; dy: number } | null = null;
  private plateEls: HTMLElement[] = [];
  private escortSide = 1;
  private transitionW = 0;
  private mood = 0;
  private paused = false;
  private tickErrors = 0;
  /** R40: облегчённый профиль (телефон/планшет) */
  private readonly lite: boolean;
  /** R40: устойчиво низкий fps → нижняя ступень → статичный режим */
  private lowFps: LowFpsWatch | null = null;
  /** R3-2: «телепорт» дрона на большом скачке прокрутки */
  private readonly transit = new TransitGate();
  private droneScale = 1;
  /** R45: станции, которые задаёт страница (layout.droneStations / [data-drone-station]) — слоты по id секции */
  private readonly stationEls = new Map<string, HTMLElement>();
  /** id станций, которые в этом кадре стоят по слоту страницы */
  private readonly liveIds = new Set<string>();
  /** глубина станций из drone.config (запас для узкого слота) */
  private configDepth = new Map<string, number>();
  private configYaw = new Map<string, number>();
  /** R45: точка «взгляда» (px окна) и сглаженный доворот */
  private lookPoint: { x: number; y: number } | null = null;
  private lookYaw = 0;
  private lookPitch = 0;
  private lookActive = 0;
  /** R45: проекция дрона по последнему кадру (SceneApi.droneScreen) */
  private screenDrone: { x: number; y: number; span: number } | null = null;

  constructor(ctx: SceneContext, deps: ControllerDeps) {
    this.ctx = ctx;
    this.deps = deps;
    this.status = deps.status ?? new StatusBoard();
    this.paused = Boolean(ctx.motion.paused);
    this.choreo = new Choreographer(V2 as unknown as ChoreoTokens, this.eases, ctx.callouts.items.length);
    this.skyEnabled = ctx.data.background.mode !== 'image';
    this.lite = deps.profile === 'lite';
  }

  get api(): SceneApi {
    return {
      closeUp: () => this.closeUp(),
      release: () => this.release(),
      destroy: () => this.destroy(),
      setPaused: (p: boolean) => {
        this.paused = p;
      },
      lookAt: (x: number, y: number) => this.setLook(Number.isFinite(x) && Number.isFinite(y) ? { x, y } : null),
      lookAway: () => this.setLook(null),
      droneScreen: () => (this.screenDrone ? { ...this.screenDrone } : null),
    };
  }

  async init(): Promise<boolean> {
    const { ctx } = this;
    try {
      const o: StageOpts = { host: ctx.canvasHost, dprMax: perfTokens.dprMax, vfovDeg: VFOV, skyEnabled: this.skyEnabled, lite: this.lite, onFail: (r) => this.fail(r) };
      this.stage = this.deps.createStage ? this.deps.createStage(o) : new Stage(o);
    } catch (e) {
      this.status.set('failed', 'renderer', `WebGLRenderer не создан: ${String(e)}`);
      ctx.report.event('webgl_fail');
      ctx.report.state('failed');
      return false;
    }
    // качество: стартовое по режиму, дальше — по fps
    const A = perfTokens.adaptiveDpr;
    const low = this.deps.quality === 'low';
    // R38: на десктопе (точный указатель, широкое окно) небо не ниже 0,5; окно замера — кадры переднего плана
    const desktop = ctx.motion.finePointer && innerWidth >= 1024 && !this.lite;
    // R40: lite — короткая лестница (dpr ≤ 1,5, небо 0,3) и окно замера короче (на телефоне реагировать быстрее)
    this.governor = new QualityGovernor({
      dprStart: this.stage.dpr, minDpr: A.minDpr, step: A.step, frameMsThreshold: A.frameMsThreshold,
      framesWindow: this.lite ? 30 : Math.max(45, A.framesWindow), low, desktop, lite: this.lite,
      // Ф1: глубокий ярус — порог 24 кадра/с (телефон держит 21–23 и выглядит нормально — для lite 20)
      deepFrameMs: 1000 / (this.lite ? LOW_FPS_LITE : LOW_FPS),
    });
    if ((low || this.lite || this.governor.state.skyScale !== this.stage.skyScale) && this.stage.setQuality) this.stage.setQuality(this.governor.state);
    this.lowFps = new LowFpsWatch({ fps: this.lite ? LOW_FPS_LITE : LOW_FPS, noStatic: Boolean(this.deps.keepAlive) });
    this.applyFx(this.governor.state);
    this.status.patch({ quality: low ? 'low' : 'high', qualityLevel: this.governor.state.level, q: this.qualitySummary() });
    this.setupShowcase();
    ctx.report.event('webgl');
    this.stage.resize(innerWidth, innerHeight);
    this.measure();
    this.applySky(0, 0, 0, true);
    this.stage.precompile();
    if (this.stage.isFailed) return false;
    this.status.set('running', 'ok', low ? 'качество low' : '');
    if (new URLSearchParams(location.search).has('debug')) this.debug = new DebugOverlay();
    this.overlay = ctx.callouts.items.length ? new CalloutOverlay(ctx.layer, ctx.callouts.items, V2.callouts.order) : null;
    this.collectPlates();

    this.offs.push(
      ctx.on('abort', () => this.release()),
      ctx.on('resize', () => this.onResize()),
      ctx.on('langchange', () => {
        this.overlay?.invalidate();
        this.labels?.relabel();
        this.director?.relabel();
      }),
      ctx.on('motionpause', ({ paused }) => {
        this.paused = paused;
      }),
      ctx.on('pointer', (p) => {
        this.pointer = p;
        this.pointerPx = { x: ((p.x + 1) / 2) * innerWidth, y: ((p.y + 1) / 2) * innerHeight };
      }),
      ctx.on('dronelook', (d) => this.setLook(d && Number.isFinite(d.x) && Number.isFinite(d.y) ? { x: d.x, y: d.y } : null)),
      ctx.on('projecthover', (d) => {
        this.projectX = d ? d.rect.left + d.rect.width / 2 : null;
      }),
      ctx.on('visibility', ({ hidden }) => {
        if (!hidden) this.velPrev = [0, 0, 0];
      }),
    );
    // холст вне экрана (если раскладка страницы сделает его не фиксированным) — не рисуем
    if ('IntersectionObserver' in window) {
      const io = new IntersectionObserver((es) => {
        this.onScreen = es.some((e) => e.isIntersecting);
      });
      io.observe(ctx.canvasHost);
      this.offs.push(() => io.disconnect());
    }
    if ('ResizeObserver' in window) {
      const ro = new ResizeObserver(() => this.measure());
      ro.observe(document.body);
      this.offs.push(() => ro.disconnect());
    }
    ctx.ticker.add(this.tickFn);

    // модель
    const cfg = ctx.data.drone.model;
    ctx.report.event('model_start');
    this.status.patch({ drone: 'loading' });
    this.stage.drone
      .load(ctx.assetUrl(cfg.src), cfg, designColor.signal, (f, kb) => ctx.report.progress(f, kb))
      .then(() => {
        if (this.dead) return;
        ctx.report.progress(1);
        // R40, прелоадер: вся тяжёлая синхронная работа (компиляция шейдеров дрона, PMREM) — ДО события 'model':
        // по нему прелоадер может начать сворачиваться, и длинный кадр компиляции пришёлся бы на его анимацию
        if (!this.lite) this.stage.drone.ensureTrails(this.stage.scene, new Color(designColor.plate));
        this.droneBox = this.measureDroneBox();
        this.measure();
        this.stage.precompile();
        if (this.dead || this.stage.isFailed) return;
        ctx.report.event('model');
        ctx.report.event('light');
        this.status.patch({ drone: 'ready' });
        this.modelAt = this.now;
        this.maybeStart();
      })
      .catch((e) => {
        if (this.dead) return;
        // модели дрона нет — небо и витрина продолжают работать, страница показывает статичный кадр дрона
        this.status.patch({ drone: 'failed' });
        this.status.note('model', `модель дрона не загрузилась: ${e instanceof Error ? e.message : String(e)}`);
        ctx.report.event('model_fail');
        ctx.report.state('failed');
      });
    ctx.handover.then(() => {
      this.handoverAt = this.now;
      this.maybeStart();
    });
    return true;
  }

  // ---------------------------------------------------------------- витрина

  private setupShowcase(): void {
    const items = this.ctx.showcase?.items ?? [];
    if (!items.length) return;
    const st = this.stage as Stage & { renderer?: Stage['renderer'] };
    let director: ShowcaseDirector | null = null;
    const rig = new ShowcaseRig(st.renderer ?? null, designColor.signal, (slug, s, ex) => director?.onState(slug, s, ex?.error));
    rig.resize(innerWidth, innerHeight);
    this.labels = new PartLabels(this.ctx.layer, () => this.ctx.getLang());
    this.hud ??= new HudOverlay(this.ctx.layer);
    director = new ShowcaseDirector({
      items,
      rig,
      labels: this.labels,
      hud: this.hud,
      temporaryText: () => this.ctx.t('ui.droneTemporary'),
      eases: this.eases,
      report: (slug, s) => this.ctx.report.exhibit?.(slug, s),
      status: (slug, s) => this.status.showcase(slug, s),
      turn: (slug, i) => this.ctx.report.showcaseTurn?.(slug, i),
      // R3-4: в памяти до 4 моделей (lite — 3), остальные — из ArrayBuffer при возврате
      maxResident: this.lite ? 3 : 4,
    });
    this.rig = rig;
    this.director = director;
    st.overlays?.push({ scene: rig.scene, camera: rig.camera, active: () => rig.active });
  }

  // ---------------------------------------------------------------- раскладка

  private measure(): void {
    const { ctx } = this;
    const W = innerWidth;
    const H = innerHeight;
    const aspect = W / H;
    const sy = window.scrollY;
    const order = ctx.data.sections.filter((id) => ctx.layout.sections[id]);
    const cfg = { sections: ctx.data.drone.sections.filter((s) => order.includes(s.id as SectionId)) };
    // порядок станций — порядок секций на странице
    cfg.sections.sort((a, b) => order.indexOf(a.id as SectionId) - order.indexOf(b.id as SectionId));
    const all = stationsFromConfig(cfg, W, aspect, V2.sectionCameraShots as unknown as Record<string, { orbitYawDeg: number; elevationDeg: number }>);
    // сторона дрона — из раскладки страницы (layout.droneX), величина сдвига — из drone.config
    for (const s of all) {
      const dx = ctx.layout.droneX[s.id as SectionId];
      if (W >= NARROW_PX && dx != null) s.position[0] = dx === 0 ? 0 : dx * (Math.abs(s.position[0]) || 1.51);
    }
    // место покоя в hero — из блока страницы droneSlot (центр и ширина размаха)
    const hero = all.find((s) => s.id === 'hero');
    const slot = ctx.layout.droneSlot.getBoundingClientRect();
    if (hero && slot.width > 40) {
      const cx = slot.left + slot.width / 2;
      const cy = slot.top + sy + slot.height / 2;
      const d = clamp(H / (2 * TAN_H * slot.width), 3.2, 9);
      const nx = (cx / W) * 2 - 1;
      const ny = 1 - (cy / H) * 2;
      hero.position = [nx * TAN_H * aspect * d, ny * TAN_H * d, CAM0[2] - d];
      this.heroSpanPx = slot.width;
    } else if (hero) {
      this.heroSpanPx = H / (2 * TAN_H * (CAM0[2] - hero.position[2]));
    }
    if (hero) this.heroDepth = CAM0[2] - hero.position[2];
    this.configDepth = new Map(all.map((s) => [s.id, CAM0[2] - s.position[2]]));
    this.configYaw = new Map(all.map((s) => [s.id, s.yawDeg]));
    this.stations = all;
    this.liveIds.clear();
    this.applyLiveStations(W, H);
    this.centers = order.map((id) => {
      const r = ctx.layout.sections[id]!.getBoundingClientRect();
      return r.top + sy + r.height / 2;
    });
    this.director?.measure(sy);
    const nr = ctx.layout.heroName.getBoundingClientRect();
    this.nameRectDoc = { left: nr.left, right: nr.right, top: nr.top + sy, bottom: nr.bottom + sy };

    // крупный план: масштаб и высота — под именем, не шире 92 % окна
    const hpx = this.heroSpanPx * 0.32;
    const nameBottom = this.nameRectDoc.bottom + 16;
    const s = computeCloseScale({ viewW: W, droneHeroWpx: this.heroSpanPx * 1.05, droneHeroHpx: hpx, freeHeightPx: H * 0.95 - nameBottom });
    const half = (hpx * s) / 2;
    const cyPx = clamp(Math.max(H * 0.58, nameBottom + half), 0, H * 0.95 - half);
    // R32: по габариту модели — 60–70 % высоты окна, целиком в кадре, над полосой кнопки (core/framing.ts);
    // до загрузки модели — прежний расчёт по месту покоя
    const closeHold = (hero && this.closeHoldByBox(W, H, hero.position)) || closeHoldPosition(s, 1 - (cyPx / H) * 2, VFOV, CAM0, this.heroDepth);
    // путь подлёта motion задевал угол блока имени+роли на нашей раскладке — сдвигаем стык кривых,
    // пока путь не пройдёт мимо (проверка по проекции; tests/scene/controller.test.ts на 5 размерах окна)
    const shot = V2.sectionCameraShots.hero;
    const jointShift = hero
      ? chooseJointShift(V2.approach.path.segments, closeHold, { left: nr.left, right: nr.right, top: nr.top + sy, bottom: nr.bottom + sy }, {
          W, H, vfovDeg: VFOV, cam: CAM0, pivot: hero.position, orbitYawDeg: shot.orbitYawDeg, elevationDeg: shot.elevationDeg,
        })
      : ([0, 0, 0] as V3);
    this.choreo.setGeometry({ closeHold, jointShift });
  }

  /** Габарит модели дрона в осях корня (корень временно в нуле — хореография его уже могла повернуть). */
  private measureDroneBox(): [V3, V3] | null {
    const root = this.stage.drone.root;
    if (!this.stage.drone.hasModel) return null;
    const p = root.position.clone();
    const q = root.quaternion.clone();
    root.position.set(0, 0, 0);
    root.quaternion.identity();
    root.updateMatrixWorld(true);
    const b = new Box3().setFromObject(this.stage.drone.holder);
    root.position.copy(p);
    root.quaternion.copy(q);
    root.updateMatrixWorld(true);
    if (b.isEmpty()) return null;
    return [b.min.toArray() as V3, b.max.toArray() as V3];
  }

  /**
   * Точка крупного плана по габариту дрона (R32): в осях настоящей камеры hero (она повёрнута вокруг станции
   * на ракурс sectionCameraShots.hero — прежний расчёт этого не учитывал, отсюда обрезанный низ), поза — closeHold.
   */
  private closeHoldByBox(W: number, H: number, heroPivot: V3): V3 | null {
    if (!this.droneBox) return null;
    const shot = V2.sectionCameraShots.hero;
    const camQ = new Quaternion().setFromEuler(new Euler(-shot.elevationDeg * DEG, shot.orbitYawDeg * DEG, 0, 'YXZ'));
    const off = new Vector3(CAM0[0] - heroPivot[0], CAM0[1] - heroPivot[1], CAM0[2] - heroPivot[2]).applyQuaternion(camQ);
    const camPos = new Vector3(heroPivot[0], heroPivot[1], heroPivot[2]).add(off);
    const CH = V2.closeHold;
    const droneQ = new Quaternion().setFromEuler(new Euler(-CH.pitchDeg * DEG, CH.yawDeg * DEG, CH.rollDeg * DEG, 'YXZ'));
    const rel = camQ.clone().invert().multiply(droneQ);
    const pts = boxCorners(this.droneBox[0], this.droneBox[1]).map((c) => new Vector3(c[0], c[1], c[2]).applyQuaternion(rel).toArray() as V3);
    // запас на покачивание висения и доворот подвеса: область на 3 % меньше
    const spec = closeupSpec(W, H, VFOV);
    const shrink = Math.min(W, H) * 0.03;
    spec.box = { left: spec.box.left + shrink, right: spec.box.right - shrink, top: spec.box.top + shrink, bottom: spec.box.bottom - shrink };
    const fit = fitDistance(pts, spec);
    const piv = new Vector3(...fit.pivot).applyQuaternion(camQ).add(camPos);
    return piv.toArray() as V3;
  }

  /** Плашки текста (контракт v4 layout.plates, иначе [data-plate]). */
  private collectPlates(): void {
    const own = this.ctx.layout.plates;
    if (own && own.length) this.plateEls = [...own];
    else if (typeof document !== 'undefined') this.plateEls = [...document.querySelectorAll<HTMLElement>('[data-plate]')];
    // R45: станции страницы (навыки — центр орбит)
    this.stationEls.clear();
    const st = this.ctx.layout.droneStations;
    if (st) {
      for (const [id, el] of Object.entries(st)) if (el) this.stationEls.set(id, el);
    } else if (typeof document !== 'undefined') {
      for (const el of document.querySelectorAll<HTMLElement>('[data-drone-station]')) {
        const id = el.dataset.droneStation;
        if (id) this.stationEls.set(id, el);
      }
    }
  }

  /**
   * R45: станции по слотам страницы — в каждом кадре (слот может лежать в sticky-кадре и ехать с прокруткой).
   * Слот не показан (нулевой размер) — станция из drone.config, как была (measure() её восстанавливает).
   */
  private applyLiveStations(W: number, H: number): void {
    if (!this.stationEls.size || !this.stations.length) return;
    const hero = this.stations.find((s) => s.id === 'hero');
    let lost = false;
    for (const s of this.stations) {
      const el = this.stationEls.get(s.id);
      if (!el || s.id === 'hero') continue;
      const live = liveStationPosition(el.getBoundingClientRect(), W, H, TAN_H, CAM0[2], this.configDepth.get(s.id) ?? 5);
      if (!live) {
        if (this.liveIds.delete(s.id)) lost = true;
        continue;
      }
      s.position = live.position;
      // по центру — к зрителю, как в покое героя (рыскание станции hero), иначе — как в drone.config
      s.yawDeg = live.centered && hero ? hero.yawDeg : (this.configYaw.get(s.id) ?? s.yawDeg);
      this.liveIds.add(s.id);
    }
    // слот спрятали (сменился режим «орбиты» → «список») — вернуть станцию из drone.config
    if (lost) this.measure();
  }

  private setLook(p: { x: number; y: number } | null): void {
    this.lookPoint = p;
  }

  private onResize(): void {
    if (!this.stage) return;
    this.stage.resize(innerWidth, innerHeight);
    this.rig?.resize(innerWidth, innerHeight);
    this.collectPlates();
    this.measure();
    this.overlay?.invalidate();
  }

  // ---------------------------------------------------------------- старт и API

  private maybeStart(): void {
    if (this.started || Number.isNaN(this.handoverAt) || Number.isNaN(this.modelAt) || this.dead) return;
    this.started = true;
    const { motion } = this.ctx;
    const late = this.modelAt - this.handoverAt > 3;
    const eligible = autoCloseUpEligible({
      mode: 'full',
      seen: !motion.firstVisit,
      scrollY: motion.openedAtTop ? 0 : innerHeight,
      innerHeight,
      hash: '',
      width: innerWidth,
      pointerFine: motion.finePointer,
    });
    const startAt = Math.max(this.handoverAt + 0.6, this.modelAt);
    this.startAt = startAt;
    this.scrollAtStart = this.ctx.getScroll().y;
    // v3.2: полный подлёт — только если стоим у спавна (страница собрана снизу вверх, спавн внизу)
    const fromBottom = Math.max(0, document.documentElement.scrollHeight - innerHeight) - window.scrollY;
    const kind = eligible && !late && fromBottom < 0.25 * innerHeight ? 'full' : 'short';
    this.choreo.start(kind, startAt, this.currentTarget().position);
  }

  private closeUp(): void {
    if (!this.started || this.dead) return;
    if (this.choreo.busy) return;
    this.scrollAtStart = this.ctx.getScroll().y;
    this.choreo.start('replay', this.now, this.stage.drone.root.position.toArray() as V3);
  }

  private release(): void {
    if (!this.started || !this.choreo.busy) return;
    this.choreo.abort(this.now);
    try {
      sessionStorage.setItem('drone.closeup.seen', '1');
    } catch {
      /* песочница */
    }
  }

  private fail(reason = ''): void {
    if (this.dead) return;
    const kind: FailReason = reason.startsWith('low-fps')
      ? 'low-fps'
      : reason.startsWith('shader') ? 'shader' : reason.startsWith('context lost') ? 'context-lost' : reason.startsWith('exception') ? 'exception' : 'renderer';
    // R40: низкий fps — не ошибка, а переход в статичный режим (рендеры, постер неба)
    this.status.set(kind === 'low-fps' ? 'static' : 'failed', kind, reason);
    if (kind === 'low-fps') {
      // Ф1: страница может предложить «Продолжить анимацию» (повторный mount — уже без авто-статики)
      try {
        sessionStorage.setItem(LOW_FPS_KEY, '1');
      } catch {
        /* песочница */
      }
      document.dispatchEvent(new CustomEvent('scene:lowfps', { detail: { reason } }));
    }
    this.ctx.report.event('webgl_fail');
    this.ctx.report.state('failed');
    for (const it of this.ctx.showcase?.items ?? []) this.ctx.report.exhibit?.(it.slug, 'failed');
    this.destroy();
    // постер неба снова виден (он гаснет по классу scene-ready после первого кадра)
    document.documentElement.classList.remove('scene-ready');
  }

  private destroy(): void {
    if (this.dead) return;
    this.dead = true;
    this.ctx.ticker.remove(this.tickFn);
    this.offs.forEach((f) => f());
    this.overlay?.destroy();
    this.labels?.destroy();
    // Ф2: HUD (уголки, таб «VTOL · модель временная», ярлыки витрины) — тоже уходит, иначе висит над статикой
    this.hud?.destroy();
    this.hud = null;
    if (typeof document !== 'undefined') document.documentElement.classList.remove('is-lowfx');
    this.rig?.dispose();
    this.debug?.destroy();
    this.ctx.callouts.setMode('hidden');
    this.stage?.destroy();
  }

  // ---------------------------------------------------------------- кадр

  private currentTarget() {
    const y = this.ctx.getScroll().y;
    const { index, p } = sectionProgress(this.centers, y + innerHeight / 2);
    const pose = scrollPose(this.stations, index, p, {
      dwell: droneTokens.scroll.dwell,
      ease: this.eases.traverse,
      arcDepthPerUnit: V2.scroll.arcDepthPerUnit,
      arcClimbPerUnit: V2.scroll.arcClimbPerUnit,
      cameraLag: droneTokens.scroll.camera.lagBehindDrone,
    });
    return { ...pose, index, p };
  }

  private applySky(index: number, p: number, now: number, force = false): void {
    if (!this.stations.length) return;
    const a = this.stations[Math.min(index, this.stations.length - 1)]!;
    const b = this.stations[Math.min(index + 1, this.stations.length - 1)]!;
    const t = this.eases.daylight(clamp(p, 0, 1));
    const key = `${a.id}|${b.id}|${t.toFixed(3)}`;
    if (!force && key === this.skyCache) return;
    this.skyCache = key;
    this.lastSky = mixPresets(presetFor(a.id), presetFor(b.id), t);
    this.stage.setSky(this.lastSky, now);
  }

  private tick(time: number, deltaMs: number): void {
    if (this.dead || this.stage.isFailed || !this.onScreen || document.hidden) return;
    try {
      this.frame(time, deltaMs);
      this.tickErrors = 0;
    } catch (e) {
      // одно исключение — пропускаем кадр; повторяется — запасной режим с причиной (не спамим консоль каждый кадр)
      this.tickErrors++;
      if (this.tickErrors === 1) console.warn('scene: исключение в кадре', e);
      if (this.tickErrors >= 3) this.fail(`exception: ${e instanceof Error ? `${e.message}\n${e.stack ?? ''}` : String(e)}`);
    }
  }

  private frame(time: number, deltaMs: number): void {
    const t0 = performance.now();
    this.now = time;
    const dt = clamp(deltaMs / 1000, 0, perfTokens.dtClampMax);
    const W = innerWidth;
    const H = innerHeight;
    const stage = this.stage;
    const drone = stage.drone;

    this.applyLiveStations(W, H);
    const pose = this.currentTarget();
    this.applySky(pose.index, pose.p, time);
    // замеры плашек — до любых записей в DOM в этом кадре (без принудительной перекладки)
    this.readPlates(W, H);

    // ---- витрина: модели проектов, подписи; дрон уходит «сопровождать»
    if (this.director) {
      this.show = this.director.frame(this.ctx.getScroll().y, W, H, dt, time, this.paused);
      this.applyEscort(pose, this.show, W, H, dt);
    }
    this.mood = damp(this.mood, this.show.mood, 6, dt);
    stage.sky.setMood?.(SHOWCASE.sky.blur * this.mood, SHOWCASE.sky.dim * this.mood);
    // ---- мир (R33): высота над облаками, разворот и наклон взгляда, крен на развороте, дымка между проектами
    this.updateWorld(pose.index, pose.p, dt, time, H);
    // ---- дрон не уходит под плашки (п. 7): только в спокойном полёте по прокрутке
    if (!this.choreo.busy) this.applyAvoid(pose, W, H, dt);
    // переход между станциями или проектами — вираж и следы
    const bell = Math.max(stationTransition(pose.p, droneTokens.scroll.dwell), this.show.transition * this.show.escort);
    this.transitionW = damp(this.transitionW, bell, 5, dt);

    // прерывание по самой прокрутке (страховка к событию abort)
    if (this.choreo.busy && Math.abs(this.ctx.getScroll().y - this.scrollAtStart) > 8) this.release();

    // R3-2: большой скачок прокрутки (меню, резкий жест) — «телепорт»: дрон гаснет и проявляется уже на месте
    const tr = this.transit.frame(this.ctx.getScroll().y, H, dt, this.choreo.busy || !this.started);
    if (tr.reappeared) {
      this.choreo.resetScrollVelocity();
      this.attitude.reset(NaN);
      drone.resetTrails?.();
      this.trailOpacity = 0;
      this.acc = [0, 0, 0];
      this.avoidSnap = true;
    }
    if (tr.fast) this.avoidSnap = true;

    let f: ChoreoFrame | null = null;
    if (this.started && time >= this.startAt) {
      const holdRead = this.isPointerOverDrone() || (this.overlay?.hit(this.pointerPx.x, this.pointerPx.y) ?? false);
      f = this.choreo.update(time, { position: pose.position, yawDeg: pose.yawDeg, pitchDeg: pose.pitchDeg, rollDeg: pose.rollDeg }, { holdRead });
      drone.root.visible = drone.hasModel && !tr.hidden;
      this.onPhase(f.phase);
    }
    if (Math.abs(tr.scale - this.droneScale) > 1e-4) {
      this.droneScale = tr.scale;
      drone.root.scale.setScalar(Math.max(1e-3, tr.scale));
    }

    // ---- дрон
    if (f) {
      const vel = f.velocity;
      if (dt > 0) {
        for (let k = 0; k < 3; k++) this.acc[k] = damp(this.acc[k]!, (vel[k]! - this.velPrev[k]!) / dt, 8, dt);
      }
      this.velPrev = [...vel] as V3;

      // взгляд на курсор (только pointer: fine) и доворот к строке проекта
      const fine = this.ctx.motion.finePointer && !this.paused;
      this.pointerS.x = damp(this.pointerS.x, fine ? this.pointer.x : 0, 4, dt);
      this.pointerS.y = damp(this.pointerS.y, fine ? this.pointer.y : 0, 4, dt);
      let yawProj = 0;
      if (this.projectX != null && f.phase === 'scroll') {
        const sp = stage.project(drone.root.position, { x: 0, y: 0 });
        yawProj = clamp(((this.projectX - sp.x) / W) * 30, -10, 10);
      }
      this.yawExtra = damp(this.yawExtra, yawProj, 6, dt);
      const speed = Math.hypot(vel[0], vel[1], vel[2]);
      this.lookW = damp(this.lookW, f.phase === 'scroll' && speed < 0.6 ? 1 : f.phase === 'close' ? 0.35 : 0, 3, dt);
      // R45: «взгляд» на точку страницы (узел орбиты навыков): ≤ 8° рыскания, ≤ 4° тангажа, λ 3; курсорный взгляд уступает
      const look = this.lookPoint && f.phase === 'scroll' && !this.paused && !this.ctx.motion.reduced ? this.lookPoint : null;
      const g = look ? gazeOffsets(look, stage.project(drone.root.position, { x: 0, y: 0 }), W, H) : { yawDeg: 0, pitchDeg: 0 };
      this.lookYaw = damp(this.lookYaw, g.yawDeg, LOOK.lambda, dt);
      this.lookPitch = damp(this.lookPitch, g.pitchDeg, LOOK.lambda, dt);
      this.lookActive = damp(this.lookActive, look ? 1 : 0, LOOK.lambda, dt);
      const cursorW = this.lookW * (1 - this.lookActive);

      const att = this.attitude.update(dt, vel, this.acc, {
        baseYawDeg: f.baseYawDeg + this.yawExtra + this.pointerS.x * 7 * cursorW + this.lookYaw,
        basePitchDeg: f.basePitchDeg - this.pointerS.y * 4 * cursorW + this.lookPitch,
        baseRollDeg: f.baseRollDeg + (f.phase === 'scroll' ? this.bankExtra(vel, f.baseYawDeg) : 0),
        wPOverride: f.wPOverride,
        yawMode: f.yawMode,
      });

      // покачивание висения (сумма синусоид), гаснет на манёвре
      this.hoverW = damp(this.hoverW, this.paused ? 0 : f.hoverScale * (speed > 0.6 ? 0.3 : 1), 3, dt);
      const ch = HOVER.channels;
      const ph = HOVER.phaseOffsets;
      const sinc = (i: number) => Math.sin((2 * Math.PI * time) / ch[i]!.period + ph[i]!) * ch[i]!.amplitude * this.hoverW;
      drone.root.position.set(f.position[0] + sinc(1), f.position[1] + sinc(0), f.position[2]);
      drone.root.rotation.set((-att.pitchDeg - sinc(3)) * DEG, att.yawDeg * DEG, (att.rollDeg + sinc(2)) * DEG);
      drone.root.updateMatrixWorld();

      // винты
      const R = V2.rotors;
      let lift: Lift;
      if (f.rotors) lift = f.rotors.lift === 'parked' ? 'parked' : f.rotors.lift === 'maneuver' ? R.lift.maneuverRadPerSec : R.lift.hoverRadPerSec;
      else lift = att.wP > R.lift.parkWhenPlaneAbove ? 'parked' : speed > droneTokens.props.maneuverSpeedThreshold ? R.lift.maneuverRadPerSec : R.lift.hoverRadPerSec;
      const share = f.rotors ? f.rotors.pusherShare : att.wP;
      drone.updateRotors(dt, lift, R.pusher.windmillRadPerSec + (R.pusher.cruiseRadPerSec - R.pusher.windmillRadPerSec) * share, R);
      // в витрине камера подвеса смотрит на модель проекта («снимает» её)
      const lookModel = this.show.escort > 0.5 && this.show.focus != null && f.phase === 'scroll';
      const lookAt = look
        ? this.screenToWorld(look.x, look.y, 6)
        : lookModel ? this.screenToWorld(this.show.focus!.x, this.show.focus!.y, 6) : stage.camera.position;
      drone.updateGimbal(dt, f.gimbalLook || lookModel || look != null, lookAt, V2.closeHold.gimbalLook.panLimitDeg, V2.closeHold.gimbalLook.tiltLimitDeg, V2.closeHold.gimbalLook.lambda);

      // концевые следы — только самолётный режим на скорости
      const T = V2.speedTrails;
      // и на каждом переходе секций/проектов, если дрон заметно движется (вираж со следом)
      const on = (att.wP > 0.6 && speed > 4) || (f.phase === 'scroll' && this.transitionW > 0.3 && speed > 1.2) ? 1 : 0;
      this.trailOpacity = damp(this.trailOpacity, on * T.maxOpacity, on ? 1 / T.fadeIn : 1 / T.fadeOut, dt);
      // Ф1: эффекты облегчены (fx ≥ 1) — следы гаснут и больше не рисуются
      if (!this.lite) drone.updateTrails(time, this.fx >= 1 ? 0 : this.trailOpacity, T.lifetime);

      // поток облаков: вперёд к зрителю + против бокового движения дрона
      const fv0 = -vel[0] * 0.55;
      // у кромки облаков поток быстрее (облака ближе)
      const fv1 = (0.3 + Math.min(speed, 24) * 0.1) * (1 + (1 - this.skyAlt) * 1.4);
      this.flowVel[0] = damp(this.flowVel[0], clamp(fv0, -6, 6), 3, dt);
      this.flowVel[1] = damp(this.flowVel[1], fv1, 3, dt);
      this.debugState = { phase: f.phase, wP: att.wP, speed };
    } else {
      this.flowVel[1] = damp(this.flowVel[1], 0.3, 3, dt);
    }
    if (!this.paused) {
      stage.sky.flow.x += this.flowVel[0] * dt;
      stage.sky.flow.y += this.flowVel[1] * dt;
    }

    // ---- камера: лёгкая орбита по секциям + параллакс от курсора
    this.updateCamera(pose.position, pose.camera.orbitYawDeg + this.pointerS.x * 1.2, pose.camera.elevationDeg + this.pointerS.y * 0.8);
    stage.updateSkyBasis((W < H ? -1.5 : 0) + this.skyPitch, this.skyYaw, this.skyRoll);
    // R42: мягкая тень дрона на облаках (в витрине — слабее: небо размыто и притемнено)
    if (stage.setDroneShadow) {
      const vis = drone.root.visible && drone.hasModel && this.fx < 2 ? this.droneScale : 0;
      stage.setDroneShadow(vis > 0.01 ? this.droneScreenRect() : null, vis * (1 - 0.6 * this.mood));
    }
    stage.render();
    this.updateScreenDrone(tr.hidden);
    // ---- HUD дрона на крупном плане и его габарит странице (кнопка «Вернуть» вне модели)
    this.updateDroneHud(f, dt);

    // ---- выноски
    if (this.overlay) this.updateCallouts(f, W, H);

    // ---- первый кадр: холст проявляется поверх постера
    if (Number.isNaN(this.firstFrameAt)) {
      this.firstFrameAt = time;
      stage.canvas.style.opacity = '1';
    } else if (!this.firstFrameReported && time - this.firstFrameAt > FIRST_FRAME_FADE) {
      this.firstFrameReported = true;
      this.ctx.report.firstFrame();
    }

    this.adaptQuality(deltaMs, document.hidden);
    this.debug?.update({
      fps: deltaMs > 0 ? 1000 / deltaMs : 0,
      cpuMs: performance.now() - t0,
      phase: this.debugState.phase,
      section: `${this.stations[pose.index]?.id ?? '?'} → ${this.stations[pose.index + 1]?.id ?? '?'} p ${pose.p.toFixed(2)}`,
      wP: this.debugState.wP,
      speed: this.debugState.speed,
      dpr: stage.dpr,
      sky: `${stage.sky.size.w}×${stage.sky.size.h}${stage.skyEvery > 1 ? ` /${stage.skyEvery}` : ''}`,
      extra: `мир: высота ${this.skyAlt.toFixed(2)} разворот ${this.skyYaw.toFixed(0)}° дымка ${(this.show.haze * this.show.escort).toFixed(2)} вираж ${this.transitionW.toFixed(2)} · качество ур. ${this.governor?.state.level ?? 0}${this.director ? `\n${this.showcaseDebug()}` : ''}`,
    });
  }

  private showcaseDebug(): string {
    const st = this.director!.states;
    const items = this.ctx.showcase?.items ?? [];
    const on = items.map((it, i) => ({ it, s: st[i]!, g: this.director!.gateOf(i) })).filter((x) => x.s.phase !== 'hidden');
    const list = on.map((x) => `${x.it.slug} ${x.s.phase} разлёт ${x.s.explode.toFixed(2)} вид ${x.s.opacity.toFixed(2)}${x.g < 1 ? ` (стык ${x.g.toFixed(2)})` : ''}`).join(' · ');
    return `витрина: ${list || '—'}  сопровождение ${this.show.escort.toFixed(2)}`;
  }

  /** Пиксель окна → мировая точка на луче камеры дрона на расстоянии dist. */
  private screenToWorld(x: number, y: number, dist: number): Vector3 {
    const cam = this.stage.camera;
    const v = new Vector3((x / innerWidth) * 2 - 1, 1 - (y / innerHeight) * 2, 0.5).unproject(cam);
    return v.sub(cam.position).normalize().multiplyScalar(dist).add(cam.position);
  }

  /**
   * Сопровождение витрины (R33, п. 7): дрон маленьким летит в верхней полосе над моделью (не над плашкой),
   * на стыке проектов перелетает на сторону следующей модели — по прокрутке, непрерывно (вираж, следы).
   * Смешивание с позой прокрутки по весу escort (кривая traverse) — без рывков на входе и выходе.
   * Экранная точка → мир через «нулевую» камеру CAM0: орбита камеры вокруг дрона его экранную точку не меняет.
   */
  private applyEscort(pose: { position: V3; yawDeg: number; pitchDeg: number; rollDeg: number }, sh: DirectorFrame, W: number, H: number, dt: number): void {
    const w = sh.escort;
    this.escortSide = w > 0 ? sh.side : this.escortSide;
    if (w <= 0) return;
    const d = 9;
    const aspect = W / H;
    const sx = clamp(this.escortSide, -1, 1);
    const xPx = W / 2 + sx * W * 0.26;
    const strip = Math.max(HEADER_PX + 40, sh.topReserve || H * 0.15);
    const yPx = HEADER_PX + (strip - HEADER_PX) / 2 + 6;
    const nx = (xPx / W) * 2 - 1;
    const ny = 1 - (yPx / H) * 2;
    const target: V3 = [CAM0[0] + nx * TAN_H * aspect * d, CAM0[1] + ny * TAN_H * d, CAM0[2] - d];
    for (let k = 0; k < 3; k++) pose.position[k] = pose.position[k]! + (target[k]! - pose.position[k]!) * w;
    // нос — к центру кадра (к модели) со стороны полёта
    pose.yawDeg += (-sx * 40 - pose.yawDeg) * w;
    pose.pitchDeg += (5 - pose.pitchDeg) * w;
    pose.rollDeg += (0 - pose.rollDeg) * w;
    void dt;
  }

  /** Дополнительный крен на переходе: в сторону бокового движения (знаки attitude: крен + = правое крыло вниз). */
  private bankExtra(vel: V3, yawDeg: number): number {
    const psi = yawDeg * DEG;
    // правое крыло модели — −X модели → мир (−cos ψ, 0, sin ψ)
    const toRight = -vel[0] * Math.cos(psi) + vel[2] * Math.sin(psi);
    return clamp(toRight * 7, -24, 24) * this.transitionW;
  }

  /** Мир (R33): высота над облаками, разворот/наклон взгляда (по секциям, в витрине — к кромке облаков), крен на развороте, дымка. */
  private updateWorld(index: number, p: number, dt: number, time: number, H: number): void {
    const a = this.stations[Math.min(index, this.stations.length - 1)];
    const b = this.stations[Math.min(index + 1, this.stations.length - 1)];
    if (!a || !b) return;
    const wp = worldPose(a.id, b.id, this.eases.daylight(clamp(p, 0, 1)), this.show.escort);
    const first = !Number.isFinite(this.skyYawPrev) || this.now === 0;
    this.skyAlt = damp(this.skyAlt, wp.alt, 2.2, dt);
    this.skyPitch = damp(this.skyPitch, wp.pitchDeg, 2.2, dt);
    this.skyYawPrev = this.skyYaw;
    this.skyYaw = damp(this.skyYaw, wp.yawDeg, 2.2, dt);
    const rate = dt > 0 && !first ? (this.skyYaw - this.skyYawPrev) / dt : 0;
    // крен «камеры неба» на развороте: до 5°, в сторону поворота
    this.skyRoll = damp(this.skyRoll, clamp(-rate * 0.45, -5, 5), 3, dt);
    const sky = this.stage.sky as Stage['sky'] & { setAltitude?: (a: number) => void; setHaze?: SkyHaze };
    if (this.stage.setAltitude) this.stage.setAltitude(this.skyAlt);
    else sky.setAltitude?.(this.skyAlt);
    const haze = this.show.haze * this.show.escort;
    if (sky.setHaze) {
      const L = this.lastSky;
      const toS = (c: number) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);
      const col: [number, number, number] = L ? [toS(L.cloudLit[0]), toS(L.cloudLit[1]), toS(L.cloudLit[2])] : [0.96, 0.96, 0.98];
      const shade: [number, number, number] = L ? [toS(L.cloudShade[0]), toS(L.cloudShade[1]), toS(L.cloudShade[2])] : [0.7, 0.75, 0.88];
      // клочья бегут со временем и с прокруткой
      const t = (this.paused ? 0 : time) + (this.ctx.getScroll().y / Math.max(1, H)) * 1.5;
      sky.setHaze(haze, t, col, shade);
    }
  }

  /** Обход плашек: сдвиг позы, если экранный габарит дрона их задевает (сглаженно, с удержанием прежнего сдвига). */
  private applyAvoid(pose: { position: V3; from?: Station; to?: Station; e?: number }, W: number, H: number, dt: number): void {
    const drone = this.stage.drone;
    const rel: V3 = [pose.position[0] - CAM0[0], pose.position[1] - CAM0[1], pose.position[2] - CAM0[2]];
    const depth = -rel[2];
    let target = { dx: 0, dy: 0 };
    if (depth > 0.3 && drone.hasModel) {
      const ppu = H / (2 * TAN_H * depth);
      const x = (rel[0] / (depth * TAN_H * (W / H)) * 0.5 + 0.5) * W;
      const y = (0.5 - (rel[1] / (depth * TAN_H)) * 0.5) * H;
      const hw = drone.span * 0.55 * ppu;
      const hh = Math.max(drone.height, 0.12) * 0.9 * ppu;
      const view: SRect = { left: 0, top: 0, right: W, bottom: H };
      void view;
      const obstacles: SRect[] = [{ left: 0, top: 0, right: W, bottom: HEADER_PX * 0.7 }, ...this.plateRects];
      for (const r of this.show.modelRects) obstacles.push(r);
      // R3-2: и HUD-табы моделей («название · модель временная»)
      for (const r of this.show.tabRects ?? []) obstacles.push(r);
      // маленький и далёкий дрон (сопровождение) — не дальше 45 % окна; большой — не прыгает через весь экран
      let res = avoidOffset({ x, y, hw, hh, view: { w: W, h: H }, obstacles, prev: this.avoidTarget, maxR: Math.min(W, H) * 0.45 });
      // R3-9 (контакты): большая плашка по центру — рядом места нет; ищем по всему окну, иначе уменьшенный габарит
      if (!res) res = avoidOffset({ x, y, hw, hh, view: { w: W, h: H }, obstacles, prev: null, maxR: Math.hypot(W, H) * 0.6, step: 32 });
      if (!res) res = avoidOffset({ x, y, hw: hw * 0.6, hh: hh * 0.6, view: { w: W, h: H }, obstacles, prev: null, maxR: Math.hypot(W, H) * 0.6, step: 32, margin: 4 });
      target = res ?? { dx: 0, dy: 0 };
      this.avoidTarget = res;
      // быстрая прокрутка / после телепорта — сразу на свободное место (сглаживание давало «хвост» сквозь модель)
      const snap = this.avoidSnap;
      this.avoidSnap = false;
      this.avoid.dx = snap ? target.dx : damp(this.avoid.dx, target.dx, 4, dt);
      this.avoid.dy = snap ? target.dy : damp(this.avoid.dy, target.dy, 4, dt);
      // R45: на станции страницы (центр орбит навыков) дрон стоит точно в слоте — обход гаснет по весу станции
      const free = 1 - pinWeight(this.liveIds.has(pose.from?.id ?? ''), this.liveIds.has(pose.to?.id ?? ''), pose.e ?? 0);
      pose.position[0] += (this.avoid.dx * free) / ppu;
      pose.position[1] -= (this.avoid.dy * free) / ppu;
      return;
    }
    this.avoid.dx = damp(this.avoid.dx, 0, 4, dt);
    this.avoid.dy = damp(this.avoid.dy, 0, 4, dt);
  }

  private plateRects: SRect[] = [];
  /** R3-2: в следующем кадре обхода — без сглаживания */
  private avoidSnap = false;

  /** Видимые плашки текста (px окна) — один замер в начале кадра. */
  private readPlates(W: number, H: number): void {
    const view: SRect = { left: 0, top: 0, right: W, bottom: H };
    this.plateRects = [];
    if (this.choreo.busy) return;
    for (const el of this.plateEls) {
      // плашка, которую страница убрала на стыке (секция data-plate-state="off"), дрону не мешает
      if (el.closest?.('[data-plate-state="off"]')) continue;
      const r = fromDom(el.getBoundingClientRect());
      if (r.right - r.left > 20 && r.bottom - r.top > 20 && intersects(r, view)) this.plateRects.push(r);
    }
    // блок имени и роли героя (подзаголовок) — тоже препятствие на любой ширине (QA N9: на 834 дрон шёл по подзаголовку);
    // на крупном плане страница его гасит (visibility: hidden) — тогда не мешает
    const name = this.ctx.layout.heroName;
    if (name) {
      const r = fromDom(name.getBoundingClientRect());
      if (r.right - r.left > 20 && r.bottom - r.top > 10 && intersects(r, view) && visibleOpacity(name) > 0.05) this.plateRects.push(r);
    }
  }

  /** Экранный габарит дрона сейчас (px): 8 вершин габарита модели в позе корня. */
  private droneScreenRect(): SRect | null {
    if (!this.droneBox || !this.stage.drone.hasModel) return null;
    const m = this.stage.drone.root.matrixWorld;
    const pts = boxCorners(this.droneBox[0], this.droneBox[1]).map((c) => this.stage.project(new Vector3(c[0], c[1], c[2]).applyMatrix4(m), { x: 0, y: 0 }));
    return boundsOf(pts);
  }

  /** HUD-трекер дрона на крупном плане (R34) и его габарит странице (R32, контракт v4 report.modelRect). */
  private updateDroneHud(f: ChoreoFrame | null, dt: number): void {
    const close = f?.phase === 'close';
    this.hudDroneW = damp(this.hudDroneW, close ? 1 : 0, close ? 5 : 9, dt);
    const rect = this.hudDroneW > 0.01 || close ? this.droneScreenRect() : null;
    if (this.hud) {
      const label = this.ctx.data.drone.temporary ? `VTOL · ${this.ctx.t('ui.droneTemporary')}` : 'VTOL';
      // Ф2: трекер и таб — только у видимого дрона на экране; иначе сразу скрыть (без затухания на чужом месте)
      const d = this.stage.drone;
      const onDrone = rect && d.hasModel && d.root.visible && droneHudVisible(rect, innerWidth, innerHeight);
      this.hud.update('drone', { rect: this.hudDroneW > 0.01 && onDrone ? rect : null, opacity: this.hudDroneW, label }, dt);
    } else if (close && typeof document !== 'undefined') this.hud = new HudOverlay(this.ctx.layer);
    const report = this.ctx.report.modelRect;
    if (!report) return;
    const key = close && rect ? [rect.left, rect.top, rect.right, rect.bottom].map((x) => Math.round(x / 2)).join(',') : 'null';
    if (key === this.lastDroneRect) return;
    this.lastDroneRect = key;
    report('drone', close && rect ? { left: rect.left, top: rect.top, width: rect.right - rect.left, height: rect.bottom - rect.top } : null);
  }

  /** R45: проекция дрона для страницы (SceneApi.droneScreen) — центр и размах, px окна. */
  private updateScreenDrone(hidden: boolean): void {
    const d = this.stage.drone;
    if (!d.hasModel || !d.root.visible || hidden || !this.started) {
      this.screenDrone = null;
      return;
    }
    const c = this.stage.project(d.root.position, { x: 0, y: 0 });
    this.screenDrone = { x: c.x, y: c.y, span: this.pxPerUnitAt(d.root.position) * d.span };
  }

  private qualitySummary(): { dpr: number; sky: number; skyEvery: number; fps: number; fx: number } {
    const g = this.governor;
    if (!g) return { dpr: 0, sky: 0, skyEvery: 1, fps: NaN, fx: 0 };
    const s = g.state;
    return { dpr: s.dpr, sky: s.skyScale, skyEvery: s.skyEvery, fps: Math.round(g.stats.fps), fx: s.fx ?? 0 };
  }

  private debugState = { phase: 'idle' as string, wP: 0, speed: 0 };

  private updateCamera(pivot: V3, orbitYawDeg: number, elevationDeg: number): void {
    const cam = this.stage.camera;
    const lim = V2.sectionCameraShots.limitDeg + 2;
    const yaw = clamp(orbitYawDeg, -lim, lim) * DEG;
    const el = clamp(elevationDeg, -lim, lim + 2) * DEG;
    // жёсткий поворот камеры вокруг точки станции: экранное положение станции сохраняется
    cam.rotation.order = 'YXZ';
    cam.rotation.set(-el, yaw, 0);
    const off = new Vector3(CAM0[0] - pivot[0], CAM0[1] - pivot[1], CAM0[2] - pivot[2]).applyEuler(cam.rotation);
    cam.position.set(pivot[0] + off.x, pivot[1] + off.y, pivot[2] + off.z);
    cam.updateMatrixWorld();
  }

  private isPointerOverDrone(): boolean {
    if (!this.ctx.motion.finePointer || this.pointerPx.x < 0) return false;
    const d = this.stage.drone;
    if (!d.root.visible) return false;
    const c = this.stage.project(d.root.position, { x: 0, y: 0 });
    const r = this.pxPerUnitAt(d.root.position) * d.span * 0.5;
    return Math.hypot(this.pointerPx.x - c.x, (this.pointerPx.y - c.y) * 2.2) < r;
  }

  private pxPerUnitAt(p: Vector3): number {
    const depth = Math.max(0.1, p.clone().applyMatrix4(this.stage.camera.matrixWorldInverse).z * -1);
    return innerHeight / (2 * TAN_H * depth);
  }

  private readonly anchorsPx = new Map<string, { x: number; y: number }>();

  private updateCallouts(f: ChoreoFrame | null, W: number, H: number): void {
    const ov = this.overlay!;
    const phase = f?.callouts ?? null;
    if (phase && !this.calloutsLive) {
      this.ctx.callouts.setMode('live');
      this.calloutsLive = true;
      ov.invalidate();
    }
    if (!phase) {
      ov.update(null, this.anchorsPx, V2.callouts, this.eases);
      if (this.calloutsLive) {
        this.calloutsLive = false;
        this.ctx.callouts.setMode('hidden');
      }
      return;
    }
    const v = new Vector3();
    for (const item of this.ctx.callouts.items) {
      const w = this.stage.drone.anchorWorld(item.anchor, v);
      if (w) this.anchorsPx.set(item.anchor, this.stage.project(w, { x: 0, y: 0 }));
    }
    if (!ov.isLaidOut) {
      const c = this.stage.project(this.stage.drone.root.position, { x: 0, y: 0 });
      const span = this.pxPerUnitAt(this.stage.drone.root.position) * this.stage.drone.span;
      const drone = this.droneScreenRect() ?? { left: c.x - span / 2, right: c.x + span / 2, top: c.y - span * 0.15, bottom: c.y + span * 0.15 };
      const pad = 10;
      const padded = { left: drone.left - pad, top: drone.top - pad, right: drone.right + pad, bottom: drone.bottom + pad };
      // запретные зоны: шапка, полоса кнопки «Вернуть» (правый нижний угол), имя — если страница его не погасила
      const obstacles: SRect[] = [
        { left: 0, top: 0, right: W, bottom: HEADER_PX },
        { left: W * 0.62, top: H - 112, right: W, bottom: H },
      ];
      const nameEl = this.ctx.layout.heroName;
      if (visibleOpacity(nameEl) > 0.3) obstacles.push(fromDom(nameEl.getBoundingClientRect()));
      ov.layout(this.anchorsPx, padded, W, H, obstacles);
    }
    ov.update(phase, this.anchorsPx, V2.callouts, this.eases);
  }

  private onPhase(p: Phase): void {
    if (p === this.phase) return;
    const prev = this.phase;
    this.phase = p;
    const r = this.ctx.report;
    const state: DroneState =
      p === 'approach' ? 'flyin' : p === 'replayIn' || p === 'close' ? 'closeup' : p === 'retreat' || p === 'return' ? 'returning' : 'rest';
    if (p === 'approach') r.event('fly_in');
    if (p === 'close') r.event('close_up');
    if (p === 'retreat' || p === 'return') r.event('return');
    if (p === 'scroll' && prev !== 'idle') r.event('parked');
    if (state !== this.reported) {
      this.reported = state;
      r.state(state);
    }
    if (p === 'approach' || p === 'replayIn') this.scrollAtStart = this.ctx.getScroll().y;
  }

  /** Адаптивное качество (R38): скользящее окно кадров переднего плана; снижение и возврат (core/quality.ts). */
  private qualityTick = 0;
  private adaptQuality(deltaMs: number, hidden: boolean): void {
    const g = this.governor;
    if (!g) return;
    let q = g.frame(deltaMs, hidden);
    // R40: устойчиво низкий fps (только окно в фокусе): сразу нижняя ступень, а если и там медленно — статичный режим
    const focused = typeof document.hasFocus === 'function' ? document.hasFocus() : true;
    const verdict = this.lowFps?.frame(deltaMs, hidden || !focused, g.exhausted) ?? 'ok';
    if (verdict === 'deeper') q = g.deeper() ?? q;
    else if (verdict === 'static') {
      this.fail(`low-fps: fps < 12 дольше 6 с на нижней ступени качества (render scale ${g.state.dpr}, небо ${g.state.skyScale} раз в ${g.state.skyEvery} кадра) — статичный режим`);
      return;
    }
    if (++this.qualityTick % 30 === 0) this.status.patch({ q: this.qualitySummary() });
    if (!q) return;
    if (this.stage.setQuality) this.stage.setQuality(q);
    else this.stage.resize(innerWidth, innerHeight, q.dpr);
    this.applyFx(q);
    const up = q.level < (this.status.s.qualityLevel ?? 0);
    this.status.patch({ qualityLevel: q.level, q: this.qualitySummary() });
    this.status.note('ok', `качество ${up ? 'возвращено' : 'снижено'}: уровень ${q.level}, ${q.dpr < 1 ? 'render scale' : 'dpr'} ${q.dpr}, небо ${q.skyScale}${q.skyEvery > 1 ? ` раз в ${q.skyEvery} кадра` : ''}${q.fx ? `, эффекты ${q.fx === 1 ? 'облегчены' : 'минимум'}` : ''}${q.lowfx ? ', панели без размытия' : ''}`);
  }

  /** Ф1: уровень эффектов сцены и класс is-lowfx на <html> (страница снимает backdrop-filter панелей). */
  private fx = 0;
  private applyFx(q: QualityState): void {
    this.fx = q.fx ?? 0;
    if (typeof document !== 'undefined') document.documentElement.classList.toggle('is-lowfx', Boolean(q.lowfx));
  }

}

/** Видимость элемента: произведение opacity его и предков (до 6 уровней); без getComputedStyle — 1. */
function visibleOpacity(el: Element | null): number {
  let o = 1;
  let n: Element | null = el;
  for (let i = 0; n && i < 6; i++, n = n.parentElement) {
    try {
      const cs = getComputedStyle(n);
      const v = parseFloat(cs.opacity);
      if (Number.isFinite(v)) o *= v;
      if (cs.visibility === 'hidden' || cs.display === 'none') return 0;
    } catch {
      return o;
    }
  }
  return o;
}

type SkyHaze = (h: number, t: number, color: [number, number, number], shade: [number, number, number]) => void;

/**
 * Ф2: HUD дрона показывать, только если габарит дрона на экране и разумного размера: хотя бы четверть
 * габарита в окне, не меньше 24 px и не больше 1,6 окна (иначе это не «дрон на месте», а пролёт/телепорт).
 */
export function droneHudVisible(r: { left: number; top: number; right: number; bottom: number }, W: number, H: number): boolean {
  const w = r.right - r.left;
  const h = r.bottom - r.top;
  if (!(w >= 24 && h >= 12) || w > W * 1.6 || h > H * 1.6) return false;
  const ix = Math.max(0, Math.min(r.right, W) - Math.max(r.left, 0));
  const iy = Math.max(0, Math.min(r.bottom, H) - Math.max(r.top, 0));
  return ix * iy >= 0.25 * w * h;
}

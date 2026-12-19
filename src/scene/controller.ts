/**
 * Полный режим сцены: один тик (ctx.ticker = gsap.ticker) двигает всё — небо, дрон, камеру, выноски.
 * Чистая логика — в core/ (тесты), здесь только связка со страницей и three.js.
 */
import { Color, Vector3 } from 'three';
import { color as designColor } from '../../design-tokens.json';
import { curves, drone as droneTokens, performance as perfTokens } from '../../motion-tokens.json';
import type { DroneState, SceneApi, SceneContext } from '../client/scene-contract.ts';
import type { SectionId } from '../content/schema.ts';
import { damp, FlightAttitude } from './core/attitude.ts';
import { Choreographer, chooseJointShift, closeHoldPosition, computeCloseScale, type ChoreoFrame, type ChoreoTokens, type Phase } from './core/choreo.ts';
import { makeEases } from './core/easing.ts';
import { autoCloseUpEligible, type Quality } from './core/mode.ts';
import { QualityGovernor } from './core/quality.ts';
import { NARROW_PX, scrollPose, sectionProgress, stationsFromConfig, type Station } from './core/stations.ts';
import { clamp, DEG, type V3 } from './core/vec.ts';
import { DebugOverlay } from './debug.ts';
import { CalloutOverlay, type Rect } from './overlay/callouts.ts';
import { PartLabels } from './overlay/part-labels.ts';
import { ShowcaseDirector, type DirectorFrame } from './showcase-director.ts';
import { StatusBoard, type FailReason } from './status.ts';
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


type Lift = number | 'parked';

export interface ControllerDeps {
  /** Для тестов: подмена WebGL-сцены (в Node нет WebGL2). */
  createStage?: (o: StageOpts) => Stage;
  /** window.__scene и плашка причины (index.ts) */
  status?: StatusBoard;
  /** стартовое качество (core/mode.ts) */
  quality?: Quality;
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
  private show: DirectorFrame = { mood: 0, escort: 0, side: 1, focus: null };
  private mood = 0;
  private paused = false;
  private tickErrors = 0;

  constructor(ctx: SceneContext, deps: ControllerDeps) {
    this.ctx = ctx;
    this.deps = deps;
    this.status = deps.status ?? new StatusBoard();
    this.paused = Boolean(ctx.motion.paused);
    this.choreo = new Choreographer(V2 as unknown as ChoreoTokens, this.eases, ctx.callouts.items.length);
    this.skyEnabled = ctx.data.background.mode !== 'image';
  }

  get api(): SceneApi {
    return {
      closeUp: () => this.closeUp(),
      release: () => this.release(),
      destroy: () => this.destroy(),
      setPaused: (p: boolean) => {
        this.paused = p;
      },
    };
  }

  async init(): Promise<boolean> {
    const { ctx } = this;
    try {
      const o: StageOpts = { host: ctx.canvasHost, dprMax: perfTokens.dprMax, vfovDeg: VFOV, skyEnabled: this.skyEnabled, onFail: (r) => this.fail(r) };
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
    this.governor = new QualityGovernor({ dprStart: this.stage.dpr, minDpr: A.minDpr, step: A.step, frameMsThreshold: A.frameMsThreshold, framesWindow: A.framesWindow, low });
    if (low && this.stage.setQuality) this.stage.setQuality(this.governor.state);
    this.status.patch({ quality: low ? 'low' : 'high', qualityLevel: this.governor.state.level });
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

    this.offs.push(
      ctx.on('abort', () => this.release()),
      ctx.on('resize', () => this.onResize()),
      ctx.on('langchange', () => {
        this.overlay?.invalidate();
        this.labels?.relabel();
      }),
      ctx.on('motionpause', ({ paused }) => {
        this.paused = paused;
      }),
      ctx.on('pointer', (p) => {
        this.pointer = p;
        this.pointerPx = { x: ((p.x + 1) / 2) * innerWidth, y: ((p.y + 1) / 2) * innerHeight };
      }),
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
        ctx.report.event('model');
        this.stage.drone.ensureTrails(this.stage.scene, new Color(designColor.plate));
        this.stage.precompile();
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
    director = new ShowcaseDirector({
      items,
      rig,
      labels: this.labels,
      eases: this.eases,
      report: (slug, s) => this.ctx.report.exhibit?.(slug, s),
      status: (slug, s) => this.status.showcase(slug, s),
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
    this.stations = all;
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
    const closeHold = closeHoldPosition(s, 1 - (cyPx / H) * 2, VFOV, CAM0, this.heroDepth);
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

  private onResize(): void {
    if (!this.stage) return;
    this.stage.resize(innerWidth, innerHeight);
    this.rig?.resize(innerWidth, innerHeight);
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
    const kind = eligible && !late && window.scrollY < 0.25 * innerHeight ? 'full' : 'short';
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
    const kind: FailReason = reason.startsWith('shader') ? 'shader' : reason.startsWith('context lost') ? 'context-lost' : reason.startsWith('exception') ? 'exception' : 'renderer';
    this.status.set('failed', kind, reason);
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

    const pose = this.currentTarget();
    this.applySky(pose.index, pose.p, time);

    // ---- витрина: модели проектов, подписи; дрон уходит «сопровождать»
    if (this.director) {
      this.show = this.director.frame(this.ctx.getScroll().y, W, H, dt, time, this.paused);
      this.applyEscort(pose, this.show, W / H);
    }
    this.mood = damp(this.mood, this.show.mood, 6, dt);
    stage.sky.setMood?.(SHOWCASE.sky.blur * this.mood, SHOWCASE.sky.dim * this.mood);

    // прерывание по самой прокрутке (страховка к событию abort)
    if (this.choreo.busy && Math.abs(this.ctx.getScroll().y - this.scrollAtStart) > 8) this.release();

    let f: ChoreoFrame | null = null;
    if (this.started && time >= this.startAt) {
      const holdRead = this.isPointerOverDrone() || (this.overlay?.hit(this.pointerPx.x, this.pointerPx.y) ?? false);
      f = this.choreo.update(time, { position: pose.position, yawDeg: pose.yawDeg, pitchDeg: pose.pitchDeg, rollDeg: pose.rollDeg }, { holdRead });
      drone.root.visible = drone.hasModel;
      this.onPhase(f.phase);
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

      const att = this.attitude.update(dt, vel, this.acc, {
        baseYawDeg: f.baseYawDeg + this.yawExtra + this.pointerS.x * 7 * this.lookW,
        basePitchDeg: f.basePitchDeg - this.pointerS.y * 4 * this.lookW,
        baseRollDeg: f.baseRollDeg,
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
      const lookAt = lookModel ? this.screenToWorld(this.show.focus!.x, this.show.focus!.y, 6) : stage.camera.position;
      drone.updateGimbal(dt, f.gimbalLook || lookModel, lookAt, V2.closeHold.gimbalLook.panLimitDeg, V2.closeHold.gimbalLook.tiltLimitDeg, V2.closeHold.gimbalLook.lambda);

      // концевые следы — только самолётный режим на скорости
      const T = V2.speedTrails;
      const on = att.wP > 0.6 && speed > 4 ? 1 : 0;
      this.trailOpacity = damp(this.trailOpacity, on * T.maxOpacity, on ? 1 / T.fadeIn : 1 / T.fadeOut, dt);
      drone.updateTrails(time, this.trailOpacity, T.lifetime);

      // поток облаков: вперёд к зрителю + против бокового движения дрона
      const fv0 = -vel[0] * 0.55;
      const fv1 = 0.3 + Math.min(speed, 24) * 0.1;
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
    stage.updateSkyBasis(W < H ? -1.5 : 0);
    stage.render();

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

    this.adaptQuality(deltaMs);
    this.debug?.update({
      fps: deltaMs > 0 ? 1000 / deltaMs : 0,
      cpuMs: performance.now() - t0,
      phase: this.debugState.phase,
      section: `${this.stations[pose.index]?.id ?? '?'} → ${this.stations[pose.index + 1]?.id ?? '?'} p ${pose.p.toFixed(2)}`,
      wP: this.debugState.wP,
      speed: this.debugState.speed,
      dpr: stage.dpr,
      sky: `${stage.sky.size.w}×${stage.sky.size.h}${stage.skyEvery > 1 ? ` /${stage.skyEvery}` : ''}`,
      extra: this.director ? this.showcaseDebug() : '',
    });
  }

  private showcaseDebug(): string {
    const st = this.director!.states;
    const items = this.ctx.showcase?.items ?? [];
    const on = items.map((it, i) => ({ it, s: st[i]! })).filter((x) => x.s.phase !== 'hidden');
    const list = on.map((x) => `${x.it.slug} ${x.s.phase} разлёт ${x.s.explode.toFixed(2)}`).join(' · ');
    return `витрина: ${list || '—'}  сопровождение ${this.show.escort.toFixed(2)}`;
  }

  /** Пиксель окна → мировая точка на луче камеры дрона на расстоянии dist. */
  private screenToWorld(x: number, y: number, dist: number): Vector3 {
    const cam = this.stage.camera;
    const v = new Vector3((x / innerWidth) * 2 - 1, 1 - (y / innerHeight) * 2, 0.5).unproject(cam);
    return v.sub(cam.position).normalize().multiplyScalar(dist).add(cam.position);
  }

  /**
   * Сопровождение витрины: дрон маленьким уходит в верхний угол напротив модели и разворачивается к ней.
   * Смешивание с позой прокрутки по весу escort (кривая traverse) — без рывков на входе и выходе.
   */
  private applyEscort(pose: { position: V3; yawDeg: number; pitchDeg: number; rollDeg: number }, sh: DirectorFrame, aspect: number): void {
    const w = sh.escort;
    if (w <= 0) return;
    const sx = -sh.side;
    const d = 8.5;
    const target: V3 = [sx * 0.74 * TAN_H * aspect * d, 0.58 * TAN_H * d, CAM0[2] - d];
    for (let k = 0; k < 3; k++) pose.position[k] = pose.position[k]! + (target[k]! - pose.position[k]!) * w;
    pose.yawDeg += (-sx * 48 - pose.yawDeg) * w;
    pose.pitchDeg += (6 - pose.pitchDeg) * w;
    pose.rollDeg += (0 - pose.rollDeg) * w;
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
      const sy = this.ctx.getScroll().y;
      const nr = this.nameRectDoc ? { ...this.nameRectDoc, top: this.nameRectDoc.top - sy, bottom: this.nameRectDoc.bottom - sy } : null;
      ov.layout(this.anchorsPx, c.x, W, H, nr);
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

  /** Адаптивное качество: N медленных кадров подряд — шаг вниз по лестнице (core/quality.ts), сцена не выключается. */
  private adaptQuality(deltaMs: number): void {
    const q = this.governor?.frame(deltaMs);
    if (!q) return;
    if (this.stage.setQuality) this.stage.setQuality(q);
    else this.stage.resize(innerWidth, innerHeight, q.dpr);
    this.status.patch({ qualityLevel: q.level });
    this.status.note('ok', `качество снижено: dpr ${q.dpr}, небо ${q.skyScale}${q.skyEvery > 1 ? ' через кадр' : ''}`);
  }

}

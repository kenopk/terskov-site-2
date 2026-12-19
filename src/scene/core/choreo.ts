/**
 * Хореография дрона поверх позы по прокрутке (motion: storyboard-v2 B1–B5, timelines-v2).
 * Фазы: approach (A крейсер → B переход → C подход в висении) → close (подвес, выноски, пауза чтения)
 * → retreat → scroll. Любая прокрутка — abort → return: кривая Эрмита из текущей позы и скорости
 * к позе текущей прокрутки (цель пересчитывается каждый кадр). Время — секунды, вход извне (тестируемо).
 */
import { BezierChain, hermite } from './bezier.ts';
import { easeDeriv, type Eases } from './easing.ts';
import { damp, smoothstep } from './attitude.ts';
import { add, clamp, dist, lerp, lerp3, scale, sub, type V3 } from './vec.ts';

export type Phase = 'scroll' | 'approach' | 'close' | 'retreat' | 'return' | 'replayIn';
export type StartKind = 'full' | 'short' | 'replay';

export interface ScrollPoseIn { position: V3; yawDeg: number; pitchDeg: number; rollDeg: number }
export interface CalloutPhase { mode: 'show' | 'hide'; t: number; fast?: boolean }
export interface RotorHint { lift: 'parked' | 'maneuver' | 'hover'; pusherShare: number }

export interface ChoreoFrame {
  phase: Phase;
  position: V3;
  velocity: V3;
  wPOverride: number | null;
  yawMode: 'heading' | 'course';
  baseYawDeg: number;
  basePitchDeg: number;
  baseRollDeg: number;
  /** вес покачивания (0…1) */
  hoverScale: number;
  gimbalLook: boolean;
  callouts: CalloutPhase | null;
  /** показать «Модель временная» (после отхода) */
  showTemporary: boolean;
  rotors: RotorHint | null;
}

interface CalloutTokens {
  startAfterArrival: number;
  stagger: number;
  perCallout: number;
  steps: { dot: { at: number; duration: number }; line: { at: number; duration: number }; plaque: { at: number; duration: number } };
  hide: { duration: number; stagger: number };
}

export interface ChoreoTokens {
  approach: {
    duration: number;
    path: { segments: number[][][] };
    phases: { cruise: { duration: number }; transition: { from: number; duration: number; liftSpinUpLead: number; pusherSpinDown: number; planeOffAt: number }; hoverIn: { from: number } };
  };
  closeHold: { yawDeg: number; pitchDeg: number; rollDeg: number; hoverAmplitudeScale: number; readHold: number; gimbalLook: { delay: number } };
  callouts: CalloutTokens;
  retreat: { startAfterCalloutsOut: number; duration: number; path: { segment: number[][] } };
  closeUpFromHero: { approach: { duration: number } };
  abort: unknown;
}

const READ_HOLD_EXTRA_MAX = 6;
const FAST_HIDE = 0.24;
const HOVER_RAMP_IN = 1.2;

/** Прогресс трёх шагов выноски i из n (0…1, без кривых — кривые накладывает вид). */
export function calloutProgress(s: CalloutPhase, i: number, n: number, T: CalloutTokens): { dot: number; line: number; plaque: number } {
  if (s.mode === 'show') {
    const local = s.t - T.startAfterArrival - i * T.stagger;
    const step = (k: { at: number; duration: number }) => clamp((local - k.at) / k.duration, 0, 1);
    return { dot: step(T.steps.dot), line: step(T.steps.line), plaque: step(T.steps.plaque) };
  }
  const v = s.fast ? 1 - clamp(s.t / FAST_HIDE, 0, 1) : 1 - clamp((s.t - (n - 1 - i) * T.hide.stagger) / T.hide.duration, 0, 1);
  return { dot: v, line: v, plaque: v };
}

const calloutsShownAt = (n: number, T: CalloutTokens) => T.startAfterArrival + Math.max(0, n - 1) * T.stagger + T.perCallout;
const calloutsHideTotal = (n: number, T: CalloutTokens) => T.hide.duration + Math.max(0, n - 1) * T.hide.stagger;

/** Масштаб крупного плана: s = min(3; 0,92·W / ширина дрона в hero; свободная высота под именем / высота дрона в hero). */
export function computeCloseScale(o: { viewW: number; droneHeroWpx: number; droneHeroHpx: number; freeHeightPx: number; target?: number }): number {
  const t = o.target ?? 3;
  const byW = o.droneHeroWpx > 0 ? (0.92 * o.viewW) / o.droneHeroWpx : t;
  const byH = o.droneHeroHpx > 0 ? o.freeHeightPx / o.droneHeroHpx : t;
  return Math.max(1, Math.min(t, byW, byH));
}

/** Точка крупного плана: глубина = глубина hero / s, по центру кадра по x, на ndcY по высоте. */
export function closeHoldPosition(s: number, ndcY: number, vfovDeg: number, cam: V3, heroDepth = cam[2]): V3 {
  const depth = heroDepth / s;
  const tanH = Math.tan((vfovDeg * Math.PI) / 360);
  return [cam[0], cam[1] + ndcY * tanH * depth, cam[2] - depth];
}

export interface UpdateOpts { holdRead?: boolean }

export class Choreographer {
  private readonly T: ChoreoTokens;
  private readonly E: Eases;
  private readonly nCallouts: number;
  private closeHold: V3 = [0, -0.084, 3.33];
  private approachChain: BezierChain;

  private phase: Phase = 'scroll';
  private kind: StartKind = 'full';
  private t0 = 0; // начало текущей фазы
  private tArrive = 0;
  private pause = 0;
  private lastT = NaN;
  private retreatChain: BezierChain | null = null;
  private retreatFrom: ScrollPoseIn | null = null;
  private replayFrom: V3 = [0, 0, 0];
  private returnFrom: { p: V3; v: V3; T: number | null; callouts: boolean } | null = null;
  private hideStartAt = NaN; // абсолютное время начала ухода выносок
  private restAt = -Infinity; // когда дрон встал после хореографии (для «Модель временная» и набора покачивания)
  private shownTemporary = false;
  private last: ChoreoFrame | null = null;
  private lastTarget: V3 | null = null;
  private scrollVel: V3 = [0, 0, 0];

  constructor(tokens: ChoreoTokens, eases: Eases, nCallouts = 6) {
    this.T = tokens;
    this.E = eases;
    this.nCallouts = nCallouts;
    this.approachChain = this.buildApproach();
  }

  /** Раунд 3 (R3-2): после «телепорта» дрона — скорость позы по прокрутке с нуля (без рывка крена и следов). */
  resetScrollVelocity(): void {
    this.lastTarget = null;
    this.scrollVel = [0, 0, 0];
  }

  get currentPhase(): Phase {
    return this.phase;
  }
  get busy(): boolean {
    return this.phase !== 'scroll';
  }

  /**
   * closeHold — точка крупного плана (по месту под именем); jointShift — сдвиг стыка двух кривых подлёта
   * (вместе с соседними опорными точками — касательная на стыке сохраняется, C1), чтобы путь обходил
   * блок имени на конкретной раскладке страницы.
   */
  setGeometry(g: { closeHold: V3; jointShift?: V3 }): void {
    this.closeHold = [...g.closeHold] as V3;
    this.jointShift = g.jointShift ? ([...g.jointShift] as V3) : [0, 0, 0];
    this.approachChain = this.buildApproach();
  }

  private jointShift: V3 = [0, 0, 0];

  private buildApproach(): BezierChain {
    const segs = this.T.approach.path.segments.map((s) => s.map((p) => [...p] as V3));
    for (let i = 0; i < segs.length - 1; i++) {
      const a = segs[i]!;
      const b = segs[i + 1]!;
      a[2] = add(a[2]!, this.jointShift);
      a[3] = add(a[3]!, this.jointShift);
      b[0] = add(b[0]!, this.jointShift);
      b[1] = add(b[1]!, this.jointShift);
    }
    const last = segs[segs.length - 1]!;
    const P3 = last[3]!;
    const C2 = last[2]!;
    last[2] = add(this.closeHold, sub(C2, P3));
    last[3] = [...this.closeHold] as V3;
    return new BezierChain(segs);
  }

  start(kind: StartKind, t: number, fromPos: V3): void {
    this.kind = kind;
    this.t0 = t;
    this.pause = 0;
    this.returnFrom = null;
    this.hideStartAt = NaN;
    this.shownTemporary = false;
    if (kind === 'replay') {
      this.phase = 'replayIn';
      this.replayFrom = [...fromPos] as V3;
    } else this.phase = 'approach';
  }

  /** Прерывание прокруткой/клавишей. Вне хореографии ничего не делает. */
  abort(t: number): void {
    if (this.phase === 'scroll' || this.phase === 'return' || !this.last) return;
    const calloutsVisible = this.last.callouts != null;
    this.returnFrom = { p: [...this.last.position] as V3, v: [...this.last.velocity] as V3, T: null, callouts: calloutsVisible };
    this.phase = 'return';
    this.t0 = t;
  }

  private frame(p: Partial<ChoreoFrame> & Pick<ChoreoFrame, 'phase' | 'position' | 'velocity'>, target: ScrollPoseIn, t: number): ChoreoFrame {
    const f: ChoreoFrame = {
      wPOverride: null,
      yawMode: 'heading',
      baseYawDeg: target.yawDeg,
      basePitchDeg: target.pitchDeg,
      baseRollDeg: target.rollDeg,
      hoverScale: clamp((t - this.restAt) / HOVER_RAMP_IN, 0, 1),
      gimbalLook: false,
      callouts: null,
      showTemporary: this.shownTemporary,
      rotors: null,
      ...p,
    };
    this.last = f;
    return f;
  }

  update(t: number, target: ScrollPoseIn, o: UpdateOpts = {}): ChoreoFrame {
    const dt = Number.isNaN(this.lastT) ? 0 : Math.max(0, t - this.lastT);
    this.lastT = t;
    const T = this.T;
    const n = this.nCallouts;

    // скорость позы по прокрутке (численно, сглажено λ 8)
    if (this.lastTarget && dt > 0) {
      const raw = scale(sub(target.position, this.lastTarget), 1 / dt);
      this.scrollVel = [0, 1, 2].map((k) => damp(this.scrollVel[k]!, raw[k]!, 8, dt)) as V3;
    }
    this.lastTarget = [...target.position] as V3;

    switch (this.phase) {
      case 'approach': {
        const D = T.approach.duration;
        const local = t - this.t0;
        const shortEnd = T.approach.phases.hoverIn.from; // 2,52
        if (this.kind === 'short' && local >= shortEnd) {
          this.abortAt(t, this.approachFrame(shortEnd, target, t));
          return this.update(t, target, o);
        }
        if (local >= D) {
          this.phase = 'close';
          this.tArrive = this.t0 + D;
          this.t0 = this.tArrive;
          return this.update(t, target, o);
        }
        return this.approachFrame(local, target, t);
      }
      case 'replayIn': {
        const D = T.closeUpFromHero.approach.duration;
        const s = clamp((t - this.t0) / D, 0, 1);
        if (s >= 1) {
          this.phase = 'close';
          this.tArrive = this.t0 + D;
          this.t0 = this.tArrive;
          return this.update(t, target, o);
        }
        const e = this.E.traverse(s);
        const de = easeDeriv(this.E.traverse, s) / D;
        const ch = T.closeHold;
        return this.frame(
          {
            phase: 'replayIn',
            position: lerp3(this.replayFrom, this.closeHold, e),
            velocity: scale(sub(this.closeHold, this.replayFrom), de),
            wPOverride: 0,
            baseYawDeg: lerp(target.yawDeg, ch.yawDeg, e),
            basePitchDeg: lerp(target.pitchDeg, ch.pitchDeg, e),
            baseRollDeg: lerp(target.rollDeg, ch.rollDeg, e),
            hoverScale: lerp(1, ch.hoverAmplitudeScale, e),
            rotors: { lift: 'maneuver', pusherShare: 0 },
          },
          target,
          t,
        );
      }
      case 'close': {
        const ch = T.closeHold;
        const local = t - this.tArrive;
        const shownAt = calloutsShownAt(n, T.callouts);
        let hideAt = shownAt + ch.readHold + this.pause;
        if (o.holdRead && local >= shownAt && local < hideAt && this.pause < READ_HOLD_EXTRA_MAX) {
          this.pause = Math.min(READ_HOLD_EXTRA_MAX, this.pause + dt);
          hideAt = shownAt + ch.readHold + this.pause;
        }
        const retreatAt = hideAt + T.retreat.startAfterCalloutsOut;
        if (local >= retreatAt) {
          this.hideStartAt = this.tArrive + hideAt;
          this.startRetreat(this.tArrive + retreatAt, target);
          return this.update(t, target, o);
        }
        const callouts: CalloutPhase = local < hideAt ? { mode: 'show', t: local } : { mode: 'hide', t: local - hideAt };
        return this.frame(
          {
            phase: 'close',
            position: [...this.closeHold] as V3,
            velocity: [0, 0, 0],
            wPOverride: 0,
            baseYawDeg: ch.yawDeg,
            basePitchDeg: ch.pitchDeg,
            baseRollDeg: ch.rollDeg,
            hoverScale: ch.hoverAmplitudeScale,
            gimbalLook: local >= ch.gimbalLook.delay,
            callouts,
            rotors: { lift: 'hover', pusherShare: 0 },
          },
          target,
          t,
        );
      }
      case 'retreat': {
        const D = T.retreat.duration;
        const s = (t - this.t0) / D;
        const ch = T.closeHold;
        const hideT = t - this.hideStartAt;
        const callouts: CalloutPhase | null = hideT < calloutsHideTotal(n, T.callouts) ? { mode: 'hide', t: hideT } : null;
        if (s >= 1) {
          this.shownTemporary = true;
          this.restAt = this.t0 + D;
          if (dist(target.position, this.retreatChainEnd()) > 1e-3) {
            this.abortAt(t, this.last!);
            return this.update(t, target, o);
          }
          this.phase = 'scroll';
          return this.update(t, target, o);
        }
        const chain = this.retreatChain!;
        const u = this.E.retreat(s);
        const du = easeDeriv(this.E.retreat, s) / D;
        const pos = u <= 1 ? chain.pointAt(u) : add(chain.pointAt(1), scale(chain.derivAt(1), u - 1));
        const from = this.retreatFrom!;
        return this.frame(
          {
            phase: 'retreat',
            position: pos,
            velocity: scale(chain.derivAt(Math.min(1, u)), du),
            wPOverride: 0,
            baseYawDeg: lerp(ch.yawDeg, from.yawDeg, smoothstep(0, 1, s)),
            basePitchDeg: lerp(ch.pitchDeg, from.pitchDeg, smoothstep(0, 1, s)),
            baseRollDeg: lerp(ch.rollDeg, from.rollDeg, smoothstep(0, 1, s)),
            hoverScale: lerp(ch.hoverAmplitudeScale, 1, s),
            callouts,
            rotors: { lift: 'maneuver', pusherShare: 0 },
          },
          target,
          t,
        );
      }
      case 'return': {
        const r = this.returnFrom!;
        if (r.T == null) r.T = clamp(0.6 + 0.06 * dist(r.p, target.position), 0.6, 1.2);
        const s = (t - this.t0) / r.T;
        const fastT = t - this.t0;
        const callouts: CalloutPhase | null = r.callouts && fastT < FAST_HIDE ? { mode: 'hide', t: fastT, fast: true } : null;
        if (s >= 1) {
          this.phase = 'scroll';
          this.shownTemporary = true;
          this.restAt = t;
          return this.update(t, target, o);
        }
        const h = hermite(r.p, r.v, target.position, [0, 0, 0], r.T, s);
        return this.frame({ phase: 'return', position: h.p, velocity: h.v, yawMode: 'course', callouts }, target, t);
      }
      default:
        return this.frame({ phase: 'scroll', position: [...target.position] as V3, velocity: [...this.scrollVel] as V3 }, target, t);
    }
  }

  private retreatChainEnd(): V3 {
    return this.retreatChain ? this.retreatChain.pointAt(1) : this.closeHold;
  }

  private startRetreat(at: number, target: ScrollPoseIn): void {
    const seg = this.T.retreat.path.segment.map((p) => [...p] as V3);
    const P0 = this.closeHold;
    const P3 = [...target.position] as V3;
    const C1 = add(P0, sub(seg[1]!, seg[0]!));
    const C2 = add(P3, sub(seg[2]!, seg[3]!));
    this.retreatChain = new BezierChain([[P0, C1, C2, P3]]);
    this.retreatFrom = { ...target, position: P3 };
    this.phase = 'retreat';
    this.t0 = at;
  }

  private abortAt(t: number, f: ChoreoFrame): void {
    this.last = f;
    this.phase = 'approach'; // чтобы abort сработал
    this.abort(t);
  }

  private approachFrame(local: number, target: ScrollPoseIn, t: number): ChoreoFrame {
    const A = this.T.approach;
    const ch = this.T.closeHold;
    const ph = A.phases;
    const D = A.duration;
    const s = clamp(local / D, 0, 1);
    const u = this.E.approach(s);
    const du = easeDeriv(this.E.approach, s) / D;
    const tr = ph.transition;
    const planeEnd = tr.from + tr.planeOffAt * tr.duration; // 1,44 + 0,9
    const wP = local < tr.from ? 1 : local >= planeEnd ? 0 : 1 - this.E.daylight((local - tr.from) / (planeEnd - tr.from));
    const hoverIn = smoothstep(ph.hoverIn.from, D, local);
    const liftAt = tr.from - tr.liftSpinUpLead;
    const pusherShare = local < tr.from ? 1 : 1 - clamp((local - tr.from) / tr.pusherSpinDown, 0, 1);
    return this.frame(
      {
        phase: 'approach',
        position: this.approachChain.pointAt(u),
        velocity: scale(this.approachChain.derivAt(u), du),
        wPOverride: wP,
        yawMode: 'course',
        baseYawDeg: ch.yawDeg,
        basePitchDeg: ch.pitchDeg * hoverIn,
        baseRollDeg: ch.rollDeg * hoverIn,
        hoverScale: lerp(0, ch.hoverAmplitudeScale, hoverIn),
        rotors: { lift: local < liftAt ? 'parked' : local < ph.hoverIn.from ? 'maneuver' : 'hover', pusherShare },
      },
      target,
      t,
    );
  }
}

// ---------------------------------------------------------------- обход блока имени

export interface ViewSpec {
  W: number;
  H: number;
  vfovDeg: number;
  cam: V3;
  /** точка, вокруг которой повёрнута камера (станция hero), и ракурс hero */
  pivot: V3;
  orbitYawDeg: number;
  elevationDeg: number;
}
export interface PxRect { left: number; top: number; right: number; bottom: number }

/** Экранная рамка дрона (размах 1 × высота 0,32) в точке p при камере ракурса hero. */
export function droneBoxPx(p: V3, v: ViewSpec): PxRect | null {
  // камера повёрнута вокруг pivot на R = Ry(yaw)·Rx(−el) ⇔ точка повёрнута на Rᵀ при неподвижной камере
  const y = (v.orbitYawDeg * Math.PI) / 180;
  const e = (-v.elevationDeg * Math.PI) / 180;
  const d = sub(p, v.pivot);
  // Rᵀ = Rx(−el)ᵀ·Ry(yaw)ᵀ = Rx(e)ᵀ… применяем Ry(−yaw), затем Rx(−e)
  const x1 = Math.cos(-y) * d[0] + Math.sin(-y) * d[2];
  const z1 = -Math.sin(-y) * d[0] + Math.cos(-y) * d[2];
  const y2 = Math.cos(-e) * d[1] - Math.sin(-e) * z1;
  const z2 = Math.sin(-e) * d[1] + Math.cos(-e) * z1;
  const q: V3 = [v.pivot[0] + x1, v.pivot[1] + y2, v.pivot[2] + z2];
  const depth = v.cam[2] - q[2];
  if (depth < 0.3) return null;
  const tanH = Math.tan((v.vfovDeg * Math.PI) / 360);
  const aspect = v.W / v.H;
  const cx = ((q[0] - v.cam[0]) / (depth * tanH * aspect) + 1) / 2 * v.W;
  const cy = (1 - (q[1] - v.cam[1]) / (depth * tanH)) / 2 * v.H;
  const ppu = v.H / (2 * tanH * depth);
  return { left: cx - 0.5 * ppu, right: cx + 0.5 * ppu, top: cy - 0.16 * ppu, bottom: cy + 0.16 * ppu };
}

const overlaps = (a: PxRect, b: PxRect) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;

/** Проходит ли путь подлёта мимо прямоугольника (с запасом margin, px). */
export function approachClears(segments: number[][][], closeHold: V3, shift: V3, rect: PxRect, v: ViewSpec, margin = 24): boolean {
  const segs = segments.map((s) => s.map((p) => [...p] as V3));
  for (let i = 0; i < segs.length - 1; i++) {
    const a = segs[i]!;
    const b = segs[i + 1]!;
    a[2] = add(a[2]!, shift);
    a[3] = add(a[3]!, shift);
    b[0] = add(b[0]!, shift);
    b[1] = add(b[1]!, shift);
  }
  const last = segs[segs.length - 1]!;
  last[2] = add(closeHold, sub(last[2]!, last[3]!));
  last[3] = [...closeHold] as V3;
  const chain = new BezierChain(segs);
  const r = { left: rect.left - margin, top: rect.top - margin, right: rect.right + margin, bottom: rect.bottom + margin };
  for (let i = 0; i <= 300; i++) {
    const box = droneBoxPx(chain.pointAt(i / 300), v);
    if (box && overlaps(box, r)) return false;
  }
  return true;
}

/** Наименьший сдвиг стыка (вправо-вниз), при котором путь подлёта обходит блок имени. */
export function chooseJointShift(segments: number[][][], closeHold: V3, rect: PxRect, v: ViewSpec): V3 {
  for (let k = 0; k <= 12; k++) {
    const shift: V3 = [0.12 * k, k === 0 ? 0 : -0.15 * k, 0];
    if (approachClears(segments, closeHold, shift, rect, v)) return shift;
  }
  return [1.44, -1.8, 0];
}

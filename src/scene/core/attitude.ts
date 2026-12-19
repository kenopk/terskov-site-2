/**
 * Ориентация дрона в полёте (motion-tokens: drone.v2.attitude, drone.v2.scroll).
 * Углы в градусах. Знаки: крен + = правое крыло вниз, тангаж + = нос вверх, рыскание + = нос к +X.
 * Оси модели: +Z нос, +Y верх, +X левый борт.
 */
import { clamp, DEG, type V3, wrapDeg } from './vec.ts';

export interface AttitudeTokens {
  gSite: number;
  bankFactor: number;
  maxBankDeg: number;
  hoverRollPerUnitSpeedDeg: number;
  hoverRollMaxDeg: number;
  hoverPitchMaxDeg: number;
  aoaCruiseDeg: number;
  aoaMaxDeg: number;
  vCruise: number;
  gammaGain: number;
  maxPitchDeg: number;
  rollLambda: number;
  pitchLambda: number;
  yawLambda: number;
  hoverPitchTotalMaxDeg: number;
}
export interface DroneV2Like {
  attitude: AttitudeTokens;
  scroll: { maxHeadingOffsetDeg: number; planeSpeedOn: number[]; modeLambdaUp: number; modeLambdaDown: number };
}

export const smoothstep = (e0: number, e1: number, x: number): number => {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
};

/** Экспоненциальное сглаживание, не зависящее от частоты кадров. */
export const damp = (cur: number, target: number, lambda: number, dt: number): number =>
  target + (cur - target) * Math.exp(-lambda * dt);

/** Модуль крена координированного разворота: bankFactor · v · ψ̇ (ψ̇ в рад/с), с пределом. */
export const bankDeg = (speed: number, yawRateRad: number, factor: number, maxDeg: number): number =>
  clamp(factor * speed * yawRateRad, -maxDeg, maxDeg);

export const aoaDeg = (v: number, a: Pick<AttitudeTokens, 'aoaCruiseDeg' | 'aoaMaxDeg' | 'vCruise'>): number =>
  v <= 1e-6 ? a.aoaMaxDeg : Math.min(a.aoaMaxDeg, a.aoaCruiseDeg * (a.vCruise / v) ** 2);

/** Самолёт: 0,8·γ + угол атаки, γ — угол траектории. */
export function planePitchDeg(vel: V3, a: AttitudeTokens): number {
  const vh = Math.hypot(vel[0], vel[2]);
  const v = Math.hypot(vh, vel[1]);
  const gamma = Math.atan2(vel[1], Math.max(vh, 1e-6)) / DEG;
  return clamp(a.gammaGain * gamma + aoaDeg(v, a), -a.maxPitchDeg, a.maxPitchDeg);
}

/** Вертолёт: разгон вперёд — нос вниз, торможение — нос вверх. */
export const hoverPitchDeg = (accelForward: number, a: Pick<AttitudeTokens, 'gSite' | 'hoverPitchMaxDeg'>): number =>
  clamp(-Math.atan(accelForward / a.gSite) / DEG, -a.hoverPitchMaxDeg, a.hoverPitchMaxDeg);

/** Рыскание: станционное + clamp(курс − станционное, ±max)·wP. */
export const headingYawDeg = (stationYaw: number, courseDeg: number, wP: number, maxOffsetDeg: number): number =>
  stationYaw + clamp(wrapDeg(courseDeg - stationYaw), -maxOffsetDeg, maxOffsetDeg) * wP;

export const planeWeightTarget = (speedH: number, on: readonly number[]): number => smoothstep(on[0]!, on[1]!, speedH);

export interface AttitudeOpts {
  baseYawDeg: number;
  basePitchDeg?: number;
  baseRollDeg?: number;
  /** доля самолётного режима задана хореографией (подлёт); иначе — по скорости */
  wPOverride?: number | null;
  /** heading — с пределом ±55° (прокрутка); course — без предела (подлёт издалека) */
  yawMode?: 'heading' | 'course';
}
export interface Attitude { yawDeg: number; pitchDeg: number; rollDeg: number; wP: number; speed: number }

/** Стейтфул-регулятор: сглаживает углы (damp), считает ψ̇ по сглаженному курсу. */
export class FlightAttitude {
  private yaw = NaN;
  private pitch = 0;
  private roll = 0;
  private wP = 0;
  private lastYaw = NaN;
  private yawRate = 0;
  private readonly a: AttitudeTokens;
  private readonly s: DroneV2Like['scroll'];

  constructor(t: DroneV2Like) {
    this.a = t.attitude;
    this.s = t.scroll;
  }

  /** Сбросить в позу (например, при переходе в статичный режим или старте). */
  reset(yawDeg: number, pitchDeg = 0, rollDeg = 0, wP = 0): void {
    this.yaw = yawDeg;
    this.lastYaw = yawDeg;
    this.pitch = pitchDeg;
    this.roll = rollDeg;
    this.wP = wP;
    this.yawRate = 0;
  }

  update(dt: number, vel: V3, acc: V3, o: AttitudeOpts): Attitude {
    const a = this.a;
    const speedH = Math.hypot(vel[0], vel[2]);
    const speed = Math.hypot(speedH, vel[1]);
    if (Number.isNaN(this.yaw)) this.reset(o.baseYawDeg, o.basePitchDeg ?? 0, o.baseRollDeg ?? 0);

    // режим
    if (o.wPOverride != null) this.wP = o.wPOverride;
    else {
      const target = planeWeightTarget(speedH, this.s.planeSpeedOn);
      this.wP = damp(this.wP, target, target > this.wP ? this.s.modeLambdaUp : this.s.modeLambdaDown, dt);
    }
    const wP = this.wP;

    // рыскание
    const course = speedH > 0.05 ? Math.atan2(vel[0], vel[2]) / DEG : this.yaw;
    const yawTarget =
      o.yawMode === 'course'
        ? o.baseYawDeg + wrapDeg(course - o.baseYawDeg) * wP
        : headingYawDeg(o.baseYawDeg, course, wP, this.s.maxHeadingOffsetDeg);
    const prevYaw = this.yaw;
    // damp к цели по кратчайшей дуге: yaw += diff·(1 − e^(−λdt))
    this.yaw = prevYaw + wrapDeg(yawTarget - prevYaw) * (1 - Math.exp(-a.yawLambda * dt));
    if (dt > 0) {
      const rate = (wrapDeg(this.yaw - this.lastYaw) * DEG) / dt;
      this.yawRate = damp(this.yawRate, rate, 12, dt);
    }
    this.lastYaw = this.yaw;

    // базис аппарата по текущему рысканию
    const yr = this.yaw * DEG;
    const fwd: V3 = [Math.sin(yr), 0, Math.cos(yr)];
    const left: V3 = [Math.cos(yr), 0, -Math.sin(yr)]; // +X модели после поворота
    const vLeft = vel[0] * left[0] + vel[2] * left[2];
    const aFwd = acc[0] * fwd[0] + acc[2] * fwd[2];

    // крен: самолёт — от разворота (правый разворот, ψ̇ < 0 → правое крыло вниз, +); вертолёт — в сторону движения
    const planeRoll = -bankDeg(speed, this.yawRate, a.bankFactor, a.maxBankDeg);
    const hoverRoll = clamp(-a.hoverRollPerUnitSpeedDeg * vLeft, -a.hoverRollMaxDeg, a.hoverRollMaxDeg);
    const rollTarget = planeRoll * wP + hoverRoll * (1 - wP) ** 2 + (o.baseRollDeg ?? 0);

    // тангаж
    const planeP = planePitchDeg(vel, a);
    const hoverP = clamp(hoverPitchDeg(aFwd, a) + (o.basePitchDeg ?? 0), -a.hoverPitchTotalMaxDeg, a.hoverPitchTotalMaxDeg);
    const pitchTarget = planeP * wP + hoverP * (1 - wP);

    this.roll = damp(this.roll, rollTarget, a.rollLambda, dt);
    this.pitch = damp(this.pitch, pitchTarget, a.pitchLambda, dt);
    return { yawDeg: this.yaw, pitchDeg: this.pitch, rollDeg: this.roll, wP, speed };
  }
}

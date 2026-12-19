/** Сцена: углы полёта — крен из скорости разворота, тангаж, рыскание по курсу, режим самолёта. */
import { describe, expect, it } from 'vitest';
import {
  aoaDeg,
  bankDeg,
  damp,
  FlightAttitude,
  headingYawDeg,
  hoverPitchDeg,
  planePitchDeg,
  planeWeightTarget,
} from '../../src/scene/core/attitude.ts';
import { drone } from '../../motion-tokens.json';

const A = drone.v2.attitude;

describe('bankDeg — координированный разворот', () => {
  it('крен = 5 · v · ψ̇ (градусы)', () => {
    expect(bankDeg(2, 1, A.bankFactor, A.maxBankDeg)).toBeCloseTo(10);
  });
  it('ограничен пределом ±30°', () => {
    expect(bankDeg(20, 3, A.bankFactor, A.maxBankDeg)).toBe(30);
    expect(bankDeg(20, -3, A.bankFactor, A.maxBankDeg)).toBe(-30);
  });
  it('без разворота крена нет', () => {
    expect(bankDeg(15, 0, A.bankFactor, A.maxBankDeg)).toBe(0);
  });
});

describe('тангаж', () => {
  it('угол атаки 3° на крейсере и растёт до 12° на малой скорости', () => {
    expect(aoaDeg(10, A)).toBeCloseTo(3);
    expect(aoaDeg(2, A)).toBe(12);
  });
  it('самолёт: снижение — нос вниз, набор — нос вверх', () => {
    expect(planePitchDeg([0, -3, -10], A)).toBeLessThan(0);
    expect(planePitchDeg([0, 3, -10], A)).toBeGreaterThan(5);
    expect(Math.abs(planePitchDeg([0, -50, -1], A))).toBeLessThanOrEqual(A.maxPitchDeg);
  });
  it('вертолёт: разгон — нос вниз, торможение — нос вверх, не больше 10°', () => {
    expect(hoverPitchDeg(3, A)).toBeLessThan(0);
    expect(hoverPitchDeg(-3, A)).toBeGreaterThan(0);
    expect(hoverPitchDeg(-100, A)).toBe(A.hoverPitchMaxDeg);
  });
});

describe('рыскание по курсу', () => {
  it('в вертолётном режиме — станционное', () => {
    expect(headingYawDeg(20, 90, 0, 55)).toBe(20);
  });
  it('в самолётном — к курсу, но не дальше ±55° от станционного', () => {
    expect(headingYawDeg(20, 40, 1, 55)).toBe(40);
    expect(headingYawDeg(20, 120, 1, 55)).toBe(75);
    expect(headingYawDeg(20, -100, 1, 55)).toBe(-35);
  });
  it('курс через ±180° берётся кратчайшим путём', () => {
    expect(headingYawDeg(170, -170, 1, 55)).toBe(190);
  });
});

describe('режим самолёта', () => {
  it('smoothstep между 1,5 и 4 ед./с', () => {
    const on = drone.v2.scroll.planeSpeedOn as [number, number];
    expect(planeWeightTarget(1, on)).toBe(0);
    expect(planeWeightTarget(5, on)).toBe(1);
    expect(planeWeightTarget(2.75, on)).toBeCloseTo(0.5);
  });
});

describe('damp', () => {
  it('не зависит от частоты кадров', () => {
    let a = 0;
    for (let i = 0; i < 60; i++) a = damp(a, 1, 6, 1 / 60);
    let b = 0;
    for (let i = 0; i < 30; i++) b = damp(b, 1, 6, 1 / 30);
    expect(a).toBeCloseTo(b, 6);
  });
});

describe('FlightAttitude', () => {
  const fly = (att: FlightAttitude, vel: [number, number, number], secs: number, base = 20) => {
    let out = att.update(1 / 60, [0, 0, 0], [0, 0, 0], { baseYawDeg: base });
    for (let i = 0; i < secs * 60; i++) out = att.update(1 / 60, vel, [0, 0, 0], { baseYawDeg: base });
    return out;
  };

  it('быстрый перелёт вправо включает самолётный режим, медленный — нет', () => {
    expect(fly(new FlightAttitude(drone.v2), [6, 0, 0], 1).wP).toBeGreaterThan(0.85);
    expect(fly(new FlightAttitude(drone.v2), [1, 0, 0], 1).wP).toBeLessThan(0.05);
  });

  it('гистерезис: режим спадает медленнее, чем растёт', () => {
    const att = new FlightAttitude(drone.v2);
    fly(att, [6, 0, 0], 1);
    const after = fly(att, [0, 0, 0], 0.3);
    expect(after.wP).toBeGreaterThan(0.3);
  });

  it('в самолётном режиме нос доворачивается к курсу (вправо → рыскание растёт)', () => {
    const out = fly(new FlightAttitude(drone.v2), [6, 0, 0], 1.5);
    expect(out.yawDeg).toBeGreaterThan(50);
    expect(out.yawDeg).toBeLessThanOrEqual(75 + 1e-6);
  });

  it('медленный перелёт как мультикоптер: наклон в сторону движения (к +X — левое крыло (+X) вниз, крен −)', () => {
    const out = fly(new FlightAttitude(drone.v2), [1.2, 0, 0], 1);
    expect(out.rollDeg).toBeLessThan(-2);
    expect(out.rollDeg).toBeGreaterThanOrEqual(-A.hoverRollMaxDeg);
  });

  it('правый разворот (рыскание убывает) — правое крыло вниз, крен +', () => {
    const att = new FlightAttitude(drone.v2);
    let out = att.update(1 / 60, [0, 0, 0], [0, 0, 0], { baseYawDeg: 0 });
    for (let i = 0; i < 40; i++) {
      const a = -(i / 60) * 1.0;
      out = att.update(1 / 60, [10 * Math.sin(a), 0, 10 * Math.cos(a)], [0, 0, 0], { baseYawDeg: 0, wPOverride: 1, yawMode: 'course' });
    }
    expect(out.rollDeg).toBeGreaterThan(5);
  });

  it('разворот на скорости даёт крен, ограниченный 30°', () => {
    const att = new FlightAttitude(drone.v2);
    let out = att.update(1 / 60, [0, 0, 0], [0, 0, 0], { baseYawDeg: 0 });
    let maxRoll = 0;
    for (let i = 0; i < 120; i++) {
      const a = (i / 60) * 1.2; // вираж: курс меняется 1,2 рад/с
      out = att.update(1 / 60, [10 * Math.sin(a), 0, 10 * Math.cos(a)], [0, 0, 0], { baseYawDeg: 0, wPOverride: 1, yawMode: 'course' });
      maxRoll = Math.max(maxRoll, Math.abs(out.rollDeg));
    }
    expect(maxRoll).toBeGreaterThan(20);
    expect(maxRoll).toBeLessThanOrEqual(30 + 1e-6);
  });

  it('в покое — станционная поза плюс заданный тангаж', () => {
    const att = new FlightAttitude(drone.v2);
    let out = att.update(1 / 60, [0, 0, 0], [0, 0, 0], { baseYawDeg: 18, basePitchDeg: 6, baseRollDeg: -2 });
    for (let i = 0; i < 120; i++) out = att.update(1 / 60, [0, 0, 0], [0, 0, 0], { baseYawDeg: 18, basePitchDeg: 6, baseRollDeg: -2 });
    expect(out.yawDeg).toBeCloseTo(18, 1);
    expect(out.pitchDeg).toBeCloseTo(6, 1);
    expect(out.rollDeg).toBeCloseTo(-2, 1);
  });
});

/** Сцена: кривые замедления, Безье-путь, Эрмит (src/scene/core). */
import { describe, expect, it } from 'vitest';
import { cubicBezier, parseEasePath, easeFromToken } from '../../src/scene/core/easing.ts';
import { BezierChain, hermite } from '../../src/scene/core/bezier.ts';
import { curves, drone } from '../../motion-tokens.json';
import type { V3 } from '../../src/scene/core/vec.ts';

describe('easing', () => {
  it('cubicBezier проходит через концы и монотонна для traverse', () => {
    const e = cubicBezier(0.58, 0.04, 0.3, 1);
    expect(e(0)).toBe(0);
    expect(e(1)).toBe(1);
    let prev = 0;
    for (let i = 1; i <= 100; i++) {
      const v = e(i / 100);
      expect(v).toBeGreaterThanOrEqual(prev - 1e-9);
      prev = v;
    }
  });

  it('cubicBezier(0,0,1,1) — линейная', () => {
    const e = cubicBezier(0, 0, 1, 1);
    expect(e(0.37)).toBeCloseTo(0.37, 4);
  });

  it('enter: быстрый старт — 45 % пути за первые 10 % времени (как в токенах)', () => {
    const e = easeFromToken(curves.enter);
    expect(e(0.1)).toBeGreaterThan(0.4);
  });

  it('parseEasePath читает многосегментный путь retreat с перелётом выше 1', () => {
    const e = parseEasePath(curves.retreat.gsapPath);
    expect(e(0)).toBeCloseTo(0, 6);
    expect(e(1)).toBeCloseTo(1, 6);
    let max = 0;
    for (let i = 0; i <= 200; i++) max = Math.max(max, e(i / 200));
    expect(max).toBeGreaterThan(1.004);
    expect(max).toBeLessThan(1.02);
  });

  it('parseEasePath для approach совпадает с узлами кривой', () => {
    const e = parseEasePath(curves.approach.gsapPath);
    expect(e(0.4)).toBeCloseTo(0.7088, 3);
    expect(e(0.7)).toBeCloseTo(0.9099, 3);
  });
});

describe('BezierChain', () => {
  const segs = drone.v2.approach.path.segments as unknown as V3[][];
  const chain = new BezierChain(segs);

  it('длина пути подлёта ≈ 25,9 ед. (как посчитал motion)', () => {
    expect(chain.length).toBeGreaterThan(25.5);
    expect(chain.length).toBeLessThan(26.4);
  });

  it('pointAt(0) и pointAt(1) — концы цепочки', () => {
    expect(chain.pointAt(0)).toEqual(segs[0]![0]);
    const end = chain.pointAt(1);
    expect(end[2]).toBeCloseTo(3.33, 5);
  });

  it('параметр — доля длины дуги: равные шаги u дают равные отрезки', () => {
    const d = (a: V3, b: V3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
    const steps = 50;
    const chords: number[] = [];
    for (let i = 0; i < steps; i++) chords.push(d(chain.pointAt(i / steps), chain.pointAt((i + 1) / steps)));
    const mean = chain.length / steps;
    for (const c of chords) expect(Math.abs(c - mean) / mean).toBeLessThan(0.03);
  });

  it('derivAt — производная по доле дуги, модуль ≈ длина пути', () => {
    for (const u of [0.1, 0.5, 0.69, 0.9]) {
      const v = chain.derivAt(u);
      expect(Math.hypot(...v) / chain.length).toBeCloseTo(1, 1);
    }
  });

  it('курс на старте ≈ −95° (рыскание старта из токенов)', () => {
    const v = chain.derivAt(0);
    const course = (Math.atan2(v[0], v[2]) * 180) / Math.PI;
    expect(course).toBeCloseTo(drone.v2.approach.yawStartDeg, -1);
  });
});

describe('hermite', () => {
  const p0: V3 = [1, 2, 3];
  const v0: V3 = [4, 0, -2];
  const p1: V3 = [-1, 0, 0];
  it('в начале — позиция и скорость начала (нет рывка)', () => {
    const r = hermite(p0, v0, p1, [0, 0, 0], 0.8, 0);
    expect(r.p).toEqual(p0);
    r.v.forEach((x, i) => expect(x).toBeCloseTo(v0[i]!, 6));
  });
  it('в конце — цель и нулевая скорость', () => {
    const r = hermite(p0, v0, p1, [0, 0, 0], 0.8, 1);
    r.p.forEach((x, i) => expect(x).toBeCloseTo(p1[i]!, 6));
    r.v.forEach((x) => expect(x).toBeCloseTo(0, 6));
  });
});

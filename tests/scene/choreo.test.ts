/** Сцена: хореография подлёта, крупный план, отход, прерывание прокруткой, повтор по кнопке. */
import { describe, expect, it } from 'vitest';
import { approachClears, chooseJointShift, Choreographer, calloutProgress, computeCloseScale, closeHoldPosition, type ScrollPoseIn } from '../../src/scene/core/choreo.ts';
import { makeEases } from '../../src/scene/core/easing.ts';
import { chooseMode, autoCloseUpEligible } from '../../src/scene/core/mode.ts';
import { curves, drone } from '../../motion-tokens.json';
import type { V3 } from '../../src/scene/core/vec.ts';

const eases = makeEases(curves);
const hero: ScrollPoseIn = { position: [0, -0.5, 0], yawDeg: 20, pitchDeg: 0, rollDeg: 0 };
const close: V3 = [0, -0.084, 3.33];
const dist = (a: V3, b: V3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const make = () => {
  const c = new Choreographer(drone.v2, eases);
  c.setGeometry({ closeHold: close });
  return c;
};
const ARRIVE = drone.v2.approach.duration; // 3,6

describe('подлёт (full)', () => {
  it('стартует с начала пути в самолётном режиме, курс ≈ −95°', () => {
    const c = make();
    c.start('full', 0, hero.position);
    const f = c.update(0, hero);
    expect(f.phase).toBe('approach');
    expect(f.position).toEqual(drone.v2.approach.path.segments[0]![0]);
    expect(f.wPOverride).toBe(1);
    const course = (Math.atan2(f.velocity[0], f.velocity[2]) * 180) / Math.PI;
    expect(course).toBeCloseTo(-95, -1);
  });

  it('к 3,6 с стоит на крупном плане, скорость ≈ 0, режим — вертолёт', () => {
    const c = make();
    c.start('full', 0, hero.position);
    for (let t = 0; t < ARRIVE; t += 1 / 60) c.update(t, hero);
    const f = c.update(ARRIVE + 0.01, hero);
    expect(f.phase).toBe('close');
    expect(dist(f.position, close)).toBeLessThan(1e-3);
    expect(Math.hypot(...f.velocity)).toBeLessThan(0.05);
    expect(f.wPOverride).toBe(0);
    expect(f.baseYawDeg).toBe(drone.v2.closeHold.yawDeg);
    expect(f.hoverScale).toBe(drone.v2.closeHold.hoverAmplitudeScale);
  });

  it('выноски видны на крупном плане, гаснут через readHold, затем отход на станцию hero', () => {
    const c = make();
    c.start('full', 0, hero.position);
    let t = 0;
    const step = (to: number) => {
      let f = c.update(t, hero);
      for (; t < to; t += 1 / 60) f = c.update(t, hero);
      return f;
    };
    expect(step(ARRIVE + 3).callouts?.mode).toBe('show');
    expect(step(ARRIVE + 5.95).callouts?.mode).toBe('hide');
    const mid = step(ARRIVE + 7);
    expect(mid.phase).toBe('retreat');
    expect(mid.gimbalLook).toBe(false);
    const end = step(ARRIVE + 8.1);
    expect(end.phase).toBe('scroll');
    expect(dist(end.position, hero.position)).toBeLessThan(1e-3);
    expect(end.showTemporary).toBe(true);
  });

  it('пока указатель над дроном — пауза чтения стоит (не дольше +6 с)', () => {
    const c = make();
    c.start('full', 0, hero.position);
    let f = c.update(0, hero);
    for (let t = 0; t < ARRIVE + 9; t += 1 / 60) f = c.update(t, hero, { holdRead: true });
    expect(f.phase).toBe('close');
    expect(f.callouts?.mode).toBe('show');
    for (let t = ARRIVE + 9; t < ARRIVE + 13; t += 1 / 60) f = c.update(t, hero, { holdRead: true });
    expect(f.phase).not.toBe('close');
  });

  it('подвес смотрит на зрителя через 0,12 с после остановки', () => {
    const c = make();
    c.start('full', 0, hero.position);
    for (let t = 0; t < ARRIVE + 0.05; t += 1 / 60) c.update(t, hero);
    expect(c.update(ARRIVE + 0.05, hero).gimbalLook).toBe(false);
    expect(c.update(ARRIVE + 0.2, hero).gimbalLook).toBe(true);
  });
});

describe('прерывание прокруткой', () => {
  for (const tAbort of [0.7, 2.0, 3.0, ARRIVE + 2, ARRIVE + 7]) {
    it(`в ${tAbort.toFixed(2)} с — без рывка: позиция и скорость непрерывны`, () => {
      const c = make();
      c.start('full', 0, hero.position);
      let before = c.update(0, hero);
      for (let t = 0; t <= tAbort; t += 1 / 120) before = c.update(t, hero);
      const tA = Math.ceil(tAbort * 120) / 120;
      before = c.update(tA, hero);
      const target: ScrollPoseIn = { position: [1.5, 0.25, 0], yawDeg: -35, pitchDeg: 0, rollDeg: 0 };
      c.abort(tA);
      const after = c.update(tA, target);
      expect(after.phase).toBe('return');
      expect(dist(after.position, before.position)).toBeLessThan(1e-6);
      expect(dist(after.velocity, before.velocity)).toBeLessThan(1e-3 + 0.02 * Math.hypot(...before.velocity));
      if (after.callouts) expect(after.callouts.mode).toBe('hide');
      expect(after.gimbalLook).toBe(false);
      // долетает за clamp(0,6 + 0,06·d; 0,6; 1,2) с
      const T = Math.min(1.2, Math.max(0.6, 0.6 + 0.06 * dist(before.position, target.position)));
      let f = after;
      for (let t = tA; t <= tA + T + 0.05; t += 1 / 60) f = c.update(t, target);
      expect(f.phase).toBe('scroll');
      expect(dist(f.position, target.position)).toBeLessThan(1e-6);
    });
  }

  it('цель пересчитывается каждый кадр (человек продолжает крутить)', () => {
    const c = make();
    c.start('full', 0, hero.position);
    for (let t = 0; t < ARRIVE + 1; t += 1 / 60) c.update(t, hero);
    c.abort(ARRIVE + 1);
    let f = c.update(ARRIVE + 1, hero);
    const moving = (t: number): ScrollPoseIn => ({ ...hero, position: [(t - ARRIVE - 1) * 2, 0, 0] });
    for (let t = ARRIVE + 1; t < ARRIVE + 3; t += 1 / 60) f = c.update(t, moving(t));
    expect(f.phase).toBe('scroll');
    expect(dist(f.position, moving(ARRIVE + 3 - 1 / 60).position)).toBeLessThan(0.05);
  });

  it('прерывание вне хореографии ничего не меняет', () => {
    const c = make();
    c.abort(1);
    expect(c.update(1, hero).phase).toBe('scroll');
  });
});

describe('короткий влёт и повтор', () => {
  it('short: участки A–B подлёта и сразу на станцию, без крупного плана', () => {
    const c = make();
    c.start('short', 0, hero.position);
    let sawClose = false;
    let f = c.update(0, hero);
    for (let t = 0; t < 4.5; t += 1 / 60) {
      f = c.update(t, hero);
      if (f.phase === 'close') sawClose = true;
    }
    expect(sawClose).toBe(false);
    expect(f.phase).toBe('scroll');
    expect(dist(f.position, hero.position)).toBeLessThan(1e-6);
  });

  it('replay: от станции hero к крупному плану за 1,44 с, выноски, отход', () => {
    const c = make();
    c.start('replay', 10, hero.position);
    const f0 = c.update(10, hero);
    expect(f0.phase).toBe('replayIn');
    expect(dist(f0.position, hero.position)).toBeLessThan(1e-6);
    let f = f0;
    for (let t = 10; t < 10 + 1.44 + 0.5; t += 1 / 60) f = c.update(t, hero);
    expect(f.phase).toBe('close');
    expect(dist(f.position, close)).toBeLessThan(1e-3);
  });
});

describe('выноски: расписание', () => {
  const T = drone.v2.callouts;
  it('первая точка — через 0,36 с после остановки, шестая плашка встала к 2,28 с', () => {
    expect(calloutProgress({ mode: 'show', t: 0.35 }, 0, 6, T).dot).toBe(0);
    expect(calloutProgress({ mode: 'show', t: 0.4 }, 0, 6, T).dot).toBeGreaterThan(0);
    expect(calloutProgress({ mode: 'show', t: 2.27 }, 5, 6, T).plaque).toBeLessThan(1);
    expect(calloutProgress({ mode: 'show', t: 2.29 }, 5, 6, T).plaque).toBe(1);
  });
  it('уход в обратном порядке: последняя гаснет первой', () => {
    const s = { mode: 'hide' as const, t: 0.1 };
    expect(calloutProgress(s, 5, 6, T).plaque).toBeLessThan(calloutProgress(s, 0, 6, T).plaque);
  });
  it('быстрый уход при прерывании — 0,24 с', () => {
    expect(calloutProgress({ mode: 'hide', t: 0.25, fast: true }, 0, 6, T).plaque).toBe(0);
  });
});

describe('closeScale', () => {
  it('на 1440×900 — 3', () => {
    expect(computeCloseScale({ viewW: 1440, droneHeroWpx: 285, droneHeroHpx: 70, freeHeightPx: 520 })).toBe(3);
  });
  it('на узком окне — меньше 3 (дрон не шире 92 % окна)', () => {
    expect(computeCloseScale({ viewW: 700, droneHeroWpx: 285, droneHeroHpx: 70, freeHeightPx: 520 })).toBeCloseTo((0.92 * 700) / 285);
  });
  it('мало места под именем — меньше 3', () => {
    expect(computeCloseScale({ viewW: 1440, droneHeroWpx: 285, droneHeroHpx: 70, freeHeightPx: 140 })).toBe(2);
  });
  it('closeHoldPosition: глубина = 5 / s, центр на заданной высоте кадра', () => {
    const p = closeHoldPosition(3, -0.16, 35, [0, 0, 5]);
    expect(p[2]).toBeCloseTo(5 - 5 / 3, 4);
    expect(p[1]).toBeCloseTo(-0.084, 2);
  });
});

describe('режим сцены', () => {
  const base = { webgl2: true, reducedMotion: false, width: 1440, pointerFine: true, deviceMemory: 8, cores: 8, force: null };
  it('полный режим на десктопе', () => expect(chooseMode(base)).toBe('full'));
  it('reduced motion → статичный', () => expect(chooseMode({ ...base, reducedMotion: true })).toBe('static'));
  it('нет WebGL2 → статичный', () => expect(chooseMode({ ...base, webgl2: false })).toBe('static'));
  it('телефон → полная сцена (R40, профиль lite)', () => expect(chooseMode({ ...base, width: 390, pointerFine: false })).toBe('full'));
  it('слабое устройство на десктопе → полная сцена (качество low, R31)', () => expect(chooseMode({ ...base, deviceMemory: 2 })).toBe('full'));
  it('слабый планшет → полная сцена (R40: статичный — только по fps)', () => expect(chooseMode({ ...base, deviceMemory: 2, pointerFine: false, width: 1180 })).toBe('full'));
  it('?scene=full принудительно (кроме отсутствия WebGL2)', () => {
    expect(chooseMode({ ...base, reducedMotion: true, force: 'full' })).toBe('full');
    expect(chooseMode({ ...base, webgl2: false, force: 'full' })).toBe('static');
  });
  it('крупный план сам — только первый раз за сессию и с верха страницы', () => {
    const e = { mode: 'full' as const, seen: false, scrollY: 0, innerHeight: 900, hash: '', width: 1440, pointerFine: true };
    expect(autoCloseUpEligible(e)).toBe(true);
    expect(autoCloseUpEligible({ ...e, seen: true })).toBe(false);
    expect(autoCloseUpEligible({ ...e, scrollY: 300 })).toBe(false);
    expect(autoCloseUpEligible({ ...e, hash: '#projects' })).toBe(false);
    expect(autoCloseUpEligible({ ...e, width: 800, pointerFine: true })).toBe(false);
  });
});

describe('обход блока имени', () => {
  const view = { W: 1440, H: 900, vfovDeg: 35, cam: [0, 0, 5] as V3, pivot: [0, -0.5, 0] as V3, orbitYawDeg: 0, elevationDeg: 4 };
  const segs = drone.v2.approach.path.segments;
  it('без помехи сдвиг стыка не нужен', () => {
    expect(chooseJointShift(segs, close, { left: 0, top: 0, right: 10, bottom: 10 }, view)).toEqual([0, 0, 0]);
  });
  it('блок имени и роли UX v2 (x 80–820, y 96–412) — стык уходит вправо-вниз, и путь его обходит', () => {
    const rect = { left: 80, top: 96, right: 820, bottom: 412 };
    const s = chooseJointShift(segs, close, rect, view);
    expect(s[0]).toBeGreaterThan(0);
    expect(s[1]).toBeLessThan(0);
    expect(approachClears(segs, close, s, rect, view)).toBe(true);
    expect(approachClears(segs, close, [0, 0, 0], rect, view)).toBe(false);
  });
});

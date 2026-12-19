/** R45: станция дрона по слоту страницы (навыки — центр орбит) и «взгляд» на узел — чистая логика (core/look.ts). */
import { describe, expect, it } from 'vitest';
import { gazeOffsets, LIVE_STATION, liveStationPosition, LOOK, pinWeight } from '../../src/scene/core/look.ts';

const TAN = Math.tan((35 * Math.PI) / 360);
const W = 1440;
const H = 900;
/** проекция точки мира нулевой камерой (0; 0; 5) — px окна */
const project = (p: number[]) => {
  const d = 5 - p[2]!;
  return { x: (p[0]! / (d * TAN * (W / H)) * 0.5 + 0.5) * W, y: (0.5 - (p[1]! / (d * TAN)) * 0.5) * H, ppu: H / (2 * TAN * d) };
};

describe('станция страницы (liveStationPosition)', () => {
  it('центр слота навыков (50 % / 57,8 %, размах 470 px) проецируется ровно в слот, размах = ширина слота', () => {
    const r = { left: 720 - 235, top: 0.578 * H - 40, width: 470, height: 80 };
    const s = liveStationPosition(r, W, H, TAN, 5, 5)!;
    const p = project(s.position);
    expect(p.x).toBeCloseTo(720, 6);
    expect(p.y).toBeCloseTo(0.578 * H, 6);
    expect(p.ppu).toBeCloseTo(470, 6);
    expect(s.spanPx).toBeCloseTo(470, 6);
    expect(s.centered).toBe(true);
  });

  it('слот вне окна — точка прижата к полосе 10–90 % высоты (дрон ждёт у края, не улетает)', () => {
    const below = liveStationPosition({ left: 485, top: H * 1.6, width: 470, height: 80 }, W, H, TAN, 5, 5)!;
    expect(project(below.position).y).toBeCloseTo(H * LIVE_STATION.edgeMaxH, 6);
    const above = liveStationPosition({ left: 485, top: -H, width: 470, height: 80 }, W, H, TAN, 5, 5)!;
    expect(project(above.position).y).toBeCloseTo(H * LIVE_STATION.edgeMinH, 6);
  });

  it('нулевой слот (display: none, режим «список») — нет станции; узкий слот — глубина из drone.config', () => {
    expect(liveStationPosition({ left: 0, top: 0, width: 0, height: 0 }, W, H, TAN, 5, 5)).toBeNull();
    const narrow = liveStationPosition({ left: 100, top: 100, width: 10, height: 10 }, W, H, TAN, 5, 5.5)!;
    expect(5 - narrow.position[2]).toBeCloseTo(5.5, 6);
    expect(narrow.centered).toBe(false);
  });

  it('глубина в пределах (слишком широкий слот не сажает дрон в камеру)', () => {
    const huge = liveStationPosition({ left: 0, top: 0, width: 4000, height: 100 }, W, H, TAN, 5, 5)!;
    expect(5 - huge.position[2]).toBeCloseTo(LIVE_STATION.depthMin, 6);
  });
});

describe('вес станции страницы (pinWeight)', () => {
  it('1 на станции страницы, 0 — между своими станциями, плавно на перелёте', () => {
    expect(pinWeight(true, false, 0)).toBe(1);
    expect(pinWeight(false, true, 1)).toBe(1);
    expect(pinWeight(false, false, 0.5)).toBe(0);
    expect(pinWeight(false, true, 0.25)).toBeCloseTo(0.25);
    expect(pinWeight(true, true, 0.4)).toBe(1);
  });
});

describe('взгляд на узел (gazeOffsets)', () => {
  const drone = { x: 720, y: 520 };
  it('узел справа — нос вправо (+), слева — влево (−); не больше 8°', () => {
    expect(gazeOffsets({ x: 1050, y: 520 }, drone, W, H).yawDeg).toBeGreaterThan(5);
    expect(gazeOffsets({ x: 1050, y: 520 }, drone, W, H).yawDeg).toBeLessThanOrEqual(LOOK.yawMaxDeg);
    expect(gazeOffsets({ x: 120, y: 520 }, drone, W, H).yawDeg).toBeCloseTo(-LOOK.yawMaxDeg);
    expect(Math.abs(gazeOffsets({ x: 720, y: 520 }, drone, W, H).yawDeg)).toBe(0);
  });
  it('узел выше — нос вверх (тангаж +), ниже — вниз; не больше 4°', () => {
    expect(gazeOffsets({ x: 720, y: 300 }, drone, W, H).pitchDeg).toBeGreaterThan(0);
    expect(gazeOffsets({ x: 720, y: 880 }, drone, W, H).pitchDeg).toBeLessThan(0);
    expect(gazeOffsets({ x: 720, y: 0 }, drone, W, H).pitchDeg).toBeCloseTo(LOOK.pitchMaxDeg);
  });
});

/**
 * Кадрирование по габариту (R32, R35): модель целиком в области, нужная доля окна, центр на месте;
 * на всех пропорциях окна из замечаний (1920×953, 1440×900, 834×1194, 390×844).
 */
import { describe, expect, it } from 'vitest';
import { boxCorners, closeupSpec, CLOSEUP_BOTTOM_RESERVE_PX, exhibitSpec, fitDistance, HEADER_PX, projectAt, rotateYXZ } from '../../src/scene/core/framing.ts';
import { contains, rectH, rectW } from '../../src/scene/core/rect.ts';
import type { V3 } from '../../src/scene/core/vec.ts';

const DEG = Math.PI / 180;
// габарит VTOL из assets/models/drone.glb (размах 1, высота 0,2, длина 0,72)
const DRONE = boxCorners([-0.5, -0.11, -0.4], [0.5, 0.093, 0.32]);
const VIEWS: Array<[number, number]> = [[1920, 953], [1440, 900], [834, 1194], [390, 844], [1280, 720], [2560, 1080]];

describe('fitDistance', () => {
  it('куб: целиком в области и упирается в высоту', () => {
    const cube = boxCorners([-0.5, -0.5, -0.5], [0.5, 0.5, 0.5]);
    const box = { left: 100, top: 100, right: 1340, bottom: 800 };
    const f = fitDistance(cube, { vw: 1440, vh: 900, vfovDeg: 35, box, maxH: 500 });
    expect(contains(box, f.rect)).toBe(true);
    expect(rectH(f.rect)).toBeGreaterThan(495);
    expect(rectH(f.rect)).toBeLessThanOrEqual(500.5);
    // центр габарита — в центре области
    expect((f.rect.left + f.rect.right) / 2).toBeCloseTo(720, 0);
    expect((f.rect.top + f.rect.bottom) / 2).toBeCloseTo(450, 0);
  });
  it('проекция монотонна: дальше — меньше', () => {
    const c = { x: 700, y: 400 };
    const a = projectAt(DRONE, 2, c, 1440, 900, 35).rect;
    const b = projectAt(DRONE, 4, c, 1440, 900, 35).rect;
    expect(rectW(b)).toBeLessThan(rectW(a));
  });
  it('пустой список точек и вырожденная область — без исключений', () => {
    expect(() => fitDistance([], { vw: 100, vh: 100, vfovDeg: 35, box: { left: 0, top: 0, right: 0, bottom: 0 } })).not.toThrow();
    const f = fitDistance(DRONE, { vw: 100, vh: 100, vfovDeg: 35, box: { left: 10, top: 10, right: 12, bottom: 12 } });
    expect(Number.isFinite(f.distance)).toBe(true);
  });
  it('rotateYXZ совпадает с порядком three.js (поворот на 90° вокруг Y: +X → −Z)', () => {
    const [p] = rotateYXZ([[1, 0, 0]], 0, 90 * DEG, 0);
    expect(p![0]).toBeCloseTo(0, 6);
    expect(p![2]).toBeCloseTo(-1, 6);
  });
});

describe('крупный план дрона (R32)', () => {
  for (const [vw, vh] of VIEWS) {
    it(`${vw}×${vh}: целиком в кадре, под шапкой и над полосой кнопки, крупно`, () => {
      const pts = rotateYXZ(DRONE, -6 * DEG, 18 * DEG, -2 * DEG) as V3[];
      const spec = closeupSpec(vw, vh, 35);
      const f = fitDistance(pts, spec);
      expect(f.rect.top).toBeGreaterThanOrEqual(HEADER_PX);
      expect(f.rect.bottom).toBeLessThanOrEqual(vh - CLOSEUP_BOTTOM_RESERVE_PX + 0.5);
      expect(f.rect.left).toBeGreaterThanOrEqual(0);
      expect(f.rect.right).toBeLessThanOrEqual(vw);
      const byH = rectH(f.rect) / (vh * 0.65);
      const byW = rectW(f.rect) / rectW(spec.box);
      // упёрлись в одно из ограничений: 65 % высоты или ширина области
      expect(Math.max(byH, byW)).toBeGreaterThan(0.98);
      expect(rectH(f.rect)).toBeLessThanOrEqual(vh * 0.7);
    });
  }
});

describe('область модели витрины (R35)', () => {
  it('десктоп, плашка слева 30 %: модель справа, 45–55 % ширины, плашку не задевает', () => {
    const vw = 1440;
    const vh = 900;
    const plate = { left: 64, top: 260, right: 64 + 0.3 * vw, bottom: 640 };
    const spec = exhibitSpec(vw, vh, 28, { plate, topReserve: 150 });
    expect(spec.box.left).toBeGreaterThan(plate.right);
    const board = boxCorners([-1, -0.08, -0.7], [1, 0.08, 0.7]);
    const f = fitDistance(rotateYXZ(board, 24 * DEG, -26 * DEG, 0), spec);
    expect(rectW(f.rect) / vw).toBeGreaterThan(0.44);
    expect(rectW(f.rect) / vw).toBeLessThanOrEqual(0.551);
    expect(f.rect.left).toBeGreaterThan(plate.right);
    expect(f.rect.top).toBeGreaterThanOrEqual(150);
  });
  it('десктоп, плашка справа: модель слева', () => {
    const spec = exhibitSpec(1920, 953, 28, { plate: { left: 1300, top: 300, right: 1860, bottom: 700 } });
    expect(spec.box.right).toBeLessThan(1300);
  });
  it('телефон 390×844, плашка снизу: модель почти на всю ширину над плашкой', () => {
    const vw = 390;
    const vh = 844;
    const plate = { left: 16, top: 470, right: 374, bottom: 820 };
    const spec = exhibitSpec(vw, vh, 28, { plate });
    const board = boxCorners([-1, -0.08, -0.7], [1, 0.08, 0.7]);
    const f = fitDistance(rotateYXZ(board, 24 * DEG, -26 * DEG, 0), spec);
    expect(rectW(f.rect) / vw).toBeGreaterThan(0.8);
    expect(f.rect.bottom).toBeLessThan(plate.top);
  });
});

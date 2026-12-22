/**
 * Окно «Вид А» (концепт v3.1 §7, R47, О2/О5): чистая логика взлёта — высота по прокрутке, пружина, взлёт,
 * точка дрона в окне, область модели, палитра по времени суток, текстура шума.
 */
import { PerspectiveCamera, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import type { SceneBlockId } from '../../src/client/scene-contract.ts';
import {
  ALT_KEYS,
  altitudeAt,
  BLOCK_IDS,
  blockCoord,
  blockSpans,
  cameraToWorld,
  conceptSpans,
  cornerScale,
  CritSpring,
  depthForSize,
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
  reservedZones,
  screenToCamera,
  takeoffAt,
  TAKEOFF,
  VIEW_VFOV,
  worldToScreen,
} from '../../src/scene/core/flight.ts';
import { fbmTexture } from '../../src/scene/core/noise-tex.ts';
import { mixPalette, PALETTES, readSkyMode, skyModeByClock, transitionSeconds } from '../../src/scene/core/sky-mode.ts';

const grid = (a: number, b: number, n: number) => Array.from({ length: n + 1 }, (_, i) => a + ((b - a) * i) / n);
const WINDOWS: Array<[number, number]> = [[600, 570], [760, 700], [390, 200], [345, 200], [820, 780], [520, 480]];

describe('высота камеры по прокрутке (R47)', () => {
  it('блоки контракта совпадают с блоками сцены', () => {
    const ids: SceneBlockId[] = [...BLOCK_IDS];
    expect(ids).toEqual(['who', 'education', 'experience', 'projects', 'footer']);
  });

  it('ключи концепта на границах блоков: площадка → 40 → 280 → 750 → 1500 → 2000 м', () => {
    expect([0, 1, 2, 3, 4, 5].map(altitudeAt)).toEqual([...ALT_KEYS]);
    expect(ALT_KEYS[0]).toBeCloseTo(1.6);
    expect(ALT_KEYS[5]).toBe(2000);
  });

  it('высота монотонно растёт с прокруткой, без скачков (блоки разной длины)', () => {
    const limit = 9000;
    const rects = [
      { id: 'who' as const, top: 0, bottom: 1400 },
      { id: 'education' as const, top: 1400, bottom: 4200 },
      { id: 'experience' as const, top: 4200, bottom: 5200 },
      { id: 'projects' as const, top: 5200, bottom: 8400 },
      { id: 'footer' as const, top: 8400, bottom: 9900 },
    ];
    const spans = blockSpans(rects, 900, limit);
    let prevU = -1;
    let prevAlt = -1;
    let maxStep = 0;
    for (const y of grid(0, limit, 3000)) {
      const u = blockCoord(y, spans);
      const a = altitudeAt(u);
      expect(u).toBeGreaterThanOrEqual(prevU - 1e-9);
      expect(a).toBeGreaterThanOrEqual(prevAlt - 1e-9);
      if (prevAlt >= 0) maxStep = Math.max(maxStep, a - prevAlt);
      prevU = u;
      prevAlt = a;
    }
    expect(blockCoord(0, spans)).toBe(0);
    expect(blockCoord(limit, spans)).toBe(5);
    // шаг прокрутки 3 px — не больше 5 м высоты (пик easeInOutCubic — 3× средней скорости, подвал: 500 м на 1050 px)
    expect(maxStep).toBeLessThan(5);
  });

  it('пропущенный блок не даёт скачка высоты (отрезок предыдущего растягивается)', () => {
    const spans = blockSpans(
      [
        { id: 'who', top: 0, bottom: 1000 },
        { id: 'education', top: 1000, bottom: 3000 },
        { id: 'projects', top: 3000, bottom: 6000 },
      ],
      800,
      5200,
    );
    let prev = 0;
    for (const y of grid(0, 5200, 5200)) {
      const a = altitudeAt(blockCoord(y, spans));
      expect(a - prev).toBeLessThan(5);
      prev = a;
    }
  });

  it('без разметки — доли концепта; прогресс страницы → та же шкала', () => {
    const spans = conceptSpans(10000);
    expect(blockCoord(1800, spans)).toBeCloseTo(1, 6);
    expect(blockCoord(6400, spans)).toBeCloseTo(3, 6);
    expect(progressToU(0)).toBe(0);
    expect(progressToU(0.18)).toBeCloseTo(1, 9);
    expect(progressToU(0.56)).toBeCloseTo(2.5, 9);
    expect(progressToU(1)).toBe(5);
    let prev = -1;
    for (const p of grid(0, 1, 500)) {
      const u = progressToU(p);
      expect(u).toBeGreaterThanOrEqual(prev);
      prev = u;
    }
  });

  it('пружина ω 8, ζ 1: без перелёта, монотонный отклик на прокрутку с рывками колеса', () => {
    const s = new CritSpring();
    s.snap(0);
    let target = 0;
    let prev = 0;
    for (let i = 0; i < 600; i++) {
      if (i % 20 === 0 && i < 400) target += 0.12; // рывок колеса
      const x = s.step(target, 1 / 60);
      expect(x).toBeGreaterThanOrEqual(prev - 1e-9);
      expect(x).toBeLessThanOrEqual(target + 1e-9);
      prev = x;
    }
    expect(prev).toBeCloseTo(target, 3);
    // большой шаг кадра — устойчиво
    const t = new CritSpring();
    t.snap(0);
    expect(t.step(1, 0.5)).toBeLessThanOrEqual(1);
  });

  it('наклон камеры: у площадки — по расчёту, над полями вниз, у кромки облаков — к горизонту, на 2000 м вверх', () => {
    expect(pitchAt(1.6, 3)).toBe(3);
    expect(pitchAt(40)).toBeLessThan(-15);
    expect(Math.abs(pitchAt(300))).toBeLessThan(0.5);
    expect(pitchAt(2000)).toBeGreaterThan(4);
  });

  it('туман только внутри слоя 300–700 м', () => {
    expect(mistAt(100)).toBe(0);
    expect(mistAt(500)).toBeCloseTo(1, 5);
    expect(mistAt(900)).toBe(0);
  });

  it('reduced motion: 5 статичных кадров — по одному на блок', () => {
    const alts = [0.2, 1.5, 2.5, 3.5, 4.5, 5].map(reducedAltitude);
    expect(new Set(alts.slice(0, 5)).size).toBe(5);
    expect(alts[0]).toBeCloseTo(1.6);
    expect(alts[5]).toBe(alts[4]);
  });
});

describe('взлёт при загрузке — один раз (О5)', () => {
  it('стоит → винты 0,8 с → подъём 1,2 с (easeOutCubic) → висение', () => {
    expect(takeoffAt(NaN)).toEqual({ spin: 0, lift: 0, done: false });
    const a = takeoffAt(0.4);
    expect(a.spin).toBeCloseTo(0.5);
    expect(a.lift).toBe(0);
    const b = takeoffAt(TAKEOFF.spin + 0.6);
    expect(b.spin).toBe(1);
    expect(b.lift).toBeCloseTo(1 - 0.5 ** 3, 6);
    expect(takeoffAt(TAKEOFF.spin + TAKEOFF.lift).done).toBe(true);
    expect(takeoffAt(100).lift).toBe(1);
  });
});

describe('дрон в окне: всегда в кадре, переходы — перелётом (О3, О5)', () => {
  it('на любой прокрутке рамка дрона целиком внутри окна и не меньше угловой', () => {
    for (const [W, H] of WINDOWS) {
      for (const project of [true, false]) {
        for (const u of grid(0, 5, 500)) {
          const p = placementAt(u, W, H, { project });
          const b = droneBox(p);
          expect(b.left).toBeGreaterThanOrEqual(0);
          expect(b.top).toBeGreaterThanOrEqual(0);
          expect(b.right).toBeLessThanOrEqual(W);
          expect(b.bottom).toBeLessThanOrEqual(H);
          expect(p.scale).toBeGreaterThanOrEqual(cornerScale(W) - 1e-9);
        }
      }
    }
  });

  it('точка меняется непрерывно (без телепорта) и в «Пет-проектах» уходит в верхний левый угол', () => {
    const W = 600;
    const H = 570;
    let prev = placementAt(0, W, H, { project: true });
    for (const u of grid(0, 5, 5000)) {
      const p = placementAt(u, W, H, { project: true });
      expect(Math.hypot(p.x - prev.x, p.y - prev.y)).toBeLessThan(12);
      expect(Math.abs(p.scale - prev.scale)).toBeLessThan(0.03);
      prev = p;
    }
    const c = placementAt(3.5, W, H, { project: true });
    expect(c.scale).toBeCloseTo(0.4);
    expect(c.x).toBeLessThan(W * 0.3);
    expect(c.y).toBeLessThan(H * 0.2);
    const f = placementAt(5, W, H, { project: true });
    expect(f.scale).toBe(1);
    expect(f.x).toBeCloseTo(W / 2);
    expect(placementAt(3.5, 390, 200, { project: true }).scale).toBe(0.5);
  });

  it('область модели не ближе 24 px к рамке дрона в углу', () => {
    for (const [W, H] of WINDOWS) {
      const d = droneBox(placementAt(3.5, W, H, { project: true }));
      const r = modelRegion(W, H, d);
      expect(overlapsWithGap(r, d, MODEL_GAP_PX - 1e-6)).toBe(false);
      for (const z of reservedZones(W, H)) expect(overlapsWithGap(r, z, 0)).toBe(false);
      expect(r.right - r.left).toBeGreaterThan(60);
      expect(r.bottom - r.top).toBeGreaterThan(H < 300 ? 40 : 60);
    }
  });

  it('крупный план по кнопке — в центре окна и в его пределах', () => {
    const p = placementAt(1.5, 600, 570, { project: true, closeup: 1 });
    const b = droneBox(p);
    expect(p.x).toBeCloseTo(300);
    expect(b.left).toBeGreaterThanOrEqual(0);
    expect(b.right).toBeLessThanOrEqual(600);
  });
});

describe('камера окна: экран ↔ мир', () => {
  it('screenToCamera + cameraToWorld совпадают с проекцией three.js', () => {
    const W = 600;
    const H = 570;
    const cam = new PerspectiveCamera(VIEW_VFOV, W / H, 0.05, 1e5);
    cam.rotation.order = 'YXZ';
    for (const [alt, pitch, yaw] of [[1.6, 0, 0], [400, -12, -6], [1800, 5, -13]] as const) {
      cam.position.set(0, alt, 0);
      cam.rotation.set((pitch * Math.PI) / 180, (yaw * Math.PI) / 180, 0);
      cam.updateMatrixWorld(true);
      const local = screenToCamera(420, 310, 7, W, H);
      const w = cameraToWorld(local, alt, pitch, yaw);
      const v = new Vector3(...w).project(cam);
      expect((v.x * 0.5 + 0.5) * W).toBeCloseTo(420, 3);
      expect((-v.y * 0.5 + 0.5) * H).toBeCloseTo(310, 3);
      const s = worldToScreen(w, alt, pitch, yaw, W, H)!;
      expect(s.x).toBeCloseTo(420, 3);
      expect(s.y).toBeCloseTo(310, 3);
      expect(s.depth).toBeCloseTo(7, 6);
    }
  });

  it('наклон при загрузке ставит висящий дрон на 1,2 м над площадкой', () => {
    for (const [W, H] of WINDOWS) {
      const p = placementAt(0, W, H, { project: true });
      const d = depthForSize(1.9, p.spanPx, H);
      const l = screenToCamera(p.x, p.y, d, W, H);
      const pitch = padPitch(l[1], d, 1.6, TAKEOFF.height);
      const w = cameraToWorld(l, 1.6, pitch, 0);
      expect(w[1]).toBeCloseTo(TAKEOFF.height, 4);
      expect(Math.abs(pitch)).toBeLessThan(20);
    }
  });
});

describe('палитра окна по времени суток', () => {
  const el = (attr: string | null, classes: string[] = []) => ({
    getAttribute: (n: string) => (n === 'data-sky' ? attr : null),
    classList: { contains: (c: string) => classes.includes(c) },
  });
  it('data-sky, классы вёрстки theme-*, запасные имена и часы', () => {
    const noon = new Date(2026, 11, 22, 13, 0);
    const morning = new Date(2026, 11, 22, 8, 30);
    expect(readSkyMode(el('night'), noon)).toBe('night');
    expect(readSkyMode(el('twilight-am'), noon)).toBe('twilight-am');
    expect(readSkyMode(el(null, ['theme-night']), noon)).toBe('night');
    expect(readSkyMode(el(null, ['theme-twilight']), morning)).toBe('twilight-am');
    expect(readSkyMode(el(null, ['theme-twilight']), new Date(2026, 11, 22, 16, 30))).toBe('twilight-pm');
    expect(readSkyMode(el(null, ['is-dusk']), noon)).toBe('twilight-pm');
    expect(readSkyMode(el(null), noon)).toBe('day');
    expect(readSkyMode(null, new Date(2026, 11, 22, 23, 0))).toBe('night');
  });
  it('сезоны v3 §5.1 (зима: день 09–16)', () => {
    expect(skyModeByClock(new Date(2026, 0, 10, 8, 30))).toBe('twilight-am');
    expect(skyModeByClock(new Date(2026, 0, 10, 12, 0))).toBe('day');
    expect(skyModeByClock(new Date(2026, 0, 10, 17, 0))).toBe('twilight-pm');
    expect(skyModeByClock(new Date(2026, 6, 10, 21, 0))).toBe('twilight-pm');
  });
  it('ночью — тёмное небо, но дрон читаем: контровой свет, окружение, навигационные огни', () => {
    const n = PALETTES.night;
    const lum = (c: number[]) => 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!;
    expect(lum(n.zenith)).toBeLessThan(0.06);
    expect(n.rim).toBeGreaterThan(0.5);
    expect(n.navLights).toBe(1);
    expect(n.ambient).toBeGreaterThanOrEqual(0.5);
  });
  it('переход палитр плавный; длительность — data-sky-transition или 1,2 с', () => {
    const m = mixPalette(PALETTES.day, PALETTES.night, 0.5);
    expect(m.zenith[2]).toBeCloseTo((PALETTES.day.zenith[2] + PALETTES.night.zenith[2]) / 2);
    expect(mixPalette(PALETTES.day, PALETTES.night, 0)).toBe(PALETTES.day);
    expect(transitionSeconds({ getAttribute: () => null })).toBe(1.2);
    expect(transitionSeconds({ getAttribute: () => '20' })).toBe(20);
  });
});

describe('текстура шума (процедурно, без загрузок)', () => {
  it('бесшовная по краям и в полном диапазоне', () => {
    const n = 64;
    const t = fbmTexture(n, 4, 4, 3);
    expect(t.length).toBe(n * n);
    expect(Math.min(...t)).toBe(0);
    expect(Math.max(...t)).toBe(255);
    let edge = 0;
    for (let y = 0; y < n; y++) edge = Math.max(edge, Math.abs(t[y * n]! - t[y * n + n - 1]!));
    expect(edge).toBeLessThan(40);
  });
});

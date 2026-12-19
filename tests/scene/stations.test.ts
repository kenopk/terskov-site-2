/** Сцена: прогресс секций, поза по прокрутке, выбор стороны. */
import { describe, expect, it } from 'vitest';
import {
  adaptStationX,
  dwellRemap,
  resolveSide,
  scrollPose,
  sectionProgress,
  stationsFromConfig,
  type Station,
} from '../../src/scene/core/stations.ts';
import { cubicBezier } from '../../src/scene/core/easing.ts';
import droneConfig from '../../content/drone.config.json';

const traverse = cubicBezier(0.58, 0.04, 0.3, 1);
const st = (id: string, x: number, yaw: number, side: Station['side'] = 'center'): Station => ({
  id, side, position: [x, 0, 0], yawDeg: yaw, pitchDeg: 0, rollDeg: 0, cameraShot: { orbitYawDeg: 0, elevationDeg: 0 },
});

describe('sectionProgress', () => {
  const centers = [450, 1350, 2250];
  it('центр окна на центре первой секции → индекс 0, p 0', () => {
    expect(sectionProgress(centers, 450)).toEqual({ index: 0, p: 0 });
  });
  it('посередине между первой и второй → p 0,5', () => {
    expect(sectionProgress(centers, 900)).toEqual({ index: 0, p: 0.5 });
  });
  it('на второй секции → индекс 1, p 0', () => {
    expect(sectionProgress(centers, 1350)).toEqual({ index: 1, p: 0 });
  });
  it('за последней секцией → последний отрезок, p 1', () => {
    expect(sectionProgress(centers, 5000)).toEqual({ index: 1, p: 1 });
  });
  it('выше первой → p 0', () => {
    expect(sectionProgress(centers, 0)).toEqual({ index: 0, p: 0 });
  });
  it('одна секция — без отрезков', () => {
    expect(sectionProgress([300], 900)).toEqual({ index: 0, p: 0 });
  });
});

describe('dwellRemap', () => {
  it('у станции дрон стоит (p < dwell → 0, p > 1 − dwell → 1)', () => {
    expect(dwellRemap(0.1, 0.2)).toBe(0);
    expect(dwellRemap(0.9, 0.2)).toBe(1);
    expect(dwellRemap(0.5, 0.2)).toBeCloseTo(0.5);
  });
});

describe('scrollPose', () => {
  const stations = [st('hero', 0, 20), st('fact70', 1.5, -35, 'right'), st('projects', -1.5, -90, 'left')];
  const opts = { dwell: 0.2, ease: traverse, arcDepthPerUnit: 0.18, arcClimbPerUnit: 0.06, cameraLag: 0.06 };

  it('на станции — её позиция и рыскание', () => {
    const pose = scrollPose(stations, 1, 0, opts);
    expect(pose.position).toEqual([1.5, 0, 0]);
    expect(pose.yawDeg).toBe(-35);
  });

  it('в середине перелёта дуга уходит вглубь и вверх', () => {
    const pose = scrollPose(stations, 0, 0.5, opts);
    const arc = Math.sin(Math.PI * pose.e);
    expect(arc).toBeGreaterThan(0.85);
    expect(pose.position[2]).toBeCloseTo(-0.18 * 1.5 * arc, 6);
    expect(pose.position[1]).toBeCloseTo(0.06 * 1.5 * arc, 6);
    expect(pose.position[0]).toBeGreaterThan(0.2);
    expect(pose.position[0]).toBeLessThan(1.3);
  });

  it('камера отстаёт от дрона на cameraLag', () => {
    const s2 = [
      { ...st('a', 0, 0), cameraShot: { orbitYawDeg: 0, elevationDeg: 0 } },
      { ...st('b', 1, 0), cameraShot: { orbitYawDeg: 10, elevationDeg: 0 } },
    ];
    const pose = scrollPose(s2, 0, 0.5, opts);
    expect(pose.camera.orbitYawDeg).toBeLessThan(10 * pose.e);
  });
});

describe('resolveSide / adaptStationX', () => {
  it('на узком экране все станции по центру', () => {
    expect(resolveSide('right', 600)).toBe('center');
    expect(resolveSide('left', 1440)).toBe('left');
  });
  it('на широком кадре x станции растёт пропорционально аспекту (в пределах)', () => {
    expect(adaptStationX(1.5, 1.6)).toBeCloseTo(1.5);
    expect(adaptStationX(1.5, 1.92)).toBeCloseTo(1.8);
    expect(adaptStationX(1.5, 4)).toBeCloseTo(1.5 * 1.25);
  });
});

describe('stationsFromConfig', () => {
  it('стороны в конфиге чередуются по R9: hero и contacts по центру, дрон напротив текста', () => {
    const s = stationsFromConfig(droneConfig, 1440, 1.6);
    expect(s.map((x) => x.id)).toEqual(['hero', 'fact70', 'projects', 'skills', 'experience', 'education', 'contacts']);
    const byId = Object.fromEntries(s.map((x) => [x.id, x]));
    expect(byId.hero!.side).toBe('center');
    expect(byId.contacts!.side).toBe('center');
    for (const x of s) {
      if (x.side === 'right') expect(x.position[0]).toBeGreaterThan(0.8);
      if (x.side === 'left') expect(x.position[0]).toBeLessThan(-0.8);
    }
    // соседние некрайние секции — по разные стороны
    const mid = s.slice(1, -1).filter((x) => x.id !== 'projects');
    for (let i = 1; i < mid.length; i++) expect(mid[i]!.side).not.toBe(mid[i - 1]!.side);
  });
  it('на узком экране x = 0 у всех', () => {
    const s = stationsFromConfig(droneConfig, 700, 0.5);
    for (const x of s) expect(x.position[0]).toBe(0);
  });
});

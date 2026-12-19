/**
 * Станции дрона по секциям (content/drone.config.json → sections[]) и поза по прокрутке.
 * Единицы сцены: размах крыла = 1; камера hero в (0; 0; 5), vfov 35°, кадр рассчитан на аспект 1,6.
 * sections[].rotation — градусы [тангаж, рыскание, крен] (знаки как в motion-tokens: drone.v2.note).
 */
import type { Ease } from './easing.ts';
import { clamp, lerp, type V3 } from './vec.ts';

export type Side = 'left' | 'right' | 'center';

export interface CameraShot { orbitYawDeg: number; elevationDeg: number }

export interface Station {
  id: string;
  side: Side;
  position: V3;
  yawDeg: number;
  pitchDeg: number;
  rollDeg: number;
  cameraShot: CameraShot;
}

export const DESIGN_ASPECT = 1.6;
export const NARROW_PX = 900;

/** Где сейчас центр окна относительно центров секций. */
export function sectionProgress(centers: readonly number[], viewportCenterY: number): { index: number; p: number } {
  const n = centers.length;
  if (n < 2) return { index: 0, p: 0 };
  if (viewportCenterY <= centers[0]!) return { index: 0, p: 0 };
  for (let i = 0; i < n - 1; i++) {
    const a = centers[i]!;
    const b = centers[i + 1]!;
    if (viewportCenterY < b) return { index: i, p: b > a ? (viewportCenterY - a) / (b - a) : 0 };
  }
  return { index: n - 2, p: 1 };
}

export const dwellRemap = (p: number, dwell: number): number => clamp((p - dwell) / (1 - 2 * dwell), 0, 1);

/** На узком экране (телефон, узкое окно) чередования сторон нет — дрон по центру. */
export const resolveSide = (side: Side, viewportWidth: number): Side => (viewportWidth < NARROW_PX ? 'center' : side);

/** x станции рассчитан на аспект 1,6; на широком кадре отодвигаем к краю, чтобы доля ширины сохранялась. */
export const adaptStationX = (x: number, aspect: number): number => x * clamp(aspect / DESIGN_ASPECT, 0.8, 1.25);

export interface PoseOpts {
  dwell: number;
  ease: Ease;
  arcDepthPerUnit: number;
  arcClimbPerUnit: number;
  cameraLag: number;
}

export interface ScrollPose {
  position: V3;
  yawDeg: number;
  pitchDeg: number;
  rollDeg: number;
  camera: CameraShot;
  /** прогресс перелёта после dwell и кривой (0 — у A, 1 — у B) */
  e: number;
  from: Station;
  to: Station;
}

/** Поза по прокрутке между станциями index и index+1: дуга вглубь и «горка» вверх, камера чуть отстаёт. */
export function scrollPose(stations: readonly Station[], index: number, p: number, o: PoseOpts): ScrollPose {
  const A = stations[Math.min(index, stations.length - 1)]!;
  const B = stations[Math.min(index + 1, stations.length - 1)]!;
  const e = o.ease(dwellRemap(p, o.dwell));
  const eCam = o.ease(dwellRemap(clamp(p - o.cameraLag, 0, 1), o.dwell));
  const dx = Math.abs(B.position[0] - A.position[0]);
  const arc = Math.sin(Math.PI * e);
  const position: V3 = [
    lerp(A.position[0], B.position[0], e),
    lerp(A.position[1], B.position[1], e) + o.arcClimbPerUnit * dx * arc,
    lerp(A.position[2], B.position[2], e) - o.arcDepthPerUnit * dx * arc,
  ];
  return {
    position,
    yawDeg: lerp(A.yawDeg, B.yawDeg, e),
    pitchDeg: lerp(A.pitchDeg, B.pitchDeg, e),
    rollDeg: lerp(A.rollDeg, B.rollDeg, e),
    camera: {
      orbitYawDeg: lerp(A.cameraShot.orbitYawDeg, B.cameraShot.orbitYawDeg, eCam),
      elevationDeg: lerp(A.cameraShot.elevationDeg, B.cameraShot.elevationDeg, eCam),
    },
    e,
    from: A,
    to: B,
  };
}

interface ConfigLike {
  sections: { id: string; side: string; position: number[]; rotation: number[]; cameraOffset: number[] }[];
}

export type ShotTable = Partial<Record<string, CameraShot>>;

/** Станции из drone.config.json с учётом ширины окна и аспекта. */
export function stationsFromConfig(cfg: ConfigLike, viewportWidth: number, aspect: number, shots: ShotTable = {}): Station[] {
  return cfg.sections.map((s) => {
    const side = resolveSide((['left', 'right', 'center'].includes(s.side) ? s.side : 'center') as Side, viewportWidth);
    const [x = 0, y = 0, z = 0] = s.position;
    const [pitch = 0, yaw = 0, roll = 0] = s.rotation;
    return {
      id: s.id,
      side,
      position: [side === 'center' && viewportWidth < NARROW_PX ? 0 : adaptStationX(x, aspect), y, z],
      yawDeg: yaw,
      pitchDeg: pitch,
      rollDeg: roll,
      cameraShot: shots[s.id] ?? { orbitYawDeg: 0, elevationDeg: 0 },
    };
  });
}

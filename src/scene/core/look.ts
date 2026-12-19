/**
 * Нижние секции (R45): станция дрона, которую задаёт страница (навыки — центр орбит), и «взгляд» дрона
 * на экранную точку (наведение на узел орбиты). Чистая логика без three.js — tests/scene/look.test.ts.
 *
 * Камера сцены «нулевая» — (0; 0; 5), vfov из токенов; единица мира = размах крыла.
 * Экранная точка → мир по той же формуле, что место покоя героя (droneSlot) в controller.measure().
 */
import { clamp, type V3 } from './vec.ts';

/** Пределы взгляда (motion lower-sections: рыскание к узлу ≤ 8°, сглаживание λ 3 как cursor.droneGaze). */
export const LOOK = {
  yawMaxDeg: 8,
  pitchMaxDeg: 4,
  lambda: 3,
  /** насыщение: на таком смещении точки от дрона (доля ширины / высоты окна) угол уже предельный */
  yawFullAtW: 0.25,
  pitchFullAtH: 0.3,
} as const;

/** Пределы станции страницы. */
export const LIVE_STATION = {
  /** пока слот вне окна, точка прижимается к полосе 10–90 % высоты (дрон «ждёт» у края, не улетает за экран) */
  edgeMinH: 0.1,
  edgeMaxH: 0.9,
  /** глубина станции, ед. от камеры (как droneSlot героя: 3,2…9; навыки крупнее покоя — до 2,6) */
  depthMin: 2.6,
  depthMax: 9,
  /** слот уже 40 px — размер из drone.config, берём только центр */
  minWidthPx: 40,
  /** «по центру» (|x| < 0,2 полуширины): дрон разворачивается к зрителю, как в покое героя */
  centerBand: 0.2,
} as const;

export interface ScreenRect { left: number; top: number; width: number; height: number }

/**
 * Позиция станции по слоту страницы (px окна). depthFallback — глубина станции из drone.config (когда слот узкий).
 * null — слот не показан (нулевой размер: режим «список», display: none).
 */
export function liveStationPosition(
  r: ScreenRect,
  W: number,
  H: number,
  tanHalfV: number,
  camZ: number,
  depthFallback: number,
): { position: V3; spanPx: number; centered: boolean } | null {
  if (!(r.width > 0 && r.height > 0) || W <= 0 || H <= 0) return null;
  const cx = r.left + r.width / 2;
  const cy = clamp(r.top + r.height / 2, H * LIVE_STATION.edgeMinH, H * LIVE_STATION.edgeMaxH);
  const d =
    r.width >= LIVE_STATION.minWidthPx
      ? clamp(H / (2 * tanHalfV * r.width), LIVE_STATION.depthMin, LIVE_STATION.depthMax)
      : clamp(depthFallback, LIVE_STATION.depthMin, LIVE_STATION.depthMax);
  const aspect = W / H;
  const nx = (cx / W) * 2 - 1;
  const ny = 1 - (cy / H) * 2;
  return {
    position: [nx * tanHalfV * aspect * d, ny * tanHalfV * d, camZ - d],
    spanPx: H / (2 * tanHalfV * d),
    centered: Math.abs(nx) < LIVE_STATION.centerBand,
  };
}

/**
 * Вес «закреплённой» станции в текущей позе прокрутки: 1 — дрон стоит на станции страницы, 0 — обе станции свои.
 * e — прогресс перелёта A → B (после dwell и кривой).
 */
export const pinWeight = (aLive: boolean, bLive: boolean, e: number): number =>
  clamp((aLive ? 1 - e : 0) + (bLive ? e : 0), 0, 1);

/**
 * Доворот к точке: рыскание + = нос вправо (к +X мира, знаки attitude), тангаж + = нос вверх.
 * target, drone — px окна.
 */
export function gazeOffsets(
  target: { x: number; y: number },
  drone: { x: number; y: number },
  W: number,
  H: number,
  lim: { yawMaxDeg: number; pitchMaxDeg: number } = LOOK,
): { yawDeg: number; pitchDeg: number } {
  const dx = (target.x - drone.x) / Math.max(1, W * LOOK.yawFullAtW);
  const dy = (target.y - drone.y) / Math.max(1, H * LOOK.pitchFullAtH);
  return {
    yawDeg: clamp(dx, -1, 1) * lim.yawMaxDeg,
    pitchDeg: -clamp(dy, -1, 1) * lim.pitchMaxDeg,
  };
}

/**
 * R42: мягкая «контактная» тень дрона на море облаков (как у Exosat) — дёшево: одно гауссово пятно
 * в шейдере неба (униформа uShadow), без карт теней. Здесь — где это пятно на плоскости верха облаков.
 *
 * Пятно ставится по экрану: чуть ниже габарита дрона и правее (солнце всегда слева — тень уходит вправо),
 * но не выше линии горизонта (тень лежит на облаках). Экранная точка → луч «камеры неба» → пересечение
 * с плоскостью верха облаков (y = −slabTop·alt). Радиус — половина размаха дрона в единицах этой плоскости,
 * растёт и бледнеет с «высотой» (экранное расстояние от дрона до пятна): высоко — шире и слабее.
 * Чистая логика (tests/scene/cloud-shadow.test.ts).
 */
import type { V3 } from './vec.ts';

export interface SkyBasis {
  right: V3;
  up: V3;
  fwd: V3;
  /** тангенсы половины угла обзора неба по X и Y */
  tanX: number;
  tanY: number;
}

export interface ShadowIn {
  basis: SkyBasis;
  /** окно, px */
  W: number;
  H: number;
  /** экранный габарит дрона, px */
  rect: { left: number; top: number; right: number; bottom: number };
  /** верх плиты облаков (ед. неба вниз от камеры) с учётом высоты uAlt */
  slabTop: number;
  /** общий множитель силы 0…1 (видимость дрона, витрина) */
  k?: number;
}

export interface ShadowOut {
  /** центр на плоскости облаков (x, z неба) */
  x: number;
  z: number;
  /** радиус поперёк взгляда, по x (ед. плоскости) */
  r: number;
  /** радиус вдоль взгляда, по z (ед. плоскости): на пологом взгляде плоскость сжата перспективой — пятно
   *  растягивается по глубине, чтобы на экране быть «пятном», а не тонкой полосой */
  rz: number;
  /** сила 0…0,45 */
  k: number;
  /** экранная точка центра пятна, px (для тестов и отладки) */
  sx: number;
  sy: number;
}

export const CLOUD_SHADOW = {
  /** наибольшая сила (доля затемнения в центре) */
  max: 0.42,
  /** сдвиг вправо (от солнца), доля размаха */
  shiftX: 0.2,
  /** ниже габарита дрона, доля размаха */
  below: 0.12,
  /** пятно не выше горизонта + доля высоты окна */
  horizonPad: 0.035,
  /** экранная полувысота пятна, доля размаха дрона */
  screenH: 0.11,
};

const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** Луч неба через экранную точку (px). */
export function skyRay(b: SkyBasis, x: number, y: number, W: number, H: number): V3 {
  const nx = (x / W) * 2 - 1;
  const ny = 1 - (y / H) * 2;
  const v: V3 = [0, 1, 2].map((k) => b.fwd[k]! + nx * b.tanX * b.right[k]! + ny * b.tanY * b.up[k]!) as V3;
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
}

/** Экранная y линии горизонта в столбце x (px); NaN — горизонта в кадре нет. */
export function horizonY(b: SkyBasis, x: number, W: number, H: number): number {
  // fwd.y + nx·tanX·right.y + ny·tanY·up.y = 0 → ny
  const nx = (x / W) * 2 - 1;
  const den = b.tanY * b.up[1];
  if (Math.abs(den) < 1e-6) return NaN;
  const ny = -(b.fwd[1] + nx * b.tanX * b.right[1]) / den;
  return (1 - ny) * 0.5 * H;
}

export function cloudShadow(i: ShadowIn): ShadowOut | null {
  const { basis: b, W, H, rect } = i;
  const span = rect.right - rect.left;
  if (!(span > 4) || !(W > 0) || !(H > 0)) return null;
  const cx = (rect.left + rect.right) / 2;
  const sx = cx + CLOUD_SHADOW.shiftX * span;
  let sy = rect.bottom + CLOUD_SHADOW.below * span;
  const hz = horizonY(b, sx, W, H);
  let k = (i.k ?? 1) * CLOUD_SHADOW.max;
  if (Number.isFinite(hz)) {
    const minY = hz + CLOUD_SHADOW.horizonPad * H;
    // дрон над горизонтом — пятно опускается на облака и бледнеет с этим расстоянием
    if (sy < minY) {
      k *= Math.max(0, 1 - (minY - sy) / (0.35 * H));
      sy = minY;
    }
  }
  if (sy > H * 1.15 || k < 0.004) return null;
  const rd = skyRay(b, sx, sy, W, H);
  if (rd[1] > -1e-3) return null;
  const t = i.slabTop / -rd[1];
  // «высота» над облаками в долях окна: дальше от дрона — шире и слабее
  const h = Math.max(0, sy - rect.bottom) / H;
  // единиц плоскости на пиксель по горизонтали на этом расстоянии (небо в осях той же камеры)
  const perPx = (t * 2 * b.tanX) / W / Math.max(0.2, dot(rd, b.fwd));
  const grow = 1 + 1.6 * h;
  const r = 0.5 * span * perPx * grow;
  // по глубине: экранная полувысота → сдвиг по лучу (угол места α ≈ slabTop / t, dα = slabTop·dt / t²)
  const dyPx = CLOUD_SHADOW.screenH * span * grow;
  const rz = Math.max(r, (dyPx * 2 * b.tanY * t * t) / (H * i.slabTop));
  k *= 1 / (1 + 2.2 * h);
  return { x: rd[0] * t, z: rd[2] * t, r, rz: Math.min(rz, r * 6), k: Math.min(CLOUD_SHADOW.max, k), sx, sy };
}

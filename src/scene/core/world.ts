/**
 * Непрерывный мир (R33): переход между секциями — движение камеры по одному миру над облаками.
 * Ключи по секциям: высота над морем облаков (1 — высоко, как в hero; 0,4 — у самой кромки),
 * разворот взгляда (рыскание неба, °) и наклон вниз (°). Между станциями — та же кривая, что у времени суток.
 * В витрине проектов высота уходит к кромке облаков по весу сопровождения; между проектами — проход
 * сквозь облачную гряду (дымка), короткий — 0,3–0,5 экрана прокрутки. Чистая логика (tests/scene/world.test.ts).
 */
import type { Ease } from './easing.ts';
import { clamp, lerp } from './vec.ts';

export interface WorldKey {
  /** высота «камеры неба» над облаками: множитель глубины плиты облаков (1 — как в hero) */
  alt: number;
  /** разворот взгляда, ° (минус — к солнцу, оно слева) */
  yawDeg: number;
  /** наклон взгляда вниз, ° (минус — вниз, горизонт выше) */
  pitchDeg: number;
}

/** День лётных испытаний: рассвет высоко → разворот к солнцу → кромка облаков в витрине → набор → закат и снижение. */
export const WORLD: Record<string, WorldKey> = {
  hero: { alt: 1, yawDeg: 0, pitchDeg: 0 },
  // «70 %»: разворот — солнце уходит ближе к центру кадра
  fact70: { alt: 0.9, yawDeg: -13, pitchDeg: 0.5 },
  projects: { alt: 0.46, yawDeg: 4, pitchDeg: -2.5 },
  skills: { alt: 0.72, yawDeg: 12, pitchDeg: -1 },
  experience: { alt: 0.82, yawDeg: 20, pitchDeg: 0 },
  education: { alt: 0.74, yawDeg: 8, pitchDeg: 0 },
  // закат: разворот к солнцу и снижение — посадка/зависание у контактов
  contacts: { alt: 0.5, yawDeg: -16, pitchDeg: -1.5 },
};

/** Высота у кромки облаков в витрине. Ниже 0,36 шейдер облаков начинает «прорезать» камеру — не опускать. */
export const SHOWCASE_ALT = 0.4;
export const MIN_ALT = 0.36;

const keyOf = (id: string): WorldKey => WORLD[id] ?? WORLD.hero!;

/** Поза мира между станциями a → b (t 0…1 уже с кривой) и с весом витрины. */
export function worldPose(aId: string, bId: string, t: number, showcaseW = 0): WorldKey {
  const a = keyOf(aId);
  const b = keyOf(bId);
  const k = clamp(t, 0, 1);
  const w = clamp(showcaseW, 0, 1);
  const alt = lerp(lerp(a.alt, b.alt, k), SHOWCASE_ALT, w);
  return {
    alt: Math.max(MIN_ALT, alt),
    yawDeg: lerp(a.yawDeg, b.yawDeg, k),
    pitchDeg: lerp(lerp(a.pitchDeg, b.pitchDeg, k), -3, w),
  };
}

/**
 * Дымка между проектами: «колокол» вокруг середины каждого стыка (scrollY стыка), полуширина halfVh·vh.
 * Возвращает силу 0…1 (пик — peak).
 */
export function hazeAt(scrollY: number, vh: number, joints: readonly number[], halfVh = 0.24, peak = 0.82): number {
  let h = 0;
  const half = Math.max(1, halfVh * vh);
  for (const j of joints) {
    const x = Math.abs(scrollY - j) / half;
    if (x >= 1) continue;
    // гладкий колокол: 1 − smoothstep
    const s = 1 - x * x * (3 - 2 * x);
    h = Math.max(h, s);
  }
  return h * peak;
}

/**
 * Сторона «сопровождения» на стыках витрины: непрерывно от стороны проекта i к стороне i+1 вокруг стыка
 * (полуширина halfVh·vh), плюс «интенсивность перехода» 0…1 (колокол) — крен и следы дрона.
 */
export function jointBlend(
  scrollY: number,
  vh: number,
  joints: readonly number[],
  sides: readonly number[],
  ease: Ease,
  halfVh = 0.4,
): { side: number; transition: number } {
  if (!sides.length) return { side: 1, transition: 0 };
  const half = Math.max(1, halfVh * vh);
  let side = sides[0]!;
  let transition = 0;
  for (let i = 0; i < joints.length; i++) {
    const j = joints[i]!;
    if (scrollY >= j + half) {
      side = sides[Math.min(i + 1, sides.length - 1)]!;
      continue;
    }
    if (scrollY > j - half) {
      const t = (scrollY - (j - half)) / (2 * half);
      side = lerp(sides[i]!, sides[Math.min(i + 1, sides.length - 1)]!, ease(t));
      transition = Math.max(transition, Math.sin(Math.PI * t));
    }
    break;
  }
  return { side, transition };
}

/** Колокол перехода между станциями секций (p — прогресс между центрами, dwell — доля стоянки у концов). */
export function stationTransition(p: number, dwell: number): number {
  const a = dwell;
  const b = 1 - dwell;
  if (p <= a || p >= b) return 0;
  return Math.sin((Math.PI * (p - a)) / (b - a));
}

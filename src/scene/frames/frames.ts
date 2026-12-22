/**
 * Запасные кадры окна «Вид А» (приёмка v3.1, В1): ступени высоты × палитра листа × форма окна × ширина.
 * Кадр показывается без WebGL, после авто-статики по низкому fps и пока живая сцена грузится (под холстом).
 * Рисунок — scripts/scene/render-frames.ts (векторный чертёж frames/art.ts → WebP при сборке),
 * показ — src/scene/view-frames.ts. Здесь — общее: имена, цвета листа, выбор кадра, геометрия площадки.
 * Цвета — ТОЛЬКО из docs/tz-v3/design-tokens-v3.json (color.day | twilight | night), без фиолетово-розового (R48).
 */
import type { SkyMode } from '../core/sky-mode.ts';

/** Ступени высоты = блоки страницы: Кто (площадка «H») → Образование (поля) → Опыт (облака) → Проекты (над облаками) → Подвал. */
export const FRAME_STEPS = ['ground', 'fields', 'clouds', 'above', 'high'] as const;
export type FrameStep = (typeof FRAME_STEPS)[number];
/** Только на нижней ступени есть площадка. */
export const PAD_STEP: FrameStep = 'ground';

/** Палитры листа (концепт v3.1 §4.4): сумерки утром и вечером — одна «калька». */
export const FRAME_MODES = ['day', 'twilight', 'night'] as const;
export type FrameMode = (typeof FRAME_MODES)[number];

/** Форма кадра: square — окно ПК ≈ 600 × 570; wide — полоса телефона ≈ 390 × 200 (2 : 1). */
export const FRAME_SHAPES = { square: { w: 20, h: 19, refW: 600 }, wide: { w: 2, h: 1, refW: 390 } } as const;
export type FrameShape = keyof typeof FRAME_SHAPES;
/** Ширины файлов, px. */
export const FRAME_WIDTHS = [960, 1600] as const;
export type FrameWidth = (typeof FRAME_WIDTHS)[number];

export interface FrameColors {
  paper: string;
  desk: string;
  ink: string;
  ink2: string;
  grid: string;
  accent: string;
}

/** design-tokens-v3.json → color (сверяется тестом с файлом токенов). */
export const FRAME_COLORS: Record<FrameMode, FrameColors> = {
  day: { paper: '#F3F0E7', desk: '#E2DDD0', ink: '#1D2428', ink2: '#4E575C', grid: '#D8D2C2', accent: '#C23B17' },
  twilight: { paper: '#E3E5E1', desk: '#CFD3CD', ink: '#172127', ink2: '#46525A', grid: '#C9CDC6', accent: '#B5381A' },
  night: { paper: '#0F2B45', desk: '#091D31', ink: '#E4EDF5', ink2: '#A9BFD2', grid: '#24476A', accent: '#FF8D5C' },
};

export const frameMode = (m: SkyMode): FrameMode => (m === 'day' ? 'day' : m === 'night' ? 'night' : 'twilight');

export const frameName = (step: FrameStep, mode: FrameMode, shape: FrameShape, width: FrameWidth): string => `view-a-${step}-${mode}-${shape}-${width}.webp`;
export const frameHeight = (shape: FrameShape, width: number): number => Math.round((width * FRAME_SHAPES[shape].h) / FRAME_SHAPES[shape].w);

/** Ступень по координате блоков u (0…5, core/flight.ts → progressToU / blockCoord): блок = ступень. */
export const stepAt = (u: number): FrameStep => FRAME_STEPS[Math.max(0, Math.min(FRAME_STEPS.length - 1, Math.floor(Number.isFinite(u) ? u : 0)))]!;

/** Форма по пропорции окна: шире 1,45 : 1 — полоса. */
export const pickShape = (W: number, H: number): FrameShape => (H > 0 && W / H >= 1.45 ? 'wide' : 'square');
/** Ширина файла по физическим пикселям окна (DPR ≤ 2): до 1100 px — 960, больше — 1600. */
export const pickWidth = (W: number, dpr: number): FrameWidth => (W * Math.min(Math.max(dpr || 1, 1), 2) > 1100 ? 1600 : 960);

/** Соседняя ступень по направлению полёта (её кадр подгружается заранее — и только он). */
export function neighborStep(step: FrameStep, dir: 1 | -1): FrameStep | null {
  const i = FRAME_STEPS.indexOf(step) + dir;
  return i >= 0 && i < FRAME_STEPS.length ? FRAME_STEPS[i]! : null;
}

/**
 * Площадка «H» на нижней ступени: перспектива плоскости земли (камера 1,6 м, как в живой сцене).
 * Доли кадра: yh — горизонт, f — фокусное в высотах кадра, yFar / yNear — дальний и ближний край площадки,
 * cx — центр площадки по горизонтали (центр-справа, как точка висения дрона в живой сцене).
 */
export interface GroundView {
  yh: number;
  f: number;
  camH: number;
  cx: number;
  yFar: number;
  yNear: number;
  /** центр дрона над площадкой (доля высоты кадра) */
  hoverY: number;
}
export const GROUND_VIEW: Record<FrameShape, GroundView> = {
  square: { yh: 0.315, f: 1.255, camH: 1.6, cx: 0.56, yFar: 0.62, yNear: 0.82, hoverY: 0.47 },
  wide: { yh: 0.27, f: 1.0, camH: 1.6, cx: 0.6, yFar: 0.52, yNear: 0.7, hoverY: 0.37 },
};

/** Как кадр ложится в окно (object-fit: cover, центр): масштаб и сдвиг. */
export function coverFit(W: number, H: number, shape: FrameShape): { s: number; dx: number; dy: number; iw: number; ih: number } {
  const iw = FRAME_SHAPES[shape].w;
  const ih = FRAME_SHAPES[shape].h;
  const s = Math.max(W / iw, H / ih);
  return { s, dx: (W - iw * s) / 2, dy: (H - ih * s) / 2, iw, ih };
}

/** Точка кадра (доли) → px окна. */
export function frameToWindow(fx: number, fy: number, W: number, H: number, shape: FrameShape): { x: number; y: number } {
  const c = coverFit(W, H, shape);
  return { x: c.dx + fx * c.iw * c.s, y: c.dy + fy * c.ih * c.s };
}

/**
 * Кадрирование по габариту модели (R32, R35): на каком расстоянии от камеры поставить модель, чтобы её
 * экранная проекция заняла нужную долю окна и целиком поместилась в «безопасную» область (без шапки,
 * плашки текста, полосы кнопок). Камера смотрит вдоль −Z, ось Y вверх (как камеры сцены).
 * Точки — вершины габарита модели относительно её центра (опоры), уже повёрнутые в оси камеры.
 * Чистая логика (tests/scene/framing.test.ts).
 */
import { type Rect, rectH, rectW } from './rect.ts';
import type { V3 } from './vec.ts';

export interface FitSpec {
  vw: number;
  vh: number;
  vfovDeg: number;
  /** область, в которой модель должна поместиться целиком, px окна */
  box: Rect;
  /** наибольшая высота проекции, px (например 0,65·vh); по умолчанию — высота box */
  maxH?: number;
  /** наибольшая ширина проекции, px; по умолчанию — ширина box */
  maxW?: number;
  /** куда поставить центр проекции (px); по умолчанию — центр box */
  center?: { x: number; y: number };
}

export interface FitResult {
  /** расстояние от камеры до опоры модели вдоль −Z (ед. сцены) */
  distance: number;
  /** экранная точка опоры (px) */
  pivotPx: { x: number; y: number };
  /** опора в координатах камеры: (x, y, −distance) */
  pivot: V3;
  /** экранный габарит модели (px) */
  rect: Rect;
}

/** Проекция точек при опоре в экранной точке c и расстоянии d. */
export function projectAt(points: readonly V3[], d: number, c: { x: number; y: number }, vw: number, vh: number, vfovDeg: number): { rect: Rect; pivot: V3 } {
  const tan = Math.tan((vfovDeg * Math.PI) / 360);
  const aspect = vw / vh;
  const nx = (c.x / vw) * 2 - 1;
  const ny = 1 - (c.y / vh) * 2;
  const pivot: V3 = [nx * tan * aspect * d, ny * tan * d, -d];
  let l = Infinity;
  let r = -Infinity;
  let t = Infinity;
  let b = -Infinity;
  for (const p of points) {
    const z = -(pivot[2] + p[2]);
    if (z <= 1e-4) return { rect: { left: -Infinity, top: -Infinity, right: Infinity, bottom: Infinity }, pivot };
    const px = ((pivot[0] + p[0]) / (z * tan * aspect) * 0.5 + 0.5) * vw;
    const py = (0.5 - ((pivot[1] + p[1]) / (z * tan)) * 0.5) * vh;
    if (px < l) l = px;
    if (px > r) r = px;
    if (py < t) t = py;
    if (py > b) b = py;
  }
  return { rect: { left: l, top: t, right: r, bottom: b }, pivot };
}

const fits = (rect: Rect, box: Rect, maxW: number, maxH: number) =>
  rect.left >= box.left - 0.5 && rect.right <= box.right + 0.5 && rect.top >= box.top - 0.5 && rect.bottom <= box.bottom + 0.5 && rectW(rect) <= maxW + 0.5 && rectH(rect) <= maxH + 0.5;

/**
 * Наименьшее расстояние, при котором модель целиком в box и не больше maxW × maxH (то есть самая крупная
 * допустимая проекция). Центр проекции подгоняется к желаемому (2–3 итерации: габарит модели может быть
 * несимметричен относительно опоры). Пустой список точек или вырожденная область — разумное расстояние, без исключений.
 */
export function fitDistance(points: readonly V3[], s: FitSpec): FitResult {
  const box = s.box;
  const bw = Math.max(1, rectW(box));
  const bh = Math.max(1, rectH(box));
  const maxW = Math.max(1, Math.min(s.maxW ?? bw, bw));
  const maxH = Math.max(1, Math.min(s.maxH ?? bh, bh));
  const want = s.center ?? { x: (box.left + box.right) / 2, y: (box.top + box.bottom) / 2 };
  const clampIn = (c: { x: number; y: number }) => ({
    x: Math.min(box.right - 1, Math.max(box.left + 1, c.x)),
    y: Math.min(box.bottom - 1, Math.max(box.top + 1, c.y)),
  });
  let c = clampIn(want);
  if (!points.length) {
    const d = 5;
    const { pivot } = projectAt([], d, c, s.vw, s.vh, s.vfovDeg);
    return { distance: d, pivotPx: c, pivot, rect: { left: c.x, top: c.y, right: c.x, bottom: c.y } };
  }
  let zMax = 0;
  for (const p of points) zMax = Math.max(zMax, p[2]);
  let best: FitResult | null = null;
  for (let iter = 0; iter < 4; iter++) {
    let lo = zMax + 0.02;
    let hi = Math.max(lo * 2, 1);
    // расширяем верхнюю границу, пока не поместится (или до предела)
    let guard = 0;
    while (!fits(projectAt(points, hi, c, s.vw, s.vh, s.vfovDeg).rect, box, maxW, maxH) && guard++ < 40) hi *= 2;
    if (fits(projectAt(points, lo, c, s.vw, s.vh, s.vfovDeg).rect, box, maxW, maxH)) hi = lo;
    for (let k = 0; k < 48 && hi - lo > 1e-5 * hi; k++) {
      const mid = (lo + hi) / 2;
      if (fits(projectAt(points, mid, c, s.vw, s.vh, s.vfovDeg).rect, box, maxW, maxH)) hi = mid;
      else lo = mid;
    }
    const pr = projectAt(points, hi, c, s.vw, s.vh, s.vfovDeg);
    best = { distance: hi, pivotPx: c, pivot: pr.pivot, rect: pr.rect };
    // сдвиг: центр габарита → желаемый центр
    const rcx = (pr.rect.left + pr.rect.right) / 2;
    const rcy = (pr.rect.top + pr.rect.bottom) / 2;
    const dx = want.x - rcx;
    const dy = want.y - rcy;
    if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) break;
    c = clampIn({ x: c.x + dx, y: c.y + dy });
  }
  return best!;
}

/**
 * То же для нескольких наборов точек (ракурсы модели в пине): каждый ракурс по отдельности целиком в области,
 * расстояние — наибольшее из нужных (раньше вписывали объединение всех ракурсов — огибающую, которая шире
 * любого настоящего кадра, и модель выходила на 30–35 % ширины вместо 45–55 %). Опора общая — от самого
 * «тесного» ракурса; если при ней другой ракурс задевает край — модель отодвигается.
 */
export function fitDistanceAll(sets: ReadonlyArray<readonly V3[]>, s: FitSpec): FitResult {
  const nonEmpty = sets.filter((p) => p.length);
  if (!nonEmpty.length) return fitDistance([], s);
  let best: FitResult | null = null;
  for (const pts of nonEmpty) {
    const r = fitDistance(pts, s);
    if (!best || r.distance > best.distance) best = r;
  }
  const box = s.box;
  const maxW = Math.max(1, Math.min(s.maxW ?? rectW(box), rectW(box)));
  const maxH = Math.max(1, Math.min(s.maxH ?? rectH(box), rectH(box)));
  let d = best!.distance;
  const c = best!.pivotPx;
  let union: Rect = best!.rect;
  for (let k = 0; k < 60; k++) {
    let ok = true;
    union = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity };
    for (const pts of nonEmpty) {
      const pr = projectAt(pts, d, c, s.vw, s.vh, s.vfovDeg).rect;
      union = { left: Math.min(union.left, pr.left), top: Math.min(union.top, pr.top), right: Math.max(union.right, pr.right), bottom: Math.max(union.bottom, pr.bottom) };
      if (!fits(pr, box, maxW, maxH)) ok = false;
    }
    if (ok) break;
    d *= 1.02;
  }
  return { distance: d, pivotPx: c, pivot: projectAt([], d, c, s.vw, s.vh, s.vfovDeg).pivot, rect: union };
}

/** 8 вершин габарита (min/max) как точки. */
export function boxCorners(min: V3, max: V3): V3[] {
  const out: V3[] = [];
  for (const x of [min[0], max[0]]) for (const y of [min[1], max[1]]) for (const z of [min[2], max[2]]) out.push([x, y, z]);
  return out;
}

/** Поворот точек: Эйлер в порядке YXZ (как у узлов сцены: rotation.order = 'YXZ'), углы в радианах. */
export function rotateYXZ(points: readonly V3[], x: number, y: number, z: number): V3[] {
  const cx = Math.cos(x);
  const sx = Math.sin(x);
  const cy = Math.cos(y);
  const sy = Math.sin(y);
  const cz = Math.cos(z);
  const sz = Math.sin(z);
  // R = Ry · Rx · Rz (three.js, order 'YXZ')
  const m = [
    cy * cz + sy * sx * sz, -cy * sz + sy * sx * cz, sy * cx,
    cx * sz, cx * cz, -sx,
    -sy * cz + cy * sx * sz, sy * sz + cy * sx * cz, cy * cx,
  ];
  return points.map(([a, b, c]) => [m[0]! * a + m[1]! * b + m[2]! * c, m[3]! * a + m[4]! * b + m[5]! * c, m[6]! * a + m[7]! * b + m[8]! * c]);
}

/** Высота шапки сайта (px), под которую не заходят модели и подписи, если страница не дала свою. */
export const HEADER_PX = 72;
/** Нижняя полоса крупного плана дрона под кнопку «Вернуть» (px): модель её не занимает. */
export const CLOSEUP_BOTTOM_RESERVE_PX = 112;

/**
 * Безопасная область крупного плана дрона (R32): под шапкой, над полосой кнопок, с полями 4 % по бокам.
 * Целевая высота проекции — 65 % окна, центр — на 53,5 % высоты (если хватает места).
 */
export function closeupSpec(vw: number, vh: number, vfovDeg: number): FitSpec {
  const side = Math.max(16, vw * 0.04);
  const top = HEADER_PX + 12;
  const bottom = Math.max(top + 80, vh - CLOSEUP_BOTTOM_RESERVE_PX);
  const box: Rect = { left: side, right: vw - side, top, bottom };
  const cy = Math.min(bottom - 40, Math.max(top + 40, vh * 0.535));
  return { vw, vh, vfovDeg, box, maxH: vh * 0.65, maxW: vw - 2 * side, center: { x: vw / 2, y: cy } };
}

/**
 * Область модели витрины (R35). Десктоп (плашка сбоку): вся высота под шапкой и над нижним полем, по ширине —
 * от края окна до плашки (с зазором); модель — 45–55 % ширины окна. Телефон/узко (плашка снизу или нет места сбоку):
 * почти вся ширина, по высоте — от шапки до плашки. topReserve — полоса сверху для дрона сопровождения.
 */
export function exhibitSpec(
  vw: number,
  vh: number,
  vfovDeg: number,
  o: { plate?: Rect | null; stage?: Rect | null; topReserve?: number },
): FitSpec {
  const margin = Math.max(16, vw * 0.035);
  const gap = Math.max(24, vw * 0.03);
  const top = Math.max(HEADER_PX + 8, o.topReserve ?? 0);
  const bottom = vh - Math.max(24, vh * 0.05);
  const plate = o.plate && rectW(o.plate) > 40 && rectH(o.plate) > 40 ? o.plate : null;
  const plateBeside = plate && rectW(plate) < vw * 0.6 && plate.bottom > vh * 0.25 && plate.top < vh * 0.75;
  if (plate && plateBeside) {
    const plateCx = (plate.left + plate.right) / 2;
    const box: Rect = plateCx < vw / 2
      ? { left: Math.min(vw - margin - 120, plate.right + gap), right: vw - margin, top, bottom }
      : { left: margin, right: Math.max(margin + 120, plate.left - gap), top, bottom };
    return { vw, vh, vfovDeg, box, maxW: Math.min(rectW(box), vw * 0.55), maxH: rectH(box) * 0.92 };
  }
  // узко/портрет (раунд 3, R40: 390×844, 834×1194): модель сверху на всю ширину — под полосой дрона сопровождения
  // и над плашкой (плашка снизу — её верх, если плашка в кадре и ниже полосы; иначе нижний край stage)
  const plateBelow = plate && plate.top > top + 40 && plate.top < vh;
  const lowEdge = plateBelow ? plate.top - Math.min(gap * 0.5, 16) : o.stage && o.stage.bottom > top + 120 ? o.stage.bottom : bottom;
  const minH = Math.max(96, vh * 0.16);
  const box: Rect = { left: margin * 0.5, right: vw - margin * 0.5, top, bottom: Math.max(top + minH, Math.min(bottom, lowEdge)) };
  return { vw, vh, vfovDeg, box, maxW: rectW(box) * 0.96, maxH: rectH(box) * 0.92 };
}

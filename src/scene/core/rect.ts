/** Прямоугольники экрана (px окна): пересечения, вложенность, расширение. Чистая логика. */
export interface Rect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export const rectXYWH = (x: number, y: number, w: number, h: number): Rect => ({ left: x, top: y, right: x + w, bottom: y + h });

export const rectW = (r: Rect): number => r.right - r.left;
export const rectH = (r: Rect): number => r.bottom - r.top;

export const isEmptyRect = (r: Rect): boolean => !(r.right > r.left && r.bottom > r.top);

/** Пересекаются ли (касание краями — нет). pad расширяет a. */
export function intersects(a: Rect, b: Rect, pad = 0): boolean {
  return a.left - pad < b.right && a.right + pad > b.left && a.top - pad < b.bottom && a.bottom + pad > b.top;
}

/** a целиком внутри outer (с допуском eps). */
export function contains(outer: Rect, a: Rect, eps = 0.5): boolean {
  return a.left >= outer.left - eps && a.right <= outer.right + eps && a.top >= outer.top - eps && a.bottom <= outer.bottom + eps;
}

export const expand = (r: Rect, p: number): Rect => ({ left: r.left - p, top: r.top - p, right: r.right + p, bottom: r.bottom + p });

/** Габарит точек. */
export function boundsOf(points: ReadonlyArray<{ x: number; y: number }>): Rect {
  let l = Infinity;
  let t = Infinity;
  let r = -Infinity;
  let b = -Infinity;
  for (const p of points) {
    if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) continue;
    if (p.x < l) l = p.x;
    if (p.x > r) r = p.x;
    if (p.y < t) t = p.y;
    if (p.y > b) b = p.y;
  }
  return Number.isFinite(l) ? { left: l, top: t, right: r, bottom: b } : { left: 0, top: 0, right: 0, bottom: 0 };
}

/** DOMRect / {left, top, width, height} → Rect. */
export function fromDom(r: { left: number; top: number; width: number; height: number }): Rect {
  return { left: r.left, top: r.top, right: r.left + r.width, bottom: r.top + r.height };
}

/** Площадь пересечения. */
export function overlapArea(a: Rect, b: Rect): number {
  const w = Math.min(a.right, b.right) - Math.max(a.left, b.left);
  const h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
  return w > 0 && h > 0 ? w * h : 0;
}

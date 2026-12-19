/**
 * Раскладка подписей вокруг модели (R34): бирки — снаружи экранного габарита модели, по её краям
 * (слева/справа колонкой, сверху/снизу рядом), с линией к якорю. Гарантии: бирки не пересекаются друг
 * с другом, с моделью, с запретными зонами (плашки, шапка, кнопки) и не выходят за окно. Что не поместилось —
 * уменьшается (0,85), затем скрывается. Жадная раскладка по приоритету с перебором мест вдоль края;
 * прежнее место бирки пробуется первым (подписи не прыгают при медленном вращении модели).
 * Чистая логика (tests/scene/label-layout.test.ts).
 */
import { intersects, type Rect } from './rect.ts';

export type LabelSide = 'left' | 'right' | 'top' | 'bottom';

export interface LabelIn {
  id: string;
  /** экранная точка якоря, px */
  ax: number;
  ay: number;
  /** размер бирки, px (при масштабе 1) */
  w: number;
  h: number;
  /** прежнее решение (стабильность) */
  prev?: { x: number; y: number; side: LabelSide; scale: number } | null;
}

export interface LabelOut {
  id: string;
  visible: boolean;
  x: number;
  y: number;
  /** итоговые размеры с учётом масштаба */
  w: number;
  h: number;
  scale: number;
  side: LabelSide;
  /** точка крепления линии на бирке */
  attach: { x: number; y: number };
}

export interface LayoutOpts {
  margin?: number;
  gap?: number;
  obstacles?: Rect[];
  scales?: number[];
  /** сколько шагов перебора вдоль края в каждую сторону */
  tries?: number;
}

const rectOf = (x: number, y: number, w: number, h: number): Rect => ({ left: x, top: y, right: x + w, bottom: y + h });

function sideOrder(it: LabelIn, m: Rect): LabelSide[] {
  const cx = (m.left + m.right) / 2;
  const cy = (m.top + m.bottom) / 2;
  const hw = Math.max(1, (m.right - m.left) / 2);
  const hh = Math.max(1, (m.bottom - m.top) / 2);
  const dx = (it.ax - cx) / hw;
  const dy = (it.ay - cy) / hh;
  const score: Record<LabelSide, number> = { left: -dx, right: dx, top: -dy, bottom: dy };
  const order = (Object.keys(score) as LabelSide[]).sort((a, b) => score[b] - score[a]);
  if (it.prev) return [it.prev.side, ...order.filter((s) => s !== it.prev!.side)];
  return order;
}

export function attachPoint(side: LabelSide, x: number, y: number, w: number, h: number): { x: number; y: number } {
  switch (side) {
    case 'left':
      return { x: x + w, y: y + h };
    case 'right':
      return { x, y: y + h };
    case 'top':
      return { x: x + w / 2, y: y + h };
    default:
      return { x: x + w / 2, y };
  }
}

/** Раскладка. Порядок items — приоритет (первые получают лучшие места). */
export function layoutLabels(items: readonly LabelIn[], model: Rect, view: { w: number; h: number }, o: LayoutOpts = {}): LabelOut[] {
  const margin = o.margin ?? 16;
  const gap = o.gap ?? 12;
  const obstacles = o.obstacles ?? [];
  const scales = o.scales ?? [1, 0.85];
  const tries = o.tries ?? 14;
  const placed: Rect[] = [];
  const modelPad: Rect = { left: model.left - gap * 0.5, top: model.top - gap * 0.5, right: model.right + gap * 0.5, bottom: model.bottom + gap * 0.5 };
  const ok = (r: Rect) =>
    r.left >= margin &&
    r.top >= margin &&
    r.right <= view.w - margin &&
    r.bottom <= view.h - margin &&
    !intersects(r, modelPad) &&
    !obstacles.some((b) => intersects(r, b, gap * 0.5)) &&
    !placed.some((p) => intersects(r, p, gap * 0.5));

  return items.map((it) => {
    const sides = sideOrder(it, model);
    for (const sc of it.prev ? [it.prev.scale, ...scales.filter((s) => s !== it.prev!.scale)] : scales) {
      const w = it.w * sc;
      const h = it.h * sc;
      // прежнее место — первым
      if (it.prev && it.prev.scale === sc) {
        const r = rectOf(it.prev.x, it.prev.y, w, h);
        if (ok(r)) {
          placed.push(r);
          return { id: it.id, visible: true, x: r.left, y: r.top, w, h, scale: sc, side: it.prev.side, attach: attachPoint(it.prev.side, r.left, r.top, w, h) };
        }
      }
      for (const side of sides) {
        const vertical = side === 'left' || side === 'right';
        const step = vertical ? (h + gap) / 2 : (w + gap) / 3;
        // ряды: ближний к модели и, для верха/низа, второй ряд дальше
        const rows = vertical ? [0] : [0, 1];
        for (const row of rows) {
          let bx: number;
          let by: number;
          if (side === 'left') {
            bx = model.left - gap - w;
            by = it.ay - h / 2;
          } else if (side === 'right') {
            bx = model.right + gap;
            by = it.ay - h / 2;
          } else if (side === 'top') {
            bx = it.ax - w / 2;
            by = model.top - gap - h - row * (h + gap);
          } else {
            bx = it.ax - w / 2;
            by = model.bottom + gap + row * (h + gap);
          }
          for (let k = 0; k <= tries * 2; k++) {
            const off = k === 0 ? 0 : (k % 2 ? 1 : -1) * Math.ceil(k / 2) * step;
            let x = vertical ? bx : bx + off;
            let y = vertical ? by + off : by;
            // вдоль края — прижать к окну (поперёк — нельзя: залезет на модель)
            if (vertical) y = Math.min(view.h - margin - h, Math.max(margin, y));
            else x = Math.min(view.w - margin - w, Math.max(margin, x));
            const r = rectOf(x, y, w, h);
            if (ok(r)) {
              placed.push(r);
              return { id: it.id, visible: true, x, y, w, h, scale: sc, side, attach: attachPoint(side, x, y, w, h) };
            }
          }
        }
      }
    }
    return { id: it.id, visible: false, x: 0, y: 0, w: it.w, h: it.h, scale: 1, side: sides[0]!, attach: { x: it.ax, y: it.ay } };
  });
}

/** Проверка результата (для тестов и отладки): нет пересечений и выхода за окно. */
export function layoutValid(out: readonly LabelOut[], model: Rect, view: { w: number; h: number }, obstacles: Rect[] = []): boolean {
  const vis = out.filter((o) => o.visible).map((o) => rectOf(o.x, o.y, o.w, o.h));
  for (let i = 0; i < vis.length; i++) {
    const a = vis[i]!;
    if (a.left < 0 || a.top < 0 || a.right > view.w || a.bottom > view.h) return false;
    if (intersects(a, model)) return false;
    if (obstacles.some((b) => intersects(a, b))) return false;
    for (let j = i + 1; j < vis.length; j++) if (intersects(a, vis[j]!)) return false;
  }
  return true;
}

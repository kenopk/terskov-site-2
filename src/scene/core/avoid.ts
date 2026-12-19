/**
 * Дрон не уходит под плашки текста (R11 арт-директора, п. 7 задачи): если экранный габарит дрона в позе
 * прокрутки пересекает плашку (или шапку), ищем ближайшее свободное место вокруг и сдвигаем позу туда.
 * Перебор по кольцам вокруг исходной точки; прежний сдвиг пробуется первым (без дрожания).
 * Чистая логика (tests/scene/avoid.test.ts).
 */
import { intersects, type Rect } from './rect.ts';

export interface AvoidIn {
  /** центр дрона на экране и половины габарита, px */
  x: number;
  y: number;
  hw: number;
  hh: number;
  view: { w: number; h: number };
  obstacles: readonly Rect[];
  /** прежний сдвиг, px */
  prev?: { dx: number; dy: number } | null;
  margin?: number;
  /** шаг и предел перебора, px */
  step?: number;
  maxR?: number;
}

const box = (x: number, y: number, hw: number, hh: number): Rect => ({ left: x - hw, top: y - hh, right: x + hw, bottom: y + hh });

/** Сдвиг (px) до ближайшего свободного места; {0,0} — и так свободно; null — свободного места нет в пределах maxR. */
export function avoidOffset(a: AvoidIn): { dx: number; dy: number } | null {
  const pad = a.margin ?? 12;
  const free = (x: number, y: number) => {
    const r = box(x, y, a.hw, a.hh);
    // за краем окна — тоже «свободно» допустимо только частично: центр в окне
    if (x < 0 || x > a.view.w || y < 0 || y > a.view.h) return false;
    return !a.obstacles.some((o) => intersects(r, o, pad));
  };
  if (free(a.x, a.y)) return { dx: 0, dy: 0 };
  if (a.prev && free(a.x + a.prev.dx, a.y + a.prev.dy)) return { ...a.prev };
  const step = a.step ?? 24;
  const maxR = a.maxR ?? Math.max(a.view.w, a.view.h) * 0.5;
  let best: { dx: number; dy: number; d: number } | null = null;
  for (let r = step; r <= maxR; r += step) {
    const n = Math.max(8, Math.round((2 * Math.PI * r) / step));
    for (let k = 0; k < n; k++) {
      const ang = (k / n) * 2 * Math.PI;
      const dx = Math.cos(ang) * r;
      // по вертикали — дешевле (дрон «поднимается» над плашкой), поэтому вертикальный шаг учитываем с весом 0,8
      const dy = Math.sin(ang) * r;
      if (!free(a.x + dx, a.y + dy)) continue;
      const d = Math.hypot(dx, dy * 0.8);
      if (!best || d < best.d) best = { dx, dy, d };
    }
    if (best) return { dx: best.dx, dy: best.dy };
  }
  return null;
}

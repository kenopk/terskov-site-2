/**
 * Линия маршрута «образование → практика» (О7–О9): одна основная линия от первого узла до узла «сейчас»,
 * голова линии — самолётик. Его положение — функция прокрутки (линия чтения — середина окна), зажата в [0; 1],
 * сглажена; остановиться может только на узле: пока прокрутка идёт — магнит ±4 % длины, после остановки
 * (180 мс) — доезжает до ближайшего узла. Когда весь «Опыт» прочитан — паркуется на «сейчас» (О8).
 * Без JS и в reduced motion самолётик стоит на «сейчас» (CSS), линия кончается на нём (маска узла).
 */
export interface RouteGeom {
  /** Центры узлов по вертикали, px от верха линии (первый — 0) */
  nodes: number[];
  /** Длина линии, px (= последний узел) */
  length: number;
}

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

/** Цель самолётика (px от верха линии) по линии чтения readY (px от верха линии). */
export function planeTarget(readY: number, g: RouteGeom, settled: boolean): number {
  if (g.length <= 0) return 0;
  const y = clamp01(readY / g.length) * g.length;
  let best = g.nodes[0] ?? 0;
  for (const n of g.nodes) if (Math.abs(n - y) < Math.abs(best - y)) best = n;
  if (settled || Math.abs(best - y) <= 0.04 * g.length) return best;
  return y;
}

export function initRouteLine(o: { reduced: boolean; ticker: { add(fn: () => void): void } }): void {
  const route = document.querySelector<HTMLElement>('[data-route-line]');
  const plane = route?.querySelector<SVGElement>('[data-route-plane]');
  if (!route) return;
  const marks = () => [...route.querySelectorAll<HTMLElement>('[data-node]')];
  let geom: RouteGeom = { nodes: [], length: 0 };
  let top = 0;
  let nowY = 0;

  const measure = () => {
    const list = marks();
    if (!list.length) return;
    const r = route.getBoundingClientRect();
    // центр кружка узла: верх узла + 6 px + половина 12 px
    const ys = list.map((el) => el.getBoundingClientRect().top - r.top + 12);
    top = ys[0]!;
    const last = ys[ys.length - 1]!;
    route.style.setProperty('--route-top', `${top}px`);
    route.style.setProperty('--route-bottom', `${Math.max(0, r.height - last)}px`);
    geom = { nodes: ys.map((y) => y - top), length: last - top };
    nowY = last - top;
  };
  measure();
  new ResizeObserver(measure).observe(route);
  document.addEventListener('langchange', () => requestAnimationFrame(measure));
  if (!plane || o.reduced) return;

  let shown = geom.length; // старт — на «сейчас»: без прыжка, если страница открыта ниже
  let lastScroll = performance.now();
  let lastY = window.scrollY;
  let first = true;
  o.ticker.add(() => {
    const y = window.scrollY;
    if (y !== lastY) { lastY = y; lastScroll = performance.now(); }
    const r = route.getBoundingClientRect();
    const read = innerHeight * 0.5 - (r.top + top);
    const settled = performance.now() - lastScroll > 180;
    const target = planeTarget(read, geom, settled);
    if (first) { shown = target; first = false; }
    // критически задемпфированное сглаживание (без перелёта за узел)
    shown += (target - shown) * (settled ? 0.12 : 0.22);
    if (Math.abs(target - shown) < 0.3) shown = target;
    plane.style.setProperty('--plane-dy', `${(shown - nowY).toFixed(1)}px`);
  });
}

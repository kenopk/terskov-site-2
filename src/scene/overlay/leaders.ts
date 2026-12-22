/**
 * Выноски окна «Вид А» (концепт v3.1, §2.2): чертёжная выноска — точка на поверхности, тонкая линия под 45°
 * и полка, надпись над полкой (OpenGost Type A, 13 px). SVG поверх холста внутри окна, aria-hidden (сцена —
 * иллюстрация; текст выносок дублировать для диктора не нужно). Никаких рамок, «пилюль», свечений (R48).
 * Положение — по проекции точки мира (сцена считает в кадре); полка уходит в сторону, свободную от дрона.
 */

const NS = 'http://www.w3.org/2000/svg';

export interface LeaderSpec {
  id: string;
  /** точка привязки, px окна; null — не видна */
  at: { x: number; y: number } | null;
  text: string;
  /** 0…1 — проявление по высоте камеры */
  opacity: number;
  /** куда полка: −1 влево, 1 вправо */
  side: -1 | 1;
}

interface Item {
  g: SVGGElement;
  dot: SVGCircleElement;
  line: SVGPolylineElement;
  label: SVGTextElement;
  text: string;
  width: number;
}

/** Ширина надписи без измерения шрифта (запас для OpenGost A 13 px: ≈ 0,5 em на знак). */
export const estimateTextPx = (s: string, size = 13): number => Math.ceil(s.length * size * 0.52);

/** Геометрия выноски: точка → излом (45°) → конец полки; надпись — над полкой. Держится в окне с полем 8 px. */
export function leaderGeometry(at: { x: number; y: number }, textW: number, side: -1 | 1, W: number, H: number): { pts: Array<[number, number]>; textX: number; textY: number; anchor: 'start' | 'end'; side: -1 | 1 } {
  const rise = 34;
  const run = 34;
  const shelf = textW + 10;
  const m = 8;
  let s = side;
  // не помещается — в другую сторону
  if (s < 0 && at.x - run - shelf < m) s = 1;
  else if (s > 0 && at.x + run + shelf > W - m) s = -1;
  const ey = Math.max(m + 16, Math.min(H - m, at.y - rise));
  const ex = Math.max(m, Math.min(W - m, at.x + s * run));
  const end = Math.max(m, Math.min(W - m, ex + s * shelf));
  return { pts: [[at.x, at.y], [ex, ey], [end, ey]], textX: s < 0 ? ex - 4 : ex + 4, textY: ey - 4, anchor: s < 0 ? 'end' : 'start', side: s };
}

export class LeaderOverlay {
  readonly svg: SVGSVGElement;
  private readonly items = new Map<string, Item>();

  constructor(host: HTMLElement) {
    this.svg = document.createElementNS(NS, 'svg');
    this.svg.setAttribute('aria-hidden', 'true');
    this.svg.setAttribute('class', 'scene-leaders');
    this.svg.dataset.sceneLeaders = '';
    Object.assign(this.svg.style, { position: 'absolute', left: '0', top: '0', width: '100%', height: '100%', overflow: 'visible', pointerEvents: 'none' });
    host.appendChild(this.svg);
  }

  update(list: LeaderSpec[], W: number, H: number, ink: string): void {
    this.svg.setAttribute('viewBox', `0 0 ${Math.round(W)} ${Math.round(H)}`);
    this.svg.style.color = ink;
    const seen = new Set<string>();
    for (const l of list) {
      seen.add(l.id);
      const it = this.item(l.id);
      const on = l.at != null && l.opacity > 0.02;
      it.g.style.display = on ? '' : 'none';
      if (!on || !l.at) continue;
      if (it.text !== l.text) {
        it.text = l.text;
        it.label.textContent = l.text;
        it.width = estimateTextPx(l.text);
      }
      const g = leaderGeometry(l.at, it.width, l.side, W, H);
      it.g.style.opacity = l.opacity.toFixed(3);
      it.dot.setAttribute('cx', l.at.x.toFixed(1));
      it.dot.setAttribute('cy', l.at.y.toFixed(1));
      it.line.setAttribute('points', g.pts.map((p) => `${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' '));
      it.label.setAttribute('x', g.textX.toFixed(1));
      it.label.setAttribute('y', g.textY.toFixed(1));
      it.label.setAttribute('text-anchor', g.anchor);
    }
    for (const [id, it] of this.items) if (!seen.has(id)) it.g.style.display = 'none';
  }

  private item(id: string): Item {
    let it = this.items.get(id);
    if (it) return it;
    const g = document.createElementNS(NS, 'g');
    g.dataset.leader = id;
    const dot = document.createElementNS(NS, 'circle');
    dot.setAttribute('r', '1.6');
    dot.setAttribute('fill', 'currentColor');
    const line = document.createElementNS(NS, 'polyline');
    line.setAttribute('fill', 'none');
    line.setAttribute('stroke', 'currentColor');
    line.setAttribute('stroke-width', '1');
    line.setAttribute('vector-effect', 'non-scaling-stroke');
    const label = document.createElementNS(NS, 'text');
    label.setAttribute('fill', 'currentColor');
    label.setAttribute('class', 'scene-leaders__text');
    label.setAttribute('style', 'font-family: var(--font-label, "OpenGost Type A", "OpenGost Type B", sans-serif); font-size: 13px; letter-spacing: 0.02em; font-synthesis: none');
    g.append(line, dot, label);
    this.svg.appendChild(g);
    it = { g, dot, line, label, text: '', width: 0 };
    this.items.set(id, it);
    return it;
  }

  destroy(): void {
    this.svg.remove();
    this.items.clear();
  }
}

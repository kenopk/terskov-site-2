/**
 * Выноски на крупном плане (motion B2, UX callouts-v2, R34): бирки — элементы страницы (ctx.callouts.items,
 * один список для диктора и для глаз), сцена ставит их transform снаружи экранного габарита дрона —
 * рядами сверху/снизу (дрон широкий) или колонками по бокам — без наложений (core/label-layout.ts);
 * лишние скрываются. Линии и точки — SVG в ctx.layer, по проекции якоря каждый кадр. Бирки стоят,
 * двигаются только точка и линия. Только transform/opacity — без сдвига раскладки (CLS 0).
 */
import type { CalloutItem } from '../../client/scene-contract.ts';
import { calloutProgress, type CalloutPhase } from '../core/choreo.ts';
import type { Ease } from '../core/easing.ts';
import { layoutLabels, type LabelSide } from '../core/label-layout.ts';
import type { Rect as R } from '../core/rect.ts';
import { clamp } from '../core/vec.ts';

const SVG_NS = 'http://www.w3.org/2000/svg';

export interface CalloutTokensLike {
  order: string[];
  startAfterArrival: number;
  stagger: number;
  perCallout: number;
  steps: { dot: { at: number; duration: number }; line: { at: number; duration: number }; plaque: { at: number; duration: number } };
  hide: { duration: number; stagger: number };
}

interface Slot {
  item: CalloutItem;
  side: LabelSide;
  visible: boolean;
  attach: { x: number; y: number };
  x: number;
  y: number;
  w: number;
  h: number;
  path: SVGPathElement;
  halo: SVGPathElement;
  dot: SVGGElement;
}

export interface Rect { left: number; top: number; right: number; bottom: number }

export class CalloutOverlay {
  private readonly svg: SVGSVGElement;
  private slots: Slot[] = [];
  private readonly items: CalloutItem[];
  private laidOut = false;
  private visible = false;

  constructor(layer: HTMLElement, items: CalloutItem[], order: string[]) {
    // порядок появления — «что видно крупно»: камера → провода → мотор → толкающий → крыло → ГНСС
    const rank = (a: string) => {
      const i = order.indexOf(a);
      return i < 0 ? 99 : i;
    };
    this.items = [...items].sort((a, b) => rank(a.anchor) - rank(b.anchor));
    this.svg = document.createElementNS(SVG_NS, 'svg');
    this.svg.setAttribute('aria-hidden', 'true');
    this.svg.setAttribute('class', 'scene-leaders');
    Object.assign(this.svg.style, { position: 'absolute', inset: '0', width: '100%', height: '100%', overflow: 'visible', pointerEvents: 'none' });
    layer.appendChild(this.svg);
  }

  get count(): number {
    return this.items.length;
  }

  /**
   * Перераскладка (на входе в крупный план, resize, смена языка). anchors — экранные точки якорей,
   * drone — экранный габарит дрона, obstacles — шапка, полоса кнопки, имя (если видно).
   */
  layout(anchors: Map<string, { x: number; y: number }>, drone: R, vw: number, vh: number, obstacles: R[] = []): void {
    this.svg.replaceChildren();
    const margin = Math.max(16, Math.round(vw * 0.02));
    const mk = (cls: string, stroke: string, width: number) => {
      const p = document.createElementNS(SVG_NS, 'path');
      p.setAttribute('class', cls);
      p.setAttribute('fill', 'none');
      p.setAttribute('stroke', stroke);
      p.setAttribute('stroke-width', String(width));
      p.setAttribute('stroke-linejoin', 'round');
      p.setAttribute('stroke-linecap', 'round');
      return p;
    };
    const sizes = this.items.map((item) => ({ w: item.el.offsetWidth || 204, h: item.el.offsetHeight || 64 }));
    const cx = (drone.left + drone.right) / 2;
    const cy = (drone.top + drone.bottom) / 2;
    const out = layoutLabels(
      this.items.map((item, i) => {
        const a = anchors.get(item.anchor) ?? { x: cx, y: cy };
        return { id: item.anchor, ax: a.x, ay: a.y, w: sizes[i]!.w, h: sizes[i]!.h };
      }),
      drone,
      { w: vw, h: vh },
      { margin, gap: 14, obstacles, scales: [1] },
    );
    this.slots = this.items.map((item, i) => {
      const o = out[i]!;
      const halo = mk('scene-leader__halo', 'rgb(var(--plate, 245 248 255))', 3.5);
      const path = mk('scene-leader__line', 'var(--ink, #0B1E6B)', 1.25);
      const dot = document.createElementNS(SVG_NS, 'g');
      dot.innerHTML =
        '<circle r="6" fill="rgb(var(--plate, 245 248 255))"/><circle r="4.5" fill="var(--ink, #0B1E6B)"/><circle r="3" fill="var(--signal, #FF4F00)"/>';
      this.svg.append(halo, path, dot);
      return { item, side: o.side, visible: o.visible, attach: o.attach, x: o.x, y: o.y, w: o.w, h: o.h, path, halo, dot };
    });
    this.laidOut = true;
  }

  get isLaidOut(): boolean {
    return this.laidOut;
  }

  invalidate(): void {
    this.laidOut = false;
  }

  /** Прямоугольники бирок (для «пауза, пока указатель над выноской»). */
  hit(x: number, y: number): boolean {
    if (!this.visible) return false;
    return this.slots.some((s) => s.visible && x >= s.x && x <= s.x + s.w && y >= s.y && y <= s.y + s.h);
  }

  /** Кадр: phase — состояние выносок из хореографии; anchors — экранные точки якорей сейчас. */
  update(phase: CalloutPhase | null, anchors: Map<string, { x: number; y: number }>, T: CalloutTokensLike, eases: { enter: Ease; gust: Ease; snap: Ease; exit: Ease }): void {
    if (!phase) {
      if (this.visible) this.hideAll();
      return;
    }
    this.visible = true;
    const n = this.slots.length;
    this.slots.forEach((s, i) => {
      const pr = calloutProgress(phase, i, n, T as never);
      const a = anchors.get(s.item.anchor);
      const show = phase.mode === 'show';
      const plaque = show ? eases.gust(pr.plaque) : pr.plaque;
      // раунд 3 (R3-6): линия и точка — вместе с биркой (раньше линия ≈ 1 с висела без подписи)
      const gate = show ? clamp(plaque, 0, 1) : 1;
      const dot = (show ? eases.snap(pr.dot) : pr.dot) * (show ? Math.min(1, gate * 3) : 1);
      const line = Math.min(show ? eases.enter(pr.line) : pr.line, gate);
      if (!s.visible) {
        // не поместилась без наложений — скрыта (остаётся в DOM для диктора)
        s.item.el.classList.remove('is-on');
        s.path.setAttribute('d', '');
        s.halo.setAttribute('d', '');
        s.dot.setAttribute('opacity', '0');
        return;
      }
      // бирка: прилетает от дрона наружу на 16 px; уходит к дрону на 8 px
      const dx = s.side === 'left' ? -1 : s.side === 'right' ? 1 : 0;
      const dy = s.side === 'top' ? -1 : s.side === 'bottom' ? 1 : 0;
      const k = show ? (1 - plaque) * 16 : (1 - plaque) * 8;
      s.item.el.style.transform = `translate3d(${(s.x - dx * k).toFixed(1)}px, ${(s.y - dy * k).toFixed(1)}px, 0)`;
      s.item.el.classList.toggle('is-on', plaque > 0.02);
      if (!a || line <= 0.001) {
        s.path.setAttribute('d', '');
        s.halo.setAttribute('d', '');
        s.dot.setAttribute('opacity', '0');
        return;
      }
      // ломаная: от точки крепления бирки (боковые — «полка» внизу с горизонталью 24 px к дрону) — к якорю; растёт от якоря
      const shelfX = s.attach.x;
      const shelfY = s.attach.y;
      const elbowX = dx !== 0 ? shelfX - dx * 24 : shelfX;
      const pts: [number, number][] = [[a.x, a.y], [elbowX, shelfY], [shelfX, shelfY]];
      const segLen = (p: [number, number], q: [number, number]) => Math.hypot(q[0] - p[0], q[1] - p[1]);
      const L1 = segLen(pts[0]!, pts[1]!);
      const L2 = segLen(pts[1]!, pts[2]!);
      let rest = line * (L1 + L2);
      let d = `M${a.x.toFixed(1)},${a.y.toFixed(1)}`;
      const lerpPt = (p: [number, number], q: [number, number], k: number) => `${(p[0] + (q[0] - p[0]) * k).toFixed(1)},${(p[1] + (q[1] - p[1]) * k).toFixed(1)}`;
      if (rest <= L1) d += ` L${lerpPt(pts[0]!, pts[1]!, L1 ? rest / L1 : 1)}`;
      else {
        d += ` L${lerpPt(pts[0]!, pts[1]!, 1)}`;
        rest -= L1;
        d += ` L${lerpPt(pts[1]!, pts[2]!, L2 ? rest / L2 : 1)}`;
      }
      s.path.setAttribute('d', d);
      s.halo.setAttribute('d', d);
      s.dot.setAttribute('transform', `translate(${a.x.toFixed(1)} ${a.y.toFixed(1)}) scale(${dot.toFixed(3)})`);
      s.dot.setAttribute('opacity', String(clamp(dot, 0, 1)));
    });
  }

  private hideAll(): void {
    this.visible = false;
    for (const s of this.slots) {
      s.item.el.classList.remove('is-on');
      s.path.setAttribute('d', '');
      s.halo.setAttribute('d', '');
      s.dot.setAttribute('opacity', '0');
    }
  }

  destroy(): void {
    this.hideAll();
    this.svg.remove();
  }
}

/**
 * Подписи частей модели в витрине (R34): тот же DOM-слой и вид, что у выносок дрона (класс .callout),
 * линии и точки — SVG в ctx.layer. Раскладка — core/label-layout.ts: бирки снаружи экранного габарита
 * модели, по её краям, без наложений друг на друга, на модель и на плашку текста; что не влезло —
 * уменьшается, затем скрывается. Бирка плавно догоняет своё место; прежнее место держится, пока якорь рядом.
 * Читаемость: 15 px, плотная подложка (ink на plate α 0,92 ≥ 12:1).
 */
import type { Lang } from '../../content/schema.ts';
import { attachPoint, layoutLabels, type LabelIn, type LabelSide } from '../core/label-layout.ts';
import type { Rect } from '../core/rect.ts';
import { clamp } from '../core/vec.ts';
import type { PartAnchor } from '../webgl/showcase.ts';

const SVG_NS = 'http://www.w3.org/2000/svg';

interface Tag {
  el: HTMLElement;
  text: HTMLElement;
  path: SVGPathElement;
  halo: SVGPathElement;
  dot: SVGGElement;
  x: number;
  y: number;
  w: number;
  h: number;
  init: boolean;
  label: PartAnchor['label'];
  /** решение раскладки и якорь в момент решения */
  place: { x: number; y: number; side: LabelSide; scale: number; ax: number; ay: number } | null;
  scale: number;
}

export const labelText = (label: PartAnchor['label'], lang: Lang): string =>
  typeof label === 'string' ? label : (label[lang] ?? label.ru ?? label.en ?? '');

export class PartLabels {
  private readonly svg: SVGSVGElement;
  private readonly sets = new Map<string, Tag[]>();
  private readonly layer: HTMLElement;
  private readonly lang: () => Lang;

  constructor(layer: HTMLElement, lang: () => Lang) {
    this.layer = layer;
    this.lang = lang;
    this.svg = document.createElementNS(SVG_NS, 'svg');
    this.svg.setAttribute('aria-hidden', 'true');
    this.svg.setAttribute('class', 'scene-leaders scene-leaders--parts');
    Object.assign(this.svg.style, { position: 'absolute', inset: '0', width: '100%', height: '100%', overflow: 'visible', pointerEvents: 'none' });
    layer.appendChild(this.svg);
  }

  private make(slug: string, anchors: PartAnchor[]): Tag[] {
    const lang = this.lang();
    const tags = anchors.map((a) => {
      const el = document.createElement('div');
      el.className = 'callout scene-part';
      el.setAttribute('aria-hidden', 'true');
      el.dataset.part = a.id;
      Object.assign(el.style, {
        position: 'absolute', left: '0', top: '0', width: 'max-content', maxWidth: '260px', minHeight: '0', opacity: '0',
        pointerEvents: 'none', willChange: 'transform, opacity', transformOrigin: '0 0',
        fontSize: '15px', lineHeight: '1.2', padding: '6px 12px 7px 14px',
        background: 'rgb(var(--plate, 245 248 255) / 0.92)', color: 'var(--ink, #0B1E6B)',
      });
      const text = document.createElement('span');
      text.className = 'callout__label';
      text.textContent = labelText(a.label, lang);
      el.appendChild(text);
      this.layer.appendChild(el);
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
      const halo = mk('scene-leader__halo', 'rgb(var(--plate, 245 248 255))', 3.5);
      const path = mk('scene-leader__line', 'var(--ink, #0B1E6B)', 1.25);
      const dot = document.createElementNS(SVG_NS, 'g');
      dot.innerHTML = '<circle r="5.5" fill="rgb(var(--plate, 245 248 255))"/><circle r="4" fill="var(--ink, #0B1E6B)"/><circle r="2.6" fill="var(--signal, #FF4F00)"/>';
      dot.setAttribute('opacity', '0');
      this.svg.append(halo, path, dot);
      return { el, text, path, halo, dot, x: 0, y: 0, w: 0, h: 0, init: false, label: a.label, place: null, scale: 1 };
    });
    this.sets.set(slug, tags);
    return tags;
  }

  /** Смена языка: подменить тексты и перемерить ширины. */
  relabel(): void {
    const lang = this.lang();
    for (const tags of this.sets.values()) {
      for (const t of tags) {
        t.text.textContent = labelText(t.label, lang);
        t.w = 0;
        t.place = null;
      }
    }
  }

  /**
   * Кадр: points — экранные точки якорей, model — экранный габарит модели, alpha[i] — видимость подписи i (0…1),
   * obstacles — плашки и шапка (бирки на них не заходят).
   */
  update(slug: string, anchors: PartAnchor[], points: Array<{ x: number; y: number; back: boolean }>, model: Rect, alpha: number[], vw: number, vh: number, dt: number, obstacles: Rect[] = []): void {
    let tags = this.sets.get(slug);
    const any = alpha.some((a) => a > 0.002);
    if (!tags) {
      if (!any) return;
      tags = this.make(slug, anchors);
    }
    const margin = Math.max(12, vw * 0.015);
    const k = 1 - Math.exp(-12 * dt);
    // раскладка видимых подписей по приоритету (порядок якорей), прежнее место — пока якорь рядом
    const live: number[] = [];
    const items: LabelIn[] = [];
    tags.forEach((t, i) => {
      const p = points[i];
      if (!p || (alpha[i] ?? 0) <= 0.002) return;
      if (!t.w) {
        t.w = t.el.offsetWidth || Math.max(90, t.text.textContent!.length * 8.4 + 26);
        t.h = t.el.offsetHeight || 32;
      }
      const near = t.place && Math.hypot(p.x - t.place.ax, p.y - t.place.ay) < 120;
      live.push(i);
      items.push({ id: String(i), ax: p.x, ay: p.y, w: t.w, h: t.h, prev: near ? t.place : null });
    });
    const out = items.length ? layoutLabels(items, model, { w: vw, h: vh }, { margin, gap: 12, obstacles }) : [];
    const byIdx = new Map(out.map((o, j) => [live[j]!, o]));
    tags.forEach((t, i) => {
      const a = clamp(alpha[i] ?? 0, 0, 1);
      const p = points[i];
      const o = byIdx.get(i);
      if (!p || a <= 0.002 || !o || !o.visible) {
        t.el.style.opacity = '0';
        t.path.setAttribute('d', '');
        t.halo.setAttribute('d', '');
        t.dot.setAttribute('opacity', '0');
        t.init = false;
        if (!o || !o.visible) t.place = null;
        return;
      }
      if (!t.place || t.place.x !== o.x || t.place.y !== o.y) t.place = { x: o.x, y: o.y, side: o.side, scale: o.scale, ax: p.x, ay: p.y };
      if (!t.init) {
        t.x = o.x;
        t.y = o.y;
        t.scale = o.scale;
        t.init = true;
      } else {
        t.x += (o.x - t.x) * k;
        t.y += (o.y - t.y) * k;
        t.scale += (o.scale - t.scale) * k;
      }
      const vis = a * (p.back ? 0.85 : 1);
      // проявление: бирка выезжает от модели наружу на 12 px
      const dir = o.side === 'left' ? -1 : o.side === 'right' ? 1 : 0;
      const dirY = o.side === 'top' ? -1 : o.side === 'bottom' ? 1 : 0;
      const offX = -(1 - a) * 12 * dir;
      const offY = -(1 - a) * 12 * dirY;
      t.el.style.opacity = vis.toFixed(3);
      t.el.style.transform = `translate3d(${(t.x + offX).toFixed(1)}px, ${(t.y + offY).toFixed(1)}px, 0)${t.scale < 0.999 ? ` scale(${t.scale.toFixed(3)})` : ''}`;
      // линия: от якоря к точке крепления бирки (у боковых — с изломом у «полки»)
      const w = t.w * t.scale;
      const h = t.h * t.scale;
      const at = attachPoint(o.side, t.x, t.y, w, h);
      let d: string;
      if (dir !== 0) {
        const elbowX = at.x - dir * 18;
        d = `M${p.x.toFixed(1)},${p.y.toFixed(1)} L${elbowX.toFixed(1)},${at.y.toFixed(1)} L${at.x.toFixed(1)},${at.y.toFixed(1)}`;
      } else d = `M${p.x.toFixed(1)},${p.y.toFixed(1)} L${at.x.toFixed(1)},${at.y.toFixed(1)}`;
      t.path.setAttribute('d', d);
      t.halo.setAttribute('d', d);
      t.path.setAttribute('opacity', vis.toFixed(3));
      t.halo.setAttribute('opacity', vis.toFixed(3));
      t.dot.setAttribute('transform', `translate(${p.x.toFixed(1)} ${p.y.toFixed(1)}) scale(${(0.6 + 0.4 * a).toFixed(3)})`);
      t.dot.setAttribute('opacity', vis.toFixed(3));
    });
  }

  /** Скрыть подписи проекта (ушёл с экрана). */
  hide(slug: string): void {
    const tags = this.sets.get(slug);
    if (!tags) return;
    for (const t of tags) {
      t.el.style.opacity = '0';
      t.path.setAttribute('d', '');
      t.halo.setAttribute('d', '');
      t.dot.setAttribute('opacity', '0');
      t.init = false;
      t.place = null;
    }
  }

  /** Убрать подписи проекта (модель выгружена). */
  drop(slug: string): void {
    const tags = this.sets.get(slug);
    if (!tags) return;
    for (const t of tags) {
      t.el.remove();
      t.path.remove();
      t.halo.remove();
      t.dot.remove();
    }
    this.sets.delete(slug);
  }

  destroy(): void {
    for (const s of [...this.sets.keys()]) this.drop(s);
    this.svg.remove();
  }
}

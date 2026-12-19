/**
 * Подписи частей модели в витрине: тот же DOM-слой и тот же вид, что у выносок дрона
 * (класс .callout — полупрозрачная размытая бирка со скосом), линии и точки — SVG в ctx.layer.
 * Бирка стоит снаружи от модели со стороны своего якоря и мягко догоняет его (модель медленно вращается).
 */
import type { Lang } from '../../content/schema.ts';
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
      Object.assign(el.style, { position: 'absolute', left: '0', top: '0', width: 'max-content', maxWidth: '240px', minHeight: '0', opacity: '0', pointerEvents: 'none', willChange: 'transform, opacity' });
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
      return { el, text, path, halo, dot, x: 0, y: 0, w: 0, h: 0, init: false, label: a.label };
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
      }
    }
  }

  /**
   * Кадр: points — экранные точки якорей, center — центр модели, alpha[i] — видимость подписи i (0…1).
   * Пустой alpha / все нули — подписи скрыты.
   */
  update(slug: string, anchors: PartAnchor[], points: Array<{ x: number; y: number; back: boolean }>, center: { x: number; y: number }, alpha: number[], vw: number, vh: number, dt: number): void {
    let tags = this.sets.get(slug);
    const any = alpha.some((a) => a > 0.002);
    if (!tags) {
      if (!any) return;
      tags = this.make(slug, anchors);
    }
    const margin = Math.max(16, vw * 0.03);
    const k = 1 - Math.exp(-12 * dt);
    tags.forEach((t, i) => {
      const a = clamp(alpha[i] ?? 0, 0, 1);
      const p = points[i];
      if (!p || a <= 0.002) {
        t.el.style.opacity = '0';
        t.path.setAttribute('d', '');
        t.halo.setAttribute('d', '');
        t.dot.setAttribute('opacity', '0');
        t.init = false;
        return;
      }
      if (!t.w) {
        t.w = t.el.offsetWidth || 160;
        t.h = t.el.offsetHeight || 40;
      }
      const side = p.x < center.x ? -1 : 1;
      const up = p.y < center.y ? -1 : 1;
      const gx = side < 0 ? p.x - 64 - t.w : p.x + 64;
      const gy = p.y + up * 30 - t.h / 2;
      const tx = clamp(gx, margin, vw - margin - t.w);
      const ty = clamp(gy, 72, vh - margin - t.h);
      if (!t.init) {
        t.x = tx;
        t.y = ty;
        t.init = true;
      } else {
        t.x += (tx - t.x) * k;
        t.y += (ty - t.y) * k;
      }
      const vis = a * (p.back ? 0.55 : 1);
      const off = (1 - a) * 12 * -side;
      t.el.style.opacity = vis.toFixed(3);
      t.el.style.transform = `translate3d(${(t.x + off).toFixed(1)}px, ${t.y.toFixed(1)}px, 0)`;
      // линия: от якоря к полке бирки (низ, ближний край)
      const shelfX = side < 0 ? t.x + t.w : t.x;
      const shelfY = t.y + t.h;
      const elbowX = shelfX - side * 18;
      const d = `M${p.x.toFixed(1)},${p.y.toFixed(1)} L${elbowX.toFixed(1)},${shelfY.toFixed(1)} L${shelfX.toFixed(1)},${shelfY.toFixed(1)}`;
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

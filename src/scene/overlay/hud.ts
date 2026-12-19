/**
 * HUD «машинного зрения» (R34, своё исполнение приёма Mecha): тонкие оранжевые уголки-трекер по экранной
 * проекции габарита модели, ярлык-таб (название · «модель временная»), однократная сканирующая линия на
 * раскрытии и пунктирная орбита-эллипс под моделью. Уголки «доводятся» к модели пружиной с лёгким
 * перелётом (на появлении — из расширенной рамки). Только SVG в ctx.layer, только атрибуты/transform —
 * без сдвига раскладки страницы (CLS 0).
 */
import { color as designColor } from '../../../design-tokens.json';
import type { Rect } from '../core/rect.ts';
import { Spring } from '../core/spring.ts';
import { clamp } from '../core/vec.ts';

const SVG_NS = 'http://www.w3.org/2000/svg';
const SIGNAL = designColor.signal;
const INK = designColor.ink;
/** толщина линий и плечо уголка, px */
const STROKE = 1.5;
const ARM = 24;
const PAD = 14;

export interface HudFrame {
  /** экранный габарит модели (px окна); null — скрыть */
  rect: Rect | null;
  /** общая видимость 0…1 */
  opacity: number;
  /** текст ярлыка (пусто — без ярлыка) */
  label: string;
  /** сканирующая линия: прогресс 0…1 прохода сверху вниз; null — нет */
  scan?: number | null;
  /** орбита: точки эллипса на экране и видимость */
  orbit?: Array<{ x: number; y: number }> | null;
  orbitOpacity?: number;
}

interface Target {
  g: SVGGElement;
  corners: SVGPathElement[];
  tab: SVGGElement;
  tabBg: SVGRectElement;
  tabText: SVGTextElement;
  tabW: number;
  label: string;
  scan: SVGGElement;
  scanLine: SVGLineElement;
  scanBand: SVGRectElement;
  orbit: SVGPathElement;
  s: { l: Spring; t: Spring; r: Spring; b: Spring };
  shown: boolean;
  /** экранный прямоугольник таба в последнем кадре (препятствие для подписей) */
  tabBox: Rect | null;
}

/** R43: шрифт ярлыка HUD — Commissioner (var(--sans)), полужирный, наклон 12° (угол шрифта сайта). */
export const HUD_TAB_FONT = "font-family: var(--sans, 'Commissioner', 'Commissioner Fallback', system-ui, sans-serif); font-size: 12px; font-weight: 600; font-style: oblique 12deg; line-height: 1; letter-spacing: 0.03em; text-transform: uppercase;";

export class HudOverlay {
  private readonly svg: SVGSVGElement;
  private readonly targets = new Map<string, Target>();

  constructor(layer: HTMLElement) {
    this.svg = document.createElementNS(SVG_NS, 'svg');
    this.svg.setAttribute('aria-hidden', 'true');
    this.svg.setAttribute('class', 'scene-hud');
    Object.assign(this.svg.style, { position: 'absolute', inset: '0', width: '100%', height: '100%', overflow: 'visible', pointerEvents: 'none' });
    const defs = document.createElementNS(SVG_NS, 'defs');
    defs.innerHTML =
      `<linearGradient id="scene-hud-scan" x1="0" y1="0" x2="0" y2="1">` +
      `<stop offset="0" stop-color="${SIGNAL}" stop-opacity="0"/><stop offset="1" stop-color="${SIGNAL}" stop-opacity="0.22"/></linearGradient>`;
    this.svg.appendChild(defs);
    layer.appendChild(this.svg);
  }

  private make(id: string): Target {
    const g = document.createElementNS(SVG_NS, 'g');
    g.setAttribute('data-hud', id);
    g.setAttribute('opacity', '0');
    const mkPath = (cls: string) => {
      const p = document.createElementNS(SVG_NS, 'path');
      p.setAttribute('class', cls);
      p.setAttribute('fill', 'none');
      p.setAttribute('stroke', SIGNAL);
      p.setAttribute('stroke-width', String(STROKE));
      p.setAttribute('stroke-linecap', 'square');
      return p;
    };
    const orbit = mkPath('scene-hud__orbit');
    orbit.setAttribute('stroke-width', '1');
    orbit.setAttribute('stroke-dasharray', '3 7');
    orbit.setAttribute('opacity', '0');
    const corners = [0, 1, 2, 3].map(() => mkPath('scene-hud__corner'));
    const scan = document.createElementNS(SVG_NS, 'g');
    scan.setAttribute('opacity', '0');
    const scanBand = document.createElementNS(SVG_NS, 'rect');
    scanBand.setAttribute('fill', 'url(#scene-hud-scan)');
    const scanLine = document.createElementNS(SVG_NS, 'line');
    scanLine.setAttribute('stroke', SIGNAL);
    scanLine.setAttribute('stroke-width', String(STROKE));
    scan.append(scanBand, scanLine);
    const tab = document.createElementNS(SVG_NS, 'g');
    const tabBg = document.createElementNS(SVG_NS, 'rect');
    tabBg.setAttribute('fill', SIGNAL);
    tabBg.setAttribute('height', '20');
    const tabText = document.createElementNS(SVG_NS, 'text');
    tabText.setAttribute('x', '8');
    tabText.setAttribute('y', '14');
    // ink на signal ≈ 4,9:1 (signal — не цвет текста, а фон таба)
    tabText.setAttribute('fill', INK);
    // R43: ярлык набран Commissioner (как весь сайт; моноширинный — только лог прелоадера), с наклоном 12°
    tabText.setAttribute('style', HUD_TAB_FONT);
    tab.append(tabBg, tabText);
    g.append(orbit, scan, ...corners, tab);
    this.svg.appendChild(g);
    const t: Target = {
      g, corners, tab, tabBg, tabText, tabW: 0, label: '', scan, scanLine, scanBand, orbit,
      s: { l: new Spring(), t: new Spring(), r: new Spring(), b: new Spring() }, shown: false, tabBox: null,
    };
    this.targets.set(id, t);
    return t;
  }

  /** Кадр одной цели (модель витрины или дрон на крупном плане). */
  update(id: string, f: HudFrame, dt: number): void {
    let t = this.targets.get(id);
    const vis = f.rect && f.opacity > 0.01;
    if (!vis) {
      if (t) this.hide(id);
      return;
    }
    if (!t) t = this.make(id);
    const r = f.rect!;
    const L = r.left - PAD;
    const T = r.top - PAD;
    const R = r.right + PAD;
    const B = r.bottom + PAD;
    if (!t.shown) {
      // появление: из расширенной рамки (уголки «наводятся» на цель)
      const k = Math.max(48, (R - L) * 0.12);
      t.s.l.snap(L - k);
      t.s.t.snap(T - k);
      t.s.r.snap(R + k);
      t.s.b.snap(B + k);
      t.shown = true;
    }
    const step = Math.min(dt, 1 / 20);
    const l = t.s.l.step(L, step);
    const tp = t.s.t.step(T, step);
    const rr = t.s.r.step(R, step);
    const b = t.s.b.step(B, step);
    const arm = Math.max(10, Math.min(ARM, (rr - l) * 0.3, (b - tp) * 0.3));
    const f1 = (x: number) => x.toFixed(1);
    const d = [
      `M${f1(l)},${f1(tp + arm)} L${f1(l)},${f1(tp)} L${f1(l + arm)},${f1(tp)}`,
      `M${f1(rr - arm)},${f1(tp)} L${f1(rr)},${f1(tp)} L${f1(rr)},${f1(tp + arm)}`,
      `M${f1(rr)},${f1(b - arm)} L${f1(rr)},${f1(b)} L${f1(rr - arm)},${f1(b)}`,
      `M${f1(l + arm)},${f1(b)} L${f1(l)},${f1(b)} L${f1(l)},${f1(b - arm)}`,
    ];
    t.corners.forEach((p, i) => p.setAttribute('d', d[i]!));
    t.g.setAttribute('opacity', clamp(f.opacity, 0, 1).toFixed(3));

    // ярлык: над левым верхним уголком
    if (f.label !== t.label) {
      t.label = f.label;
      t.tabText.textContent = f.label;
      t.tabW = 0;
    }
    if (f.label) {
      if (!t.tabW) {
        let w = 0;
        try {
          w = typeof t.tabText.getComputedTextLength === 'function' ? t.tabText.getComputedTextLength() : 0;
        } catch {
          w = 0;
        }
        t.tabW = (w > 0 ? w : f.label.length * 8) + 16;
        t.tabBg.setAttribute('width', t.tabW.toFixed(1));
      }
      const ty = Math.max(4, tp - 26);
      t.tab.setAttribute('transform', `translate(${f1(l)} ${f1(ty)})`);
      t.tab.setAttribute('opacity', '1');
      t.tabBox = { left: l, top: ty, right: l + t.tabW, bottom: ty + 20 };
    } else {
      t.tab.setAttribute('opacity', '0');
      t.tabBox = null;
    }

    // сканирующая линия: один проход сверху вниз (по прогрессу раскрытия), колокол видимости
    const sc = f.scan;
    if (sc != null && sc > 0.001 && sc < 0.999) {
      const y = tp + (b - tp) * sc;
      const a = Math.sin(Math.PI * sc);
      t.scan.setAttribute('opacity', a.toFixed(3));
      t.scanLine.setAttribute('x1', f1(l));
      t.scanLine.setAttribute('x2', f1(rr));
      t.scanLine.setAttribute('y1', f1(y));
      t.scanLine.setAttribute('y2', f1(y));
      const bandH = Math.min(64, (b - tp) * 0.3);
      t.scanBand.setAttribute('x', f1(l));
      t.scanBand.setAttribute('width', f1(rr - l));
      t.scanBand.setAttribute('y', f1(y - bandH));
      t.scanBand.setAttribute('height', f1(bandH));
    } else t.scan.setAttribute('opacity', '0');

    // орбита
    const oo = f.orbitOpacity ?? 0;
    if (f.orbit && f.orbit.length > 2 && oo > 0.003) {
      t.orbit.setAttribute('d', f.orbit.map((p, i) => `${i ? 'L' : 'M'}${f1(p.x)},${f1(p.y)}`).join(' ') + ' Z');
      t.orbit.setAttribute('opacity', (oo * 0.85).toFixed(3));
    } else t.orbit.setAttribute('opacity', '0');
  }

  hide(id: string): void {
    const t = this.targets.get(id);
    if (!t) return;
    t.g.setAttribute('opacity', '0');
    t.shown = false;
    t.tabBox = null;
  }

  /** Прямоугольник ярлыка цели (px окна) в последнем кадре; null — цели или ярлыка нет. */
  tabRect(id: string): Rect | null {
    const t = this.targets.get(id);
    return t?.shown && t.tabBox ? { ...t.tabBox } : null;
  }

  /** Есть ли видимая цель (для тестов и отладки). */
  isShown(id: string): boolean {
    return this.targets.get(id)?.shown ?? false;
  }

  destroy(): void {
    this.svg.remove();
    this.targets.clear();
  }
}

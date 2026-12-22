/**
 * Запасные кадры окна «Вид А» (приёмка v3.1, В1) — без three.js и без WebGL:
 *  - фолбэк: нет WebGL2, ?scene=static, отказ живой сцены (низкий fps, потеря контекста, исключение, не загрузился модуль);
 *  - подложка: пока живая сцена грузится, кадр текущей ступени лежит под холстом (холст проявляется поверх, кадр уходит).
 * Кадр = ступень высоты (блок страницы: площадка «H» → поля → облака → над облаками → подвал) × палитра листа
 * (theme-* / data-sky на <html>) × форма окна (ПК / полоса телефона) × ширина (960 / 1600). Смена — перекрёстное
 * затухание двух <img>; в память берутся только текущий кадр и один соседний по направлению полёта.
 * Поверх кадра — статичный рендер дрона страницы: на площадке он висит над «H», в «Пет-проектах» уходит в угол,
 * а область модели (постер проекта страницы) сообщается через report.modelRect — модель на фоне неба, не на площадке.
 */
import type { SceneContext } from '../client/scene-contract.ts';
import { baseSpanPx, blockCoord, conceptSpans, droneBox, modelRegion, placementAt, progressToU } from './core/flight.ts';
import { readSkyMode } from './core/sky-mode.ts';
import {
  type FrameMode,
  frameMode,
  frameName,
  type FrameShape,
  type FrameStep,
  frameToWindow,
  type FrameWidth,
  GROUND_VIEW,
  neighborStep,
  pickShape,
  pickWidth,
  stepAt,
} from './frames/frames.ts';

/** Файлы кадров (сборка кладёт их в static/ с хешем; в память не грузятся до запроса). */
const FILES = import.meta.glob<string>('../../assets/images/view-a/*.webp', { eager: true, query: '?url&no-inline', import: 'default' });
const BY_NAME = new Map(Object.entries(FILES).map(([k, v]) => [k.slice(k.lastIndexOf('/') + 1), v]));

/** Доля размаха дрона в ширине рендера vtol-hero.png (рамка крыла 140…1860 из 2000 px). */
const DRONE_FILL = 0.86;
/** u-точка каждой ступени для позы дрона (core/flight.ts → placementAt). */
const STEP_U: Record<FrameStep, number> = { ground: 0, fields: 1.5, clouds: 2.5, above: 3.5, high: 4.5 };

export interface FramesDeps {
  /** имя файла → адрес (тесты; по умолчанию — файлы сборки) */
  urlFor?: (name: string) => string | null;
  /** загрузить кадр в <img> (тесты; по умолчанию src + decode/load) */
  load?: (img: HTMLImageElement, url: string) => Promise<void>;
  /** заранее подгрузить соседний кадр (тесты; по умолчанию new Image()) */
  preload?: (url: string) => void;
  /** reduced motion: затухание 200 мс, дрон без перелёта */
  reduced?: boolean;
  /** фолбэк (живой сцены нет): сообщать странице область модели проекта */
  fallback?: boolean;
}

const defaultLoad = (img: HTMLImageElement, url: string) =>
  new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(new Error(`кадр «Вида А» не загрузился: ${url}`));
    img.src = url;
    if (img.complete && img.naturalWidth) resolve();
  });

const inside = (el: HTMLElement | null | undefined, view: HTMLElement): el is HTMLElement => Boolean(el && el !== view && view.contains(el));

export class ViewFrames {
  readonly root: HTMLDivElement;
  private readonly ctx: SceneContext;
  private readonly view: HTMLElement;
  private readonly deps: FramesDeps;
  private readonly host: HTMLElement;
  private readonly imgs: [HTMLImageElement, HTMLImageElement];
  private readonly drone: HTMLImageElement | null;
  private front = 0;
  private token = 0;
  private dead = false;
  private readonly offs: Array<() => void> = [];
  private readonly tickFn = () => this.update();
  private W = 0;
  private H = 0;
  private measuredAt = -1;
  private ticks = 0;
  private prevU = 0;
  private dir: 1 | -1 = 1;
  private regionKey = '';
  private regionSlug: string | null = null;
  /** для тестов и отладки */
  step: FrameStep = 'ground';
  mode: FrameMode = 'day';
  shape: FrameShape = 'square';
  width: FrameWidth = 960;
  shown: string | null = null;
  wanted: string | null = null;
  readonly requested: string[] = [];

  constructor(ctx: SceneContext, view: HTMLElement, deps: FramesDeps = {}) {
    this.ctx = ctx;
    this.view = view;
    this.deps = deps;
    this.host = inside(ctx.canvasHost, view) ? ctx.canvasHost : view;
    const root = document.createElement('div');
    root.dataset.sceneFrames = '';
    root.setAttribute('aria-hidden', 'true');
    // в [data-scene-mount] — под холстом сцены (z −1 в его слое); прямо в окне — над статичным кадром страницы
    Object.assign(root.style, {
      position: 'absolute', inset: '0', overflow: 'hidden', pointerEvents: 'none',
      zIndex: this.host === view ? '1' : '-1', opacity: '0', transition: `opacity ${this.fadeMs}ms linear`,
    });
    const mk = () => {
      const img = document.createElement('img');
      img.alt = '';
      img.decoding = 'async';
      Object.assign(img.style, {
        position: 'absolute', inset: '0', width: '100%', height: '100%', objectFit: 'cover', opacity: '0',
        transition: `opacity ${this.fadeMs}ms linear`,
      });
      root.appendChild(img);
      return img;
    };
    this.imgs = [mk(), mk()];
    const still = view.querySelector<HTMLImageElement>('img[data-drone-still]');
    const src = still ? still.currentSrc || still.getAttribute('src') : null;
    if (src) {
      const d = document.createElement('img');
      d.alt = '';
      d.decoding = 'async';
      d.dataset.framesDrone = '';
      d.src = src;
      Object.assign(d.style, {
        position: 'absolute', left: '0', top: '0', height: 'auto', transformOrigin: '50% 50%',
        transition: this.deps.reduced ? 'none' : 'transform 0.6s cubic-bezier(0.65, 0, 0.35, 1), width 0.6s cubic-bezier(0.65, 0, 0.35, 1)',
      });
      root.appendChild(d);
      this.drone = d;
    } else this.drone = null;
    if (this.host.firstChild) this.host.insertBefore(root, this.host.firstChild);
    else this.host.appendChild(root);
    this.root = root;
  }

  private get fadeMs(): number {
    return this.deps.reduced ? 200 : 400;
  }

  /** false — кадров нет (сборка без assets/images/view-a): ничего не показываем, страница остаётся со своим статичным кадром. */
  start(): boolean {
    if (!this.url(frameName('ground', 'day', 'square', 960))) {
      this.destroy();
      return false;
    }
    const html = document.documentElement;
    this.offs.push(this.ctx.on('resize', () => { this.measuredAt = -1; this.update(); }));
    this.offs.push(this.ctx.on('projectselect', () => this.update()));
    this.ctx.ticker.add(this.tickFn);
    this.offs.push(() => this.ctx.ticker.remove(this.tickFn));
    // на «Паузе анимации» страница может не звать тики сцены — смена ступени и по прокрутке
    const onScroll = () => this.update();
    addEventListener('scroll', onScroll, { passive: true });
    this.offs.push(() => removeEventListener('scroll', onScroll));
    if ('MutationObserver' in window) {
      const mo = new MutationObserver(() => this.update());
      mo.observe(html, { attributes: true, attributeFilter: ['data-sky', 'class'] });
      this.offs.push(() => mo.disconnect());
    }
    this.update();
    return true;
  }

  private url(name: string): string | null {
    return this.deps.urlFor ? this.deps.urlFor(name) : (BY_NAME.get(name) ?? null);
  }

  private measure(): void {
    const r = this.host.getBoundingClientRect();
    this.W = Math.max(1, Math.round(r.width));
    this.H = Math.max(1, Math.round(r.height));
    this.measuredAt = this.ticks;
  }

  /** Координата блоков u: прогресс полёта страницы, иначе доли концепта от прокрутки. */
  private coordU(): number {
    const fp = this.ctx.flight?.progress();
    if (typeof fp === 'number' && Number.isFinite(fp)) return progressToU(fp);
    const sc = this.ctx.getScroll();
    return blockCoord(sc.y, conceptSpans(sc.limit));
  }

  update(): void {
    if (this.dead) return;
    this.ticks++;
    if (this.measuredAt < 0 || this.ticks - this.measuredAt > 30) this.measure();
    const u = this.coordU();
    if (Math.abs(u - this.prevU) > 1e-4) this.dir = u > this.prevU ? 1 : -1;
    this.prevU = u;
    this.step = stepAt(u);
    this.mode = frameMode(readSkyMode(document.documentElement));
    this.shape = pickShape(this.W, this.H);
    this.width = pickWidth(this.W, typeof devicePixelRatio === 'number' ? devicePixelRatio : 1);
    const url = this.url(frameName(this.step, this.mode, this.shape, this.width));
    if (url && url !== this.wanted) this.show(url);
    this.placeDrone();
    this.reportRegion();
  }

  private show(url: string): void {
    this.wanted = url;
    const t = ++this.token;
    const back = this.imgs[1 - this.front]!;
    this.requested.push(url);
    (this.deps.load ?? defaultLoad)(back, url)
      .then(() => {
        if (this.dead || t !== this.token) return;
        const front = this.imgs[this.front]!;
        back.style.opacity = '1';
        front.style.opacity = '0';
        this.front = 1 - this.front;
        this.shown = url;
        this.root.style.opacity = '1';
        this.preloadNeighbor();
      })
      .catch(() => {
        if (t === this.token) this.wanted = this.shown;
      });
  }

  private preloadNeighbor(): void {
    const n = neighborStep(this.step, this.dir) ?? neighborStep(this.step, this.dir === 1 ? -1 : 1);
    if (!n) return;
    const url = this.url(frameName(n, this.mode, this.shape, this.width));
    if (!url || this.requested.includes(url)) return;
    this.requested.push(url);
    if (this.deps.preload) this.deps.preload(url);
    else {
      const img = new Image();
      img.decoding = 'async';
      img.src = url;
    }
  }

  private hasProjects(): boolean {
    return Boolean(this.ctx.showcase?.items.length || this.ctx.data.showcase?.length);
  }

  /** Поза дрона по ступени, px окна: центр и размах. */
  dronePose(): { x: number; y: number; span: number } {
    const { W, H } = this;
    if (this.step === 'ground') {
      const g = GROUND_VIEW[this.shape];
      const p = frameToWindow(g.cx, g.hoverY, W, H, this.shape);
      return { x: p.x, y: p.y, span: baseSpanPx(W, H) };
    }
    const pl = placementAt(STEP_U[this.step], W, H, { project: this.hasProjects() });
    return { x: pl.x, y: pl.y, span: pl.spanPx * pl.scale };
  }

  private placeDrone(): void {
    const d = this.drone;
    if (!d) return;
    const p = this.dronePose();
    const w = p.span / DRONE_FILL;
    d.style.width = `${Math.round(w)}px`;
    d.style.transform = `translate(${Math.round(p.x)}px, ${Math.round(p.y)}px) translate(-50%, -50%)`;
  }

  private selected(): string | null {
    const sel = this.ctx.projects?.selected() ?? this.view.dataset.sceneProject ?? this.view.dataset.project ?? null;
    if (sel) return sel;
    return this.ctx.showcase?.items[0]?.slug ?? this.ctx.data.showcase?.[0]?.slug ?? null;
  }

  /** Фолбэк, «Пет-проекты»: область модели (постер проекта страницы) — центр неба, с зазором от дрона в углу. */
  private reportRegion(): void {
    if (!this.deps.fallback || !this.ctx.report.modelRect) return;
    const sel = this.step === 'above' ? this.selected() : null;
    if (!sel) {
      if (this.regionSlug) this.ctx.report.modelRect(this.regionSlug, null);
      this.regionSlug = null;
      this.regionKey = '';
      return;
    }
    const { W, H } = this;
    const r = modelRegion(W, H, droneBox(placementAt(3.5, W, H, { project: true })));
    const b = this.host.getBoundingClientRect();
    const box = { left: b.left + r.left, top: b.top + r.top, width: r.right - r.left, height: r.bottom - r.top };
    const key = `${sel}|${[box.left, box.top, box.width, box.height].map((v) => Math.round(v / 2)).join(',')}`;
    if (key === this.regionKey) return;
    if (this.regionSlug && this.regionSlug !== sel) this.ctx.report.modelRect(this.regionSlug, null);
    this.regionKey = key;
    this.regionSlug = sel;
    this.ctx.report.modelRect(sel, box);
  }

  destroy(): void {
    if (this.dead) return;
    this.dead = true;
    this.offs.forEach((f) => f());
    if (this.regionSlug) this.ctx.report.modelRect?.(this.regionSlug, null);
    for (const img of this.imgs) {
      img.onload = img.onerror = null;
      img.removeAttribute('src');
    }
    this.root.remove();
  }

  /** Живая сцена отрисовала первый кадр: холст проявляется поверх (0,4 с) — потом подложку убрать. */
  retire(afterMs = 600): void {
    if (this.dead) return;
    this.offs.forEach((f) => f());
    this.offs.length = 0;
    setTimeout(() => this.destroy(), afterMs);
  }
}

/** Запустить кадры в окне; null — кадров нет в сборке. */
export function startFrames(ctx: SceneContext, view: HTMLElement, deps: FramesDeps = {}): ViewFrames | null {
  const f = new ViewFrames(ctx, view, deps);
  return f.start() ? f : null;
}

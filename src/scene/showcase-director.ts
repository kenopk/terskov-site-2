/**
 * Режиссёр витрины: связывает секции страницы (ctx.showcase.items), модели (ShowcaseRig) и подписи
 * (PartLabels) в общем тике сцены. Геометрию треков меряет на resize, прогресс считает сам по прокрутке
 * (вход, пин и выход — одной шкалой u, см. core/showcase.ts), ленивую загрузку и выгрузку ведёт по активному проекту.
 */
import type { ExhibitState, ShowcaseItem } from '../client/scene-contract.ts';
import type { Eases } from './core/easing.ts';
import {
  activeIndex,
  escortWeight,
  HIDDEN,
  labelProgress,
  pinWindow,
  planResidency,
  scrub,
  showcaseState,
  type ShowcaseState,
  type TrackGeom,
} from './core/showcase.ts';
import type { PartLabels } from './overlay/part-labels.ts';
import type { ExhibitLoadState, ShowcaseRig } from './webgl/showcase.ts';

export interface DirectorFrame {
  /** доля «витринного» неба 0…1 */
  mood: number;
  /** вес сопровождения дрона 0…1 */
  escort: number;
  /** сторона модели активного проекта (1 — справа) */
  side: -1 | 1;
  /** экранная точка модели активного проекта (для взгляда камеры дрона) */
  focus: { x: number; y: number } | null;
}

export interface DirectorDeps {
  items: ShowcaseItem[];
  rig: ShowcaseRig;
  labels: PartLabels | null;
  eases: Eases;
  /** состояние модели проекта → страница (ctx.report.exhibit) */
  report?: (slug: string, s: ExhibitState) => void;
  /** состояние → window.__scene */
  status?: (slug: string, s: string) => void;
}

const toPage = (s: ExhibitLoadState): ExhibitState | null =>
  s === 'loading' ? 'loading' : s === 'ready' ? 'ready' : s === 'missing' || s === 'failed' ? 'failed' : null;

export class ShowcaseDirector {
  private readonly d: DirectorDeps;
  private tracks: TrackGeom[] = [];
  private readonly u: number[];
  private readonly lastPhase: string[];
  readonly states: ShowcaseState[];

  constructor(d: DirectorDeps) {
    this.d = d;
    this.u = d.items.map(() => NaN);
    this.lastPhase = d.items.map(() => '');
    this.states = d.items.map(() => ({ ...HIDDEN }));
    for (const it of d.items) {
      d.rig.register(it.slug, it.model?.url ?? null, it.model?.temporary ?? true);
      if (!it.model) this.onState(it.slug, 'missing', 'нет модели в project.json / assets — витрина на запасных кадрах');
    }
  }

  /** Обработчик состояния загрузки от ShowcaseRig. */
  onState(slug: string, s: ExhibitLoadState, error?: string): void {
    this.d.status?.(slug, error ? `${s}: ${error}` : s);
    const p = toPage(s);
    if (p) this.d.report?.(slug, p);
    if (s === 'idle') this.d.labels?.drop(slug);
  }

  measure(scrollY: number): void {
    this.tracks = this.d.items.map((it) => {
      const r = it.el.getBoundingClientRect();
      return { top: r.top + scrollY, height: r.height };
    });
  }

  get geometry(): readonly TrackGeom[] {
    return this.tracks;
  }

  frame(scrollY: number, vw: number, vh: number, dt: number, time: number, paused: boolean): DirectorFrame {
    const { items, rig, labels, eases } = this.d;
    rig.beginFrame();
    if (!items.length || this.tracks.length !== items.length) return { mood: 0, escort: 0, side: 1, focus: null };

    // загрузка/выгрузка
    const act = activeIndex(scrollY, vh, this.tracks);
    const plan = planResidency(act, items.length);
    for (const i of plan.load) rig.ensure(items[i]!.slug);
    for (const i of plan.unload) rig.unload(items[i]!.slug);

    let mood = 0;
    let focus: DirectorFrame['focus'] = null;
    let focusW = 0;
    let side: -1 | 1 = items[Math.max(0, act)]?.side ?? 1;
    items.forEach((it, i) => {
      const g = this.tracks[i]!;
      const target = (scrollY - (g.top - vh)) / (g.height + vh);
      const visibleNow = target > -0.05 && target < 1.05;
      this.u[i] = visibleNow ? scrub(this.u[i]!, target, dt) : target;
      const u = this.u[i]!;
      const st = visibleNow ? showcaseState(u, pinWindow(vh, g.height), eases) : { ...HIDDEN };
      this.states[i] = st;
      if (st.phase !== this.lastPhase[i]) {
        this.lastPhase[i] = st.phase;
        const host = it.frame ?? it.el;
        host.dataset.showcasePhase = st.phase;
      }
      const ex = rig.get(it.slug);
      if (!st.visible || !ex) {
        if (ex) rig.apply(it.slug, st, { left: 0, top: 0, width: 0, height: 0 }, vw, vh, eases, time, paused);
        labels?.hide(it.slug);
        return;
      }
      const r = it.stage.getBoundingClientRect();
      rig.apply(it.slug, st, { left: r.left, top: r.top, width: r.width, height: r.height }, vw, vh, eases, time, paused);
      if (ex.state !== 'ready') {
        labels?.hide(it.slug);
        return;
      }
      mood = Math.max(mood, st.mood);
      const c = rig.centerScreen(ex, vw, vh);
      if (st.opacity > focusW) {
        focusW = st.opacity;
        focus = c;
        side = it.side;
      }
      if (labels && ex.anchors.length) {
        const n = ex.anchors.length;
        const alpha = ex.anchors.map((_, k) => labelProgress(st.labels, st.labelsOut, k, n, eases) * st.opacity);
        if (alpha.some((a) => a > 0.002)) labels.update(it.slug, ex.anchors, rig.anchorScreen(ex, vw, vh), c, alpha, vw, vh, dt);
        else labels.hide(it.slug);
      }
    });
    return { mood, escort: escortWeight(scrollY, vh, this.tracks, eases.traverse), side, focus };
  }
}

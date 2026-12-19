/**
 * Режиссёр витрины: связывает секции страницы (ctx.showcase.items), модели (ShowcaseRig), подписи (PartLabels)
 * и HUD (HudOverlay) в общем тике сцены. Геометрию треков меряет на resize, прогресс считает сам по прокрутке
 * (вход, пин и выход — одной шкалой u, см. core/showcase.ts), ленивую загрузку и выгрузку ведёт по активному проекту.
 * Раунд 2: область модели — по плашке (R35, core/framing.ts), стыки проектов — дымка и разворот дрона (R33),
 * «действие устройства» (R36, core/actions.ts), HUD-трекер (R34).
 */
import type { ExhibitState, ShowcaseItem } from '../client/scene-contract.ts';
import { ACTIONS, actionClock } from './core/actions.ts';
import type { Eases } from './core/easing.ts';
import { exhibitSpec, HEADER_PX } from './core/framing.ts';
import { fromDom, type Rect } from './core/rect.ts';
import {
  activeIndex,
  escortWeight,
  handoffGate,
  handoffWindows,
  HIDDEN,
  type Handoff,
  labelProgress,
  pinWindow,
  planCache,
  scrub,
  showcaseJoints,
  showcaseOwner,
  showcaseState,
  type ShowcaseState,
  type TrackGeom,
} from './core/showcase.ts';
import { hazeAt, jointBlend } from './core/world.ts';
import type { HudOverlay } from './overlay/hud.ts';
import type { PartLabels } from './overlay/part-labels.ts';
import { SHOWCASE_FOV, type ExhibitLoadState, type ShowcaseRig } from './webgl/showcase.ts';

export interface DirectorFrame {
  /** доля «витринного» неба 0…1 */
  mood: number;
  /** вес сопровождения дрона 0…1 */
  escort: number;
  /** сторона модели (1 — справа); на стыках — непрерывно от одной стороны к другой */
  side: number;
  /** колокол перехода между проектами 0…1 (крен и следы дрона сопровождения) */
  transition: number;
  /** дымка «прохода сквозь облачную гряду» 0…1 */
  haze: number;
  /** экранная точка модели активного проекта (для взгляда камеры дрона) */
  focus: { x: number; y: number } | null;
  /** экранные габариты видимых моделей (дрон их обходит) */
  modelRects: Rect[];
  /** полоса сверху для дрона сопровождения, px от верха окна (модели ниже) */
  topReserve: number;
  /** раунд 3 (R3-2): HUD-табы видимых моделей — дрон их тоже обходит */
  tabRects: Rect[];
}

export interface DirectorDeps {
  items: ShowcaseItem[];
  rig: ShowcaseRig;
  labels: PartLabels | null;
  hud?: HudOverlay | null;
  eases: Eases;
  /** подпись «Модель временная» на текущем языке */
  temporaryText?: () => string;
  /** состояние модели проекта → страница (ctx.report.exhibit) */
  report?: (slug: string, s: ExhibitState) => void;
  /** состояние → window.__scene */
  status?: (slug: string, s: string) => void;
  /** чей кадр (N2): проект, модель которого сейчас владеет экраном → ctx.report.showcaseTurn */
  turn?: (slug: string, index: number) => void;
  /** раунд 3 (R3-4): сколько разобранных моделей держать в памяти (по умолчанию 4; lite — 3) */
  maxResident?: number;
}

const toPage = (s: ExhibitLoadState): ExhibitState | null =>
  s === 'loading' ? 'loading' : s === 'ready' ? 'ready' : s === 'missing' || s === 'failed' ? 'failed' : null;

const EMPTY: DirectorFrame = { mood: 0, escort: 0, side: 1, transition: 0, haze: 0, focus: null, modelRects: [], topReserve: 0, tabRects: [] };

/**
 * Полоса сверху под дрон сопровождения (px от верха окна): модели витрины — ниже неё.
 * Широко — 16 % высоты; узко/портрет (раунд 3, R40: телефон, планшет) — шапка + 9 % высоты (64…110 px),
 * чтобы дрон не летел по модели и её HUD-табу.
 */
export function escortStrip(vw: number, vh: number): number {
  return vw >= 900 && vw > vh ? Math.round(vh * 0.16) : Math.round(HEADER_PX + Math.min(110, Math.max(64, vh * 0.09)));
}

export class ShowcaseDirector {
  private readonly d: DirectorDeps;
  private tracks: TrackGeom[] = [];
  private joints: number[] = [];
  private handoff: Handoff[] = [];
  private owner = -1;
  private readonly gates: number[];
  private readonly turnAttr: string[];
  private readonly u: number[];
  private readonly lastPhase: string[];
  private readonly act: number[];
  private readonly titles: string[];
  private readonly plates: Array<HTMLElement | null>;
  private readonly lastUse: number[];
  readonly states: ShowcaseState[];

  constructor(d: DirectorDeps) {
    this.d = d;
    this.u = d.items.map(() => NaN);
    this.lastPhase = d.items.map(() => '');
    this.act = d.items.map(() => 0);
    this.titles = d.items.map(() => '');
    this.plates = d.items.map((it) => plateOf(it));
    this.lastUse = d.items.map(() => -Infinity);
    this.states = d.items.map(() => ({ ...HIDDEN }));
    this.gates = d.items.map(() => 1);
    this.turnAttr = d.items.map(() => '');
    for (const it of d.items) {
      d.rig.register(it.slug, it.model?.url ?? null, it.model?.temporary ?? true);
      if (!it.model) this.onState(it.slug, 'missing', 'нет модели в project.json / assets — витрина на запасных кадрах');
    }
    this.relabel();
  }

  /** Обработчик состояния загрузки от ShowcaseRig. */
  onState(slug: string, s: ExhibitLoadState, error?: string): void {
    this.d.status?.(slug, error ? `${s}: ${error}` : s);
    const p = toPage(s);
    if (p) this.d.report?.(slug, p);
    if (s === 'idle') this.d.labels?.drop(slug);
  }

  /** Тексты ярлыков HUD (название проекта) — на старте и после смены языка. */
  relabel(): void {
    this.d.items.forEach((it, i) => {
      let t = '';
      try {
        t = it.label?.() ?? '';
      } catch {
        t = '';
      }
      if (!t) t = it.el.querySelector('.exhibit__title')?.textContent ?? '';
      t = t.replace(/\s+/g, ' ').trim();
      if (t.length > 28) t = `${t.slice(0, 27).trimEnd()}…`;
      this.titles[i] = t || it.slug;
    });
  }

  measure(scrollY: number, vh = typeof innerHeight === 'number' ? innerHeight : 900): void {
    this.tracks = this.d.items.map((it) => {
      const r = it.el.getBoundingClientRect();
      return { top: r.top + scrollY, height: r.height };
    });
    this.joints = showcaseJoints(this.tracks, vh);
    this.handoff = handoffWindows(this.tracks, vh, this.joints);
    this.d.items.forEach((it, i) => {
      if (!this.plates[i]) this.plates[i] = plateOf(it);
    });
  }

  get geometry(): readonly TrackGeom[] {
    return this.tracks;
  }

  /** Стыки проектов (scrollY) — для тестов и отладки. */
  get jointsY(): readonly number[] {
    return this.joints;
  }

  /** Окна передачи кадра (N2) — для тестов и отладки. */
  get handoffY(): readonly Handoff[] {
    return this.handoff;
  }

  /** Множитель видимости проекта i в последнем кадре (N2). */
  gateOf(i: number): number {
    return this.gates[i] ?? 0;
  }

  /** Чей кадр: dataset.showcaseTurn = before | current | after у кадров, событие странице при смене. */
  private updateTurn(scrollY: number): void {
    const { items } = this.d;
    const owner = showcaseOwner(scrollY, this.joints);
    items.forEach((it, i) => {
      const v = i < owner ? 'after' : i === owner ? 'current' : 'before';
      if (v === this.turnAttr[i]) return;
      this.turnAttr[i] = v;
      (it.frame ?? it.el).dataset.showcaseTurn = v;
    });
    if (owner !== this.owner && items[owner]) {
      this.owner = owner;
      this.d.turn?.(items[owner]!.slug, owner);
    }
  }

  frame(scrollY: number, vw: number, vh: number, dt: number, time: number, paused: boolean): DirectorFrame {
    const { items, rig, labels, eases, hud } = this.d;
    rig.beginFrame();
    if (!items.length || this.tracks.length !== items.length) return { ...EMPTY, modelRects: [], tabRects: [] };

    // загрузка и кэш (R3-4): не больше maxResident моделей в памяти, остальные — из ArrayBuffer при возврате
    const act = activeIndex(scrollY, vh, this.tracks);
    if (act >= 0) this.lastUse[act] = time;
    const resident = items.map((it, i) => ({ i, s: rig.get(it.slug)?.state })).filter((x) => x.s === 'ready' || x.s === 'loading').map((x) => x.i);
    const plan = planCache(act, items.length, resident, this.lastUse, this.d.maxResident ?? 4);
    for (const i of plan.unload) rig.unload(items[i]!.slug);
    for (const i of plan.load) rig.ensure(items[i]!.slug);

    const topReserve = escortStrip(vw, vh);
    const header: Rect = { left: 0, top: 0, right: vw, bottom: HEADER_PX };
    const tmp = this.d.temporaryText?.() ?? '';

    // сначала все замеры DOM (плашки и области), потом записи (подписи, HUD) — без чередования чтений и записей
    const rects = items.map((it, i) => {
      const g = this.tracks[i]!;
      const target = (scrollY - (g.top - vh)) / (g.height + vh);
      if (!(target > -0.05 && target < 1.05)) return null;
      const plateEl = this.plates[i];
      return { plate: plateEl ? fromDom(plateEl.getBoundingClientRect()) : null, stage: fromDom(it.stage.getBoundingClientRect()) };
    });

    this.updateTurn(scrollY);
    let mood = 0;
    let focus: DirectorFrame['focus'] = null;
    let focusW = 0;
    const modelRects: Rect[] = [];
    const tabRects: Rect[] = [];
    items.forEach((it, i) => {
      const g = this.tracks[i]!;
      const target = (scrollY - (g.top - vh)) / (g.height + vh);
      const visibleNow = target > -0.05 && target < 1.05;
      this.u[i] = visibleNow ? scrub(this.u[i]!, target, dt) : target;
      const u = this.u[i]!;
      const st0 = visibleNow ? showcaseState(u, pinWindow(vh, g.height), eases) : { ...HIDDEN };
      // N2: одна модель в кадре — уход A до середины стыка, вход B после неё (по прокрутке, без сглаживания скраба)
      const gate = this.handoff[i] ? handoffGate(scrollY, this.handoff[i]!) : 1;
      this.gates[i] = gate;
      const op = Math.min(st0.opacity, gate);
      const st: ShowcaseState = op === st0.opacity ? st0 : { ...st0, opacity: op, visible: op > 0.002, mood: Math.min(st0.mood, gate) };
      this.states[i] = st;
      if (st.phase !== this.lastPhase[i]) {
        this.lastPhase[i] = st.phase;
        const host = it.frame ?? it.el;
        host.dataset.showcasePhase = st.phase;
      }
      // часы «действия»: вперёд, пока прокрутка за порогом; назад — быстрее
      this.act[i] = actionClock(this.act[i]!, st.actionTrigger && st.visible, paused ? 0 : dt, ACTIONS[it.slug]?.duration);
      if (paused && st.actionTrigger) this.act[i] = Math.max(this.act[i]!, 1);
      const ex = rig.get(it.slug);
      if (!st.visible || !ex) {
        if (ex) rig.apply(it.slug, st, null, eases, time, paused, this.act[i]);
        labels?.hide(it.slug);
        hud?.hide(it.slug);
        return;
      }
      const plate = rects[i]?.plate ?? null;
      const stage = rects[i]?.stage ?? null;
      const spec = exhibitSpec(vw, vh, SHOWCASE_FOV, { plate, stage, topReserve });
      rig.apply(it.slug, st, spec, eases, time, paused, this.act[i]);
      if (ex.state !== 'ready') {
        labels?.hide(it.slug);
        hud?.hide(it.slug);
        return;
      }
      mood = Math.max(mood, st.mood);
      const c = rig.centerScreen(ex, vw, vh);
      if (st.opacity > focusW) {
        focusW = st.opacity;
        focus = c;
      }
      const rect = rig.screenRect(ex, vw, vh);
      if (st.opacity > 0.2) modelRects.push(rect);
      // HUD: уголки по габариту, ярлык, скан на раскрытии, орбита
      if (hud) {
        const label = ex.temporary && tmp ? `${this.titles[i]} · ${tmp}` : this.titles[i]!;
        const hudOp = Math.max(0, (st.opacity - 0.35) / 0.65);
        hud.update(it.slug, {
          rect,
          opacity: hudOp,
          label,
          scan: st.explodeOut > 0 && st.explodeOut < 1 && !st.labelsOut ? st.explodeOut : null,
          orbit: st.orbit > 0.003 ? rig.orbitPoints(ex, vw, vh) : null,
          orbitOpacity: st.orbit * st.opacity,
        }, dt);
        const tab = hud.tabRect(it.slug);
        if (tab && hudOp > 0.2) tabRects.push(tab);
      }
      if (labels && ex.anchors.length) {
        const n = ex.anchors.length;
        const alpha = ex.anchors.map((_, k) => labelProgress(st.labels, st.labelsOut, k, n, eases) * st.opacity);
        if (alpha.some((a) => a > 0.002)) {
          const obstacles = [header];
          if (plate) obstacles.push(plate);
          // N5: подписи не ложатся на HUD-таб «название · модель временная»
          const tab = hud?.tabRect(it.slug);
          if (tab) obstacles.push(tab);
          labels.update(it.slug, ex.anchors, rig.anchorScreen(ex, vw, vh), rect, alpha, vw, vh, dt, obstacles);
        } else labels.hide(it.slug);
      }
    });
    const sides = items.map((it) => it.side);
    const jb = jointBlend(scrollY, vh, this.joints, sides, eases.traverse);
    return {
      mood,
      escort: escortWeight(scrollY, vh, this.tracks, eases.traverse),
      side: jb.side,
      transition: jb.transition,
      haze: hazeAt(scrollY, vh, this.joints),
      focus,
      modelRects,
      topReserve,
      tabRects,
    };
  }

  /** Часы действия проекта i (для тестов и отладки). */
  actionOf(i: number): number {
    return this.act[i] ?? 0;
  }
}

/** Плашка текста проекта: item.copy (контракт v4) или .exhibit__copy / [data-plate] в кадре. */
function plateOf(it: ShowcaseItem): HTMLElement | null {
  if (it.copy) return it.copy;
  const root = it.frame ?? it.el;
  return root.querySelector<HTMLElement>('.exhibit__copy [data-plate]') ?? root.querySelector<HTMLElement>('[data-plate]') ?? root.querySelector<HTMLElement>('.exhibit__copy');
}

/**
 * Витрина проектов (R29, R30): чистая логика «прогресс прокрутки → состояние кадра проекта».
 * Подробно (хореография, привязка к прокрутке, кривые) — docs/scene/showcase.md. Тесты — tests/scene/showcase.test.ts.
 *
 * Единица времени — прогресс u ∈ [0; 1] по «окну видимости» трека проекта: от момента, когда верх трека
 * показался снизу окна (scrollY = top − vh), до момента, когда низ трека ушёл вверх (scrollY = top + height).
 * Внутри окна — отрезок «закрепления» [ps; pe]: кадр (sticky, 100vh) стоит на месте, модель раскрывается.
 */
import type { Ease, Eases } from './easing.ts';
import { clamp, lerp } from './vec.ts';

export interface TrackGeom {
  /** верх трека в координатах документа, px */
  top: number;
  /** высота трека, px (≈150–200vh) */
  height: number;
}

export interface PinWindow {
  ps: number;
  pe: number;
}

/**
 * Хореография витрины (раунд 2: R23, R33–R36). Доли — от отрезка закрепления (q) или от входа/выхода.
 * Порядок: вход из дымки → разнесённый вид с подписями → сборка → «действие устройства» → уход в дымку.
 * Вход следующей модели и уход предыдущей перекрываются на стыке (общая высота окна): пустого неба нет.
 */
export const SHOWCASE = {
  /** вход (кадр выезжает снизу): модель выходит из дымки — из глубины, проявляется во второй половине входа */
  enter: { opacity: [0.36, 0.78], scaleFrom: 0.86, depthFrom: 2.6, ease: 'enter' as const },
  /** разлёт частей (q): наружу — traverse, сборка — тоже traverse в обратную сторону */
  explode: { out: [0.04, 0.3], collapse: [0.46, 0.66], ease: 'traverse' as const, stagger: 0.45 },
  /** подписи частей (q): появление по одной (gust), уход вместе (exit) */
  labels: { in: [0.16, 0.34], out: [0.44, 0.5], stagger: 0.55 },
  /** HUD: пунктирная орбита-эллипс (q) */
  orbit: { in: [0.12, 0.3], out: [0.5, 0.68] },
  /** «действие устройства»: порог запуска (q); проигрывание — по времени (core/actions.ts) */
  action: { at: 0.6 },
  /** выход (кадр уезжает вверх): модель уходит в дымку — вглубь и вверх, гаснет в первой половине выхода */
  exit: { opacity: [0.12, 0.56], rise: 0.08, depthTo: 2.2, ease: 'exit' as const },
  /** поворот (градусы) по ключевым точкам: u=0, ps, q=0.3, q=0.6, pe, u=1 — медленнее всего на подписях */
  yaw: [-70, -26, 4, 20, 40, 76],
  /** наклон к зрителю (градусы): платы смотрятся сверху; в разнесённом виде сильнее — видно слои.
   *  extras.view.elev модели сдвигает всю кривую (значение в ps = elev) */
  pitch: [14, 24, 32, 30, 24, 16],
  /** небо в витрине: затемнение 0…1 и размытие (тексели цели неба) при полной видимости модели */
  sky: { dim: 0.26, blur: 1.6 },
  /** сглаживание скраба (1/с) — поверх сглаживания Lenis; при скачке > 0,35 — сразу */
  scrubLambda: 9,
  scrubSnap: 0.35,
  /** минимальный отрезок закрепления; короче (страница не сделала sticky) — синтетический [0,35; 0,65] */
  minPin: 0.12,
};

export type ShowcasePhase = 'hidden' | 'enter' | 'turn' | 'explode' | 'labels' | 'collapse' | 'action' | 'exit';

export interface ShowcaseState {
  visible: boolean;
  phase: ShowcasePhase;
  opacity: number;
  scale: number;
  /** смещение в глубину, радиусов модели (+ — дальше от зрителя) */
  depth: number;
  /** подъём, доли высоты окна (+ — вверх) */
  rise: number;
  yawDeg: number;
  pitchDeg: number;
  /** разлёт 0…1 (до ступенчатого распределения по частям) */
  explode: number;
  /** разлёт наружу 0…1 (для сканирующей линии HUD: проходит один раз на раскрытии) */
  explodeOut: number;
  /** подписи 0…1 (до распределения по подписям); labelsOut — идёт уход */
  labels: number;
  labelsOut: boolean;
  /** пунктирная орбита HUD 0…1 */
  orbit: number;
  /** прокрутка за порогом «действия» — часы действия идут вперёд */
  actionTrigger: boolean;
  /** доля «витринного» неба 0…1 */
  mood: number;
}

export const HIDDEN: ShowcaseState = {
  visible: false, phase: 'hidden', opacity: 0, scale: 1, depth: 0, rise: 0, yawDeg: 0, pitchDeg: 0,
  explode: 0, explodeOut: 0, labels: 0, labelsOut: false, orbit: 0, actionTrigger: false, mood: 0,
};

/** Прогресс по окну видимости (может выходить за [0; 1] — тогда кадр не виден). */
export function trackProgress(scrollY: number, vh: number, g: TrackGeom): number {
  const total = g.height + vh;
  return total > 0 ? (scrollY - (g.top - vh)) / total : 0;
}

export function pinWindow(vh: number, height: number): PinWindow {
  const total = height + vh;
  const ps = vh / total;
  const pe = (total - vh) / total;
  if (pe - ps < SHOWCASE.minPin) return { ps: 0.35, pe: 0.65 };
  return { ps, pe };
}

const seg = (x: number, a: number, b: number) => clamp((x - a) / (b - a), 0, 1);

/** Монотонная кубическая интерполяция (Фрич — Карлсон) по ключевым точкам. */
export function monotone(xs: readonly number[], ys: readonly number[]): (x: number) => number {
  const n = xs.length;
  const d: number[] = [];
  const m: number[] = [];
  for (let i = 0; i < n - 1; i++) d.push((ys[i + 1]! - ys[i]!) / Math.max(1e-9, xs[i + 1]! - xs[i]!));
  m.push(d[0] ?? 0);
  for (let i = 1; i < n - 1; i++) m.push(d[i - 1]! * d[i]! <= 0 ? 0 : (d[i - 1]! + d[i]!) / 2);
  m.push(d[n - 2] ?? 0);
  for (let i = 0; i < n - 1; i++) {
    if (d[i] === 0) {
      m[i] = 0;
      m[i + 1] = 0;
      continue;
    }
    const a = m[i]! / d[i]!;
    const b = m[i + 1]! / d[i]!;
    const s = a * a + b * b;
    if (s > 9) {
      const t = 3 / Math.sqrt(s);
      m[i] = t * a * d[i]!;
      m[i + 1] = t * b * d[i]!;
    }
  }
  return (x: number) => {
    if (x <= xs[0]!) return ys[0]!;
    if (x >= xs[n - 1]!) return ys[n - 1]!;
    let i = 0;
    while (i < n - 2 && x > xs[i + 1]!) i++;
    const h = xs[i + 1]! - xs[i]!;
    const t = (x - xs[i]!) / h;
    const t2 = t * t;
    const t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * ys[i]! + (t3 - 2 * t2 + t) * h * m[i]! + (-2 * t3 + 3 * t2) * ys[i + 1]! + (t3 - t2) * h * m[i + 1]!;
  };
}

/** Состояние кадра проекта по прогрессу u. */
export function showcaseState(u: number, w: PinWindow, eases: Pick<Eases, 'enter' | 'exit' | 'traverse' | 'gust'>): ShowcaseState {
  if (!(u > 0 && u < 1)) return { ...HIDDEN };
  const S = SHOWCASE;
  const { ps, pe } = w;
  const q = clamp((u - ps) / (pe - ps), 0, 1);
  const keys = [0, ps, ps + 0.3 * (pe - ps), ps + 0.6 * (pe - ps), pe, 1];
  const yaw = monotone(keys, S.yaw)(u);
  const pitch = monotone(keys, S.pitch)(u);

  // вход
  const e = seg(u, 0, ps);
  const eIn = eases.enter(e);
  let opacity = eases.enter(seg(e, S.enter.opacity[0]!, S.enter.opacity[1]!));
  let scale = lerp(S.enter.scaleFrom, 1, eIn);
  let depth = lerp(S.enter.depthFrom, 0, eIn);
  let rise = 0;
  // выход
  const x = seg(u, pe, 1);
  if (x > 0) {
    const xo = eases.exit(seg(x, S.exit.opacity[0]!, S.exit.opacity[1]!));
    opacity = 1 - xo;
    const xe = eases.exit(x);
    rise = S.exit.rise * xe;
    depth = S.exit.depthTo * xe;
    scale = 1;
  }

  // разлёт: наружу и обратно (обе половины — traverse)
  const out = seg(q, S.explode.out[0]!, S.explode.out[1]!);
  const back = seg(q, S.explode.collapse[0]!, S.explode.collapse[1]!);
  const explode = u <= ps || u >= pe ? 0 : out * (1 - back);

  const lin = seg(q, S.labels.in[0]!, S.labels.in[1]!);
  const lout = seg(q, S.labels.out[0]!, S.labels.out[1]!);
  const labelsOut = lout > 0;
  const labels = u <= ps || u >= pe ? 0 : labelsOut ? 1 - lout : lin;

  const orbit = u <= ps || u >= pe ? 0 : eases.enter(seg(q, S.orbit.in[0]!, S.orbit.in[1]!)) * (1 - eases.exit(seg(q, S.orbit.out[0]!, S.orbit.out[1]!)));
  const actionTrigger = u >= ps + S.action.at * (pe - ps);

  let phase: ShowcasePhase;
  if (u < ps) phase = 'enter';
  else if (u > pe) phase = 'exit';
  else if (labels > 0.01 && !labelsOut) phase = 'labels';
  else if (back > 0 && explode > 0.001) phase = 'collapse';
  else if (out > 0 && explode > 0.001) phase = 'explode';
  else if (actionTrigger) phase = 'action';
  else phase = 'turn';

  return {
    visible: opacity > 0.002,
    phase,
    opacity: clamp(opacity, 0, 1),
    scale,
    depth,
    rise,
    yawDeg: yaw,
    pitchDeg: pitch,
    explode,
    explodeOut: u <= ps || u >= pe ? 0 : out,
    labels,
    labelsOut,
    orbit,
    actionTrigger,
    mood: clamp(opacity, 0, 1),
  };
}

/**
 * Ступенчатый разлёт: часть ранга r из n начинает раньше младших; при сборке (тот же параметр убывает)
 * порядок сам выходит обратным — «последней ушла, первой вернулась». ease — traverse.
 */
export function partProgress(explode: number, rank: number, n: number, ease: Ease, stagger = SHOWCASE.explode.stagger): number {
  if (n <= 1) return ease(clamp(explode, 0, 1));
  const start = (rank / (n - 1)) * stagger;
  return ease(clamp((explode - start) / (1 - stagger), 0, 1));
}

/** Подпись i из n: проявление по очереди (gust), уход — вместе (exit, без ступенек). */
export function labelProgress(labels: number, out: boolean, i: number, n: number, eases: Pick<Eases, 'gust' | 'exit'>): number {
  if (out) return 1 - eases.exit(1 - clamp(labels, 0, 1));
  if (n <= 1) return eases.gust(clamp(labels, 0, 1));
  const st = SHOWCASE.labels.stagger;
  const start = (i / (n - 1)) * st;
  return eases.gust(clamp((labels - start) / (1 - st), 0, 1));
}

/** Ранги по extras.order: одинаковый порядок — один ранг. */
export function ranks(orders: readonly number[]): { rank: number[]; n: number } {
  const uniq = [...new Set(orders)].sort((a, b) => a - b);
  return { rank: orders.map((o) => uniq.indexOf(o)), n: uniq.length };
}

/** Какой проект «текущий» для загрузки: тот, чьё окно видимости содержит прокрутку, иначе ближайший следующий. */
export function activeIndex(scrollY: number, vh: number, tracks: readonly TrackGeom[]): number {
  if (!tracks.length) return -1;
  for (let i = 0; i < tracks.length; i++) {
    const t = tracks[i]!;
    if (scrollY >= t.top - vh && scrollY <= t.top + t.height) return i;
  }
  for (let i = 0; i < tracks.length; i++) if (tracks[i]!.top - vh > scrollY) return i;
  return tracks.length - 1;
}

/** Загрузка: текущий, следующий, предыдущий (по порядку); выгрузка — дальше чем keep от текущего. */
export function planResidency(active: number, n: number, keep = 2): { load: number[]; unload: number[] } {
  if (active < 0) return { load: [], unload: [] };
  const load = [active, active + 1, active - 1].filter((i) => i >= 0 && i < n);
  const unload: number[] = [];
  for (let i = 0; i < n; i++) if (Math.abs(i - active) > keep) unload.push(i);
  return { load, unload };
}

/**
 * Раунд 3 (R3-4): кэш моделей вместо «выгрузить всё дальше ±2». Загружаем активный проект и соседей; в памяти
 * держим не больше maxResident разобранных моделей (геометрия, материалы), лишние — самые далёкие от активного
 * (при равенстве — давно не показанные). Выгруженная модель при возврате разбирается заново из ArrayBuffer
 * в памяти (webgl/load-model.ts) — без повторного запроса к сети.
 * resident — индексы моделей в памяти (загружены или грузятся), lastUse — время последнего показа по индексам.
 */
export function planCache(active: number, n: number, resident: readonly number[], lastUse: readonly number[], maxResident = 4): { load: number[]; unload: number[] } {
  if (active < 0) return { load: [], unload: [] };
  const load = [active, active + 1, active - 1].filter((i) => i >= 0 && i < n);
  const keep = new Set<number>([...resident, ...load]);
  const unload: number[] = [];
  const cap = Math.max(load.length, maxResident);
  if (keep.size > cap) {
    const victims = resident
      .filter((i) => !load.includes(i))
      .sort((a, b) => Math.abs(b - active) - Math.abs(a - active) || (lastUse[a] ?? -Infinity) - (lastUse[b] ?? -Infinity));
    for (const v of victims) {
      if (keep.size <= cap) break;
      keep.delete(v);
      unload.push(v);
    }
  }
  return { load, unload };
}

/**
 * Вес «сопровождения» дрона 0…1: пока на экране витрина, дрон уходит маленьким в верхний угол
 * и смотрит камерой подвеса на модель. Подъём и спуск — на отрезке 0,9 высоты окна у входа в первый трек и у выхода из последнего.
 */
export function escortWeight(scrollY: number, vh: number, tracks: readonly TrackGeom[], ease: Ease): number {
  if (!tracks.length) return 0;
  const first = tracks[0]!;
  const last = tracks[tracks.length - 1]!;
  const a = first.top - vh;
  const b = last.top + last.height;
  const inW = seg(scrollY, a - 0.3 * vh, a + 0.6 * vh);
  const outW = seg(scrollY, b - 0.8 * vh, b + 0.1 * vh);
  return ease(inW) * (1 - ease(outW));
}

/** Запасной кадр без 3D (reduced motion, нет WebGL, нет модели): какой рендер показать (разнесённый — q 0,2…0,55). */
export function staticView(u: number, w: PinWindow): 'hero' | 'exploded' {
  if (!(u > 0 && u < 1)) return 'hero';
  const q = (u - w.ps) / (w.pe - w.ps);
  return q >= 0.2 && q <= 0.55 ? 'exploded' : 'hero';
}

/** Плавный скраб: догоняет цель с экспоненциальным сглаживанием; большой скачок (якорь) — сразу. */
export function scrub(current: number, target: number, dt: number, lambda = SHOWCASE.scrubLambda, snap = SHOWCASE.scrubSnap): number {
  if (!Number.isFinite(current) || Math.abs(target - current) > snap) return target;
  return target + (current - target) * Math.exp(-lambda * dt);
}

/**
 * Стыки соседних проектов (scrollY): середина общей высоты окна, где уходящая модель гаснет, а входящая
 * проявляется, — центр прохода сквозь облачную гряду (core/world.ts → hazeAt) и разворота дрона сопровождения.
 */
export function showcaseJoints(tracks: readonly TrackGeom[], vh: number): number[] {
  const out: number[] = [];
  for (let i = 0; i + 1 < tracks.length; i++) {
    const a = tracks[i]!;
    const b = tracks[i + 1]!;
    // уход a: [a.top + a.height − vh; a.top + a.height]; вход b: [b.top − vh; b.top] — середина общего отрезка
    const lo = Math.max(a.top + a.height - vh, b.top - vh);
    const hi = Math.min(a.top + a.height, b.top);
    out.push(hi >= lo ? (lo + hi) / 2 : (a.top + a.height + b.top - vh) / 2);
  }
  return out;
}

/**
 * Передача кадра на стыке проектов (раунд 2, N2): в кадре одна модель и один HUD. Уходящая модель A гаснет
 * ДО середины стыка (`showcaseJoints`), входящая B проявляется ПОСЛЕ неё — строго последовательно, с зазором
 * 2·gap, в котором на экране только облачная гряда (дымка). Окна не короче minW и не длиннее maxW высоты окна;
 * по возможности — вне пина (A гаснет после своего пина, B проявляется до своего).
 * Последний проект гаснет сразу после своего пина (на «Все проекты» не наезжает).
 */
export const HANDOFF = { gapVh: 0.02, minVh: 0.12, maxVh: 0.3, lastVh: 0.3 };

export interface Handoff {
  /** [начало; конец] проявления, scrollY; null — первый проект (проявление по входу, как раньше) */
  fadeIn: [number, number] | null;
  /** [начало; конец] ухода, scrollY */
  fadeOut: [number, number] | null;
}

export function handoffWindows(tracks: readonly TrackGeom[], vh: number, joints: readonly number[] = showcaseJoints(tracks, vh)): Handoff[] {
  const H = HANDOFF;
  const gap = H.gapVh * vh;
  const lim = (x: number) => clamp(x, H.minVh * vh, H.maxVh * vh);
  return tracks.map((t, i) => {
    const pinStart = t.top;
    const pinEnd = t.top + t.height - vh;
    let fadeIn: Handoff['fadeIn'] = null;
    let fadeOut: Handoff['fadeOut'] = null;
    if (i > 0 && joints[i - 1] != null) {
      const j = joints[i - 1]!;
      fadeIn = [j + gap, j + gap + lim(pinStart - j - gap)];
    }
    if (i < tracks.length - 1 && joints[i] != null) {
      const j = joints[i]!;
      fadeOut = [j - gap - lim(j - gap - pinEnd), j - gap];
    } else if (i === tracks.length - 1) {
      fadeOut = [pinEnd, pinEnd + H.lastVh * vh];
    }
    return { fadeIn, fadeOut };
  });
}

const smooth = (x: number) => x * x * (3 - 2 * x);

/** Множитель видимости модели проекта 0…1 по окнам передачи кадра. */
export function handoffGate(scrollY: number, h: Handoff): number {
  let g = 1;
  if (h.fadeIn) g *= smooth(seg(scrollY, h.fadeIn[0], h.fadeIn[1]));
  if (h.fadeOut) g *= 1 - smooth(seg(scrollY, h.fadeOut[0], h.fadeOut[1]));
  return g;
}

/** Чей кадр сейчас: индекс проекта между соседними стыками (до первого стыка — 0, после последнего — n − 1). */
export function showcaseOwner(scrollY: number, joints: readonly number[]): number {
  let i = 0;
  while (i < joints.length && scrollY >= joints[i]!) i++;
  return i;
}

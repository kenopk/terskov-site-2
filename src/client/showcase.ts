/**
 * Витрина проектов главной (R29): секции [data-exhibit] с липким кадром.
 * Страница отвечает за: прогресс прокрутки каждой секции (для сцены — функции в ctx.showcase,
 * для CSS — переменная --p и data-still = hero | exploded | action для запасных кадров), видимость (событие 'showcase'),
 * состояние модели от сцены (data-model-state: pending → loading → ready | failed).
 * Модель рисует сцена (src/scene) на своём холсте в прямоугольнике stage.
 *
 * Раунд 2:
 *  - N2: на стыке одна плашка — data-plate-state = on | off на секции (не data-plate: так помечены сами плашки); плашка следующего проекта въезжает только после
 *    ухода предыдущей. «Чей кадр» — от сцены (report.showcaseTurn, контракт v5), без неё — по прокрутке
 *    (та же формула стыка, что у сцены); вокруг стыка ± PLATE_GAP плашек нет — пауза между уходом и входом.
 *  - N6: запасные кадры render-*.webp в разметке без src (data-src); src ставится только когда они нужны:
 *    сцена сказала 'failed', сцены нет/статичный режим/заморозка (useStills), модель не готова за STILL_WAIT_MS.
 */
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { SHOWCASE_WIDE_QUERY } from '../shared/layout.ts';
import type { ExhibitState, ShowcaseItem } from './scene-contract.ts';

export interface ShowcaseOptions {
  /** Модели из site-data: slug → путь от корня сайта или null */
  models: Array<{ slug: string; model: string | null; temporary: boolean }>;
  assetUrl(path: string): string;
  onActive(slug: string, active: boolean): void;
  /** Строка словаря на текущем языке — для ShowcaseItem.label() (контракт v4) */
  t?(key: string): string;
  root?: ParentNode;
}

export interface Showcase {
  items: ShowcaseItem[];
  setState(slug: string, state: ExhibitState): void;
  /** Контракт v5 (report.showcaseTurn): чей кадр — индекс проекта. С первого вызова «владельца» задаёт сцена. */
  setTurn(index: number): void;
  /** Сцены нет / отказ / статичный режим / заморозка: подставить запасные кадры всем секциям (грузятся лениво) */
  useStills(): void;
  /** Плашками снова правит прокрутка (сцена ушла) */
  releaseFocus(): void;
}

/** Геометрия трека в координатах документа (px) */
export interface TrackGeom { top: number; height: number }

/** «Пауза» между уходом плашки и входом следующей, доля высоты окна (по обе стороны от стыка) */
export const PLATE_GAP = 0.05;
/** Первая плашка въезжает, когда низ заголовка «Проекты» поднялся выше этой доли окна (N7: не стопкой) */
export const HEAD_CLEAR = 0.22;
/** Последняя плашка уходит, когда верх «Все проекты» поднялся выше этой доли окна */
export const INDEX_ENTER = 0.85;
/** Модель не готова столько после входа секции в окно — показываем запасной кадр (грузим render-*.webp) */
export const STILL_WAIT_MS = 5000;

/**
 * Стыки соседних треков (scrollY): середина общего отрезка, где уходит A и входит B, — та же формула, что
 * у сцены (src/scene/core/showcase.ts → showcaseJoints), чтобы плашка и модель менялись в одной точке.
 */
export function showcaseJoints(tracks: readonly TrackGeom[], vh: number): number[] {
  const out: number[] = [];
  for (let i = 0; i + 1 < tracks.length; i++) {
    const a = tracks[i]!;
    const b = tracks[i + 1]!;
    const lo = Math.max(a.top + a.height - vh, b.top - vh);
    const hi = Math.min(a.top + a.height, b.top);
    out.push(hi >= lo ? (lo + hi) / 2 : (a.top + a.height + b.top - vh) / 2);
  }
  return out;
}

export interface FocusGeom {
  tracks: readonly TrackGeom[];
  vh: number;
  /** Низ плашки заголовка «Проекты» в координатах документа */
  headBottom?: number | null;
  /** Верх блока «Все проекты» в координатах документа */
  indexTop?: number | null;
}

/**
 * Границы, в которых вообще может стоять плашка проекта: после заголовка «Проекты», до «Все проекты».
 * С-ФС19: «Все проекты» больше не наезжает на последний трек, поэтому последняя плашка уходит не позже конца
 * пина последнего трека − PLATE_GAP (как у стыка): плашка уходит, затем сцена гасит модель, затем въезжает индекс.
 */
export function plateBounds(g: FocusGeom): [number, number] {
  const last = g.tracks[g.tracks.length - 1];
  const from = g.headBottom != null ? g.headBottom - HEAD_CLEAR * g.vh : (g.tracks[0]?.top ?? 0) - g.vh;
  const pinEnd = last ? last.top + last.height - g.vh - PLATE_GAP * g.vh : 0;
  const to = g.indexTop != null ? Math.min(g.indexTop - INDEX_ENTER * g.vh, pinEnd) : last ? last.top + last.height : 0;
  return [from, to];
}

/**
 * Чья плашка на экране при прокрутке scrollY (−1 — ничья: стык, заголовок раздела, «Все проекты»).
 * По прокрутке: до первого стыка первый, после последнего — последний; owner — «чей кадр» от сцены (showcaseTurn):
 * если он не совпал с прокруткой (сглаживание, иная точка смены), плашки нет до согласия.
 * Плашка стоит от стыка (i−1, i) + PLATE_GAP до стыка (i, i+1) − PLATE_GAP: следующая въезжает только после ухода
 * предыдущей, на экране всегда не больше одной.
 */
export function plateFocus(scrollY: number, g: FocusGeom, owner?: number): number {
  const n = g.tracks.length;
  if (!n) return -1;
  const [from, to] = plateBounds(g);
  if (scrollY < from || scrollY >= to) return -1;
  const gap = PLATE_GAP * g.vh;
  const joints = showcaseJoints(g.tracks, g.vh);
  if (joints.some((j) => Math.abs(scrollY - j) < gap)) return -1;
  let i = 0;
  while (i < joints.length && scrollY >= joints[i]!) i++;
  // сцена ещё держит прежний кадр (или уже отдала следующий) — плашки нет, пока обе стороны не согласны: без мигания
  return owner === undefined || owner === i ? i : -1;
}

/** Подставить src запасным кадрам секции (data-src → src); true — что-то подставили. */
export function armStills(scope: ParentNode): boolean {
  let any = false;
  scope.querySelectorAll<HTMLImageElement>('img[data-exhibit-still][data-src]').forEach((img) => {
    img.src = img.dataset.src!;
    img.removeAttribute('data-src');
    any = true;
  });
  return any;
}

const clamp01 = (x: number) => (x <= 0 ? 0 : x > 1 ? 1 : x);

/** Прогресс «пина»: 0 — верх секции у верха окна, 1 — низ секции у низа окна. */
export function pinProgress(top: number, height: number, viewport: number): number {
  const run = height - viewport;
  return run > 0 ? clamp01(-top / run) : top <= 0 ? 1 : 0;
}

/** Вход снизу: 0 — верх секции у низа окна, 1 — у верха. */
export const enterProgress = (top: number, viewport: number) => clamp01(1 - top / viewport);

/**
 * Запасные кадры по шкале витрины сцены (раунд 2, docs/scene/showcase.md; заявка С-ФС12), q = прогресс пина:
 * разлёт 0,04–0,30, сборка 0,46–0,66, действие ≥ 0,6 → «разнесённый» кадр на [0,2; 0,55), кадр действия — с 0,6
 * (если у модели есть render-action), в остальное время — общий вид.
 */
export const STILL_EXPLODED: readonly [number, number] = [0.2, 0.55];
export const STILL_ACTION_AT = 0.6;

export type StillView = 'hero' | 'exploded' | 'action';

/** Какой запасной кадр показывать при прогрессе пина p (только из тех, что есть в разметке). */
export function stillView(p: number, has: { exploded: boolean; action: boolean }): StillView {
  if (has.action && p >= STILL_ACTION_AT) return 'action';
  if (has.exploded && p >= STILL_EXPLODED[0] && p < STILL_EXPLODED[1]) return 'exploded';
  return 'hero';
}

export function initShowcase(o: ShowcaseOptions): Showcase {
  const root = o.root ?? document;
  const bySlug = new Map(o.models.map((m) => [m.slug, m]));
  const items: ShowcaseItem[] = [];
  const waits = new WeakMap<HTMLElement, number>();
  let stillsAll = false;

  root.querySelectorAll<HTMLElement>('[data-exhibit]').forEach((el) => {
    const slug = el.dataset.exhibit!;
    const frame = el.querySelector<HTMLElement>('.exhibit__frame') ?? el;
    const stage = el.querySelector<HTMLElement>('[data-exhibit-stage]') ?? frame;
    const m = bySlug.get(slug);
    const copy = el.querySelector<HTMLElement>('.exhibit__copy [data-plate]') ?? el.querySelector<HTMLElement>('.exhibit__copy') ?? undefined;
    const title = el.querySelector<HTMLElement>('.exhibit__title');
    const has = {
      exploded: Boolean(stage.querySelector('[data-exhibit-still="exploded"]')),
      action: Boolean(stage.querySelector('[data-exhibit-still="action"]')),
    };
    const vh = () => window.innerHeight || document.documentElement.clientHeight;
    const rect = () => el.getBoundingClientRect();
    const item: ShowcaseItem = {
      slug,
      el,
      frame,
      stage,
      side: el.dataset.side === '-1' ? -1 : 1,
      model: m?.model ? { url: o.assetUrl(m.model), temporary: m.temporary } : null,
      progress: () => { const r = rect(); return pinProgress(r.top, r.height, vh()); },
      enter: () => enterProgress(rect().top, vh()),
      visible: () => { const r = rect(); return r.bottom > 0 && r.top < vh(); },
      copy,
      label: () => {
        const key = `project.${slug}.shortTitle`;
        const v = o.t?.(key);
        return v && v !== key ? v : (title?.textContent ?? '').replace(/\s+/g, ' ').trim();
      },
    };
    items.push(item);

    // CSS: --p (шкала, запасные кадры) и смена кадра hero → exploded → action (С-ФС12)
    let view: StillView | '' = '';
    const apply = (p: number) => {
      el.style.setProperty('--p', p.toFixed(4));
      const v = stillView(p, has);
      if (v !== view) { view = v; el.dataset.still = v; }
    };
    apply(item.progress());
    ScrollTrigger.create({
      trigger: el,
      start: 'top top',
      end: 'bottom bottom',
      onUpdate: (self) => apply(self.progress),
      onRefresh: (self) => apply(self.progress),
    });
    ScrollTrigger.create({
      trigger: el,
      start: 'top bottom',
      end: 'bottom top',
      onToggle: (self) => {
        el.classList.toggle('is-active', self.isActive);
        o.onActive(slug, self.isActive);
        // N6: модель так и не встала, пока секция на экране, — показать запасной кадр
        window.clearTimeout(waits.get(el));
        if (self.isActive && !stillsAll) waits.set(el, window.setTimeout(() => {
          if (el.classList.contains('is-active') && el.dataset.modelState !== 'ready') armStills(el);
        }, STILL_WAIT_MS));
      },
    });
    // нет модели или файла — сцене рисовать нечего, кадр нужен сразу
    if (el.dataset.modelState === 'missing' || el.dataset.modelState === 'none') armStills(el);
  });

  // ---- N2: одна плашка на экране ----
  const els = items.map((i) => i.el);
  const head = (root as Document | Element).querySelector?.<HTMLElement>('.showcase__head') ?? null;
  const index = (root as Document | Element).querySelector?.<HTMLElement>('.showcase__index') ?? null;
  const wide = typeof matchMedia === 'function' ? matchMedia(SHOWCASE_WIDE_QUERY) : null;
  let geom: FocusGeom = { tracks: [], vh: 1 };
  let sceneOwner: number | undefined; // undefined — сцена «чей кадр» не сообщала
  let shown = -2;
  const measure = () => {
    const y = window.scrollY;
    const vh = window.innerHeight || document.documentElement.clientHeight;
    geom = {
      vh,
      tracks: els.map((el) => { const r = el.getBoundingClientRect(); return { top: r.top + y, height: r.height }; }),
      headBottom: head ? head.getBoundingClientRect().bottom + y : null,
      indexTop: index ? index.getBoundingClientRect().top + y : null,
    };
  };
  const update = () => {
    if (!els.length) return;
    let i: number;
    if (!wide?.matches) i = -3; // stacked: плашки всегда на месте (по одной на экран и так)
    else i = plateFocus(window.scrollY, geom, sceneOwner);
    if (i === shown) return;
    const first = shown === -2 && !els[0]!.dataset.plateState;
    shown = i;
    // первая расстановка (загрузка посреди витрины, якорь) — без выезда плашек
    if (first) els.forEach((el) => el.classList.add('is-plate-instant'));
    els.forEach((el, k) => { el.dataset.plateState = i === -3 || k === i ? 'on' : 'off'; });
    if (first) requestAnimationFrame(() => requestAnimationFrame(() => els.forEach((el) => el.classList.remove('is-plate-instant'))));
  };
  if (els.length) {
    measure();
    update();
    ScrollTrigger.addEventListener('refresh', () => { measure(); shown = -2; update(); });
    const list = els[0]!.parentElement ?? els[0]!;
    ScrollTrigger.create({ trigger: list, start: 'top bottom', end: 'bottom top', onUpdate: update, onToggle: update });
    wide?.addEventListener?.('change', () => { shown = -2; update(); });
  }

  const useStills = () => {
    if (stillsAll) return;
    stillsAll = true;
    els.forEach((el) => armStills(el));
  };

  return {
    items,
    setState(slug, state) {
      const el = items.find((i) => i.slug === slug)?.el;
      if (!el) return;
      el.dataset.modelState = state;
      if (state === 'failed') armStills(el);
    },
    setTurn(index) {
      sceneOwner = index;
      update();
    },
    releaseFocus() {
      sceneOwner = undefined;
      shown = -2;
      update();
    },
    useStills,
  };
}

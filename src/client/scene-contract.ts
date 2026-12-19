/**
 * Контракт между страницей (full-stack: src/main.ts, src/client/*) и сценой
 * (src/scene/ — зона разработчика сцены). Версия контракта: 2 (КТ2, 2026-12-19).
 *
 * Сцена экспортирует из src/scene/index.ts функцию `mount(ctx: SceneContext): SceneApi | Promise<SceneApi>`.
 * Пока файла нет, main.ts её не загружает (import.meta.glob пуст) — страница работает без сцены:
 * постер/градиент неба, тексты, все UI-анимации, статичный рендер дрона.
 *
 * Изменения контракта — заявкой в docs/requests/scene.md (обе стороны).
 *
 * Слои (z-index из design-tokens):
 *   .sky (0)            — фиксированный фон: постер неба <img data-sky-poster> + ctx.canvasHost (холст сцены)
 *   плашки секций (10)  — полупрозрачные, размытые (backdrop-filter): сцена видна сквозь них
 *   ctx.layer (15)      — фиксированный слой на весь экран для линий выносок (pointer-events: none)
 *   текст (20), шапка (50), прелоадер (90)
 *
 * Правила:
 *  - один цикл кадров: подписывайтесь на ctx.ticker (это gsap.ticker), свой requestAnimationFrame не заводите;
 *  - смена языка: ctx.on('langchange') или document 'langchange'; сцену не пересоздавать,
 *    подписи выносок страница меняет сама (они в DOM), сцене — только перемерить ширины, если нужно;
 *  - вкладка скрыта: ticker в паузе (страница вызывает gsap.ticker.sleep/wake), ctx.on('visibility');
 *  - только transform/opacity у DOM-элементов, которые сцена двигает (бирки выносок, линии).
 */
import type { Lang, PreloaderEvent, SectionId } from '../content/schema.ts';
import type { SiteData } from './site-data.ts';

export type { SiteData };

/** Состояние хореографии дрона в первом экране — страница по нему меняет кнопку и подпись. */
export type DroneState =
  /** ещё не начинали (ждём модель/прелоадер) */
  | 'idle'
  /** подлёт (фазы A–C) или короткий влёт */
  | 'flyin'
  /** крупный план, выноски видны */
  | 'closeup'
  /** отход на место в hero */
  | 'returning'
  /** покой на станции текущей прокрутки */
  | 'rest'
  /** сцена не смогла (нет WebGL, модель не загрузилась) — страница покажет статичный кадр */
  | 'failed';

/** Режим показа выносок (класс на ctx.callouts.root). */
export type CalloutsMode =
  /** только для диктора (визуально скрыты) — по умолчанию */
  | 'hidden'
  /** «живые» бирки: root фиксирован на весь экран, сцена ставит каждую бирку сама (style.transform) */
  | 'live'
  /** статичный список под дроном (reduced motion, без WebGL, телефон) — раскладка CSS */
  | 'static';

export interface CalloutItem {
  /** id без префикса: camera, wing, lift_motor, pusher, gnss, wiring */
  id: string;
  /** имя узла модели (anchor_*) или JSON координат */
  anchor: string;
  /** <div class="callout"> с <dt>подпись</dt><dd>значение</dd>; .is-on — видна (opacity по CSS) */
  el: HTMLElement;
}

export interface ScrollState {
  /** Текущая прокрутка, px (с Lenis — сглаженная) */
  y: number;
  /** Скорость, px/кадр по Lenis (0 без Lenis) */
  velocity: number;
  /** Направление последнего движения: 1 вниз, −1 вверх, 0 — не двигались */
  direction: 1 | -1 | 0;
  /** Максимальная прокрутка, px */
  limit: number;
}

export interface SceneEvents {
  /** Прелоадер закончил: можно начинать подлёт. skipped — пропущен пользователем. */
  handover: { skipped: boolean };
  /** Намерение прокрутить во время хореографии (колесо/касание > 8 px, клавиши прокрутки, якорь, Esc) — B4 */
  abort: { reason: 'wheel' | 'touch' | 'key' | 'anchor' | 'escape' };
  /** Смена языка (после подмены текстов) */
  langchange: { lang: Lang; previous: Lang };
  /** Наведение/фокус на строку проекта (дрон доворачивает нос, ≤ 10°); null — ушли */
  projecthover: { slug: string; rect: DOMRect } | null;
  /** Указатель (только pointer: fine), в долях окна −1…1 — для «взгляда» дрона в hero */
  pointer: { x: number; y: number };
  /** Вкладка скрыта/видна */
  visibility: { hidden: boolean };
  /** Размер окна изменился (после перерасчёта раскладки) */
  resize: { width: number; height: number };
}

export interface SceneContext {
  /** Версия контракта */
  version: 2;
  data: SiteData;
  /** Текущий язык (меняется без перезагрузки) */
  getLang(): Lang;
  /** Строка словаря на текущем языке (например 'ui.calloutPending') */
  t(key: string): string;
  /** Адрес файла сайта (model.src, постер и т. п.) с учётом базового пути; в превью — относительный */
  assetUrl(path: string): string;

  /** Контейнер холста на весь экран (position: fixed; под плашками). Холст сцена создаёт сама. */
  canvasHost: HTMLElement;
  /** Тот же элемент — для обратной совместимости с контрактом v1 */
  mountEl: HTMLElement;
  /** Фиксированный слой поверх плашек для линий и точек выносок (aria-hidden, pointer-events: none) */
  layer: HTMLElement;

  layout: {
    /** Блок имени и роли в hero: запретная зона для дрона и выносок (getBoundingClientRect на resize) */
    heroName: HTMLElement;
    /** Место покоя дрона в hero (центр и ширина размаха в покое) */
    droneSlot: HTMLElement;
    /** Секции главной по id: их rect + scroll.y дают отрезки перелётов */
    sections: Partial<Record<SectionId, HTMLElement>>;
    /** Сторона дрона по секциям: −1 слева, 0 центр, 1 справа (R9; дублирует drone.config, источник — раскладка страницы) */
    droneX: Record<SectionId, -1 | 0 | 1>;
  };

  callouts: {
    /** <dl data-scene-callouts> внутри figure героя — всегда в DOM (a11y-v2) */
    root: HTMLElement;
    items: CalloutItem[];
    /** Сменить режим показа (классы на root) */
    setMode(mode: CalloutsMode): void;
  };

  motion: {
    /** prefers-reduced-motion: reduce */
    reduced: boolean;
    /** pointer: fine и hover: hover */
    finePointer: boolean;
    /** Первый заход в сессии (sessionStorage 'drone.closeup.seen' не стоит) */
    firstVisit: boolean;
    /** Страница открыта сверху (scrollY < 0,25·innerHeight, без #якоря) */
    openedAtTop: boolean;
  };

  /** gsap.ticker: единственный цикл кадров страницы. fn(time с, deltaTime мс, frame) */
  ticker: {
    add(fn: (time: number, deltaTime: number, frame: number) => void): void;
    remove(fn: (time: number, deltaTime: number, frame: number) => void): void;
  };
  /** Текущая прокрутка (читать в своём тике) */
  getScroll(): ScrollState;

  /** Подписка на события страницы; возвращает отписку */
  on<K extends keyof SceneEvents>(type: K, fn: (detail: SceneEvents[K]) => void): () => void;
  /** Разрешается, когда прелоадер передал сцену (сразу, если прелоадера не было) */
  handover: Promise<SceneEvents['handover']>;

  /** Отчёты сцены странице: строки лога прелоадера и прогресс-полоса */
  report: {
    /**
     * Событие загрузки для лога: 'webgl' | 'webgl_fail' | 'model_start' | 'model' | 'model_fail' | 'light'
     * | 'fly_in' | 'close_up' | 'return' | 'parked'. Значения для подстановки: {kb}.
     */
    event(name: PreloaderEvent, vars?: Record<string, string | number>): void;
    /** Прогресс загрузки модели 0…1 (из onProgress загрузчика); kb — сколько получено */
    progress(fraction: number, kb?: number): void;
    /** Состояние хореографии (кнопка «Рассмотреть ближе» / «Вернуть», подпись «Модель временная») */
    state(state: DroneState): void;
    /** Сцена готова показывать кадр (первый кадр отрисован) — страница уберёт постер под холстом */
    firstFrame(): void;
  };
}

export interface SceneApi {
  /** Кнопка «Рассмотреть ближе» / клик по дрону: closeUpFromHero (motion B5) */
  closeUp(): void;
  /** Кнопка «Вернуть» / Esc: прервать крупный план, вернуться на станцию */
  release(): void;
  /** Освободить ресурсы (не вызывается при смене языка) */
  destroy?(): void;
}

export interface SceneModule {
  mount(ctx: SceneContext): SceneApi | void | Promise<SceneApi | void>;
}

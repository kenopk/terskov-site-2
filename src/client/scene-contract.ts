/**
 * Контракт между страницей (full-stack: src/main.ts, src/client/*) и сценой
 * (src/scene/ — зона разработчика сцены). Версия контракта: 4 (страница отдаёт version: 4 и все поля v4, 2026-12-19).
 * v3 добавляет к v2 (всё прежнее без изменений): ctx.showcase, ctx.report.exhibit, ctx.motion.{systemReduced, paused},
 * события 'showcase' и 'motionpause', необязательные SceneApi.enableMotion / setPaused.
 * v4 (раунд 2, R32–R38; всё необязательно — сцена работает и с v3): ShowcaseItem.copy / label(), layout.plates,
 * report.modelRect (габарит дрона на крупном плане для кнопки «Вернуть»). Заявки — docs/requests/scene.md.
 * v5 (раунд 2, живая проверка, N2; необязательно): report.showcaseTurn и frame.dataset.showcaseTurn — «чей кадр»
 * на стыке проектов (плашка следующего — после ухода модели предыдущего). version по-прежнему 4.
 * v6 (нижние секции, R45; всё необязательно, version по-прежнему 4): layout.droneStations (или разметка
 * [data-drone-station="<id>"]) — станция дрона, заданная страницей (навыки: центр орбит); событие 'dronelook'
 * и SceneApi.lookAt / lookAway — дрон «смотрит» на экранную точку (узел орбиты); SceneApi.droneScreen — проекция дрона.
 * v7 (концепт v3.1, R47/R50, О2/О3/О5; всё необязательно, version по-прежнему 4) — ОКНО «ВИД А»:
 *   - Окно: ctx.layout.view или элемент [data-scene-view] (sticky-окно в рамке). Есть окно — сцена рисует ТОЛЬКО в нём:
 *     холст кладётся внутрь элемента (position: absolute; inset 0; 100 %), буфер = getBoundingClientRect окна × DPR
 *     (ПК ≤ 1,5, телефон ≤ 1,25), viewport/scissor — ровно окно; canvasHost и layer не используются. Элемент окна
 *     должен быть position: relative/sticky (static сцена сама сделает relative) и не содержать текста под холстом;
 *     постер окна (без JS/WebGL) — под холстом, гасить по report.firstFrame() (класс scene-ready на <html>) или по
 *     view.dataset.sceneState = 'live' (ставит сцена; 'loading' до первого кадра, 'off' после отказа).
 *     Нет окна — прежнее поведение (полноэкранное небо, хореография, витрина) для обратной совместимости.
 *   - Высота камеры: ctx.flight.progress() (0…1, доли концепта §7 — как у подписи высоты страницы); нет — по блокам:
 *     ctx.layout.blocks → ctx.layout.sheets → [data-scene-block="who|…|footer"] → [data-sheet-block="hero|…|contacts"]
 *     → ctx.layout.sections (hero/skills → who, contacts → footer) → доли концепта от полной прокрутки.
 *     Ключи: 1,6 → 40 → 280 → 750 → 1500 → 2000 м на границах блоков, easeInOutCubic + пружина ω 8, ζ 1.
 *   - Холст — в ctx.canvasHost, если он внутри окна (иначе в самом окне); выноски — в ctx.layer, если он внутри окна.
 *   - Палитра неба/земли: <html data-sky="day|twilight-am|twilight-pm|night"> (концепт v3 §5.1) или классы theme-day |
 *     theme-twilight | theme-night (вёрстка v3.1; twilight до полудня — утро), sky-<режим>, is-<режим>; нет — по часам. Смена атрибута — плавный переход
 *     за <html data-sky-transition="20"> секунд (по умолчанию 1,2 с — ручной ☀/◐/☾).
 *   - Проект в окне: SceneApi.showProject(slug | null), событие 'projectselect', ctx.projects.selected() или атрибут
 *     окна data-scene-project / data-project;
 *     по умолчанию — первый проект (ctx.showcase.items, иначе data.showcase). Модель — в центре окна, дрон — в углу.
 *     На телефоне/планшете (профиль lite) моделей нет: сразу report.exhibit(slug, 'failed') — страница ставит постер
 *     в область report.modelRect(slug, rect) (px окна браузера; null — блок проектов ушёл).
 *   - Выноски сцены (чертёжные, OpenGost Type A 13 px) — SVG [data-scene-leaders] внутри окна; тексты — ключи
 *     ctx.t('scene.leader.pad' | 'scene.leader.cloudBase' | 'scene.leader.cloudTop'), без ключей — встроенные ru/en.
 *   - Нет: разлёта, подписей частей, HUD-уголков, автокрупного плана; ctx.callouts → режим 'hidden'. closeUp() — мягкий
 *     крупный план дрона в окне по кнопке, снимается release() или любой прокруткой > 8 px (прокрутку сцена не держит).
 *     reduced motion (и «анимация выключена») — 5 статичных кадров по блокам, смена — затухание 200 мс; enableMotion()
 *     включает полёт без перезапуска.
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

/** v7: блоки страницы для высоты камеры окна «Вид А» (концепт v3.1, §8). */
export type SceneBlockId = 'who' | 'education' | 'experience' | 'projects' | 'footer';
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

/**
 * Секция-витрина главного проекта (R29/R30, раунд 1: R33/R35). Разметка — src/render/pages.ts → exhibit():
 *   <article data-exhibit="<slug>" id="project-<slug>">  высота var(--exhibit-h)·svh, задаёт длину «пина»; соседние
 *                                                         секции НАЕЗЖАЮТ друг на друга на var(--exhibit-overlap)·svh
 *                                                         (токены SHOWCASE_LAYOUT в src/shared/layout.ts: wide 180/33 (раунд 2: ≈300 px), stacked 117/0;
 *                                                         wide = SHOWCASE_WIDE_QUERY) — окна видимости соседних проектов перекрываются
 *     <div class="exhibit__frame">                       position: sticky; top: 0; height: 100svh — кадр на экран
 *       <div data-exhibit-stage>                         зона модели: wide — 54vw у края напротив плашки (модель 45–55 % ширины),
 *                                                         stacked — верхние 50svh на всю ширину; тут же запасные кадры, пока не 'ready'
 *       <div class="exhibit__copy">                       плашка ≤ 30 % ширины (wide): короткое название, полное мелко, суть, статус и теги,
 *                                                         «Репозиторий ↗», «Модель временная», шкала прогресса (.exhibit__rail, CSS var --p)
 * Сцена рисует модель на своём фиксированном холсте в прямоугольнике stage.getBoundingClientRect()
 * (мерить в тике или на resize/scroll): появление при входе кадра, вращение по прогрессу, разнесённый вид
 * в середине, подписи частей — в ctx.layer, сборка обратно к концу. Текста от сцены не требуется.
 */
export interface ShowcaseItem {
  slug: string;
  /** <article data-exhibit> */
  el: HTMLElement;
  /** Липкий кадр на экран (.exhibit__frame) */
  frame: HTMLElement;
  /** Область модели в кадре ([data-exhibit-stage]) */
  stage: HTMLElement;
  /** Где модель: 1 — справа (текст слева), −1 — слева (текст справа); чередуется */
  side: -1 | 1;
  /** Модель: url уже с базовым путём (в превью — *.gltf.json, встроенный glTF JSON); null — файла нет (нейтральная заглушка) */
  model: { url: string; temporary: boolean } | null;
  /**
   * Прогресс «пина» 0…1: 0 — верх секции у верха окна (кадр закрепился), 1 — кадр открепляется.
   * До входа < 0 не бывает: значение зажато; для подлёта используйте enter().
   */
  progress(): number;
  /** Вход кадра снизу 0…1 (0 — верх секции у низа окна, 1 — у верха) — для появления модели до пина */
  enter(): number;
  /** Кадр хотя бы частично на экране */
  visible(): boolean;
  /** v4 (необязательно): плашка текста проекта (.exhibit__copy [data-plate]) — сцена держит модель, подписи и дрон вне её.
   *  Нет — сцена ищет [data-plate] / .exhibit__copy в frame сама. */
  copy?: HTMLElement;
  /** v4 (необязательно): короткое название проекта на текущем языке (shortTitle) — ярлык HUD-трекера модели.
   *  Нет — сцена берёт текст .exhibit__title (обрезает до 28 знаков). */
  label?(): string;
}

/** Состояние модели проекта: страница по нему прячет запасной кадр ('ready') или оставляет его ('failed'). */
export type ExhibitState = 'loading' | 'ready' | 'failed';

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
  /** Кадр витрины проекта стал видимым / ушёл с экрана (v3) */
  showcase: { slug: string; active: boolean };
  /** Пользователь нажал «Пауза анимации» / снял паузу (v3, R31). Без setPaused страница сама замораживает тики сцены. */
  motionpause: { paused: boolean };
  /**
   * v6 (R45, необязательно): то же, что SceneApi.lookAt / lookAway, событием. Точка — px окна (clientX/clientY,
   * например центр узла орбиты навыков); дрон доворачивает нос (рыскание ≤ 8°, тангаж ≤ 4°, сглаживание λ 3)
   * и камеру подвеса к точке. null — ушли: плавно обратно. В reduced motion и на «Паузе анимации» не действует.
   */
  dronelook: { x: number; y: number } | null;
  /** v7: выбранная строка перечня проектов — её модель в окне «Вид А»; null — без модели (то же, что SceneApi.showProject). */
  projectselect: { slug: string | null };
}

export interface SceneContext {
  /** Версия контракта (страница отдаёт 4; поля v3/v4 помечены и необязательны для совместимости с тестами v2/v3) */
  version: 2 | 3 | 4;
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
    /** v4 (необязательно): плашки текста, под которые дрон не должен заходить (сцена меряет их rect в тике
     *  и обходит видимые). Нет — сцена берёт document.querySelectorAll('[data-plate]'). */
    plates?: HTMLElement[];
    /**
     * v6 (R45, необязательно): станции дрона, которые задаёт раскладка страницы, по id секции. Элемент — невидимый
     * «слот» (как droneSlot героя): центр его rect — где стоит центр дрона, пока секция на своей станции; ширина —
     * размах крыла, px (навыки: центр орбит 50 % / 57,8 % коробки 1440×900, ширина 470·k — масштаб 1,3 от покоя).
     * Сцена читает rect в каждом кадре (элемент можно класть в sticky-кадр: дрон едет вместе с ним; пока кадр
     * не на экране, точка прижимается к краю окна 10 %…90 % по высоте). Обход плашек у такой станции выключен.
     * Элемент с нулевым размером (display: none — режим «список», телефон) — не действует: станция из drone.config
     * со стороной layout.droneX. Ширина < 40 px — размер из drone.config, берётся только центр.
     * Нет поля — сцена ищет document.querySelectorAll('[data-drone-station]') (значение атрибута — id секции).
     */
    droneStations?: Partial<Record<SectionId, HTMLElement>>;
    /** v7: окно «Вид А» (иначе [data-scene-view]). Есть — сцена рисует только в нём. */
    view?: HTMLElement | null;
    /** v7: блоки для высоты камеры (иначе sheets, [data-scene-block], [data-sheet-block]). */
    blocks?: Partial<Record<SceneBlockId, HTMLElement>>;
    /** v7: листы вёрстки v3.1 (hero = «Кто», contacts = подвал) — то же, что blocks, именами страницы. */
    sheets?: Partial<Record<'hero' | 'education' | 'experience' | 'projects' | 'contacts', HTMLElement>>;
  };

  /** v7: прогресс полёта страницы 0…1 по долям концепта (src/shared/flight.ts) — сцена берёт высоту из него, если есть. */
  flight?: { progress(): number };
  /** v7: выбранная строка перечня проектов (её модель — в окне «Вид А»). */
  projects?: { selected(): string | null; active?(): boolean };

  /** Витрина проектов главной (v3, R29) — в порядке на странице */
  showcase?: { items: ShowcaseItem[] };

  callouts: {
    /** <dl data-scene-callouts> внутри figure героя — всегда в DOM (a11y-v2) */
    root: HTMLElement;
    items: CalloutItem[];
    /** Сменить режим показа (классы на root) */
    setMode(mode: CalloutsMode): void;
  };

  motion: {
    /** Итог: система просит меньше движения И пользователь не нажал «Включить анимацию» (R31) */
    reduced: boolean;
    /** prefers-reduced-motion: reduce — как в системе (v3) */
    systemReduced?: boolean;
    /** Пауза анимации включена (запомненный выбор, v3) */
    paused?: boolean;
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
    /** Состояние модели проекта витрины (v3): 'ready' — страница гасит запасной кадр, 'failed' — оставляет */
    exhibit?(slug: string, state: ExhibitState): void;
    /**
     * v4 (необязательно): экранный габарит модели, px окна (getBoundingClientRect-подобный), или null — модели нет в кадре.
     * target 'drone' — дрон на крупном плане (R32): кнопку «Вернуть» ставьте вне этого прямоугольника. Сцена держит
     * дрон на крупном плане выше нижней полосы 112 px (CLOSEUP_BOTTOM_RESERVE_PX в src/scene/core/framing.ts) и ниже
     * шапки 72 px — правый нижний угол свободен. Вызывается при изменении больше чем на 2 px.
     */
    modelRect?(target: 'drone' | string, rect: { left: number; top: number; width: number; height: number } | null): void;
    /**
     * v5 (раунд 2, N2; необязательно): чей кадр в витрине — проект, модель которого сейчас владеет экраном.
     * Смена — в середине стыка проектов: модель предыдущего уже погасла (≤ gap до стыка), модель этого ещё не
     * проявилась (проявляется ПОСЛЕ стыка, ~0,02–0,3 экрана прокрутки). Плашку и HUD проекта показывайте с этого
     * события (или по `frame.dataset.showcaseTurn === 'current'`; прошедшие — 'after', будущие — 'before').
     * До первого стыка владелец — первый проект, после последнего — последний. Вызывается только при смене.
     */
    showcaseTurn?(slug: string, index: number): void;
  };
}

export interface SceneApi {
  /** Кнопка «Рассмотреть ближе» / клик по дрону: closeUpFromHero (motion B5) */
  closeUp(): void;
  /** Кнопка «Вернуть» / Esc: прервать крупный план, вернуться на станцию */
  release(): void;
  /** Освободить ресурсы (не вызывается при смене языка) */
  destroy?(): void;
  /**
   * v3, R31: кнопка «Включить анимацию» (сцена была в статичном режиме из-за reduced motion).
   * Перейти в полный режим без перезагрузки. Если метода нет (или mount вернул void), страница
   * вызывает mount() ещё раз с ctx.motion.reduced = false.
   */
  enableMotion?(): void | Promise<void>;
  /**
   * v3, R31: «Пауза анимации». paused — остановить самодвижение (облака, покачивание, автоповорот);
   * движение от прокрутки — на усмотрение сцены. Если метода нет, страница перестаёт вызывать тики
   * сцены (кадр замирает) и показывает запасные кадры витрины.
   */
  setPaused?(paused: boolean): void;
  /**
   * v6 (R45): дрон «смотрит» на экранную точку x, y (px окна): нос — рыскание ≤ 8°, тангаж ≤ 4°, λ 3; подвес камеры —
   * на точку. Действует, пока дрон в покое/полёте по прокрутке (на крупном плане — игнор). Повторный вызов —
   * новая точка (можно вызывать на каждом pointermove). То же событием 'dronelook'.
   */
  lookAt?(x: number, y: number): void;
  /** v6 (R45): снять lookAt — дрон плавно возвращается к своей позе (то же, что 'dronelook' null). */
  lookAway?(): void;
  /**
   * v6 (R45): где дрон на экране сейчас (по последнему кадру): центр x, y и размах span, px окна; null — дрона
   * нет в кадре (не загружен, телепорт, статичный режим). Для подстройки центра орбит навыков (±20 px).
   */
  droneScreen?(): { x: number; y: number; span: number } | null;
  /** v7: показать в окне «Вид А» модель проекта (строка перечня); null — без модели. */
  showProject?(slug: string | null): void;
}

export interface SceneModule {
  mount(ctx: SceneContext): SceneApi | void | Promise<SceneApi | void>;
}

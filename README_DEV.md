# Сайт-резюме v2 — README разработчика

Статический двуязычный сайт (RU/EN): Vite + TypeScript без фреймворка, пререндер HTML
в Node, контент в JSON с проверкой схемой Zod, публикация GitHub Actions → GitHub Pages.

## Где лежит код

| что | путь |
|---|---|
| Общая папка проекта (источник правды, синхронизируется) | `/mnt/project-files/site-rezume-v2` |
| Рабочая копия с `node_modules` (ставить зависимости только здесь) | `/home/user/site-v2-work` |

`node_modules`, `dist/`, `dist-preview/` и `.generated/` в общую папку **не** кладём. После правок:

```bash
cd /home/user/site-v2-work && npm run sync   # копия без node_modules, dist, .generated; docs/ и assets/ не трогает
```

Развернуть рабочую копию заново: `mkdir -p /home/user/site-v2-work && cp -r /mnt/project-files/site-rezume-v2/. /home/user/site-v2-work/ && cd /home/user/site-v2-work && npm ci`.

Требуется Node **≥ 22.18** (скрипты `.ts` запускаются напрямую, без сборки).

## Команды

| команда | что делает |
|---|---|
| `npm run dev` | dev-сервер http://localhost:5173 — те же страницы, что пререндер, рендерятся на лету |
| `npm run build` | проверка контента → шаг сцены (если есть) → JS/CSS/шрифты → постер неба, рендеры дрона (WebP), модель → HTML ru/en → sitemap/robots/404 → PDF, всё в `dist/` |
| `npm run build:preview` | одна страница `dist-preview/index.html` для артефакта claude.ai (русская главная, RU/EN внутри страницы, пути `./…`, без PDF и AVIF) + автоматическая проверка ссылок |
| `npm run check:preview` | проверить уже собранный `dist-preview/` (или `npm run check:preview -- dist`) |
| `npm run preview` | раздать `dist/` на http://localhost:4173 (без SPA-фолбэка: неизвестный адрес → 404) |
| `npm test` | тесты vitest |
| `npm run typecheck` | проверка типов (tsc) |
| `npm run check:content` | только проверка `content/` схемой |
| `npm run images` | производные фото фона в `.generated/field/` (только при `background.mode = "image"`) |
| `npm run new-project <slug>` | новый проект из `content/projects/_template` |
| `npm run sync` | синхронизация исходников в общую папку |

Базовый путь и адрес сайта (canonical, hreflang, Open Graph, sitemap):

```bash
SITE_URL=https://kenopk.github.io/<repo> npm run build   # BASE_PATH выводится из пути: /<repo>/
BASE_PATH=/cv/ SITE_URL=https://example.com npm run build # явный BASE_PATH главнее
```

Для `preview` задайте те же переменные, иначе сайт ищется в корне. В GitHub Actions
`SITE_URL` берётся из `actions/configure-pages`.

## Как устроено

```
content/*.json ──► scripts/lib/content-fs.ts ──► src/content (Zod: schema.ts, validate.ts, projects.ts, content.ts)
                                                   │ ошибка → «файл: поле — причина», сборка падает
                                                   ▼
     src/render/pages.ts (HTML-строки) + dictionary.ts (словарь ru/en) + icons.ts (стрелки SVG)
         │ dist/{ru,en}/…/index.html, index.html, 404.html, sitemap.xml, robots.txt  (scripts/lib/site-build.ts)
         │ в каждую страницу встроен <script id="site-data">: словарь обоих языков, drone.config, фон, строки лога
         ▼
src/main.ts (клиент) ─ client/i18n.ts + lang-transition.ts — язык без перезагрузки (пословная смена)
                     ─ client/scroll.ts — Lenis на gsap.ticker, якоря, сигнал «прерывания» для сцены
                     ─ client/preloader.ts — лог UART по реальным событиям загрузки
                     ─ client/reveal.ts — «набегающий поток» (SplitText), плашки со своего края
                     ─ client/pointer.ts, nav.ts, disclosure.ts, drone-ui.ts
                     ─ client/showcase.ts — витрина проектов: прогресс секций (--p), состояние моделей
                     ─ client/motion-prefs.ts — «Включить анимацию» / «Пауза анимации» (R31)
                     ─ ленивая сцена src/scene/index.ts по контракту client/scene-contract.ts
```

**Слои страницы (v3 + R24/R25).** `.sky` — фиксированный фон: постер неба `<img data-sky-poster>`
(или CSS-градиент `#2A63D6 → #6F9BEA → #B9D0F5`, если постера нет) и `[data-scene-mount]` для холста.
Поверх — прозрачная страница: секции на плашках `.plate` (полупрозрачные `rgb(245 248 255 / .58)` +
`backdrop-filter: blur(22px) saturate(1.45)`, скос 12° псевдоэлементом, кромка 3 px `#FF4F00`; без
поддержки размытия α = 0,78; `prefers-reduced-transparency` — 0,92; `forced-colors` — Canvas).
Шрифт Commissioner (variable, ось наклона: `font-style: oblique 12deg`), PT Mono — только прелоадер;
шрифты подключает CSS (`src/styles/main.css`), Vite кладёт их в `static/` с хешем, сборка делает preload.
Стороны текста/дрона по секциям — `src/shared/layout.ts` (R9, UX scroll-scenario-v2 разд. 4).
**Не анимировать opacity у предков элементов с `backdrop-filter`** — размытие пропадёт до конца
анимации (backdrop root); плашки двигаются только `transform`.

- **Пререндер (R2)**: весь текст есть в HTML без JS. Контент читается с диска в одном месте —
  `scripts/lib/content-fs.ts` (сборка, dev-сервер, PDF). Клиент получает уже проверенные данные во встроенном JSON.
- **Язык (R3)**: `src/client/i18n.ts` подменяет тексты по `data-i18n`, `data-i18n-attr`, `data-route`,
  `data-abs-route`, `data-href-tpl` (см. шапку `src/render/pages.ts`), меняет адрес `history.pushState`
  (в превью — нет), `lang`, `title`, canonical/og, запоминает выбор (`localStorage.lang`) и шлёт на `document`
  событие **`langchange`** (`detail: {lang, previous}`). Анимация — опция `transition` (`lang-transition.ts`):
  уход слов 0,24 с → подмена на 0,36 с с возвратом прокрутки к якорю (без скачка) → влёт слов 0,48 с.
- **Корень `/`**: встроенный скрипт выбирает язык (запомненный → язык браузера; uk/be/kk → ru; иначе en).
- **Движение**: один цикл кадров `gsap.ticker` (Lenis `autoRaf: false`, сцена — `ctx.ticker`); кривые —
  `src/client/motion/eases.ts` (копия `motion-tokens.json → curves`, сверка — `tests/motion-tokens.test.ts`);
  `prefers-reduced-motion` — без Lenis, SplitText и сдвигов, только fade 0,24 с; скрытая вкладка — `ticker.sleep()`.
- **Прелоадер**: строки `content/site.json → preloader.lines` (тексты копирайтера), события — шрифты,
  постер, проекты, прокрутка + от сцены `webgl`/`model_start`/`model`/`model_fail`/`light` и прогресс модели.
  Минимум 1,2 с, передача не позже 3,2 с, повторный заход ≤ 0,5 с, пропуск кликом/клавишей/кнопкой.
  Раунд 2 (АД п. 5): прелоадер прозрачный — под ним сразу небо (постер/сцена) и имя; лог — HUD-панель 7 строк в левом
  нижнем углу (старые строки уходят вверх под маску), по передаче уезжает влево (только transform). Пока
  `html.is-loading`, фон плашки героя, фон шапки и навигация стоят в исходной позиции входа (`heroEntrance`).
- **Сцена**: `src/scene/index.ts` (зона разработчика сцены) экспортирует `mount(ctx: SceneContext): SceneApi` —
  контракт v2 в `src/client/scene-contract.ts` (холст, слой выносок, DOM выносок, раскладка, ticker, прокрутка,
  события, отчёты в прелоадер, состояние хореографии). Без сцены (или при `state('failed')`) — статичные рендеры
  дрона `assets/models/renders/vtol-{hero,close}.png` → WebP при сборке и статичный список характеристик.
  Шаг сборки сцены (если нужен): `scripts/scene/build.ts` с `export default async (root) => {}`.
- **Фон**: `content/site.json → background`: `{"mode": "procedural", "poster", "note"}` (сейчас) или
  `{"mode": "image", "src", "author", "owner", "title", "license"}` — тогда сборка делает производные фото.
  Постер: `assets/images/sky/sky-<w>.webp` или `sky-<w>x<h>.webp` (как пишет `scripts/scene/render-fallback.mjs`);
  горизонтальные — srcset, вертикальный — для портретной ориентации. Нет файлов — градиент.
- **Бандлы** — `dist/static/`, файлы сайта — `dist/assets/{models,images/sky}/`. В `dist` не попадают
  `assets/models/archive/` и исходные PNG-рендеры (3Д-ФС1/2), фото Bliss и шрифты v2.

## Витрина проектов на главной (R29–R31)

Раздел «Проекты» = заголовок → по секции-«пину» на каждый `featured`-проект → компактный индекс «Все проекты»
(все 11, без описаний; на полной сборке заголовок индекса — ссылка на страницу проектов).

```
<article class="exhibit exhibit--text-left|right" id="project-<slug>" data-exhibit="<slug>" data-side="1|-1" data-still="hero|exploded|action"
         data-model-state="pending|missing|none → loading|ready|failed">   высота var(--exhibit-h) svh
  <div class="exhibit__frame">                position: sticky; top: 0; height: 100svh
    <div data-exhibit-stage aria-hidden>      область модели напротив текста; внутри img render-hero/exploded/action (lazy, с размерами)
    <div class="exhibit__copy"> плашка: h3 = shortTitle (Commissioner 12°), полное название мелко, одна строка-суть,
                                статус-огонь + теги, «Репозиторий ↗» (несколько ссылок — по кнопке; нет — «Репозиторий скоро»),
                                «Модель временная», шкала прогресса .exhibit__rail (scaleX(var(--p)))
```

- Высота пина и перекрытие соседних секций — токены `SHOWCASE_LAYOUT` / `SHOWCASE_WIDE_QUERY` в `src/shared/layout.ts`
  (раунд 1, R33; раунд 2, N2): wide (≥ 768 px, альбом) — 180 svh, наезд следующей секции 33 svh ≈ 300 px (было 63;
  шаг 147 svh, пин те же 80 svh), «Все проекты» не наезжает
  (С-ФС19: 24 → 0 svh — въезжает после пина последнего проекта); stacked (телефон, портрет) — 117 svh без наезда. Пререндер кладёт их переменными на `section.showcase`,
  CSS выбирает набор (`--exhibit-h`, `--exhibit-overlap`); сверка CSS ↔ токены — `tests/showcase-layout.test.ts`.
  Наезжающие секции `pointer-events: none`, кликабельна только плашка.
- **Одна плашка на экране (раунд 2, N2/N7)**: `showcase.ts → plateFocus()` ставит секции `data-plate-state = on | off`
  (только wide): плашка проекта стоит от стыка с предыдущим + `PLATE_GAP` (5 % окна) до стыка со следующим − `PLATE_GAP`
  (стык — та же формула, что `showcaseJoints` сцены); первая — после того как заголовок «Проекты» поднялся выше 22 % окна
  (`HEAD_CLEAR`), последняя уходит за `PLATE_GAP` до конца своего пина или когда «Все проекты» выше 85 % (`INDEX_ENTER`), что раньше. Сцена сообщает «чей кадр»
  (`report.showcaseTurn`, контракт v5) — плашка стоит, только когда сцена и прокрутка согласны. Ушедшая плашка — за
  своим краем (`transform`, 0,42 с; вход 0,56 с), фокус клавиатуры возвращает её (`:focus-within`).
- Шов fact70 → «Проекты» (B13): отступы на стыке 0, заголовок раздела сращён с плашкой fact70 (скос от верхнего угла,
  кромки продолжают одна другую; сдвиг плашки по прокрутке у заголовка отключён).
- R35: wide — плашка `min(max(30vw, 360px), 600px)`, модель в зоне 54vw; кегль заголовка считается от ширины плашки
  (длинная строка 2-строчного короткого названия ≈ 7,4 em). Крупно — `project.json → shortTitle` (необязательно; только
  слова из `title` того же языка — проверяет сборка), мелко — подзаголовок без повтора (N8, `titleSubOf`):
  `project.json → subtitle`, иначе продолжение полного названия после короткого (≥ 2 слов), иначе пусто. Строка-суть
  на wide — целиком, без обрезки многоточием. Прогресс проекта —
  тонкая полоса внутри плашки.
- `src/client/showcase.ts`: ScrollTrigger на каждую секцию → `--p` (0…1) и `data-still` = `hero | exploded | action`
  (запасные кадры, `stillView()`), события видимости; сцене — `ctx.showcase.items[]` с `copy` (плашка) и `label()`
  (короткое название на текущем языке) — контракт v4.
- Запасные кадры по шкале витрины сцены (раунд 2, С-ФС12; `docs/scene/showcase.md`): разнесённый — пин 0,2…0,55
  (`STILL_EXPLODED`), кадр действия `render-action` — с 0,6 (`STILL_ACTION_AT`, есть у fingerprint-login, card-access,
  esp32-drivers), иначе общий вид. Кадра нет в разметке — он не выбирается. `project.json → model.renders.action` —
  необязательно (по умолчанию `render-action.png` рядом с моделью; нет файла — молча пропускается).
- Модель рисует сцена на своём холсте в прямоугольнике `stage`; когда сообщит `ctx.report.exhibit(slug, 'ready')`,
  запасные кадры гаснут. Без сцены, без WebGL, при reduced motion или «паузе» без `setPaused` — кадры остаются.
  N6 (раунд 2): в разметке у кадров нет `src` — адрес в `data-src` (без JS — общий вид в `<noscript>`); `src` ставит
  `armStills()`: сцена сказала `exhibit(slug, 'failed')`, сцены нет / отказ `mount` / заморозка (`useStills()`), у проекта
  нет модели, или модель не встала за 5 с на экране (`STILL_WAIT_MS`). При работающей сцене ≈ 1 МБ не грузится.
  `check:preview` проверяет и `data-src`.
- Модели и рендеры: `project.json → model` (см. `content/projects/_template/README.md`); сборка —
  `scripts/lib/project-media.ts` (нет файла — предупреждение, не ошибка; PNG → WebP 1200 px).
- Строка-суть: `project.json → lead` или первое предложение `summary` (ключ словаря `project.<slug>.lead`).
- **Движение (R31)**: при `prefers-reduced-motion` сайт статичен, но внизу слева кнопка «Включить анимацию»
  (`localStorage motion.enabled`; сцена: `api.enableMotion()` или повторный `mount()` с `reduced: false`;
  классы `html.motion-enabled` / `html.motion-reduced` ставит ещё встроенный скрипт в `<head>`).
  Иначе — «Пауза анимации» (`motion.paused`, `aria-pressed`): `html.motion-paused` останавливает CSS-анимации,
  сцене — событие `motionpause` и `api.setPaused()`; если метода нет, страница перестаёт вызывать её тики.
- Кнопки героя (раунд 1): «Рассмотреть ближе / Вернуть» — правый нижний угол первого экрана (≥ 1024) или справа под
  дроном (телефон); гаснут визуально после 15 % прокрутки героя (`HERO_AWAY_AT`, остаются для клавиатуры и диктора).
  «Модель временная» при работающей сцене — только для диктора (видимую подпись даёт HUD-ярлык сцены), без сцены — видна.
  Кнопка паузы: подпись «Пауза анимации» ↔ «Продолжить анимацию» (`ui.motionResume`) и `aria-pressed`.
- **Крупный план дрона (раунд 2, R32)**:
  - С-ФС10: `report.state('closeup')` → `.hero.is-drone-closeup` (`drone-ui.ts`): имя, роль, дымка, тело и фон плашки героя
    гаснут opacity + `translate` у самих элементов (у предков с `backdrop-filter` opacity не трогаем), блок имени после
    угасания — `visibility: hidden` (сцена по нему перестаёт обходить имя). `returning` / `rest` — возвращаются. Раскладка не двигается.
  - С-ФС11: «Вернуть» на крупном плане — `position: fixed` в нижней полосе 112 px справа (`right: max(5vw, margin)`,
    `bottom: 32px`); фигура `.drone` на это время поднимается над плашками. По `report.modelRect('drone', rect | null)`
    `drone-ui.setModelRect()` считает `closeupButtonBottom()`: если габарит дрона задевает кнопку — `--closeup-bottom`
    (не ниже 8 px). Подпись `.drone__caption` держит `min-height: 44px` — на телефоне уход кнопки не сдвигает поток.
  - С-ФС16 (CLS): выноски в режиме `hidden` имеют ту же геометрию, что в `live` (корень `fixed; inset: 0`, бирки
    `absolute` в (0, 0), `opacity: 0` — диктору доступны); смена `hidden ↔ live` ничего не перемещает, только `.is-on`
    и `transform` от сцены. В потоке — только `static` (reduced motion / без WebGL) и без JS.
  - `ctx.layout.plates` — все `[data-plate]` страницы (дрон их обходит); `ctx.version = 4`.
- `.exhibit__rail` (С-ФС13) — только внутри плашки проекта (раунд 1), отдельной линии в небе нет.
- Горизонтальной прокрутки нет: `overflow-x: clip` на `html` (иначе overflow body уходит на окно), `main`, `.hero`, шапке.
- Навыки — теги (части строки значения по «,» и «;», только если на обоих языках их поровну), обязанности — строки.

## Превью для владельца (артефакт claude.ai)

```bash
npm run build:preview      # → dist-preview/, в конце — проверка «все ссылки относительные и файлы на месте»
```

Ограничения песочницы claude.ai учтены: только свои файлы по относительным путям (`./static/…`, `./assets/…`),
без внешних запросов (внешние — только ссылки-переходы на github.com, gitflic.ru, t.me и mailto), без AVIF,
без загрузок (PDF в превью нет), без service worker, адрес не меняется (`pushState` не вызывается). Все проекты —
компактный индекс на главной, «Авторы и лицензии» — панель в подвале. **Модели** (дрон и витрина): артефакт не
отдаёт `.glb`, поэтому превью-сборка пишет их как `*.gltf.json` (glTF JSON с буферами в data:URI, `scripts/lib/gltf.ts`)
и сама подставляет эти пути в site-data; `.glb` в `dist-preview` не копируются. Проверка превью смотрит и модели из site-data. Публиковать папку `dist-preview/` целиком
(index.html + static/ + assets/ + favicon.svg).

## Добавить проект

```bash
npm run new-project my-board          # slug: латиница, цифры, дефис
# заполнить content/projects/my-board/project.json (описание полей — content/projects/_template/README.md)
npm run check:content                 # покажет «файл: поле — причина», если что-то не так
git add content/projects/my-board && git commit -m "Проект my-board" && git push
```

Код править не нужно: сборка сама находит все папки в `content/projects` (папки с `_` пропускает)
и сортирует по `order`. Одна ссылка `repo` — строка открывает её в новой вкладке; несколько ссылок —
кнопка раскрывает список; без `repo` — строка не кликабельна, метка «репозиторий скоро».

## Фон

Сейчас фон — процедурная WebGL-сцена неба (R25, зона сцены). Вернуть фото: в `content/site.json`
`"background": {"mode": "image", "src": "assets/images/<файл>.jpg", "author", "owner", "title", "license": {ru, en}}` —
сборка сделает AVIF/WebP/JPEG ширин 768…3840 (не больше исходника; в превью — без AVIF), сцена прочитает `mode`.

## Поля секций (content/site.json → sections[])

`title`, `body[]`, `items[]` + (Ф8) `org` — организация над записями, `groups[] {label, value}` — навыки,
`entries[] {title, period|null, items[]}` — должности и учёба, `anchors[] {label, project}` — якоря на строки
проектов главной (проверяется, что проект featured). Год проекта не выводится, если `year = null` (R14).
Значение выноски без `value` — `ui.calloutPending` по языку («[УТОЧНИТЬ]» / «[TBC]»), для диктора — `ui.calloutPendingSr`.

## Заменить модель дрона

1. Положить GLB в `assets/models/` (например `assets/models/drone.glb`).
2. В `content/drone.config.json` указать `model.src`, `scale`, `rotation`, `position`, при наличии —
   `model.credit {author, license, url}`; позиции по секциям `sections[] {id, side, position,
   rotation, cameraOffset}` (id — из `site.json → sections`); выноски `callouts[]` (до 6; `value`
   без `source` не пропустит схема); `temporary: false`, когда модель перестанет быть временной.
3. `npm run check:content`. Код не трогаем.

## PDF-резюме

`dist/resume-ru.pdf`, `dist/resume-en.pdf` — PDF в стиле сайта (R39, дизайнер): `scripts/resume/resume.ts`,
вызывается из `scripts/lib/site-build.ts` только в полной сборке (`--preview` — без PDF). Отдельно:
`node scripts/resume/build-resume.ts [outDir] [siteUrl]` → `dist-resume/`. Шрифт: Commissioner 300/400/500/600 из npm
`@expo-google-fonts/commissioner` (встраивается подмножеством с ToUnicode); системных пакетов не нужно.
Портрет владельца — готовый `assets/images/owner/portrait.png`, **только в PDF** (в `dist/assets` и на страницах его нет);
`scripts/resume/cutout_portrait.py` (python) запускать вручную лишь при замене фото — сборка и CI его не вызывают.
Состав проектов — константа `FEATURED` в `resume.ts`; 2 страницы, при переполнении генератор падает с ошибкой.
Опыт и навыки в PDF — из структурированных полей `org`, `groups`, `entries` (Ф8).

## Публикация

`.github/workflows/deploy.yml`: push в `main` → `npm ci`, тесты, типы, сборка →
`actions/upload-pages-artifact` → `actions/deploy-pages`. В репозитории: Settings → Pages →
Source: GitHub Actions. Репозиторий создаёт и пушит только владелец.

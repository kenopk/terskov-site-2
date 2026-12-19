# Сайт-резюме Александра Терскова

Инструкция для владельца: как добавить проект, заменить модели, пересобрать PDF и опубликовать сайт.
Подробности для разработчика (архитектура, контракт сцены, витрина, превью) — в [README_DEV.md](README_DEV.md).

## 1. Что это и где живёт

Статический двуязычный сайт (RU/EN) с WebGL-сценой: небо, временная модель дрона, витрина проектов с 3D-моделями.
Весь текст лежит в HTML и без JS; без WebGL показываются статичные кадры.

| что | адрес |
|---|---|
| сайт | https://kenopk.github.io/terskov-site-2/ — корень сам выбирает язык (запомненный → язык браузера) |
| русская / английская версия | `/ru/`, `/en/` |
| все проекты | `/ru/projects/`, `/en/projects/` |
| авторы и лицензии | `/ru/credits/`, `/en/credits/` |
| PDF-резюме | `/resume-ru.pdf`, `/resume-en.pdf` (собираются вместе с сайтом) |
| репозиторий | https://github.com/kenopk/terskov-site-2 |

## 2. Как устроено

```
content/
  site.json               тексты сайта ru/en, секции, контакты, фон, строки прелоадера, подписи интерфейса
  drone.config.json       модель дрона, её положение по секциям, выноски-характеристики
  projects/<slug>/        project.json одного проекта (_template — шаблон, папки с «_» пропускаются)
assets/
  models/drone.glb        модель дрона (временная); renders/vtol-*.png — статичные кадры дрона
  models/projects/<slug>/ model.glb + render-hero/exploded/action.png проектов
  images/sky/             постеры неба для режима без WebGL; owner/portrait.png — фото только для PDF
  fonts/                  Commissioner, PT Mono и тексты их лицензий OFL
src/                      content (схема Zod), render (HTML), client (прокрутка, язык), scene (WebGL), styles
scripts/                  build.ts, check-content.ts, new-project.ts, model/ (сборка и рендер моделей), resume/ (PDF)
tests/                    тесты vitest
.github/workflows/deploy.yml   сборка и публикация на GitHub Pages
```

Слои, по порядку сборки:

1. **Контент** — `content/*.json`. Проверяется схемой (`src/content/schema.ts`); ошибка выводится как
   «файл: поле — причина», сборка останавливается.
2. **Сборка** — `npm run build`: проверка контента → постеры неба (только если изменились пресеты) →
   JS/CSS/шрифты → рендеры дрона и проектов в WebP → HTML ru/en → sitemap, robots, 404 → лицензии → PDF. Всё в `dist/`.
3. **Страницы** — готовый HTML (`src/render/pages.ts`); язык переключается без перезагрузки (`src/client/i18n.ts`).
4. **Сцена** — `src/scene/` грузится лениво поверх страницы: небо, дрон, модели витрины. Не загрузилась —
   остаются статичные кадры.

## 3. Добавить проект

```bash
npm run new-project my-board          # slug: a-z, 0-9, одиночные дефисы
```

Скопируется `content/projects/_template` в `content/projects/my-board/`. Заполнить `project.json`
(полное описание — `content/projects/_template/README.md`):

| поле | коротко |
|---|---|
| `title`, `summary` | `{ru, en}`; `summary` до 160 символов. В шаблоне стоит `[ТЕКСТ]` — заменить |
| `shortTitle`, `subtitle`, `lead` | необязательно: короткое название для витрины (только слова из `title`), строка под ним, строка-суть (до 90 символов) |
| `year` | число или `null` (тогда год не выводится) |
| `status` | `idea` / `in-progress` / `done` |
| `tags` | `["C", "ESP32"]`, не переводятся |
| `links` | `[{label:{ru,en}, url, kind}]`, `kind`: `repo` / `demo` / `docs`, только `https://` |
| `order` | меньше — выше в списке |
| `featured` | `true` — проект на главной, в витрине с 3D-моделью |
| `model` | `{src, temporary, renders?}`, только для `featured: true` |
| `todo` | служебные пометки, на сайт не выводятся |

Ссылки: одна `repo` — строка открывает её; несколько — кнопка со списком; ни одной — метка «репозиторий скоро».

**Модель и рендеры.** `model.src` — `.glb` или `.gltf`:

- путь, начинающийся с `assets/`, — от корня сайта (так лежат текущие: `assets/models/projects/<slug>/model.glb`);
- любой другой — относительно папки проекта (`content/projects/<slug>/model.glb`).

Запасные кадры (без WebGL и при reduced motion) — `render-hero.png`, `render-exploded.png`, необязательный
`render-action.png` рядом с моделью или пути в `model.renders`. Сборка делает из них WebP 1200 px.

**Если модели нет**, сборка не падает, а пишет предупреждение
`! content/projects/<slug>/project.json: поле model.src — нет файла …`; на сайте будет запасной кадр, если есть
`render-hero.png`, иначе нейтральная заглушка.

Проверка и публикация:

```bash
npm run check:content                 # только схема content/
npm test                              # тесты
npm run typecheck                     # типы
git add content/projects/my-board assets/models/projects/my-board
git commit -m "Проект my-board"
git push                              # push в main → GitHub Actions собирает и публикует
```

Отдельной команды `npm run check` нет — используйте `check:content`. Код править не нужно: сборка сама находит
все папки в `content/projects`.

Проекты PDF-резюме заданы отдельно — константа `FEATURED` в `scripts/resume/resume.ts` (см. раздел 6).

## 4. Заменить временные модели на настоящие

Все модели сейчас процедурные (строятся скриптами `scripts/model/`), с пометкой «Модель временная».
Формат — glTF 2.0 (`.glb`), материалы PBR metallic-roughness. Описание моделей: `docs/3d/README.md` (дрон)
и `docs/3d/projects.md` (проекты) в общей папке проекта.

### Модель проекта

1. Экспорт из EasyEDA или КОМПАС-3D (STEP/OBJ) → конвертация в GLB (например, Blender, экспорт glTF 2.0, галочка «+Y Up»).
2. Оси: +Y вверх, лицевой край (USB, разъёмы) к +Z. Масштаб и центр не важны: сцена сама центрирует модель
   и нормирует её по габариту (`src/scene/webgl/showcase.ts → install`).
3. Разнесённый вид работает, только если детали — отдельные узлы. Свойства узлов (`extras`, в Blender —
   Custom Properties с включённым «Include → Custom Properties» при экспорте):

   | где | поле | что |
   |---|---|---|
   | деталь | `explode: [dx, dy, dz]` | смещение в разнесённом виде, в единицах модели, в координатах корня |
   | деталь | `order` | очередь разлёта: 1 — первой, 0 — не двигается |
   | деталь | `layer` | `base` / `components` / `connectors` / `extras` |
   | `anchor_*` | пустой узел, ребёнок детали | точка подписи; `extras.label = {ru, en}` или строка; `extras.follows` — имя детали |
   | корень | `temporary`, `view: {yaw, elev}` | пометка «временная», лучший ракурс в градусах |
   | деталь | `action` | «действие устройства»: `approach` / `rotate` / `press` (поля — в `docs/3d/projects.md`) |

   Ни одного `explode` нет — разлёт автоматический (дочерние узлы корня раздвигаются от центра).
   Одна сплошная сетка — будет только вращение.
4. Вес: процедурные модели собраны в пределах 600 КБ (`validate-projects.mjs`); для настоящей модели ориентир —
   до 2–3 МБ. Уменьшить — Decimate в Blender, удалить невидимые внутренности.
5. Сжатие meshopt (в проекте скрипта нет, запуск через npx):

   ```bash
   npx gltfpack -i in.glb -o out.glb -cc -kn -ke   # -kn сохраняет имена узлов, -ke — extras
   ```

   Без `-kn -ke` пропадут разлёт и подписи. Сайт читает `EXT_meshopt_compression` сам
   (`src/scene/webgl/load-model.ts` подключает декодер лениво).
6. Подмена: положить файл в `assets/models/projects/<slug>/model.glb` (или указать новый `model.src`),
   поставить `"temporary": false`.
7. Перерисовать запасные кадры (скрипт читает только `assets/models/projects/<slug>/model.glb`):

   ```bash
   node scripts/model/render-studio.mjs <slug>       # → render-hero/exploded/action.png рядом с моделью
   node scripts/model/inspect-glb.mjs assets/models/projects/<slug>/model.glb   # дерево, треугольники, габариты
   ```

### Модель дрона

1. Положить GLB в `assets/models/`, указать путь в `content/drone.config.json → model.src`.
2. Ориентация: +Y вверх, нос к +Z; иначе `model.rotation` (радианы). Масштаб: удобно размах ≈ 1 и центр
   в начале координат; иначе `model.scale` (число или `[x, y, z]`) и `model.position`.
   Сцена дрона модель не нормирует.
3. Узлы, которые ищет сцена по имени (`src/scene/webgl/drone.ts`); нет узла — эта часть просто не двигается:

   | узел | что |
   |---|---|
   | `lift_prop_FL/FR/RL/RR` | подъёмные винты, ось вращения локальная +Y, начало на оси мотора; `extras.spin`: `cw` / `ccw` |
   | `pusher_prop` | толкающий винт, ось локальная +Z |
   | `anchor_camera`, `anchor_wing`, `anchor_lift_motor`, `anchor_pusher`, `anchor_gnss`, `anchor_wiring` | пустые узлы выносок |
   | материал `accent` | перекрашивается цветом из токенов (необязательно) |

4. Лимиты: GLB ≤ 3 МБ (лучше ≤ 1,5 МБ), ориентир ≤ 150 тыс. треугольников. Сейчас 1,68 МБ, 112 тыс.
5. Сжатие: meshopt для временного дрона не используется — квантование переписывало трансформы узлов и сдвигало
   оси винтов. Если сжимаете свою модель, сравните узлы до и после:

   ```bash
   node scripts/model/inspect-glb.mjs assets/models/<имя>.glb   # для чужой модели перечислит отсутствующие узлы и вернёт код 1 — файл может быть исправен
   node scripts/model/compare-glb.mjs a.glb b.glb               # узлы и габариты двух GLB
   ```

6. В `drone.config.json`: `"temporary": false`; `model.credit {author, license, url}` — если модель чужая.
7. **Характеристики** вместо заглушки «данные скоро» — массив `callouts` в `content/drone.config.json` (до 6):

   ```json
   { "label": {"ru": "Крыло", "en": "Wing"},
     "value": {"ru": "…", "en": "…"},
     "anchor": "anchor_wing",
     "source": "https://… или текст" }
   ```

   `anchor` — имя узла или координаты `[x, y, z]`. `value` без `source` схема не пропустит.
   Пока `value: null`, сайт пишет заглушку «данные скоро» / «specs soon».
8. Перерисовать статичные кадры дрона (сайт использует `vtol-hero.png` и `vtol-close.png`; ракурсы настроены
   под размах ≈ 1):

   ```bash
   GLB=assets/models/<имя>.glb node scripts/model/render-drone.mjs   # → assets/models/renders/vtol-*.png
   ```

9. `npm run check:content`, код не трогаем.

## 5. Фон

**Процедурный** (сейчас: `content/site.json → background.mode = "procedural"`) — шейдер неба. Время суток и цвета
по секциям — `src/scene/sky/presets.ts`, объект `SKY_PRESETS` (ключи `hero`, `fact70`, `projects`, `skills`,
`experience`, `education`, `contacts`):

| параметр | что |
|---|---|
| `sunAzDeg`, `sunElDeg` | азимут солнца (минус — влево) и высота над горизонтом, ° |
| `zenith`, `sky`, `horizon`, `horizonSun` | цвета неба сверху вниз и горизонт в стороне солнца (sRGB hex) |
| `sunGlow`, `sunDisc`, `sunIntensity` | ореол, диск, яркость ореола |
| `cloudLit`, `cloudShade`, `cloudDeep` | освещённые облака, тень, просветы |
| `cover`, `cirrus`, `stars` | покрытие облаками, перистые, звёзды (0…1) |
| `droneSun`, `droneAmbient` | свет на дрон |

**Постеры для статики** (без WebGL и до загрузки сцены): `assets/images/sky/sky-1920.webp`, `sky-1280.webp`,
`sky-390x844.webp` (+ `.jpg`). Их рисует CPU-копия шейдера по пресету `hero`. Сборка перерисует их сама, если
изменились `presets.ts`, `sky-model.ts`, `noise.ts` или `render-fallback.mjs` (хеш в `assets/images/sky/sky.hash`).
Вручную:

```bash
node scripts/scene/render-fallback.mjs                                              # все размеры, пресет hero
node scripts/scene/render-fallback.mjs --all-presets --sizes=640x360 --out=/tmp/sky # посмотреть все секции
```

**Фото вместо шейдера**: `"background": {"mode": "image", "src": "assets/images/<файл>.jpg", "author", "owner",
"title", "license": {ru, en}}` — сборка сделает AVIF/WebP/JPEG (подробно — README_DEV.md, раздел «Фон»).

## 6. PDF-резюме

Собирается в полной сборке (`npm run build`) → `dist/resume-ru.pdf`, `dist/resume-en.pdf`. Отдельно:

```bash
node scripts/resume/build-resume.ts                          # → dist-resume/, адрес сайта https://kenopk.github.io/terskov-site-2/
node scripts/resume/build-resume.ts out https://example.com/ # своя папка и адрес
```

- Тексты — из `content/site.json` и `project.json`; опыт и навыки — из полей `org`, `groups`, `entries`.
- Проекты — константа `FEATURED` в `scripts/resume/resume.ts`, картинки — их `render-hero.png`.
- Две страницы; при переполнении генератор падает с ошибкой.
- Фото — готовый `assets/images/owner/portrait.png` (только в PDF, на страницы сайта не попадает).
  При замене фото вырезать фон вручную (нужны python3, numpy, Pillow; сборка и CI его не вызывают;
  координаты кадра `BOX` в скрипте подобраны под прежний снимок):

  ```bash
  python3 -I scripts/resume/cutout_portrait.py <снимок.png> <папка>
  ```

## 7. Локальный запуск и сборка

Нужен Node ≥ 22.18 (скрипты `.ts` запускаются без сборки).

```bash
npm ci                  # зависимости
npm run dev             # http://localhost:5173, страницы рендерятся на лету
npm run build           # полная сборка в dist/
npm run preview         # раздать dist/ на http://localhost:4173
npm test                # тесты
npm run typecheck       # типы
npm run build:preview   # одна страница dist-preview/ для превью в claude.ai (без PDF)
```

Сборка с адресом сайта (canonical, hreflang, Open Graph, sitemap, ссылки в PDF); для `preview` задайте те же переменные:

```bash
SITE_URL=https://kenopk.github.io/terskov-site-2 npm run build    # BASE_PATH = /terskov-site-2/ из пути
BASE_PATH=/cv/ SITE_URL=https://example.com npm run build           # явный BASE_PATH главнее
```

## 8. Публикация

`.github/workflows/deploy.yml`: push в `main` (или ручной запуск) → `npm ci` → `npm test` → `npm run typecheck` →
`npm run build` → `actions/upload-pages-artifact` (папка `dist`) → `actions/deploy-pages`.
`SITE_URL` берётся из `actions/configure-pages` (`base_url`), `BASE_PATH` выводится из него (`scripts/lib/config.ts`).
В репозитории: Settings → Pages → Source: GitHub Actions.

**Свой домен.** Код уже поддерживает: при адресе без пути `BASE_PATH` становится `/`. Что сделать:

1. Settings → Pages → Custom domain — указать домен; у регистратора — DNS-записи по инструкции GitHub Pages.
2. Файл `CNAME` в репозитории не нужен: при публикации через GitHub Actions домен задаётся в настройках,
   и `configure-pages` отдаёт его в `base_url`, то есть в `SITE_URL`. Менять workflow не нужно.
3. Поменять адрес по умолчанию в `scripts/resume/build-resume.ts` (используется только при отдельной сборке PDF).

## 9. Лицензии

Тексты лицензий попадают в сборку: `dist/licenses/third-party.md` (пишет Vite, `build.license` в `vite.config.ts`;
лицензию декодера meshoptimizer дописывает сборка) и `dist/licenses/OFL-*.txt`. В начале каждого JS-чанка с этими пакетами —
короткое уведомление о правах (`scripts/lib/license-banner.ts`). Страница на сайте — «Авторы и лицензии».

| компонент | лицензия | где текст |
|---|---|---|
| three 0.187.0 | MIT | `dist/licenses/third-party.md` |
| декодер meshoptimizer (из пакета three) | MIT | `dist/licenses/third-party.md` |
| gsap 3.15.1 (+ ScrollTrigger, SplitText, CustomEase) | GSAP Standard “No Charge” License | https://gsap.com/standard-license (ссылка в `third-party.md`) |
| lenis 1.3.32 | MIT | `dist/licenses/third-party.md` |
| шрифт Commissioner (сайт и PDF) | OFL 1.1 | `assets/fonts/OFL-Commissioner.txt` → `dist/licenses/` |
| шрифт PT Mono (прелоадер, HUD) | OFL 1.1, зарезервированные имена ParaType | `assets/fonts/OFL-PT-Mono.txt` → `dist/licenses/` |
| фон-шейдер, постеры неба, модели дрона и проектов, рендеры | собственные | — |
| портрет | собственное фото | только в PDF |
| инструменты сборки (vite, typescript, vitest, happy-dom, zod, sharp, pdfkit) | MIT / Apache-2.0 | в `dist/` не попадают; сводка — `docs/licenses.md` |

## 10. Что осталось уточнить

Заглушка «данные скоро» / «specs soon» в `content/` одна — `site.json → ui.calloutPending`. Сайт подставляет её во все
выноски дрона с `value: null`. Сейчас это все 6 выносок `content/drone.config.json → callouts`:

| выноска (`label.ru`) | `anchor` | что вписать в `value` + `source` |
|---|---|---|
| Камера на подвесе | `anchor_camera` | модель или параметры камеры |
| Крыло | `anchor_wing` | размах, площадь или материал |
| Подъёмные моторы | `anchor_lift_motor` | модель мотора, KV, тяга |
| Толкающий винт | `anchor_pusher` | диаметр и шаг винта, мотор |
| Антенна ГНСС | `anchor_gnss` | модуль ГНСС / системы |
| Проводка | `anchor_wiring` | сечение, разъёмы, напряжение питания |

Только реальные данные; `source` обязателен (ссылка `https://…` или текст). Названия выносок можно поменять под
настоящий дрон.

Прочие незаполненные поля (на сайте не показываются как заглушка, но ждут данных):

- `year: null` у всех 11 проектов — год не выводится;
- нет ссылки `repo` («репозиторий скоро»): `bsync-firmware`, `esp32-imu-driver`, `flight-controller`,
  `pcb-business-card`, `rfid-watch-strap`, `soldering-guide`, `ter-1`;
- `temporary: true` у дрона и у 7 моделей проектов — заменить моделями (раздел 4);
- `site.json → ogImage: null` — картинки для превью ссылок нет;
- «Дополнительное образование» — `period: null`.

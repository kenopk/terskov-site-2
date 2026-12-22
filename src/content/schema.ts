/**
 * Схема контента сайта (Zod). Единственный источник правды о форме файлов
 * content/site.json, content/drone.config.json и content/projects/<slug>/project.json.
 * Сообщения об ошибках формирует src/content/validate.ts.
 */
import { z } from 'zod';

export const LANGS = ['ru', 'en'] as const;
export type Lang = (typeof LANGS)[number];

/** Секции главной страницы в порядке по умолчанию. Сцена ориентируется на эти id. */
export const SECTION_IDS = ['hero', 'fact70', 'projects', 'skills', 'experience', 'education', 'contacts'] as const;
export type SectionId = (typeof SECTION_IDS)[number];

/** Ключи строк интерфейса (тексты не зашиты в код — они в site.json → ui). */
export const UI_KEYS = [
  'skipLink', 'navLabel', 'langSwitchLabel', 'home', 'allProjects', 'credits', 'repoSoon', 'openRepoHint',
  'showLinks', 'statusIdea', 'statusInProgress', 'statusDone', 'yearUnknown', 'droneTemporary',
  'resumePdf', 'notFoundTitle', 'notFoundText', 'chooseLanguage', 'creditsBackground', 'creditsModel',
  'creditsFonts', 'newTab',
  // v3 (заявки копирайтера Ф6, концептолога К5/К11, motion B5)
  'menu', 'menuClose', 'resumePdfShort', 'reposCount', 'reposToggleAria', 'calloutsHeading', 'calloutPending',
  'calloutPendingSr', 'droneFigure', 'closeUp', 'closeUpBack', 'preloaderLabel', 'preloaderSkip', 'projectsList',
  'contactsList', 'factAnchorAria', 'backToTop', 'copyright', 'email', 'langChanged', 'creditsIntro', 'creditsModelText',
  // витрина проектов и управление движением (R29–R31)
  'repo', 'motionEnable', 'motionPause',
  // раунд 1 (QA B10): подпись кнопки паузы, когда анимация стоит
  'motionResume',
  // нижние секции v4 (R41, docs/copy/lower-sections.json): маршрут, лента «Все проекты», каналы связи
  'now', 'nowSr', 'detailsMore', 'detailsLess', 'detailsAria', 'routeExperienceAria', 'routeEducationAria',
  'ribbonTrackAria', 'ribbonPrev', 'ribbonNext', 'ribbonCardPos', 'ribbonToModel', 'ribbonNoModel', 'repoAria',
  'channelsAria', 'mailtoHint', 'resumePdfAria',
  // лицензии в составе сайта (заявка исследователя Л2)
  'creditsFiles',
] as const;
export type UiKey = (typeof UI_KEYS)[number];

export const SUMMARY_MAX = 160;
export const LEAD_MAX = 90;
/** Короткое название для витрины (R35): 1–2 строки крупным шрифтом */
export const SHORT_TITLE_MAX = 32;
export const SUBTITLE_MAX = 60;

const text = z.string().trim().min(1);
export const localized = z.strictObject({ ru: text, en: text });
const localizedSummary = z.strictObject({ ru: text.max(SUMMARY_MAX), en: text.max(SUMMARY_MAX) });

/** Только https и настоящий домен. */
export const httpsUrl = z.url({ protocol: /^https$/, hostname: z.regexes.domain });

/** Путь к файлу относительно корня сайта: без ведущего «/», без «..», без схемы. */
const sitePath = z
  .string()
  .regex(/^(?!\/)(?!.*\.\.)(?![a-z]+:)[\w./-]+$/i, { error: 'путь относительно корня сайта, например assets/images/x.jpg' });

const vec3 = z.tuple([z.number(), z.number(), z.number()], { error: 'ожидается [x, y, z] — три числа' });

// ---------- project.json ----------

export const LINK_KINDS = ['repo', 'demo', 'docs'] as const;
export const STATUSES = ['idea', 'in-progress', 'done'] as const;
export type Status = (typeof STATUSES)[number];

/**
 * Путь к файлу модели/рендера проекта (R30): «assets/…» — от корня сайта, иначе — относительно
 * папки проекта content/projects/<slug>/ (такой файл сборка копирует в assets/projects/<slug>/).
 */
const projectFile = (exts: RegExp, hint: string) => z
  .string()
  .regex(/^(?!\/)(?!.*\.\.)(?![a-z]+:)[\w./-]+$/i, { error: 'путь без «..» и схемы: assets/… от корня сайта или файл в папке проекта' })
  .regex(exts, { error: hint });

export const MODEL_EXT = /\.(glb|gltf)$/i;
export const RENDER_EXT = /\.(png|webp|jpe?g)$/i;

/** 3D-модель проекта для витрины (необязательно). Нет файла — сборка предупреждает, страница показывает рендеры/заглушку. */
export const projectModelSchema = z.strictObject({
  src: projectFile(MODEL_EXT, 'файл модели .glb или .gltf'),
  /** Временная модель (подпись «Модель временная»); false — настоящая от владельца */
  temporary: z.boolean(),
  /**
   * Запасные кадры без WebGL / при reduced motion; по умолчанию render-hero.png, render-exploded.png и
   * (С-ФС12, необязательный кадр «действия устройства») render-action.png рядом с моделью
   */
  renders: z.strictObject({
    hero: projectFile(RENDER_EXT, 'картинка .png, .webp или .jpg'),
    exploded: projectFile(RENDER_EXT, 'картинка .png, .webp или .jpg'),
    action: projectFile(RENDER_EXT, 'картинка .png, .webp или .jpg').optional(),
  }).optional(),
});

export const linkSchema = z.strictObject({
  label: localized,
  url: httpsUrl,
  kind: z.enum(LINK_KINDS),
});

export const projectSchema = z.strictObject({
  title: localized,
  /**
   * Короткое название для витрины главной (R35, необязательно): только слова из title того же языка
   * (проверяет loadProjects), до 32 символов. Полное title — подзаголовком мелко.
   */
  shortTitle: z.strictObject({ ru: text.max(SHORT_TITLE_MAX), en: text.max(SHORT_TITLE_MAX) }).optional(),
  /**
   * Подзаголовок витрины (раунд 2, N8; необязательно): одна смысловая строка под коротким названием, до 60 символов,
   * не повторяет его («драйвер UART на ESP-IDF»). Нет — продолжение полного названия после короткого (titleSubOf).
   */
  subtitle: z.strictObject({ ru: text.max(SUBTITLE_MAX), en: text.max(SUBTITLE_MAX) }).optional(),
  summary: localizedSummary,
  year: z.int().min(2000).max(2100).nullable(),
  status: z.enum(STATUSES),
  tags: z.array(text),
  links: z.array(linkSchema),
  order: z.number(),
  featured: z.boolean(),
  cover: sitePath.nullable().optional(),
  /** Одна строка-суть для витрины (до 90 символов); нет — первое предложение summary */
  lead: z.strictObject({ ru: text.max(LEAD_MAX), en: text.max(LEAD_MAX) }).optional(),
  /** 3D-модель для витрины главной (R30) */
  model: projectModelSchema.optional(),
  /** Служебные пометки для редактора ([УТОЧНИТЬ] и т. п.), на сайт не выводятся */
  todo: z.array(z.string()).optional(),
});

// ---------- site.json ----------

const pageMeta = z.strictObject({ title: localized, description: localized });

/** Запись «должность / учёба»: заголовок, период (может не быть), пункты (Ф8). */
const entrySchema = z.strictObject({
  title: localized,
  period: localized.nullable().default(null),
  items: z.array(localized).default([]),
  /** Веха маршрута (R41): короткая дата крупно у вехи, aria-hidden (та же дата есть в period); null — веха без подписи */
  marker: localized.nullable().default(null),
  /** Текущая роль: метка «сейчас» и кольца у вехи */
  current: z.boolean().default(false),
  /** Короткие теги вместо пунктов (R41): ряды «подпись + чипы»; пункты items остаются под «Подробнее» */
  tags: z.array(z.strictObject({ label: localized, items: z.array(localized).min(1) })).default([]),
});

/** Орбита навыков (R45): внутренняя — код, внешняя — железо. */
export const ORBITS = ['inner', 'outer'] as const;
export type Orbit = (typeof ORBITS)[number];

const sectionSchema = z.strictObject({
  id: z.enum(SECTION_IDS),
  title: localized,
  body: z.array(localized).default([]),
  items: z.array(localized).default([]),
  /** Организация над записями (опыт) */
  org: localized.nullable().default(null),
  /**
   * Группы «подпись — строка» (навыки). R41/R45: orbit — на какой орбите узел (нет — по порядку: первые три
   * внутренние), chips — короткие части значения (нет — делим value по запятым, если на обоих языках поровну).
   */
  groups: z.array(z.strictObject({
    /** Ключ узла орбиты (раскладка — src/shared/lower-layout.ts → SKILL_NODES) */
    id: z.string().regex(/^[a-z0-9-]+$/).optional(),
    label: localized,
    value: localized,
    orbit: z.enum(ORBITS).optional(),
    chips: z.array(localized).min(1).optional(),
  })).default([]),
  /** Подписи орбит навыков (заголовки колонок в режиме списка 768–1279) */
  orbitLabel: z.strictObject({ inner: localized, outer: localized }).nullable().default(null),
  /** Должности или места учёбы (опыт, образование) */
  entries: z.array(entrySchema).default([]),
  /** Якоря на строки проектов (fact70 → ter-1, BSync); project — slug проекта с главной */
  anchors: z.array(z.strictObject({ label: localized, project: z.string().regex(/^[a-z0-9-]+$/) })).default([]),
});

/** События лога прелоадера (строки — site.json → preloader.lines; тексты — копирайтер). */
export const PRELOADER_EVENTS = [
  'start', 'lang', 'content', 'fonts', 'sky', 'webgl', 'webgl_fail', 'model_start', 'model_progress', 'model',
  'model_fail', 'light', 'projects', 'scroll', 'reduced_motion', 'ready', 'fly_in', 'close_up', 'return', 'parked',
] as const;
export type PreloaderEvent = (typeof PRELOADER_EVENTS)[number];

/**
 * Фон (R25). procedural — WebGL-сцена неба (src/scene), до её загрузки — постер poster;
 * image — фото (src) с автором и лицензией. Сцена читает mode.
 */
const backgroundSchema = z.discriminatedUnion('mode', [
  z.strictObject({
    mode: z.literal('procedural'),
    /** Статичный кадр сцены (CPU-рендер при сборке); если файла нет — градиент неба */
    poster: sitePath,
    /** Подпись на странице «Авторы и лицензии» */
    note: localized,
  }),
  z.strictObject({
    mode: z.literal('image'),
    src: sitePath,
    author: text,
    owner: text,
    title: text,
    license: localized,
  }),
], { error: 'mode: допустимые значения: procedural | image' });

/** Основная надпись Блока 1 (ТЗ v3, п. 9): ФИО полностью, дата рождения, уровень образования. */
const personSchema = z.strictObject({
  surname: localized,
  givenNames: localized,
  /** ISO-дата, выводится как ДД.ММ.ГГГГ */
  birthDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  education: localized,
});

export const siteSchema = z.strictObject({
  name: localized,
  role: localized,
  person: personSchema.optional(),
  meta: z.strictObject({ home: pageMeta, projects: pageMeta, credits: pageMeta }),
  contacts: z.strictObject({
    email: z.strictObject({ value: z.email().nullable(), todo: z.string() }),
    telegram: z.strictObject({ value: httpsUrl.nullable(), todo: z.string() }),
  }),
  links: z.strictObject({ github: httpsUrl, gitflic: httpsUrl }),
  background: backgroundSchema,
  sections: z.array(sectionSchema).superRefine((sections, ctx) => {
    const seen = new Set<string>();
    for (const s of sections) {
      if (seen.has(s.id)) ctx.addIssue({ code: 'custom', message: `секция «${s.id}» указана дважды` });
      seen.add(s.id);
    }
    for (const id of SECTION_IDS) {
      if (!seen.has(id)) ctx.addIssue({ code: 'custom', message: `нет секции «${id}»` });
    }
  }),
  ui: z.strictObject(Object.fromEntries(UI_KEYS.map((k) => [k, localized])) as Record<UiKey, typeof localized>),
  credits: z.array(
    z.strictObject({ item: localized, author: text, license: localized, url: httpsUrl.nullable() }),
  ),
  ogImage: sitePath.nullable(),
  preloader: z.strictObject({
    lines: z.partialRecord(z.enum(PRELOADER_EVENTS), text),
  }),
});

// ---------- drone.config.json ----------

const calloutSchema = z
  .strictObject({
    label: localized,
    value: localized.nullable(),
    anchor: z.union([text, vec3], { error: 'имя узла модели (строка) или координаты [x, y, z]' }),
    source: z.union([httpsUrl, text]).nullable(),
  })
  .superRefine((c, ctx) => {
    if (c.value !== null && c.source === null) {
      ctx.addIssue({ code: 'custom', path: ['source'], message: 'обязателен, если указано value' });
    }
  });

export const droneConfigSchema = z.strictObject({
  temporary: z.boolean(),
  model: z.strictObject({
    src: sitePath,
    scale: z.union([z.number().positive(), vec3], { error: 'число или [x, y, z]' }),
    rotation: vec3,
    position: vec3,
    credit: z
      .strictObject({ author: text, license: text, url: httpsUrl.nullable() })
      .nullable()
      .optional(),
  }),
  sections: z.array(
    z.strictObject({
      id: text,
      side: z.enum(['left', 'right', 'center']),
      position: vec3,
      rotation: vec3,
      cameraOffset: vec3,
    }),
  ),
  callouts: z.array(calloutSchema).max(6),
});

export type Localized = z.infer<typeof localized>;
export type Link = z.infer<typeof linkSchema>;
export type ProjectData = z.infer<typeof projectSchema>;
export type ProjectModelData = z.infer<typeof projectModelSchema>;
export type Site = z.infer<typeof siteSchema>;
export type DroneConfig = z.infer<typeof droneConfigSchema>;
export type Background = z.infer<typeof backgroundSchema>;
export type Section = z.infer<typeof sectionSchema>;

// ---------- certificates.json (документы об образовании, R51) ----------

const isoDate = z.string().regex(/^\d{4}(-\d{2}-\d{2})?$/);
export const certificateSchema = z.object({
  slug: z.string().regex(/^[a-z0-9-]+$/),
  kind: localized,
  title: localized,
  org: localized,
  date: isoDate.nullable(),
  hours: z.number().int().positive().nullable(),
  pages: z.number().int().positive(),
  group: z.string(),
  order: z.number().int(),
  qualification: localized.nullable().optional(),
  period: z.object({ from: isoDate, to: isoDate }).nullable(),
  note: z.string().nullable().optional(),
  /** Служебная пометка для редактора («УТОЧНИТЬ…»): на сайт и в PDF не выводится */
  todo: z.string().optional(),
  appendixOf: z.string().optional(),
  orientation: z.enum(['landscape', 'portrait']),
});
export type Certificate = z.infer<typeof certificateSchema>;
export const certificatesSchema = z.array(certificateSchema);

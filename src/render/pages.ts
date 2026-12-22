/**
 * Пререндер страниц в строки HTML. Работает в Node (сборка, dev-сервер) и в тестах.
 * Весь текст есть в HTML без JS (R2); атрибуты data-i18n* нужны клиенту для
 * переключения языка без перезагрузки (R3).
 *
 * Соглашения разметки для клиента (src/client/i18n.ts):
 *   data-i18n="key"                    — textContent из словаря
 *   data-i18n-attr="attr:key;attr:key" — атрибуты из словаря
 *   data-route="projects" [data-hash]  — href = путь страницы на текущем языке
 *   data-abs-route="home"              — абсолютный адрес (canonical, og:url)
 *   data-href-tpl="/resume-{lang}.pdf" — href по шаблону
 *   data-lang-switch="en"              — переключатель языка (ссылка или, в превью, кнопка)
 *
 * Слои v3 (концепт разд. 19, R24/R25): фиксированное небо (.sky: постер/градиент + холст сцены),
 * поверх — прозрачная страница с полупрозрачными размытыми плашками (.plate).
 *
 * Превью (preview: true) — одна страница для артефакта claude.ai: все пути относительные (base './'),
 * язык меняется только внутри страницы, «Все проекты» и «Авторы» раскрываются на месте, без PDF.
 */
import type { Content } from '../content/content.ts';
import { type Project, ribbonOrder } from '../content/projects.ts';
import { LANGS, type Lang, type PreloaderEvent, type Section, type SectionId } from '../content/schema.ts';
import { LANG_META, LANG_STORAGE_KEY, otherLang } from '../shared/langs.ts';
import { detectLang } from '../shared/lang.ts';
import { NAV_SECTIONS, SECTION_LAYOUT, SHOWCASE_INDEX_OVERLAP_SVH, SHOWCASE_LAYOUT } from '../shared/layout.ts';
import { SKILLS_BOX, SKILLS_CENTER, SKILLS_ORBITS, type SkillNode, ellipseLength, ellipsePath, layoutSkillNodes } from '../shared/lower-layout.ts';
import { ROUTES, type Route, routePath } from '../shared/routes.ts';
import { type Dictionaries, buildDictionaries, translator } from './dictionary.ts';
import { attrs, esc, jsonForScript } from './html.ts';
import { arrow, motionIcon } from './icons.ts';
import { splitPair } from '../shared/text.ts';

export interface ImageRef {
  src: string;
  /** srcset с базовым путём (необязательно) */
  srcset?: string;
  width?: number;
  height?: number;
  /** Вариант для портретной ориентации (телефон) */
  portrait?: string;
}

/** Модель и запасные кадры одного проекта витрины (готовит сборка: scripts/lib/project-media.ts). */
export interface ExhibitAssets {
  /** Путь модели от корня сайта (без base; в превью — *.gltf.json) или null — файла нет */
  model: string | null;
  temporary: boolean;
  /** Запасные кадры: общий вид, разнесённый вид и (у моделей с «действием», С-ФС12) кадр действия (WebP с размерами) */
  hero?: ImageRef;
  exploded?: ImageRef;
  action?: ImageRef;
  /** Обложка ленты «Все проекты» (R41): render-hero → WebP 640/960 (srcset) */
  ribbon?: ImageRef;
}

/** Высота секции-витрины проекта в широком окне (svh); все токены витрины — SHOWCASE_LAYOUT (src/shared/layout.ts). */
export const EXHIBIT_HEIGHT_SVH = SHOWCASE_LAYOUT.wide.heightSvh;

/** CSS-переменные витрины из токенов (на section.showcase): CSS выбирает набор по SHOWCASE_WIDE_QUERY. */
export const showcaseVars = () => [
  `--exhibit-h-wide:${SHOWCASE_LAYOUT.wide.heightSvh}`,
  `--exhibit-overlap-wide:${SHOWCASE_LAYOUT.wide.overlapSvh}`,
  `--exhibit-h-stacked:${SHOWCASE_LAYOUT.stacked.heightSvh}`,
  `--exhibit-overlap-stacked:${SHOWCASE_LAYOUT.stacked.overlapSvh}`,
  `--showcase-index-overlap:${SHOWCASE_INDEX_OVERLAP_SVH}`,
].join(';');

export interface RenderContext {
  content: Content;
  lang: Lang;
  route: Route;
  config: { base: string; siteUrl: string };
  assets: {
    scripts: string[];
    styles: string[];
    /** <link rel=preload> (шрифты из манифеста Vite) */
    preload?: Array<{ href: string; as: 'font' | 'image'; type?: string }>;
    /** Постер неба (статичный кадр сцены); null — градиент */
    poster?: ImageRef | null;
    /** Статичные рендеры дрона для запасного режима (без сцены/WebGL, reduced motion) */
    stills?: { hero: ImageRef; close: ImageRef } | null;
    /** Модели и кадры витрины по slug (featured-проекты с полем model) */
    exhibits?: Record<string, ExhibitAssets>;
  };
  /** Сборка-превью для артефакта (одна страница) */
  preview?: boolean;
}

/** Данные, которые клиент читает из <script id="site-data">. */
export interface SiteData {
  lang: Lang;
  route: Route;
  base: string;
  siteUrl: string;
  preview: boolean;
  dict: Dictionaries;
  drone: Content['drone'];
  background: Content['site']['background'];
  /** Порядок секций главной */
  sections: SectionId[];
  /** Строки лога прелоадера (на английском в обеих версиях — решение копирайтера) */
  preloader: Partial<Record<PreloaderEvent, string>>;
  projectsCount: number;
  /** Витрина главной (R29): проекты по порядку секций; model — путь от корня сайта или null */
  showcase?: Array<{ slug: string; model: string | null; temporary: boolean }>;
}

type T = (k: string) => string;

const absUrl = (siteUrl: string, base: string, path: string) => siteUrl + path.slice(base.length);

/** x-default: для главной — корень с выбором языка, для остальных — английская версия. */
const xDefault = (config: RenderContext['config'], route: Route) =>
  route === 'home' ? config.siteUrl : absUrl(config.siteUrl, config.base, routePath('en', route, config.base));

/** До первой отрисовки: класс js (прелоадер и анимации) и признак повторного захода в сессии. */
const BOOT_SCRIPT = `(function(d){d.classList.add('js');try{if(sessionStorage.getItem('preloader.seen'))d.classList.add('repeat')}catch(e){}var on=false;try{on=localStorage.getItem('motion.enabled')==='1'}catch(e){}if(on)d.classList.add('motion-enabled');else if(matchMedia('(prefers-reduced-motion: reduce)').matches)d.classList.add('motion-reduced')})(document.documentElement)`;

// ---------- общие части ----------

function head(c: RenderContext, t: T): string {
  const { config, lang, route, assets, content, preview } = c;
  const abs = (l: Lang) => absUrl(config.siteUrl, config.base, routePath(l, route, config.base));
  const other = otherLang(lang);
  const seo = preview
    ? `<meta name="claude:search" content="${esc(t('meta.home.description'))}">`
    : `<link rel="canonical"${attrs({ href: abs(lang), 'data-abs-route': route })}>
${LANGS.map((l) => `<link rel="alternate"${attrs({ hreflang: l, href: abs(l) })}>`).join('\n')}
<link rel="alternate" hreflang="x-default"${attrs({ href: xDefault(config, route) })}>
<meta property="og:type" content="website">
<meta property="og:title"${attrs({ content: t(`meta.${route}.title`), 'data-i18n-attr': `content:meta.${route}.title` })}>
<meta property="og:description"${attrs({ content: t(`meta.${route}.description`), 'data-i18n-attr': `content:meta.${route}.description` })}>
<meta property="og:url"${attrs({ content: abs(lang), 'data-abs-route': route })}>
<meta property="og:locale"${attrs({ content: LANG_META[lang].ogLocale })}>
<meta property="og:locale:alternate"${attrs({ content: LANG_META[other].ogLocale })}>
${content.site.ogImage ? `<meta property="og:image"${attrs({ content: absUrl(config.siteUrl, config.base, config.base + content.site.ogImage) })}>` : ''}`;
  const preload = (assets.preload ?? [])
    .map((p) => `<link rel="preload"${attrs({ href: p.href, as: p.as, type: p.type, crossorigin: p.as === 'font' ? '' : null })}>`)
    .join('\n');
  const poster = assets.poster && route === 'home'
    ? `<link rel="preload" as="image"${attrs({ href: assets.poster.src, imagesrcset: assets.poster.srcset, imagesizes: assets.poster.srcset ? '100vw' : null, media: assets.poster.portrait ? '(orientation: landscape)' : null, fetchpriority: 'high' })}>`
    : '';
  return `<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title data-i18n="meta.${route}.title">${esc(t(`meta.${route}.title`))}</title>
${seo}
<meta name="description"${attrs({ content: t(`meta.${route}.description`), 'data-i18n-attr': `content:meta.${route}.description` })}>
<meta name="theme-color" content="#2A63D6">
<link rel="icon" type="image/svg+xml"${attrs({ href: `${config.base}favicon.svg` })}>
<script>${BOOT_SCRIPT}</script>
${preload}
${poster}
${assets.styles.map((h) => `<link rel="stylesheet"${attrs({ href: h })}>`).join('\n')}
${assets.scripts.map((s) => `<script type="module"${attrs({ src: s })}></script>`).join('\n')}
</head>`;
}

/** Элемент с текстом из словаря и атрибутом data-i18n. */
function tx(t: T, key: string, tag = 'span', extra: Record<string, string | boolean | null | undefined> = {}) {
  return `<${tag}${attrs({ ...extra, 'data-i18n': key })}>${esc(t(key))}</${tag}>`;
}

function routeLink(c: RenderContext, t: T, route: Route, key: string, hash = '', cls: string | null = null) {
  return `<a${attrs({ class: cls, href: routePath(c.lang, route, c.config.base) + hash, 'data-route': route, 'data-hash': hash || null, 'data-i18n': key })}>${esc(t(key))}</a>`;
}

const newTab = (t: T) => tx(t, 'ui.newTab', 'span', { class: 'visually-hidden' });

/** Плашка: фон (полупрозрачный, размытый, скошенный — CSS) и содержимое. */
const plate = (side: string, body: string, cls = '') =>
  `<div class="plate plate--${side}${cls ? ` ${cls}` : ''}" data-plate="${side}"><div class="plate__bg" aria-hidden="true"></div><div class="plate__body">${body}</div></div>`;

function pdfLink(c: RenderContext, t: T, key: 'ui.resumePdf' | 'ui.resumePdfShort', cls: string): string {
  if (c.preview) return ''; // в артефакте загрузки запрещены песочницей
  return `<a${attrs({
    class: cls,
    href: `${c.config.base}resume-${c.lang}.pdf`,
    'data-href-tpl': `${c.config.base}resume-{lang}.pdf`,
    download: true,
    type: 'application/pdf',
  })}>${tx(t, key)} ${arrow('down')}</a>`;
}

function langSwitch(c: RenderContext, t: T): string {
  const items = LANGS.map((l) => {
    const current = l === c.lang;
    const common = { lang: l, 'aria-label': `${LANG_META[l].label}, ${LANG_META[l].name}`, 'data-lang-switch': l, class: 'lang-switch__item' };
    return c.preview
      ? `<li><button${attrs({ ...common, type: 'button', 'aria-pressed': String(current) })}>${LANG_META[l].label}</button></li>`
      : `<li><a${attrs({ ...common, href: routePath(l, c.route, c.config.base), hreflang: l, 'aria-current': current ? 'true' : null })}>${LANG_META[l].label}</a></li>`;
  }).join('');
  return `<ul${attrs({ class: 'lang-switch', 'aria-label': t('ui.langSwitchLabel'), 'data-i18n-attr': 'aria-label:ui.langSwitchLabel' })}>${items}<li class="lang-switch__bar" role="presentation" aria-hidden="true"></li></ul>`;
}

function header(c: RenderContext, t: T): string {
  const home = c.route === 'home';
  const nav = home
    ? NAV_SECTIONS.map((id) => `<li><a${attrs({ href: `#${id}`, 'data-nav': id, 'data-i18n': `section.${id}.title` })}>${esc(t(`section.${id}.title`))}</a></li>`).join('')
    : `<li>${routeLink(c, t, 'home', 'ui.home')}</li><li>${routeLink(c, t, 'projects', 'ui.allProjects')}</li><li>${routeLink(c, t, 'credits', 'ui.credits')}</li>`;
  const name = home ? '' : `<a${attrs({ class: 'site-header__name', href: routePath(c.lang, 'home', c.config.base), 'data-route': 'home', 'data-i18n': 'site.name' })}>${esc(t('site.name'))}</a>`;
  return `<header class="site-header" data-header>
${name}
<div class="site-header__tab">
<div class="site-header__bg" aria-hidden="true"></div>
<nav class="site-nav" id="site-nav"${attrs({ 'aria-label': t('ui.navLabel'), 'data-i18n-attr': 'aria-label:ui.navLabel' })}>
<ul class="site-nav__list">${nav}</ul>
</nav>
${langSwitch(c, t)}
${pdfLink(c, t, 'ui.resumePdfShort', 'site-header__pdf')}
<button${attrs({ type: 'button', class: 'site-header__menu', 'aria-expanded': 'false', 'aria-controls': 'site-nav', 'data-menu': true, hidden: true })}>${tx(t, 'ui.menu', 'span', { 'data-menu-open': true })}${tx(t, 'ui.menuClose', 'span', { 'data-menu-close': true, hidden: true })}</button>
</div>
</header>`;
}

/** Тексты лицензий в dist/licenses/ (заявки исследователя Л1, Л2): OFL шрифтов и сводка сторонних пакетов (Vite build.license). */
export const LICENSE_FILES = ['OFL-Commissioner.txt', 'OFL-PT-Mono.txt', 'third-party.md'] as const;

function creditsBody(c: RenderContext, t: T, level: 2 | 3): string {
  const { credits, background } = c.content.site;
  const credit = c.content.drone.model.credit;
  const h = `h${level}`;
  const bg = background.mode === 'image'
    ? `<p>«${esc(background.title)}» — ${esc(background.owner)}. ${esc(background.author)}</p>\n${tx(t, 'bg.license', 'p')}`
    : tx(t, 'bg.license', 'p');
  const link = (url: string | null) => (url ? ` <a${attrs({ href: url, target: '_blank', rel: 'noopener' })}>${esc(url.replace(/^https:\/\//, ''))}${newTab(t)} ${arrow('ne')}</a>` : '');
  return `<div class="credits">
${tx(t, 'ui.creditsIntro', 'p', { class: 'credits__intro' })}
<section class="credits__group" aria-labelledby="credits-bg-${level}">
${tx(t, 'ui.creditsBackground', h, { id: `credits-bg-${level}`, class: 'credits__title' })}
${bg}
</section>
<section class="credits__group" aria-labelledby="credits-model-${level}">
${tx(t, 'ui.creditsModel', h, { id: `credits-model-${level}`, class: 'credits__title' })}
${c.content.drone.temporary ? tx(t, 'ui.creditsModelText', 'p') : ''}
${credit ? `<p>${esc(credit.author)} — ${esc(credit.license)}${link(credit.url)}</p>` : ''}
</section>
<section class="credits__group" aria-labelledby="credits-other-${level}">
${tx(t, 'ui.creditsFonts', h, { id: `credits-other-${level}`, class: 'credits__title' })}
<ul class="credits__list">${credits.map((cr, i) => `<li>${tx(t, `credits.${i}.item`, 'span', { class: 'credits__item' })} — ${esc(cr.author)}. ${tx(t, `credits.${i}.license`)}.${link(cr.url)}</li>`).join('')}</ul>
<p class="credits__files">${tx(t, 'ui.creditsFiles')} ${LICENSE_FILES.map((f) => `<a${attrs({ href: `${c.config.base}licenses/${f}`, type: 'text/plain' })}>${esc(f)}</a>`).join(', ')}</p>
</section>
</div>`;
}

function footer(c: RenderContext, t: T): string {
  const credits = c.preview
    ? `<button${attrs({ type: 'button', class: 'site-footer__credits link-like', 'aria-expanded': 'false', 'aria-controls': 'credits-panel', 'data-disclosure': 'credits' })}>${tx(t, 'ui.credits')}</button>`
    : routeLink(c, t, 'credits', 'ui.credits', '', 'site-footer__credits');
  const panel = c.preview
    ? `<div class="site-footer__panel" id="credits-panel">${creditsBody(c, t, 2)}</div>`
    : '';
  return `<footer class="site-footer">
<div class="site-footer__bg" aria-hidden="true"></div>
<div class="site-footer__row">
${credits}
${tx(t, 'ui.copyright', 'p', { class: 'site-footer__copy' })}
<a class="site-footer__top" href="#main">${tx(t, 'ui.backToTop')} ${arrow('up')}</a>
</div>
${panel}
</footer>`;
}

function siteData(c: RenderContext, dict: Dictionaries): string {
  const data: SiteData = {
    lang: c.lang,
    route: c.route,
    base: c.config.base,
    siteUrl: c.config.siteUrl,
    preview: Boolean(c.preview),
    dict,
    drone: c.content.drone,
    background: c.content.site.background,
    sections: c.content.site.sections.map((s) => s.id),
    preloader: c.content.site.preloader.lines,
    projectsCount: c.content.projects.length,
    showcase: c.route === 'home'
      ? featuredOf(c).map((p) => {
        const a = c.assets.exhibits?.[p.slug];
        return { slug: p.slug, model: a?.model ?? null, temporary: a?.temporary ?? p.media?.temporary ?? true };
      })
      : [],
  };
  return `<script type="application/json" id="site-data">${jsonForScript(data)}</script>`;
}

/** Фиксированный фон: постер неба (или градиент) + контейнер холста сцены. */
function sky(c: RenderContext): string {
  const p = c.assets.poster;
  const img = p
    ? `<img${attrs({ class: 'sky__poster', src: p.src, srcset: p.srcset, sizes: p.srcset ? '100vw' : null, width: p.width, height: p.height, alt: '', decoding: 'async', fetchpriority: 'high', 'data-sky-poster': true })}>`
    : '';
  const pic = p?.portrait
    ? `<picture class="sky__picture"><source${attrs({ media: '(orientation: portrait)', srcset: p.portrait })}>${img}</picture>`
    : img;
  return `<div class="sky" aria-hidden="true">${pic}<div class="sky__scene" data-scene-mount></div></div>`;
}

function preloader(t: T, c: RenderContext): string {
  if (c.route !== 'home') return '';
  return `<div class="preloader" data-preloader>
<div class="preloader__plate">
<div class="preloader__bg" aria-hidden="true"></div>
<pre class="preloader__log" data-preloader-log aria-hidden="true"></pre>
<div class="preloader__runway" aria-hidden="true"><span class="preloader__track"><span class="preloader__done" data-preloader-bar></span></span><span class="preloader__pct" data-preloader-pct>0 %</span></div>
${tx(t, 'ui.preloaderSkip', 'button', { type: 'button', class: 'preloader__skip link-like', 'data-preloader-skip': true })}
</div>
</div>`;
}

/**
 * Управление движением (R31), только главная: «Включить анимацию» — видна, когда система просит
 * меньше движения и сцена в статичном режиме; «Пауза анимации» — останавливает самодвижущееся
 * (сцена, CSS-анимации), выбор запоминается. Без JS кнопки скрыты (двигаться нечему).
 */
function motionControls(c: RenderContext, t: T): string {
  if (c.route !== 'home') return '';
  return `<div class="motion-ctl" data-motion-ctl hidden>
<button${attrs({ type: 'button', class: 'motion-ctl__btn motion-ctl__enable', 'data-motion-enable': true, hidden: true })}>${motionIcon('play')}${tx(t, 'ui.motionEnable')}</button>
<button${attrs({ type: 'button', class: 'motion-ctl__btn motion-ctl__pause', 'data-motion-pause': true, 'aria-pressed': 'false', hidden: true })}>${motionIcon('pause')}${motionIcon('play')}${tx(t, 'ui.motionPause', 'span', { class: 'motion-ctl__label' })}</button>
</div>`;
}

function layout(c: RenderContext, main: string): string {
  const dict = buildDictionaries(c.content);
  const t = translator(dict[c.lang]);
  return `<!doctype html>
<html${attrs({ lang: c.lang, 'data-route': c.route, class: c.preview ? 'is-preview' : null })}>
${head(c, t)}
<body>
${sky(c)}
<div class="leaders" data-scene-layer aria-hidden="true"></div>
${preloader(t, c)}
<p class="visually-hidden" role="status" aria-live="polite" data-live></p>
${tx(t, 'ui.skipLink', 'a', { class: 'skip-link', href: '#main' })}
${header(c, t)}
${motionControls(c, t)}
<main id="main" tabindex="-1">
${main}
</main>
${footer(c, t)}
${siteData(c, dict)}
</body>
</html>
`;
}

// ---------- проекты ----------

const hostPath = (url: string) => url.replace(/^https:\/\//, '').replace(/\/$/, '');

interface RowOptions {
  /** Префикс id строки (на главной — index-, чтобы не совпасть с секцией-витриной project-<slug>) */
  idPrefix?: string;
  /** Компактная строка индекса: без описания */
  compact?: boolean;
}

function projectRow(p: Project, t: T, level: 2 | 3, { idPrefix = 'project-', compact = false }: RowOptions = {}): string {
  const k = (s: string) => `project.${p.slug}.${s}`;
  const h = `h${level}`;
  const kind = p.links.length > 1 ? 'many' : p.primaryRepo ? 'repo' : 'none';
  // Год не выводим, если его нет (R14, Ф4)
  const year = p.year !== null ? `<span class="project__year">${p.year}</span>` : '';
  const meta = `<div class="project__meta">${year}${tx(t, `status.${p.status}`, 'span', { class: 'project__status' })}${
    p.tags.length ? `<span class="project__tags">${p.tags.map((g) => `<span class="project__tag">${esc(g)}</span>`).join(' ')}</span>` : ''
  }</div>`;
  const summary = compact ? '' : tx(t, k('summary'), 'p', { class: 'project__summary' });
  let title: string;
  let action: string;
  let after = '';
  if (kind === 'repo') {
    const url = p.primaryRepo!.url;
    title = `<${h} class="project__title"><a${attrs({ class: 'project__link', href: url, target: '_blank', rel: 'noopener', 'data-host': hostPath(url).split('/')[0] })}>${tx(t, k('title'))}<span class="visually-hidden">, </span>${tx(t, 'ui.openRepoHint', 'span', { class: 'visually-hidden' })}</a></${h}>`;
    action = `<span class="project__arrow" aria-hidden="true">${arrow('ne')}</span>`;
    after = `<p class="project__url" aria-hidden="true">${esc(hostPath(url))}</p>`;
  } else if (kind === 'many') {
    const id = `${idPrefix === 'project-' ? '' : idPrefix}links-${p.slug}`;
    title = `<${h} class="project__title">${tx(t, k('title'))}</${h}>`;
    action = `<button${attrs({ type: 'button', class: 'project__toggle', 'aria-expanded': 'true', 'aria-controls': id, 'data-disclosure': true, hidden: true })}>${tx(t, k('reposCount'))} ${arrow('down', 'project__chevron')}</button><span class="project__arrow" aria-hidden="true" data-no-js-arrow>${arrow('down')}</span>`;
    after = `<div class="project__drawer" data-drawer><ul${attrs({ class: 'project__links', id })}>${p.links
      .map((l, i) => `<li><a${attrs({ href: l.url, target: '_blank', rel: 'noopener', 'data-kind': l.kind, 'data-host': hostPath(l.url).split('/')[0] })}>${tx(t, k(`link.${i}`))}<span class="project__link-url" aria-hidden="true">${esc(hostPath(l.url))}</span>${newTab(t)} ${arrow('ne')}</a></li>`)
      .join('')}</ul></div>`;
  } else {
    title = `<${h} class="project__title">${tx(t, k('title'))}</${h}>`;
    action = tx(t, 'ui.repoSoon', 'span', { class: 'project__soon' });
  }
  return `<li${attrs({ class: compact ? 'project project--compact' : 'project', id: `${idPrefix}${p.slug}`, 'data-project': p.slug, 'data-kind': kind })}>
<div class="project__main">${title}${summary}${kind === 'repo' ? after : ''}</div>
${meta}
<div class="project__action">${action}</div>
${kind === 'many' ? after : ''}
</li>`;
}

const projectList = (list: Project[], t: T, level: 2 | 3, opts: RowOptions = {}) =>
  `<ul${attrs({ class: opts.compact ? 'projects projects--compact' : 'projects', 'aria-label': t('ui.projectsList'), 'data-i18n-attr': 'aria-label:ui.projectsList' })}>\n${
    list.map((p) => projectRow(p, t, level, opts)).join('\n')
  }\n</ul>`;

const featuredOf = (c: RenderContext) => c.content.projects.filter((p) => p.featured);

// ---------- витрина проектов (R29/R30) ----------

/**
 * Запасной кадр витрины (без WebGL, reduced motion, модель не загрузилась): img с размерами — без CLS.
 * N6 (раунд 2): без src — адрес в data-src, страница ставит src, только когда кадр нужен (src/client/showcase.ts →
 * armStills); при работающей сцене ≈1 МБ рендеров не грузится. Без JS — общий вид в <noscript>.
 */
function exhibitStill(img: ImageRef | undefined, kind: 'hero' | 'action'): string {
  if (!img) return '';
  const a = { class: `exhibit__still exhibit__still--${kind}`, width: img.width, height: img.height, alt: '', loading: 'lazy', decoding: 'async', 'data-exhibit-still': kind };
  const deferred = `<img${attrs({ ...a, 'data-src': img.src })}>`;
  const { 'data-exhibit-still': _k, ...plain } = a;
  return kind === 'hero' ? `${deferred}<noscript><img${attrs({ ...plain, src: img.src })}></noscript>` : deferred;
}

/** Кнопки репозитория: одна ссылка — «Репозиторий ↗»; несколько — по подписи каждой; нет — «Репозиторий скоро». */
function exhibitRepo(p: Project, t: T): string {
  const k = (s: string) => `project.${p.slug}.${s}`;
  const a = (url: string, label: string) =>
    `<a${attrs({ class: 'exhibit__repo', href: url, target: '_blank', rel: 'noopener', 'data-host': hostPath(url).split('/')[0] })}>${label}${newTab(t)} ${arrow('ne')}</a>`;
  if (p.links.length > 1) return `<ul class="exhibit__repos">${p.links.map((l, i) => `<li>${a(l.url, tx(t, k(`link.${i}`)))}</li>`).join('')}</ul>`;
  if (p.primaryRepo) return a(p.primaryRepo.url, tx(t, 'ui.repo'));
  return tx(t, 'ui.repoSoon', 'span', { class: 'exhibit__soon' });
}

/**
 * Секция-витрина проекта: высокая (EXHIBIT_HEIGHT_SVH), внутри липкий кадр на экран.
 * Кадр: сцена (data-exhibit-stage — область, где WebGL рисует модель; запасные кадры внутри) +
 * короткая подпись на плашке + шкала прогресса. Модель крутит и разбирает сцена по ctx.showcase.
 */
function exhibit(c: RenderContext, t: T, p: Project, i: number): string {
  const k = (s: string) => `project.${p.slug}.${s}`;
  const side = i % 2 === 0 ? 'left' : 'right'; // сторона текста; модель — с другой стороны
  const a = c.assets.exhibits?.[p.slug];
  const temporary = a?.temporary ?? p.media?.temporary ?? false;
  const hasModel = Boolean(p.media);
  // ТЗ v3, п. 7: разнесённого кадра нет — только общий вид и кадр действия (запасные, без 3D)
  const stills = `${exhibitStill(a?.hero, 'hero')}${exhibitStill(a?.action, 'action')}`;
  const tags = p.tags.length ? `<ul class="exhibit__tags">${p.tags.map((g) => `<li class="exhibit__tag">${esc(g)}</li>`).join('')}</ul>` : '';
  // R35: крупно — короткое название (1–2 строки), мелко — полное (пусто, если совпадает), одна строка-суть,
  // статус и теги, кнопка; прогресс проекта — тонкая полоса внутри плашки
  const copy = `${tx(t, k('shortTitle'), 'h3', { id: `exhibit-${p.slug}-title`, class: 'exhibit__title', 'data-flow': 'words' })}
${tx(t, k('titleSub'), 'p', { class: 'exhibit__subtitle' })}
${tx(t, k('lead'), 'p', { class: 'exhibit__lead', 'data-flow': 'lines' })}
<div class="exhibit__meta" data-flow="item">${tx(t, `status.${p.status}`, 'span', { class: 'exhibit__status' })}${tags}</div>
<div class="exhibit__actions" data-flow="item">${exhibitRepo(p, t)}${hasModel && temporary ? tx(t, 'ui.droneTemporary', 'span', { class: 'exhibit__temp' }) : ''}</div>
<div class="exhibit__rail" aria-hidden="true"><span class="exhibit__progress"></span></div>`;
  return `<article${attrs({
    class: `exhibit exhibit--text-${side}`,
    id: `project-${p.slug}`,
    'aria-labelledby': `exhibit-${p.slug}-title`,
    'data-exhibit': p.slug,
    'data-side': side === 'left' ? '1' : '-1',
    'data-model-state': hasModel ? (a?.model ? 'pending' : 'missing') : 'none',
  })}>
<div class="exhibit__frame">
<div class="exhibit__stage" data-exhibit-stage aria-hidden="true">${stills || '<div class="exhibit__placeholder"></div>'}</div>
<div class="exhibit__copy">${plate(side, copy, 'exhibit__plate')}</div>
</div>
</article>`;
}

// ---------- главная ----------

function sectionOf(c: RenderContext, id: SectionId) {
  return c.content.site.sections.find((x) => x.id === id)!;
}

const paras = (c: RenderContext, t: T, id: SectionId, cls = '') =>
  sectionOf(c, id).body.map((_, i) => tx(t, `section.${id}.body.${i}`, 'p', { class: cls || null, 'data-flow': 'lines' })).join('\n');

const sectionTitle = (t: T, id: SectionId, cls = 'h2') =>
  tx(t, `section.${id}.title`, 'h2', { id: `${id}-title`, class: cls, 'data-flow': 'words' });

function heroSection(c: RenderContext, t: T): string {
  const { drone } = c.content;
  const callouts = drone.callouts.map((co, i) => {
    const id = typeof co.anchor === 'string' ? co.anchor.replace(/^anchor_/, '') : `c${i}`;
    const value = co.value
      ? tx(t, `callout.${i}.value`, 'span', { class: 'callout__value' })
      : `${tx(t, `callout.${i}.value`, 'span', { class: 'callout__value', 'aria-hidden': 'true' })}${tx(t, 'ui.calloutPendingSr', 'span', { class: 'visually-hidden' })}`;
    return `<div${attrs({ class: 'callout', 'data-callout': id, 'data-anchor': typeof co.anchor === 'string' ? co.anchor : JSON.stringify(co.anchor) })}><dt class="callout__label">${tx(t, `callout.${i}.label`)}</dt><dd class="callout__dd">${value}</dd></div>`;
  }).join('');
  const s = c.assets.stills;
  const still = s
    ? `<img${attrs({ class: 'drone__still', src: s.hero.src, width: s.hero.width, height: s.hero.height, alt: '', loading: 'lazy', decoding: 'async', 'data-drone-still': true, 'data-close-src': s.close.src })}>`
    : '';
  return `<section id="hero" class="section hero" aria-labelledby="hero-title" data-section="hero" data-text="left">
<div class="hero__head" data-hero-name>
<div class="hero__haze" aria-hidden="true"></div>
<h1${attrs({ id: 'hero-title', class: 'hero__name', 'data-i18n': 'site.name' })}>${esc(t('site.name'))}</h1>
${tx(t, 'site.role', 'p', { class: 'hero__role', 'data-flow': 'words' })}
</div>
${plate('left', paras(c, t, 'hero', 'hero__lead'), 'hero__plate')}
<figure${attrs({ class: 'drone', 'aria-label': t('ui.droneFigure'), 'data-i18n-attr': 'aria-label:ui.droneFigure', 'data-drone-figure': true })}>
<div class="drone__slot" data-drone-slot>${still}</div>
<figcaption class="drone__caption" data-drone-caption>
${drone.temporary ? tx(t, 'ui.droneTemporary', 'span', { class: 'drone__temp tag', 'data-drone-temp': true }) : ''}
<button type="button" class="drone__closeup" data-closeup hidden aria-pressed="false">${tx(t, 'ui.closeUp', 'span', { 'data-closeup-label': true })}</button>
</figcaption>
<dl${attrs({ class: 'callouts', 'aria-label': t('ui.calloutsHeading'), 'data-i18n-attr': 'aria-label:ui.calloutsHeading', 'data-scene-callouts': true })}>${callouts}</dl>
</figure>
</section>`;
}

function fact70Section(c: RenderContext, t: T): string {
  const s = sectionOf(c, 'fact70');
  const anchors = s.anchors.length
    ? `<p class="fact__anchors">${s.anchors.map((a, i) => `<a${attrs({ class: 'fact__anchor', href: `#project-${a.project}`, 'aria-label': t(`section.fact70.anchors.${i}.aria`), 'data-i18n-attr': `aria-label:section.fact70.anchors.${i}.aria` })}>${tx(t, `section.fact70.anchors.${i}.label`)} ${arrow('down')}</a>`).join('')}</p>`
    : '';
  const body = `${sectionTitle(t, 'fact70', 'statement')}
${paras(c, t, 'fact70', 'subhead')}
${anchors}`;
  return wrapSection('fact70', body);
}

/**
 * Проекты на главной (R29): заголовок → витрина (секция на каждый featured-проект) → компактный
 * индекс «Все проекты» (все проекты, без описаний; на полной сборке — ещё ссылка на страницу проектов).
 */
function projectsSection(c: RenderContext, t: T): string {
  const featured = featuredOf(c);
  const head = `<div class="showcase__head">${plate('left', sectionTitle(t, 'projects'), 'showcase__plate')}</div>`;
  const exhibits = featured.map((p, i) => exhibit(c, t, p, i)).join('\n');
  const indexTitle = c.preview
    ? tx(t, 'ui.allProjects', 'h3', { id: 'projects-index-title', class: 'showcase__index-title', 'data-flow': 'words' })
    : `<h3 id="projects-index-title" class="showcase__index-title" data-flow="words">${routeLink(c, t, 'projects', 'ui.allProjects')}</h3>`;
  const index = `<div class="showcase__index" aria-labelledby="projects-index-title" role="region">${plate('left', indexTitle, 'showcase__index-plate')}
${ribbon(c, t)}</div>`;
  return `<section id="projects" class="section showcase" aria-labelledby="projects-title" data-section="projects" data-text="wide" style="${showcaseVars()}">
${head}
<div class="showcase__list">
${exhibits}
</div>
${index}
</section>`;
}

// ---------- «Все проекты»: лента-дуга (R41) ----------

/** Кегль типографской обложки (w × 0,12 = 36 px, меньше для длинных названий, не меньше 22 px; ≤ 5 строк). */
const coverSize = (title: string) => (title.length <= 22 ? 36 : title.length <= 34 ? 31 : title.length <= 48 ? 27 : 23);

function ribbonCard(c: RenderContext, t: T, p: Project, featured: Set<string>): string {
  const k = (x: string) => `project.${p.slug}.${x}`;
  const a = c.assets.exhibits?.[p.slug];
  const img = a?.ribbon;
  const hasModel = Boolean(img);
  const toModel = featured.has(p.slug) && Boolean(p.media);
  const temporary = hasModel && (a?.temporary ?? p.media?.temporary ?? false);
  const id = `rc-${p.slug}`;
  const titleInner = toModel
    ? `<a${attrs({ href: `#project-${p.slug}`, class: 'ribbon__to-model' })}>${tx(t, k('title'))}${tx(t, 'ui.ribbonToModel', 'span', { class: 'visually-hidden' })}</a>`
    : tx(t, k('title'));
  const title = `<h4${attrs({ id, class: hasModel ? 'ribbon__title' : 'ribbon__title ribbon__title--cover' })}>${titleInner}</h4>`;
  const lock = `<span class="ribbon__lock" aria-hidden="true"><span class="hud-corners"></span>${temporary ? tx(t, 'ui.droneTemporary', 'span', { class: 'ribbon__tab' }) : ''}</span>`;
  const figure = hasModel
    ? `<figure class="ribbon__figure" aria-hidden="true">${lock}<span class="ribbon__orbit"></span><img${attrs({ src: img!.src, srcset: img!.srcset, sizes: '(max-width: 767px) 78vw, 300px', width: img!.width, height: img!.height, alt: '', loading: 'lazy', decoding: 'async' })}></figure>`
    : `<div class="ribbon__figure ribbon__figure--cover" style="--cover-fs:${coverSize(p.title[c.lang])}px">${lock}<span class="ribbon__cover-frame" aria-hidden="true"></span>${title}${tx(t, 'ui.ribbonNoModel', 'span', { class: 'visually-hidden' })}</div>`;
  const kind = p.links.length > 1 ? 'many' : p.primaryRepo ? 'repo' : 'none';
  let act: string;
  if (kind === 'repo') {
    act = `<a${attrs({ class: 'ribbon__repo', href: p.primaryRepo!.url, target: '_blank', rel: 'noopener', 'data-host': hostPath(p.primaryRepo!.url).split('/')[0] })}>${tx(t, 'ui.repo', 'span', { class: 'ribbon__repo-label', 'aria-hidden': 'true' })}${tx(t, k('repoAria'), 'span', { class: 'visually-hidden' })}${newTab(t)} ${arrow('ne')}</a>`;
  } else if (kind === 'many') {
    const listId = `rc-links-${p.slug}`;
    act = `<button${attrs({ type: 'button', class: 'ribbon__toggle', 'aria-expanded': 'true', 'aria-controls': listId, 'data-disclosure': true, hidden: true })}>${tx(t, k('reposCount'))} ${arrow('down', 'project__chevron')}</button>
<div class="project__drawer ribbon__drawer" data-drawer><ul${attrs({ class: 'project__links', id: listId })}>${p.links
      .map((l, i) => `<li><a${attrs({ href: l.url, target: '_blank', rel: 'noopener', 'data-kind': l.kind, 'data-host': hostPath(l.url).split('/')[0] })}>${tx(t, k(`link.${i}`))}${newTab(t)} ${arrow('ne')}</a></li>`)
      .join('')}</ul></div>`;
  } else {
    act = tx(t, 'ui.repoSoon', 'span', { class: 'ribbon__soon caption' });
  }
  const tags = p.tags.length ? `<ul class="chips ribbon__chips">${p.tags.map((g) => `<li class="chip">${esc(g)}</li>`).join('')}</ul>` : '';
  return `<li${attrs({ class: 'ribbon__card', 'data-slug': p.slug, 'data-model': hasModel ? '1' : '0', 'data-kind': kind })}>
<article aria-labelledby="${id}">
${figure}
<div class="ribbon__tag">
${hasModel ? title : ''}
${tx(t, k('ribbonPos'), 'p', { class: 'visually-hidden' })}
${tx(t, `status.${p.status}`, 'p', { class: 'ribbon__status caption' })}
${tags}
<div class="ribbon__act">${act}</div>
</div>
</article>
</li>`;
}

function ribbon(c: RenderContext, t: T): string {
  const featured = new Set(featuredOf(c).map((p) => p.slug));
  const list = ribbonOrder(c.content.projects);
  return `<div class="ribbon" data-ribbon data-plate="ribbon">
<ul${attrs({ class: 'ribbon__track', tabindex: '0', 'aria-label': t('ui.ribbonTrackAria'), 'data-i18n-attr': 'aria-label:ui.ribbonTrackAria', 'data-ribbon-track': true, 'data-lenis-prevent-horizontal': true })}>
${list.map((p) => ribbonCard(c, t, p, featured)).join('\n')}
</ul>
<div class="ribbon__controls" data-ribbon-controls hidden>
<button${attrs({ type: 'button', class: 'ribbon__btn', 'data-ribbon-prev': true, 'aria-label': t('ui.ribbonPrev'), 'data-i18n-attr': 'aria-label:ui.ribbonPrev' })}><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M20 12H4m6-6-6 6 6 6"/></svg></button>
<button${attrs({ type: 'button', class: 'ribbon__btn', 'data-ribbon-next': true, 'aria-label': t('ui.ribbonNext'), 'data-i18n-attr': 'aria-label:ui.ribbonNext' })}><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M4 12h16m-6-6 6 6-6 6"/></svg></button>
<span class="ribbon__rail" aria-hidden="true"><span class="ribbon__runner" data-ribbon-runner></span></span>
</div>
</div>`;
}

// ---------- навыки: орбиты вокруг дрона (R41, R45) ----------

const n1 = (v: number) => Math.round(v * 10) / 10;
/** Единицы коробки 1440 → cqw (ширина коробки = 100cqw) */
const cq = (v: number) => `${((v / SKILLS_BOX.w) * 100).toFixed(3)}cqw`;

/** Значения группы чипами: короткие формы копирайтера (chips) или части value (если на обоих языках поровну). */
function skillChips(c: RenderContext, t: T, g: Section['groups'][number], i: number): string {
  const k = `section.skills.groups.${i}`;
  if (g.chips?.length) return g.chips.map((_, j) => tx(t, `${k}.chip.${j}`, 'li', { class: 'chip' })).join('');
  const parts = splitPair(g.value.ru, g.value.en);
  return parts
    ? parts[c.lang].map((_, j) => tx(t, `${k}.part.${j}`, 'li', { class: 'chip' })).join('')
    : tx(t, `${k}.value`, 'li', { class: 'chip' });
}

/** SVG прибора: орбиты, пеленги, луч, отвесы и узлы (aria-hidden; координаты коробки 1440×900). */
function orbitSvg(nodes: SkillNode[]): string {
  const { x: cx, y: cy } = SKILLS_CENTER;
  const rings = (['outer', 'inner'] as const).map((o) => {
    const { rx, ry } = SKILLS_ORBITS[o];
    const d = ellipsePath(cx, cy, rx, ry);
    const len = Math.ceil(ellipseLength(rx, ry));
    // прорисовка пунктира — маской (сплошная копия-маска рисуется stroke-dashoffset, пунктир под ней); без JS маска открыта
    return `<mask id="orbit-mask-${o}" maskUnits="userSpaceOnUse" x="0" y="0" width="${SKILLS_BOX.w}" height="${SKILLS_BOX.h}"><path class="orbit-ring__mask" d="${d}" stroke="#fff" stroke-width="8" fill="none" stroke-dasharray="${len}" stroke-dashoffset="0" data-len="${len}"/></mask><g class="orbit-ring" data-ring="${o}" mask="url(#orbit-mask-${o})"><path class="orbit-ring__halo" d="${d}"/><path class="orbit-ring__line" d="${d}"/></g>`;
  }).join('');
  const { rx, ry } = SKILLS_ORBITS.outer;
  const ticks: string[] = [];
  for (let a = 0; a < 360; a += 15) {
    const major = a % 45 === 0;
    const r = (a * Math.PI) / 180;
    const ux = Math.cos(r);
    const uy = Math.sin(r);
    const len = major ? 16 : 8;
    const x0 = cx + rx * ux;
    const y0 = cy + ry * uy;
    ticks.push(`<line${attrs({ x1: n1(x0 - (ux * len) / 2), y1: n1(y0 - (uy * len * ry) / rx / 2), x2: n1(x0 + (ux * len) / 2), y2: n1(y0 + (uy * len * ry) / rx / 2), class: major ? 'is-major' : null })}/>`);
  }
  // луч: клин 24° в «круговом» пространстве, сжатый по y до эллипса внешней орбиты
  const R = rx + 30;
  const w = (12 * Math.PI) / 180;
  const beam = `<g class="orbit-beam" transform="translate(${cx} ${cy}) scale(1 ${n1((ry / rx) * 1000) / 1000})"><g class="orbit-beam__rot" data-beam><path d="M0 0L${n1(R * Math.cos(-w))} ${n1(R * Math.sin(-w))}A${R} ${R} 0 0 1 ${n1(R * Math.cos(w))} ${n1(R * Math.sin(w))}Z" fill="url(#orbit-beam-grad)"/></g></g>`;
  const leads = nodes.map((n, i) => `<line class="orbit-lead" data-node="${i}" x1="${n1(n.x)}" y1="${n1(n.y)}" x2="${n1(n.x)}" y2="${n1(n.tagEdgeY)}"/>`).join('');
  const dots = nodes.map((n, i) => `<g class="orbit-node" data-node="${i}" data-orbit="${n.orbit}" data-angle="${n.angleDeg}" transform="translate(${n1(n.x)} ${n1(n.y)})"><circle class="orbit-node__pulse" r="16"/><circle class="orbit-node__pulse orbit-node__pulse--2" r="27"/><circle class="orbit-node__halo" r="7.5"/><circle class="orbit-node__ring" r="5.5"/><circle class="orbit-node__core" r="4"/>${n.orbit === 'outer' ? '<circle class="orbit-node__mid" r="1.6"/>' : ''}</g>`).join('');
  return `<svg class="skills-orbit__rings" viewBox="0 0 ${SKILLS_BOX.w} ${SKILLS_BOX.h}" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">
<defs><linearGradient id="orbit-beam-grad" x1="1" y1="0" x2="0" y2="0"><stop offset="0" stop-color="#ff4f00" stop-opacity="0"/><stop offset="0.55" stop-color="#ff4f00" stop-opacity="0.08"/><stop offset="1" stop-color="#ff4f00" stop-opacity="0.22"/></linearGradient></defs>
${rings}<g class="orbit-ticks">${ticks.join('')}</g>${beam}<g class="orbit-leads">${leads}</g><g class="orbit-nodes">${dots}</g>
</svg>`;
}

function skillsSection(c: RenderContext, t: T): string {
  const s = sectionOf(c, 'skills');
  const nodes = layoutSkillNodes(s.groups);
  const tags = nodes.map((n, i) => {
    const g = s.groups[n.group]!;
    const pos = n.tag === 'up'
      ? `--tx:${cq(n.tagX)};--tw:${cq(n.tagW)};--tb:${cq(SKILLS_BOX.h - n.tagEdgeY)}`
      : `--tx:${cq(n.tagX)};--tw:${cq(n.tagW)};--tt:${cq(n.tagEdgeY)}`;
    return `<div${attrs({ class: `orbit-tag orbit-tag--${n.tag}`, 'data-orbit': n.orbit, 'data-node': String(i), 'data-flow': 'item', style: pos })}><span class="hud-corners" aria-hidden="true"></span>${tx(t, `section.skills.groups.${n.group}.label`, 'dt', { class: 'caption orbit-tag__label' })}<dd><ul class="chips">${skillChips(c, t, g, n.group)}</ul></dd></div>`;
  });
  // в DOM: внутренняя орбита, затем внешняя (порядок чтения); подписи орбит — заголовками колонок списка
  const inner = nodes.map((n, i) => (n.orbit === 'inner' ? tags[i] : '')).join('');
  const outer = nodes.map((n, i) => (n.orbit === 'outer' ? tags[i] : '')).join('');
  const olabel = (o: 'inner' | 'outer') => (s.orbitLabel ? tx(t, `section.skills.orbit.${o}`, 'p', { class: `orbit-col__label orbit-col__label--${o}`, 'aria-hidden': 'true' }) : '');
  const still = c.assets.stills
    ? `<img${attrs({ class: 'skills-orbit__still', src: c.assets.stills.hero.src, width: c.assets.stills.hero.width, height: c.assets.stills.hero.height, alt: '', loading: 'lazy', decoding: 'async' })}>`
    : '';
  return `<section${attrs({ id: 'skills', class: 'section skills-orbit', 'aria-labelledby': 'skills-title', 'data-section': 'skills', 'data-text': SECTION_LAYOUT.skills.text })}>
<div class="skills-orbit__frame">
<div class="skills-orbit__head">${plate('left', sectionTitle(t, 'skills'), 'skills-orbit__plate')}</div>
<div class="skills-orbit__stage" data-skills-stage>
<div class="skills-orbit__instrument" aria-hidden="true">${orbitSvg(nodes)}${still}<i class="skills-orbit__drone" data-drone-station="skills"></i></div>
<div class="skills-orbit__groups" data-plate="skills"><div class="skills-orbit__bg" aria-hidden="true"></div><div class="orbit-col orbit-col--inner">${olabel('inner')}<dl class="orbit-col__list">${inner}</dl></div><div class="orbit-col orbit-col--outer">${olabel('outer')}<dl class="orbit-col__list">${outer}</dl></div></div>
</div>
</div>
</section>`;
}

// ---------- опыт и образование: маршрут полёта (R41) ----------

/** Колонки карточек по порядку вех (сетка 12): техник 5–8, заведующий 8–12, колледж 9–12, ДПО 6–10. */
const ROUTE_COLS: Array<[number, number]> = [[5, 9], [8, 13], [9, 13], [6, 11]];

interface Waypoint { id: 'experience' | 'education'; i: number; e: Section['entries'][number] }

function waypointHtml(c: RenderContext, t: T, w: Waypoint, k: number, branch: boolean): string {
  const key = `section.${w.id}.entries.${w.i}`;
  const [c0, c1] = ROUTE_COLS[k % ROUTE_COLS.length]!;
  const e = w.e;
  const date = e.marker ? tx(t, `${key}.marker`, 'span', { class: 'waypoint__date', 'aria-hidden': 'true' }) : '';
  const now = e.current
    ? `${tx(t, 'ui.now', 'span', { class: 'waypoint__now', 'aria-hidden': 'true' })}${tx(t, 'ui.nowSr', 'span', { class: 'visually-hidden' })}`
    : '';
  const titleId = `wp-${w.id}-${w.i}`;
  let body: string;
  if (e.tags.length) {
    const rows = e.tags.map((tg, j) => `<div class="route__tag-row">${tx(t, `${key}.tags.${j}.label`, 'dt', { class: 'caption' })}<dd><ul class="chips">${tg.items.map((_, m) => tx(t, `${key}.tags.${j}.item.${m}`, 'li', { class: 'chip' })).join('')}</ul></dd></div>`).join('');
    const listId = `${titleId}-more`;
    const more = e.items.length
      ? `<button${attrs({ type: 'button', class: 'waypoint__more', 'aria-expanded': 'true', 'aria-controls': listId, 'data-disclosure': true, hidden: true })}>${tx(t, 'ui.detailsMore', 'span', { class: 'waypoint__more-open' })}${tx(t, 'ui.detailsLess', 'span', { class: 'waypoint__more-close' })} ${arrow('down', 'waypoint__chevron')}</button>
<div class="waypoint__drawer" data-drawer><ul${attrs({ class: 'lines', id: listId })}>${e.items.map((_, j) => tx(t, `${key}.items.${j}`, 'li', { class: 'lines__item' })).join('')}</ul></div>`
      : '';
    body = `<dl class="route__tags">${rows}</dl>${more}`;
  } else if (e.items.length === 1) {
    body = tx(t, `${key}.items.0`, 'p', { class: 'waypoint__text' });
  } else {
    body = e.items.length ? `<ul class="lines">${e.items.map((_, j) => tx(t, `${key}.items.${j}`, 'li', { class: 'lines__item' })).join('')}</ul>` : '';
  }
  return `<li${attrs({ class: 'waypoint', 'data-waypoint': String(k), 'data-now': e.current ? '' : null, 'data-branch': branch ? '' : null, 'data-hollow': e.marker ? null : '', style: `--c0:${c0};--c1:${c1}` })}>
<span class="waypoint__pin" aria-hidden="true"><span class="waypoint__tick"></span><span class="waypoint__mark"></span>${date}</span>
<article${attrs({ class: 'waypoint__card', 'aria-labelledby': titleId, 'data-plate': 'route', 'data-flow': 'item' })}>
<div class="waypoint__bg" aria-hidden="true"></div>
${tx(t, `${key}.title`, 'h3', { id: titleId, class: 'waypoint__title' })}
${e.period ? `<p class="waypoint__period caption">${tx(t, `${key}.period`)}${now}</p>` : now ? `<p class="waypoint__period caption">${now}</p>` : ''}
${body}
</article>
</li>`;
}

/**
 * Опыт и образование одним маршрутом: обёртка .route-band (якоря #experience / #education на месте),
 * вехи по хронологии (опыт в site.json — новое сверху, здесь переворачиваем). Линию, самолётик и вспышки
 * строит клиент (src/client/route.ts) по центрам .waypoint__mark; без JS — вехи и карточки, линия CSS.
 */
function routeBand(c: RenderContext, t: T, ids: Array<'experience' | 'education'>): string {
  const wpsOf = (id: 'experience' | 'education'): Waypoint[] => {
    const list = sectionOf(c, id).entries.map((e, i) => ({ id, i, e }));
    return id === 'experience' ? list.reverse() : list;
  };
  const hasDated = ids.some((id) => wpsOf(id).some((w) => w.e.marker));
  let k = 0;
  const list = (id: 'experience' | 'education') => {
    const aria = id === 'experience' ? 'ui.routeExperienceAria' : 'ui.routeEducationAria';
    return `<ol${attrs({ class: 'route__list', 'aria-label': t(aria), 'data-i18n-attr': `aria-label:${aria}` })}>${wpsOf(id).map((w) => waypointHtml(c, t, w, k++, hasDated && !w.e.marker)).join('\n')}</ol>`;
  };
  const head = (id: 'experience' | 'education') => {
    const org = id === 'experience' && sectionOf(c, id).org ? `\n${tx(t, 'section.experience.org', 'p', { class: 'subhead', 'data-flow': 'lines' })}` : '';
    return `${sectionTitle(t, id)}${org}`;
  };
  const sec = (id: 'experience' | 'education') => {
    const side = SECTION_LAYOUT[id].text;
    return `<section${attrs({ id, class: `section route-sec route-sec--${id} section--${side}`, 'aria-labelledby': `${id}-title`, 'data-section': id, 'data-text': side })}>
${plate(side, head(id), 'route-sec__plate')}
${paras(c, t, id)}
${list(id)}
</section>`;
  };
  return `<div class="route-band" data-route-band>
<svg class="route" aria-hidden="true" focusable="false" data-route-svg></svg>
<span class="route__plane" aria-hidden="true" data-route-plane><svg viewBox="-16 -10 30 20" focusable="false"><path d="M13 0L-6-8.5l3 7.3H-11l-2.6-3.3H-15l1.6 4.5L-15 4.9h1.4l2.6-3.3h8L-6 8.5z"/></svg></span>
${ids.map(sec).join('\n')}
</div>`;
}

// ---------- контакты: каналы связи (R41) ----------

/** Ф3: место переноса адреса — только после «@» и «/» (не в начале и не в конце строки), никогда посреди слова. */
export const breakAfterSeparators = (value: string): string => esc(value).replace(/(?<=.)([@/])(?=.)/g, '$1<wbr>');

function contactsSection(c: RenderContext, t: T): string {
  const { contacts, links } = c.content.site;
  const rows: Array<{ label: string; value: string; href: string; external: boolean }> = [];
  const tg = contacts.telegram.value;
  if (contacts.email.value) rows.push({ label: tx(t, 'ui.email'), value: contacts.email.value, href: `mailto:${contacts.email.value}`, external: false });
  if (tg) rows.push({ label: 'Telegram', value: `@${tg.replace(/\/$/, '').split('/').pop()}`, href: tg, external: true });
  rows.push({ label: 'GitHub', value: hostPath(links.github), href: links.github, external: true });
  rows.push({ label: 'GitFlic', value: hostPath(links.gitflic), href: links.gitflic, external: true });
  const items = rows.map((r, i) => `<li data-flow="item"><a${attrs({
    class: 'channel', href: r.href, target: r.external ? '_blank' : null, rel: r.external ? 'me noopener' : null,
    'data-host': r.external ? hostPath(r.href).split('/')[0] : null, style: `--i:${rows.length - 1 - i};--chars:${r.value.length}`,
  })}><span class="hud-corners" aria-hidden="true"></span><span class="channel__label caption">${r.label}</span><span class="channel__line"><span class="channel__value">${breakAfterSeparators(r.value)}</span>${r.external ? `${newTab(t)} ${arrow('ne')}` : tx(t, 'ui.mailtoHint', 'span', { class: 'visually-hidden' })}</span></a></li>`).join('');
  const pdf = pdfLink(c, t, 'ui.resumePdf', 'channel-pdf');
  return `<section${attrs({ id: 'contacts', class: 'section section--center contacts-sec', 'aria-labelledby': 'contacts-title', 'data-section': 'contacts', 'data-text': SECTION_LAYOUT.contacts.text })}>
${plate('center', `${sectionTitle(t, 'contacts')}
<ul${attrs({ class: 'channels', 'aria-label': t('ui.channelsAria'), 'data-i18n-attr': 'aria-label:ui.channelsAria' })}>${items}</ul>
${pdf ? `<p class="channel-pdf-row" data-flow="item">${pdf}</p>` : ''}`, 'contacts-sec__plate')}
</section>`;
}

function wrapSection(id: SectionId, body: string): string {
  const side = SECTION_LAYOUT[id].text;
  return `<section${attrs({ id, class: `section section--${side}`, 'aria-labelledby': `${id}-title`, 'data-section': id, 'data-text': side })}>
${plate(side, body)}
</section>`;
}

const SECTION_RENDER: Record<SectionId, (c: RenderContext, t: T) => string> = {
  hero: heroSection,
  fact70: fact70Section,
  projects: projectsSection,
  skills: skillsSection,
  experience: (c, t) => routeBand(c, t, ['experience']),
  education: (c, t) => routeBand(c, t, ['education']),
  contacts: contactsSection,
};

/** Главная: секции по порядку site.json; опыт и образование подряд — один маршрут (.route-band). */
function homeMain(c: RenderContext, t: T) {
  const ids = c.content.site.sections.map((s) => s.id);
  const out: string[] = [];
  for (let i = 0; i < ids.length; i++) {
    const id = ids[i]!;
    if (id === 'experience' && ids[i + 1] === 'education') { out.push(routeBand(c, t, ['experience', 'education'])); i++; continue; }
    out.push(SECTION_RENDER[id](c, t));
  }
  return out.join('\n');
}

// ---------- проекты и авторы ----------

function projectsMain(c: RenderContext, t: T) {
  // H1 — короткий «Все проекты», title вкладки — с именем (Ф7)
  return `<section class="section section--wide page" aria-labelledby="page-title">
${plate('wide', `${tx(t, 'ui.allProjects', 'h1', { id: 'page-title', class: 'h2', 'data-flow': 'words' })}
${projectList(c.content.projects, t, 2)}
<p class="projects__more">${routeLink(c, t, 'home', 'ui.home')}</p>`)}
</section>`;
}

function creditsMain(c: RenderContext, t: T) {
  return `<section class="section section--left page" aria-labelledby="page-title">
${plate('left', `${tx(t, 'ui.credits', 'h1', { id: 'page-title', class: 'h2', 'data-flow': 'words' })}
${creditsBody(c, t, 2)}`)}
</section>`;
}

export function renderPage(c: RenderContext): string {
  const t = translator(buildDictionaries(c.content)[c.lang]);
  const main = c.route === 'home' ? homeMain(c, t) : c.route === 'projects' ? projectsMain(c, t) : creditsMain(c, t);
  return layout(c, main);
}

// ---------- корень, 404, sitemap, robots ----------

function bilingualShell(c: RenderContext, title: string, headExtra: string, body: string) {
  return `<!doctype html>
<html lang="ru" class="shell">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<link rel="icon" type="image/svg+xml"${attrs({ href: `${c.config.base}favicon.svg` })}>
${c.assets.styles.map((h) => `<link rel="stylesheet"${attrs({ href: h })}>`).join('\n')}
${headExtra}
</head>
<body>
<div class="sky" aria-hidden="true"></div>
<main id="main" class="lang-choice">
${plate('center', body)}
</main>
</body>
</html>
`;
}

const langLinks = (c: RenderContext) =>
  `<ul class="lang-choice__list">${LANGS.map((l) => `<li><a${attrs({ href: routePath(l, 'home', c.config.base), hreflang: l, lang: l })}>${LANG_META[l].name}</a></li>`).join('')}</ul>`;

/** dist/index.html: выбор языка скриптом (запомненный → язык браузера), без JS — ссылки. */
export function renderRootIndex(c: RenderContext): string {
  const { site } = c.content;
  const base = c.config.base;
  const script = `(function(){var detectLang=${detectLang.toString().replace(/\s+/g, ' ')};var s=null;try{s=localStorage.getItem(${JSON.stringify(LANG_STORAGE_KEY)})}catch(e){}var l=detectLang(s,navigator.languages||[navigator.language||'']);location.replace(${JSON.stringify(base)}+l+'/');})();`;
  const headExtra = `<meta name="description"${attrs({ content: `${site.meta.home.description.ru} / ${site.meta.home.description.en}` })}>
<link rel="canonical"${attrs({ href: c.config.siteUrl })}>
${LANGS.map((l) => `<link rel="alternate"${attrs({ hreflang: l, href: absUrl(c.config.siteUrl, base, routePath(l, 'home', base)) })}>`).join('\n')}
<link rel="alternate" hreflang="x-default"${attrs({ href: c.config.siteUrl })}>
<script>${script}</script>`;
  const body = `<h1 class="h2">${esc(site.name.ru)}<span lang="en" class="lang-choice__alt"> / ${esc(site.name.en)}</span></h1>
<p>${esc(site.ui.chooseLanguage.ru)}<span lang="en"> / ${esc(site.ui.chooseLanguage.en)}</span></p>
${langLinks(c)}`;
  return bilingualShell(c, `${site.name.ru} / ${site.name.en}`, headExtra, body);
}

export function render404(c: RenderContext): string {
  const { ui } = c.content.site;
  const body = `<h1 class="h2">${esc(ui.notFoundTitle.ru)}<span lang="en" class="lang-choice__alt"> / ${esc(ui.notFoundTitle.en)}</span></h1>
<p>${esc(ui.notFoundText.ru)}</p>
<p lang="en">${esc(ui.notFoundText.en)}</p>
${langLinks(c)}`;
  return bilingualShell(c, `404 — ${ui.notFoundTitle.ru} / ${ui.notFoundTitle.en}`, '<meta name="robots" content="noindex">', body);
}

export function renderSitemap(config: RenderContext['config']): string {
  const abs = (l: Lang, r: Route) => absUrl(config.siteUrl, config.base, routePath(l, r, config.base));
  const urls = ROUTES.flatMap((r) =>
    LANGS.map((l) => `  <url>
    <loc>${esc(abs(l, r))}</loc>
${LANGS.map((a) => `    <xhtml:link rel="alternate" hreflang="${a}" href="${esc(abs(a, r))}"/>`).join('\n')}
    <xhtml:link rel="alternate" hreflang="x-default" href="${esc(xDefault(config, r))}"/>
  </url>`),
  );
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">
${urls.join('\n')}
</urlset>
`;
}

export function renderRobots(config: RenderContext['config']): string {
  return `User-agent: *\nAllow: /\n\nSitemap: ${config.siteUrl}sitemap.xml\n`;
}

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
 * v3.1 (docs/tz-v3/concept-v3.1.md): весь сайт — один лист конструкторского документа. Непрозрачная бумага, рамка
 * с полем подшивки (номера листов 1–5 — навигация), шапка-визитка, основная надпись, спецификация документов,
 * одна линия маршрута «образование → практика», перечень проектов. 3D — только внутри окна «Вид А»
 * ([data-scene-view]: sticky, колонки 7–12 на ПК, полоса 200 px под шапкой на телефоне); текст в окно не заходит.
 * Без blur, теней, свечений, скосов и градиентов в интерфейсе.
 *
 * Превью (preview: true) — одна страница для артефакта claude.ai: все пути относительные (base './'),
 * язык меняется только внутри страницы, «Авторы» раскрываются на месте, без PDF.
 */
import type { Content } from '../content/content.ts';
import { type Project, ribbonOrder } from '../content/projects.ts';
import { type Certificate, LANGS, type Lang, type PreloaderEvent, type SectionId } from '../content/schema.ts';
import { LANG_META, LANG_STORAGE_KEY, otherLang } from '../shared/langs.ts';
import { detectLang } from '../shared/lang.ts';
import { SHEET_IDS, type SheetId } from '../shared/flight.ts';
import { THEME_RECHECK_MS, THEME_STORAGE_KEY, themeAt } from '../shared/theme.ts';
import { ROUTES, type Route, routePath } from '../shared/routes.ts';
import { type Dictionaries, buildDictionaries, translator } from './dictionary.ts';
import { attrs, esc, jsonForScript } from './html.ts';
import { arrow, motionIcon } from './icons.ts';

export interface ImageRef {
  src: string;
  /** srcset с базовым путём (необязательно) */
  srcset?: string;
  width?: number;
  height?: number;
  /** Вариант для портретной ориентации (телефон) */
  portrait?: string;
}

/** Модель и статичный рендер одного проекта (готовит сборка: scripts/lib/project-media.ts). */
export interface ExhibitAssets {
  /** Путь модели от корня сайта (без base; в превью — *.gltf.json) или null — файла нет */
  model: string | null;
  temporary: boolean;
  /** Устаревшие кадры витрины v2 (не выводятся) */
  hero?: ImageRef;
  exploded?: ImageRef;
  action?: ImageRef;
  /** Статичный рендер общего вида: render-hero → WebP 640/960 (srcset) — окно «Вид А» без WebGL */
  ribbon?: ImageRef;
}

/** Файлы документа об образовании на сайте (сборка: scripts/lib/certificates.ts). */
export interface CertificateAssets {
  /** Миниатюра 64 px и 128 px (DPR 2) */
  thumb: ImageRef & { src2x?: string };
  /** Страница для просмотра в лайтбоксе (WebP) */
  page: ImageRef;
  /** PDF (полная сборка) или null (превью — без PDF) */
  pdf: string | null;
}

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
    /** Модели и рендеры проектов по slug (featured-проекты с полем model) */
    exhibits?: Record<string, ExhibitAssets>;
    /** Документы об образовании по slug */
    certificates?: Record<string, CertificateAssets>;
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
  /** Порядок секций главной (id элементов) */
  sections: SectionId[];
  /** Строки лога прелоадера (на английском в обеих версиях — решение копирайтера) */
  preloader: Partial<Record<PreloaderEvent, string>>;
  projectsCount: number;
  /** Проекты с моделью: slug, путь модели от корня сайта или null */
  showcase?: Array<{ slug: string; model: string | null; temporary: boolean }>;
}

type T = (k: string) => string;

const absUrl = (siteUrl: string, base: string, path: string) => siteUrl + path.slice(base.length);

/** x-default: для главной — корень с выбором языка, для остальных — английская версия. */
const xDefault = (config: RenderContext['config'], route: Route) =>
  route === 'home' ? config.siteUrl : absUrl(config.siteUrl, config.base, routePath('en', route, config.base));

/**
 * До первой отрисовки: класс js, повторный заход, движение и палитра листа по местному времени
 * (класс theme-day | theme-twilight | theme-night на <html> до загрузки CSS — без вспышки бумаги ночью;
 * ручной выбор — localStorage theme.mode). Перепроверка времени — раз в 10 минут.
 */
export const BOOT_SCRIPT = `(function(d){d.classList.add('js');try{if(sessionStorage.getItem('preloader.seen'))d.classList.add('repeat')}catch(e){}var on=false;try{on=localStorage.getItem('motion.enabled')==='1'}catch(e){}if(on)d.classList.add('motion-enabled');else if(matchMedia('(prefers-reduced-motion: reduce)').matches)d.classList.add('motion-reduced');var themeAt=${themeAt.toString().replace(/\s+/g, ' ')};function apply(){var m='auto';try{m=localStorage.getItem(${JSON.stringify(THEME_STORAGE_KEY)})||'auto'}catch(e){}var n=new Date();var t=m==='day'||m==='twilight'||m==='night'?m:themeAt(n.getMonth(),n.getHours()*60+n.getMinutes());d.classList.remove('theme-day','theme-twilight','theme-night');d.classList.add('theme-'+t);d.setAttribute('data-theme-mode',m)}apply();window.__applyTheme=apply;setInterval(function(){(window.__applyTheme||apply)()},${THEME_RECHECK_MS})})(document.documentElement)`;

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
  return `<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title data-i18n="meta.${route}.title">${esc(t(`meta.${route}.title`))}</title>
${seo}
<meta name="description"${attrs({ content: t(`meta.${route}.description`), 'data-i18n-attr': `content:meta.${route}.description` })}>
<meta name="theme-color" content="#F3F0E7">
<link rel="icon" type="image/svg+xml"${attrs({ href: `${config.base}favicon.svg` })}>
<script>${BOOT_SCRIPT}</script>
${preload}
${assets.styles.map((h) => `<link rel="stylesheet"${attrs({ href: h })}>`).join('\n')}
${assets.scripts.map((s) => `<script type="module"${attrs({ src: s })}></script>`).join('\n')}
</head>`;
}

/** Элемент с текстом из словаря и атрибутом data-i18n. */
function tx(t: T, key: string, tag = 'span', extra: Record<string, string | boolean | number | null | undefined> = {}) {
  return `<${tag}${attrs({ ...extra, 'data-i18n': key })}>${esc(t(key))}</${tag}>`;
}

function routeLink(c: RenderContext, t: T, route: Route, key: string, hash = '', cls: string | null = null) {
  return `<a${attrs({ class: cls, href: routePath(c.lang, route, c.config.base) + hash, 'data-route': route, 'data-hash': hash || null, 'data-i18n': key })}>${esc(t(key))}</a>`;
}

const newTab = (t: T) => tx(t, 'ui.newTab', 'span', { class: 'visually-hidden' });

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

function langSwitch(c: RenderContext, t: T, cls = 'lang-switch'): string {
  const items = LANGS.map((l) => {
    const current = l === c.lang;
    const common = { lang: l, 'aria-label': `${LANG_META[l].label}, ${LANG_META[l].name}`, 'data-lang-switch': l, class: 'lang-switch__item' };
    return c.preview
      ? `<li><button${attrs({ ...common, type: 'button', 'aria-pressed': String(current) })}>${LANG_META[l].label}</button></li>`
      : `<li><a${attrs({ ...common, href: routePath(l, c.route, c.config.base), hreflang: l, 'aria-current': current ? 'true' : null })}>${LANG_META[l].label}</a></li>`;
  }).join('');
  return `<ul${attrs({ class: cls, 'aria-label': t('ui.langSwitchLabel'), 'data-i18n-attr': 'aria-label:ui.langSwitchLabel' })}>${items}</ul>`;
}

/** Значки палитры: день — круг, сумерки — полукруг, ночь — серп, авто — круг с засечкой «А» (рисуются линией листа). */
const THEME_ICONS = {
  auto: '<circle cx="8" cy="8" r="5.5"/><path d="M5.6 11 8 4.6l2.4 6.4M6.5 8.9h3"/>',
  day: '<circle cx="8" cy="8" r="5.5"/>',
  twilight: '<circle cx="8" cy="8" r="5.5"/><path d="M8 2.5v11A5.5 5.5 0 0 1 8 2.5z" class="fill"/>',
  night: '<path d="M10.8 2.9A5.5 5.5 0 1 0 13.1 10 4.4 4.4 0 0 1 10.8 2.9z"/>',
} as const;

function themeButton(t: T): string {
  const icons = Object.entries(THEME_ICONS).map(([k, d]) => `<svg class="theme-btn__icon theme-btn__icon--${k}" viewBox="0 0 16 16" aria-hidden="true" focusable="false">${d}</svg>`).join('');
  return `<button${attrs({ type: 'button', class: 'theme-btn', 'data-theme-btn': true, hidden: true, 'aria-label': `${t('v31.theme.label')}: ${t('v31.theme.auto')}` })}>${icons}</button>`;
}

interface Channel { key: string; label: string; value: string; href: string; external: boolean; kind: 'email' | 'telegram' | 'github' | 'gitflic' }

const hostPath = (url: string) => url.replace(/^https:\/\//, '').replace(/\/$/, '');

function channels(c: RenderContext, t: T): Channel[] {
  const { contacts, links } = c.content.site;
  const rows: Channel[] = [];
  if (contacts.email.value) rows.push({ key: 'ui.email', label: t('ui.email'), value: contacts.email.value, href: `mailto:${contacts.email.value}`, external: false, kind: 'email' });
  const tg = contacts.telegram.value;
  if (tg) rows.push({ key: '', label: 'Telegram', value: `@${tg.replace(/\/$/, '').split('/').pop()}`, href: tg, external: true, kind: 'telegram' });
  rows.push({ key: '', label: 'GitHub', value: hostPath(links.github), href: links.github, external: true, kind: 'github' });
  rows.push({ key: '', label: 'GitFlic', value: hostPath(links.gitflic), href: links.gitflic, external: true, kind: 'gitflic' });
  return rows;
}

/** Значки каналов связи — только в шапке (концепт v3.1 §2.1: «значки только у каналов связи»). */
const CHANNEL_ICONS: Record<Channel['kind'], string> = {
  email: '<rect x="1.5" y="3.5" width="13" height="9"/><path d="m1.5 3.5 6.5 5 6.5-5"/>',
  telegram: '<path d="M14.5 2.5 1.5 7.6l4.3 1.5 1.6 4.4 2.3-2.6 3.1 2.3z"/><path d="m5.8 9.1 6.4-4.6"/>',
  github: '<path d="M5.5 2.5h5l3 3v8h-11v-11h3z"/><path d="M5.3 8.2 3.8 9.7l1.5 1.5M10.7 8.2l1.5 1.5-1.5 1.5"/>',
  gitflic: '<path d="M2.5 2.5h11v11h-11z"/><path d="M5.3 6.2 3.8 7.7l1.5 1.5M10.7 6.2l1.5 1.5-1.5 1.5M8.8 5.3 7.2 10.7"/>',
};
const channelIcon = (k: Channel['kind']) => `<svg class="ch-icon" viewBox="0 0 16 16" aria-hidden="true" focusable="false">${CHANNEL_ICONS[k]}</svg>`;

function channelLink(t: T, ch: Channel, cls: string, show: 'value' | 'label' | 'icon' | 'both'): string {
  const text = show === 'icon'
    ? `${channelIcon(ch.kind)}<span class="visually-hidden">${esc(ch.label)}: ${esc(ch.value)}</span>`
    : show === 'label' ? esc(ch.label) : show === 'both' ? `${esc(ch.label)} ${esc(ch.value)}` : esc(ch.value);
  return `<a${attrs({ class: cls, href: ch.href, target: ch.external ? '_blank' : null, rel: ch.external ? 'me noopener' : null, 'data-channel': ch.kind })}>${text}${ch.external ? newTab(t) : tx(t, 'ui.mailtoHint', 'span', { class: 'visually-hidden' })}</a>`;
}

const fullName = (c: RenderContext, t: T) => (c.content.site.person ? `${t('person.surname')} ${t('person.givenNames')}` : t('site.name'));

/**
 * Шапка-визитка (концепт v3.1 §5 StampHeader, v3 §1.2): непрозрачная полоса, графы штампа — ФИО, роль, каналы связи,
 * «Резюме PDF», язык, палитра. Всегда на виду (sticky). 390 px: «Терсков А. И.» + почта и Telegram значками +
 * кнопка «Визитка» (лист <dialog> со всеми каналами и номерами листов).
 */
function header(c: RenderContext, t: T): string {
  const ch = channels(c, t);
  const home = c.route === 'home';
  const nameAttrs = home
    ? { class: 'stamp-header__name', href: '#hero' }
    : { class: 'stamp-header__name', href: routePath(c.lang, 'home', c.config.base), 'data-route': 'home' };
  const person = c.content.site.person;
  const name = person
    ? `<a${attrs(nameAttrs)}><span class="stamp-header__full">${tx(t, 'person.surname')} ${tx(t, 'person.givenNames')}</span><span class="stamp-header__short" aria-hidden="true">${tx(t, 'person.short')}</span></a>`
    : `<a${attrs(nameAttrs)}>${tx(t, 'site.name')}</a>`;
  const quick = ch.filter((x) => x.kind === 'email' || x.kind === 'telegram').map((x) => `<li>${channelLink(t, x, 'stamp-header__icon', 'icon')}</li>`).join('');
  return `<header class="stamp-header" data-header>
${name}
${tx(t, 'site.role', 'span', { class: 'stamp-header__role' })}
<ul${attrs({ class: 'stamp-header__channels', 'aria-label': t('ui.channelsAria'), 'data-i18n-attr': 'aria-label:ui.channelsAria' })}>${ch.map((x) => `<li>${channelLink(t, x, 'stamp-header__ch', x.kind === 'email' ? 'value' : x.kind === 'telegram' ? 'both' : 'label')}</li>`).join('')}</ul>
${pdfLink(c, t, 'ui.resumePdfShort', 'stamp-header__pdf')}
${langSwitch(c, t)}
${themeButton(t)}
<ul class="stamp-header__quick">${quick}</ul>
<button${attrs({ type: 'button', class: 'stamp-header__card', 'data-card-open': true, 'aria-haspopup': 'dialog', 'aria-controls': 'card-sheet' })}>${tx(t, 'v31.card.open')} ${arrow('down')}</button>
</header>
${cardSheet(c, t, ch)}`;
}

/** Лист «Визитка» (390 px): все каналы текстом, резюме, язык, палитра, листы 1–5. */
function cardSheet(c: RenderContext, t: T, ch: Channel[]): string {
  const sheets = c.route === 'home'
    ? `<ol class="card-sheet__sheets">${SHEET_IDS.map((id, i) => `<li><a${attrs({ href: `#${id}`, 'data-card-close': true })}><span class="card-sheet__n">${i + 1}</span>${tx(t, sheetTitleKey(id))}</a></li>`).join('')}</ol>`
    : `<ul class="card-sheet__sheets"><li>${routeLink(c, t, 'home', 'ui.home')}</li><li>${routeLink(c, t, 'projects', 'ui.allProjects')}</li></ul>`;
  return `<dialog${attrs({ class: 'card-sheet', id: 'card-sheet', 'aria-labelledby': 'card-sheet-title', 'data-card': true })}>
<div class="card-sheet__bar">${tx(t, 'v31.card.title', 'h2', { id: 'card-sheet-title', class: 'card-sheet__title' })}<button${attrs({ type: 'button', class: 'card-sheet__close', 'data-card-close': true, 'aria-label': t('v31.card.close'), 'data-i18n-attr': 'aria-label:v31.card.close' })}>✕</button></div>
<p class="card-sheet__name">${esc(fullName(c, t))}</p>
<dl class="card-sheet__channels">${ch.map((x) => `<div><dt class="label">${esc(x.label)}</dt><dd>${channelLink(t, x, 'card-sheet__ch', 'value')}</dd></div>`).join('')}</dl>
<div class="card-sheet__row">${pdfLink(c, t, 'ui.resumePdfShort', 'card-sheet__pdf')}${langSwitch(c, t, 'lang-switch lang-switch--card')}</div>
${sheets}
</dialog>`;
}

const sheetTitleKey = (id: SheetId) => (id === 'hero' ? 'v31.sheet.who' : id === 'contacts' ? 'v31.sheet.contacts' : id === 'projects' ? 'v31.projects.title' : `section.${id}.title`);

/** Поле подшивки: номера листов 1–5 (навигация по этажам), текущий залит ink. */
function binding(t: T): string {
  return `<nav${attrs({ class: 'binding', 'aria-label': t('v31.sheet.nav'), 'data-i18n-attr': 'aria-label:v31.sheet.nav' })}><ol class="binding__list">${SHEET_IDS.map((id, i) => `<li><a${attrs({ href: `#${id}`, class: 'binding__n', 'data-binding': id })}>${i + 1}<span class="binding__title">${tx(t, sheetTitleKey(id))}</span></a></li>`).join('')}</ol></nav>`;
}

const ZONES = 'ABCDEFGHIJKL';
const zones = () => `<div class="zones" aria-hidden="true">${[...ZONES].map((z) => `<span>${z}</span>`).join('')}</div>`;

/** Номер листа над блоком: «Лист N» + название (label + основная линия сверху). */
const sheetNum = (t: T, n: number, titleKey?: string) =>
  `<p class="sheet-num">${tx(t, 'v31.sheet.label', 'span', { class: 'label' })} <span class="label sheet-num__n">${n}</span>${titleKey ? ` ${tx(t, titleKey, 'span', { class: 'sheet-num__title' })}` : ''}</p>`;

/** Тексты лицензий в dist/licenses/ (заявки исследователя Л1, Л2): OFL шрифтов и сводка сторонних пакетов (Vite build.license). */
export const LICENSE_FILES = ['OpenGostTypeB-Regular.LICENSE.txt', 'OpenGostTypeA-Regular.LICENSE.txt', 'OFL-Commissioner.txt', 'third-party.md'] as const;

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


function creditsFooterLink(c: RenderContext, t: T): string {
  return c.preview
    ? `<button${attrs({ type: 'button', class: 'link-like', 'aria-expanded': 'false', 'aria-controls': 'credits-panel', 'data-disclosure': 'credits' })}>${tx(t, 'ui.credits')}</button>`
    : routeLink(c, t, 'credits', 'ui.credits');
}

/**
 * Подвал — лист 5 «Контакты» (п. 9: дублирование контактов): визитка крупно, каналы с подписями граф, резюме,
 * авторы и лицензии, © и «К началу».
 */
function footer(c: RenderContext, t: T): string {
  const ch = channels(c, t);
  const home = c.route === 'home';
  const panel = c.preview ? `<div class="sheet-foot__panel" id="credits-panel">${creditsBody(c, t, 2)}</div>` : '';
  const caption = (x: Channel) => x.kind === 'email' ? tx(t, 'v31.footer.mail', 'span', { class: 'label' }) : x.kind === 'telegram' ? '<span class="label">Telegram</span>' : `${tx(t, 'v31.footer.code', 'span', { class: 'label' })}<span class="label"> · ${esc(x.label)}</span>`;
  const pdf = pdfLink(c, t, 'ui.resumePdf', 'sheet-foot__pdf');
  return `<footer${attrs({ class: 'sheet-foot', id: home ? 'contacts' : null, 'data-section': home ? 'contacts' : null, 'aria-labelledby': home ? 'contacts-title' : null })}>
${home ? sheetNum(t, 5) : ''}
<div class="sheet-foot__grid">
<div class="sheet-foot__card">
${home ? tx(t, 'v31.sheet.contacts', 'h2', { id: 'contacts-title', class: 'label sheet-foot__h' }) : ''}
<p class="sheet-foot__name">${esc(fullName(c, t))}</p>
${tx(t, 'site.role', 'p', { class: 'sheet-foot__role' })}
</div>
<ul${attrs({ class: 'sheet-foot__channels', 'aria-label': t('ui.contactsList'), 'data-i18n-attr': 'aria-label:ui.contactsList' })}>${ch.map((x) => `<li>${caption(x)}${channelLink(t, x, 'sheet-foot__ch', 'value')}</li>`).join('')}</ul>
<div class="sheet-foot__meta">
${pdf ? `<p>${tx(t, 'v31.footer.file', 'span', { class: 'label' })}${pdf}</p>` : ''}
<p>${creditsFooterLink(c, t)}</p>
${tx(t, 'ui.copyright', 'p', { class: 'label sheet-foot__copy' })}
<p><a class="sheet-foot__top" href="#main">${tx(t, 'ui.backToTop')} ${arrow('up')}</a></p>
</div>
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
      ? c.content.projects.filter((p) => p.featured && p.media).map((p) => {
        const a = c.assets.exhibits?.[p.slug];
        return { slug: p.slug, model: a?.model ?? null, temporary: a?.temporary ?? p.media?.temporary ?? true };
      })
      : [],
  };
  return `<script type="application/json" id="site-data">${jsonForScript(data)}</script>`;
}

/** Лоадер (О1): строки лога в одну строку, курсор в конце строки; чертёжный стиль — графа на бумаге. */
function preloader(t: T, c: RenderContext): string {
  if (c.route !== 'home') return '';
  return `<div class="preloader" data-preloader>
<div class="preloader__plate">
<p class="preloader__head label" aria-hidden="true">UART · 115200</p>
<pre class="preloader__log" data-preloader-log aria-hidden="true"></pre>
<div class="preloader__runway" aria-hidden="true"><span class="preloader__track"><span class="preloader__done" data-preloader-bar></span></span><span class="preloader__pct" data-preloader-pct>0 %</span></div>
${tx(t, 'ui.preloaderSkip', 'button', { type: 'button', class: 'preloader__skip link-like', 'data-preloader-skip': true })}
</div>
</div>`;
}

/**
 * Управление движением (R31): «Включить анимацию» (система просит меньше движения) и «Пауза анимации»
 * (WCAG 2.2.2: парение дрона и облака). Под окном «Вид А». Без JS кнопки скрыты.
 */
function motionControls(t: T): string {
  return `<div class="motion-ctl" data-motion-ctl hidden>
<button${attrs({ type: 'button', class: 'motion-ctl__btn motion-ctl__enable', 'data-motion-enable': true, hidden: true })}>${motionIcon('play')}${tx(t, 'ui.motionEnable', 'span', { class: 'motion-ctl__label' })}</button>
<button${attrs({ type: 'button', class: 'motion-ctl__btn motion-ctl__pause', 'data-motion-pause': true, 'aria-pressed': 'false', hidden: true })}>${motionIcon('pause')}${motionIcon('play')}${tx(t, 'ui.motionPause', 'span', { class: 'motion-ctl__label' })}</button>
</div>`;
}

function layout(c: RenderContext, main: string, aside = ''): string {
  const dict = buildDictionaries(c.content);
  const t = translator(dict[c.lang]);
  const home = c.route === 'home';
  return `<!doctype html>
<html${attrs({ lang: c.lang, 'data-route': c.route, class: c.preview ? 'is-preview' : null })}>
${head(c, t)}
<body>
${preloader(t, c)}
<p class="visually-hidden" role="status" aria-live="polite" data-live></p>
${tx(t, 'ui.skipLink', 'a', { class: 'skip-link', href: '#main' })}
${header(c, t)}
<div${attrs({ class: home ? 'sheet sheet--home' : 'sheet sheet--page', 'data-sheet': true })}>
${home ? binding(t) : ''}
${zones()}
<div class="sheet__grid">
${aside}
<main id="main" class="sheet__main" tabindex="-1">
${main}
</main>
${footer(c, t)}
</div>
</div>
${home ? lightbox(c, t) : ''}
${siteData(c, dict)}
</body>
</html>
`;
}

// ---------- окно «Вид А» (концепт v3.1 §2.3) ----------

/**
 * Окно «Вид А»: рамка основной линией, обозначение вида над ним, внутри — холст сцены ([data-scene-mount]),
 * слой выносок сцены ([data-scene-layer]), миллиметровка и подпись высоты. Сцена рисует всё 3D внутри
 * прямоугольника [data-scene-view] (getBoundingClientRect каждый кадр; заявки — docs/requests/scene.md).
 * Без WebGL / reduced motion: статичный кадр — небо (постер), площадка «H» (SVG) и рендер дрона; в листе
 * «Пет-проекты» — статичный рендер выбранного проекта или обложка с названием.
 */
function viewWindow(c: RenderContext, t: T): string {
  const p = c.assets.poster;
  const sky = p
    ? `<img${attrs({ class: 'view__sky', src: p.src, srcset: p.srcset, sizes: p.srcset ? '(min-width: 1024px) 50vw, 100vw' : null, width: p.width, height: p.height, alt: '', decoding: 'async', 'data-sky-poster': true })}>`
    : '';
  const s = c.assets.stills;
  const drone = s
    ? `<img${attrs({ class: 'view__drone', src: s.hero.src, width: s.hero.width, height: s.hero.height, alt: '', decoding: 'async', 'data-drone-still': true })}>`
    : '';
  const projects = ribbonOrder(c.content.projects).map((pr) => {
    const a = c.assets.exhibits?.[pr.slug];
    const img = a?.ribbon;
    return img
      ? `<img${attrs({ class: 'view__still', src: null, 'data-src': img.src, 'data-srcset': img.srcset, sizes: '(min-width: 1024px) 40vw, 80vw', width: img.width, height: img.height, alt: '', decoding: 'async', 'data-project-still': pr.slug, hidden: true })}>`
      : `<div${attrs({ class: 'view__cover', 'data-project-still': pr.slug, hidden: true })}><span class="view__cover-t">${tx(t, `project.${pr.slug}.shortTitle`)}</span>${tx(t, `status.${pr.status}`, 'span', { class: 'label' })}</div>`;
  }).join('');
  const callouts = c.content.drone.callouts.map((co, i) => {
    const id = typeof co.anchor === 'string' ? co.anchor.replace(/^anchor_/, '') : `c${i}`;
    return `<div${attrs({ class: 'callout', 'data-callout': id, 'data-anchor': typeof co.anchor === 'string' ? co.anchor : JSON.stringify(co.anchor) })}><dt class="callout__label">${tx(t, `callout.${i}.label`)}</dt><dd class="callout__dd">${tx(t, `callout.${i}.value`, 'span', { class: 'callout__value' })}</dd></div>`;
  }).join('');
  return `<aside class="view" data-view-col>
<div class="view__box" data-view-box>
<p class="view__cap"><span class="view__name">${tx(t, 'v31.view.title')} ${tx(t, 'v31.view.scale', 'span', { class: 'label' })}</span><svg class="view__arrow" viewBox="0 0 40 16" aria-hidden="true" focusable="false"><path d="M1 8h30M24 3l8 5-8 5"/></svg><span class="label view__temp" data-drone-temp>${tx(t, 'ui.droneTemporary')}</span></p>
<figure${attrs({ class: 'view__win', 'data-scene-view': true, 'data-sheet-now': 'hero', role: 'img', 'aria-label': t('v31.view.aria'), 'data-i18n-attr': 'aria-label:v31.view.aria' })}>
<div class="view__static" aria-hidden="true">${sky}
<svg class="view__ground" viewBox="0 0 600 260" preserveAspectRatio="xMidYMax slice" focusable="false"><defs><pattern id="view-hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="6"/></pattern></defs><rect class="view__field" x="0" y="0" width="600" height="260"/><polygon class="view__pad" points="190,60 410,60 490,170 110,170"/><text class="view__h" x="300" y="140" text-anchor="middle">H</text><rect class="view__cut" x="110" y="170" width="380" height="20"/><line class="view__axis" x1="300" y1="-300" x2="300" y2="200"/><polyline class="view__leader" points="490,180 530,214 590,214"/><text class="view__lt" x="534" y="208">${esc(t('v31.view.pad'))}</text></svg>
${drone}</div>
<div class="view__scene" data-scene-mount></div>
<div class="view__projects" aria-hidden="true">${projects}</div>
<div class="view__grid" aria-hidden="true"></div>
<div class="view__layer" data-scene-layer aria-hidden="true"></div>
<span class="view__slot" data-drone-slot aria-hidden="true"></span>
<dl${attrs({ class: 'callouts visually-hidden', 'aria-label': t('ui.calloutsHeading'), 'data-i18n-attr': 'aria-label:ui.calloutsHeading', 'data-scene-callouts': true })}>${callouts}</dl>
<span class="view__alt label" data-view-alt aria-hidden="true">${esc(t('v31.view.alt').replace('{m}', '2'))}</span>
</figure>
${motionControls(t)}
</div>
</aside>`;
}

// ---------- лист 1: основная надпись + технические требования ----------

function heroSheet(c: RenderContext, t: T): string {
  const person = c.content.site.person;
  const skills = sectionOf(c, 'skills');
  const about = sectionOf(c, 'hero');
  const stamp = person
    ? `<div${attrs({ class: 'stamp', role: 'group', 'aria-label': t('v31.stamp.aria'), 'data-i18n-attr': 'aria-label:v31.stamp.aria', 'data-hero-name': true })}>
<h1 id="hero-title" class="stamp__fio"><span class="stamp__surname" data-i18n="person.surname">${esc(t('person.surname'))}</span> <span class="stamp__given" data-i18n="person.givenNames">${esc(t('person.givenNames'))}</span></h1>
<div class="stamp__cell">${tx(t, 'v31.stamp.birth', 'span', { class: 'label' })}<span class="stamp__v"><time datetime="${esc(person.birthDate)}">${esc(t('person.birth'))}</time></span></div>
<div class="stamp__cell">${tx(t, 'v31.stamp.education', 'span', { class: 'label' })}${tx(t, 'person.education', 'span', { class: 'stamp__v' })}</div>
<div class="stamp__cell stamp__cell--role">${tx(t, 'v31.stamp.role', 'span', { class: 'label' })}${tx(t, 'site.role', 'span', { class: 'stamp__v' })}</div>
<div class="stamp__cell stamp__cell--hatch" aria-hidden="true"></div>
<div class="stamp__cell">${tx(t, 'v31.stamp.scale', 'span', { class: 'label' })}<span class="stamp__v">1:1</span></div>
<div class="stamp__cell">${tx(t, 'v31.sheet.of', 'span', { class: 'label' })}<span class="stamp__v">1 / 5</span></div>
</div>`
    : `<div class="stamp" data-hero-name><h1 id="hero-title" class="stamp__fio" data-i18n="site.name">${esc(t('site.name'))}</h1></div>`;
  const techreq = skills.groups.length
    ? `<div class="techreq" id="skills" data-section="skills">
<h2 class="techreq__title" id="skills-title">${tx(t, 'v31.techreq.title')} ${tx(t, 'v31.techreq.sub', 'span', { class: 'label' })}</h2>
<ol class="techreq__list">${skills.groups.map((_, i) => `<li>${tx(t, `section.skills.groups.${i}.label`, 'span', { class: 'techreq__k' })}${tx(t, `section.skills.groups.${i}.value`, 'span', { class: 'techreq__v' })}</li>`).join('')}</ol>
</div>`
    : '';
  return `<section id="hero" class="sheet-block hero" aria-labelledby="hero-title" data-section="hero" data-sheet-block="hero">
${stamp}
<div class="hero__text">
${sheetNum(t, 1, 'v31.sheet.who')}
${about.body.map((_, i) => tx(t, `section.hero.body.${i}`, 'p', { class: 'body hero__about' })).join('\n')}
${techreq}
</div>
</section>`;
}

// ---------- листы 2–3: одна линия маршрута «образование → практика» (О7–О9) ----------

/** Группа спецификации по виду документа (концепт v3.1 §6: разделы как в ГОСТ 2.106). */
export function certGroup(cert: Certificate): 'main' | 'pk' | 'prof' | 'add' | 'other' {
  if (cert.slug.startsWith('diploma')) return 'main';
  if (cert.slug.startsWith('dpo-')) return 'pk';
  if (cert.slug.startsWith('po-')) return 'prof';
  if (cert.slug.startsWith('dop-')) return 'add';
  return 'other';
}

const pad2 = (n: string) => n.padStart(2, '0');
/** ISO → «ДД.ММ.ГГГГ», «ГГГГ» → «ГГГГ» */
export const fmtDate = (iso: string) => {
  const m = /^(\d{4})(?:-(\d{2})-(\d{2}))?$/.exec(iso);
  if (!m) return iso;
  return m[2] ? `${pad2(m[3]!)}.${m[2]}.${m[1]}` : m[1]!;
};
/** ISO → «ММ.ГГГГ» */
const fmtMonth = (iso: string) => {
  const m = /^(\d{4})-(\d{2})/.exec(iso);
  return m ? `${m[2]}.${m[1]}` : iso;
};
/** Графа «Период / дата» (концепт v3.1 §6): period.from–to, иначе date, иначе «—». */
export const certPeriod = (cert: Certificate) =>
  cert.period ? `${fmtMonth(cert.period.from)}–${fmtMonth(cert.period.to)}` : cert.date ? fmtDate(cert.date) : '—';

function specTable(c: RenderContext, t: T): string {
  const certs = c.content.certificates;
  if (!certs.length) return '';
  let group = '';
  const rows: string[] = [];
  certs.forEach((cert, i) => {
    const g = certGroup(cert);
    if (g !== group) {
      group = g;
      rows.push(`<tr class="spec__sec"><td></td><td></td><th colspan="2" scope="rowgroup">${tx(t, `v31.spec.group.${g}`)}</th></tr>`);
    }
    const a = c.assets.certificates?.[cert.slug];
    const k = `cert.${i}`;
    const thumb = a
      ? `<a${attrs({ class: 'spec__thumb', href: a.page.src, target: '_blank', rel: 'noopener', 'data-lightbox': String(i), 'data-page': a.page.src, 'data-page-w': a.page.width, 'data-page-h': a.page.height, 'data-pdf': a.pdf, 'aria-label': t(`${k}.open`), 'data-i18n-attr': `aria-label:${k}.open` })}><img${attrs({ src: a.thumb.src, srcset: a.thumb.src2x ? `${a.thumb.src} 1x, ${a.thumb.src2x} 2x` : null, width: a.thumb.width, height: a.thumb.height, alt: '', loading: 'lazy', decoding: 'async', class: cert.orientation === 'portrait' ? 'is-portrait' : null })}></a>`
      : '';
    const qual = cert.qualification && cert.qualification.ru !== cert.title.ru
      ? `<span class="spec__note">${tx(t, 'v31.spec.qualification')}: ${tx(t, `${k}.qual`)}</span>` : '';
    const note = t(`${k}.note`) ? tx(t, `${k}.note`, 'span', { class: 'spec__note' }) : '';
    const hours = cert.hours ? `<span class="spec__h">${cert.hours} ${tx(t, 'v31.spec.hours')}</span>` : '';
    rows.push(`<tr data-cert="${esc(cert.slug)}">
<td class="spec__pos">${cert.order}</td>
<td class="spec__doc">${thumb}</td>
<td class="spec__name">${tx(t, `${k}.title`, 'span', { class: 'spec__title' })}<span class="spec__org">${tx(t, `${k}.kind`)} · ${tx(t, `${k}.org`)}</span>${qual}${note}</td>
<td class="spec__date"><span class="spec__d">${esc(certPeriod(cert))}</span>${hours}</td>
</tr>`);
  });
  return `<div class="spec-wrap" id="certificates">
<table class="spec" aria-labelledby="spec-title">
<caption><span id="spec-title" class="spec__caption" data-i18n="v31.spec.title">${esc(t('v31.spec.title'))}</span> ${tx(t, 'v31.spec.basis', 'span', { class: 'label' })}</caption>
<thead><tr><th scope="col" class="spec__pos">${tx(t, 'v31.spec.colPos')}</th><th scope="col" class="spec__doc">${tx(t, 'v31.spec.colDoc')}</th><th scope="col">${tx(t, 'v31.spec.colName')}</th><th scope="col" class="spec__date">${tx(t, 'v31.spec.colDate')}</th></tr></thead>
<tbody>
${rows.join('\n')}
</tbody>
</table>
</div>`;
}

/** Размерная линия периода: тонкая линия с засечками 45° на концах, подпись над ней (вместо «бейджа»). */
const dimLine = (inner: string) => `<span class="dim"><span class="dim__t">${inner}</span></span>`;

function routeNode(c: RenderContext, t: T, id: 'education' | 'experience', i: number, extra = ''): string {
  const e = sectionOf(c, id).entries[i]!;
  const key = `section.${id}.entries.${i}`;
  const titleId = `node-${id}-${i}`;
  const now = e.current
    ? ` <span class="node__now label" aria-hidden="true">${tx(t, 'ui.now')}</span>${tx(t, 'ui.nowSr', 'span', { class: 'visually-hidden' })}`
    : '';
  let body = '';
  if (e.tags.length) {
    body = `<dl class="node__tags">${e.tags.map((tg, j) => `<div>${tx(t, `${key}.tags.${j}.label`, 'dt', { class: 'label' })}<dd>${tg.items.map((_, m) => tx(t, `${key}.tags.${j}.item.${m}`)).join('<span aria-hidden="true"> · </span>')}</dd></div>`).join('')}</dl>`;
    if (e.items.length) {
      body += `<details class="node__more"><summary>${tx(t, 'ui.detailsMore')}</summary><ol class="node__items">${e.items.map((_, j) => tx(t, `${key}.items.${j}`, 'li')).join('')}</ol></details>`;
    }
  } else if (e.items.length) {
    body = e.items.map((_, j) => tx(t, `${key}.items.${j}`, 'p', { class: 'body' })).join('');
  }
  const period = e.period ? dimLine(`${tx(t, `${key}.period`)}${now}`) : now ? dimLine(now) : '';
  return `<li${attrs({ class: e.current ? 'node node--now' : 'node', 'data-node': true, 'data-now': e.current ? '' : null })}>
<article aria-labelledby="${titleId}">
${tx(t, `${key}.title`, 'h3', { id: titleId, class: 'node__title' })}
${period}
${body}
${extra}
</article>
${e.current ? planeSvg : ''}
</li>`;
}

const planeSvg = '<svg class="route__plane" viewBox="-16 -10 30 20" aria-hidden="true" focusable="false" data-route-plane><path d="M13 0L-6-8.5l3 7.3H-11l-2.6-3.3H-15l1.6 4.5L-15 4.9h1.4l2.6-3.3h8L-6 8.5z"/></svg>';

function routeSheets(c: RenderContext, t: T): string {
  const edu = sectionOf(c, 'education');
  const exp = sectionOf(c, 'experience');
  // опыт в site.json — новое сверху; на линии — по хронологии, «сейчас» — последний узел
  const expOrder = exp.entries.map((_, i) => i).reverse();
  const eduNodes = edu.entries.map((e, i) => {
    // узел «Дополнительное образование» несёт спецификацию документов (R51)
    const isDocs = i === edu.entries.length - 1 && c.content.certificates.length > 0;
    return isDocs ? docsNode(c, t, i) : routeNode(c, t, 'education', i);
  }).join('\n');
  const org = exp.org ? tx(t, 'section.experience.org', 'p', { class: 'label sheet-block__org' }) : '';
  return `<div class="route" data-route-line>
<section id="education" class="sheet-block" aria-labelledby="education-title" data-section="education" data-sheet-block="education">
${sheetNum(t, 2)}
${tx(t, 'section.education.title', 'h2', { id: 'education-title', class: 'h2' })}
<ol${attrs({ class: 'route__list', 'aria-label': t('ui.routeEducationAria'), 'data-i18n-attr': 'aria-label:ui.routeEducationAria' })}>
${eduNodes}
</ol>
</section>
<section id="experience" class="sheet-block" aria-labelledby="experience-title" data-section="experience" data-sheet-block="experience">
<p class="route__axis">${tx(t, 'v31.route.transition', 'span', { class: 'label' })}</p>
${sheetNum(t, 3)}
${tx(t, 'section.experience.title', 'h2', { id: 'experience-title', class: 'h2' })}
${org}
<ol${attrs({ class: 'route__list', 'aria-label': t('ui.routeExperienceAria'), 'data-i18n-attr': 'aria-label:ui.routeExperienceAria' })}>
${expOrder.map((i) => routeNode(c, t, 'experience', i)).join('\n')}
</ol>
</section>
</div>`;
}

function docsNode(c: RenderContext, t: T, i: number): string {
  const e = sectionOf(c, 'education').entries[i]!;
  const key = `section.education.entries.${i}`;
  return `<li class="node node--docs" data-node>
<article aria-labelledby="node-education-docs">
${tx(t, 'v31.route.docs', 'h3', { id: 'node-education-docs', class: 'node__title' })}
${e.items.map((_, j) => tx(t, `${key}.items.${j}`, 'p', { class: 'body' })).join('')}
${specTable(c, t)}
</article>
</li>`;
}

// ---------- лист 4: перечень проектов ----------

function projectsSheet(c: RenderContext, t: T): string {
  const fact = sectionOf(c, 'fact70');
  const list = ribbonOrder(c.content.projects);
  const firstModel = list.find((p) => p.featured && p.media)?.slug ?? list[0]?.slug ?? '';
  const anchors = fact.anchors.length
    ? ` <span class="plist__anchors">${fact.anchors.map((a, i) => `<a${attrs({ href: `#project-${a.project}`, 'data-project-link': a.project, 'aria-label': t(`section.fact70.anchors.${i}.aria`), 'data-i18n-attr': `aria-label:section.fact70.anchors.${i}.aria` })}>${tx(t, `section.fact70.anchors.${i}.label`)} ${arrow('down')}</a>`).join(' ')}</span>`
    : '';
  const rows = list.map((p, n) => {
    const k = (s: string) => `project.${p.slug}.${s}`;
    const a = c.assets.exhibits?.[p.slug];
    const temporary = Boolean(p.media) && (a?.temporary ?? p.media?.temporary ?? false);
    const sel = p.slug === firstModel;
    const repo = p.links.length
      ? `<ul class="plist__repos">${p.links.map((l, i) => `<li><a${attrs({ href: l.url, target: '_blank', rel: 'noopener', 'data-host': hostPath(l.url).split('/')[0] })}>${p.links.length > 1 ? tx(t, k(`link.${i}`)) : tx(t, 'ui.repo')}${newTab(t)} ${arrow('ne')}</a></li>`).join('')}</ul>`
      : tx(t, 'ui.repoSoon', 'span', { class: 'label' });
    return `<tbody${attrs({ class: sel ? 'plist__item is-sel' : 'plist__item', id: `project-${p.slug}`, 'data-project': p.slug, 'data-model': p.media ? '1' : '0' })}>
<tr class="plist__row">
<td class="plist__pos">${n + 1}</td>
<th scope="row" class="plist__name"><button${attrs({ type: 'button', class: 'plist__btn', 'data-project-select': p.slug, 'aria-pressed': sel ? 'true' : 'false', 'aria-controls': `project-desc-${p.slug}` })}>${tx(t, k('title'))}</button></th>
<td class="plist__status">${tx(t, `status.${p.status}`, 'span', { class: 'label' })}</td>
</tr>
<tr class="plist__desc" id="project-desc-${esc(p.slug)}">
<td></td>
<td colspan="2">${tx(t, k('summary'), 'p', { class: 'body' })}<div class="plist__meta">${p.tags.length ? `<span class="label">${p.tags.map(esc).join(' · ')}</span>` : ''}${temporary ? tx(t, 'ui.droneTemporary', 'span', { class: 'label' }) : ''}${repo}</div></td>
</tr>
</tbody>`;
  }).join('\n');
  const more = c.preview ? '' : `<tfoot><tr><td colspan="3" class="plist__all"><a${attrs({ href: routePath(c.lang, 'projects', c.config.base), 'data-route': 'projects' })}>${tx(t, 'v31.projects.allCount')} ${arrow('ne')}</a></td></tr></tfoot>`;
  return `<section id="projects" class="sheet-block" aria-labelledby="projects-title" data-section="projects" data-sheet-block="projects">
${sheetNum(t, 4)}
<table class="plist" aria-labelledby="projects-title">
<thead>
<tr class="plist__head"><td colspan="3">${tx(t, 'v31.projects.title', 'h2', { id: 'projects-title', class: 'h2' })}<p class="lead" id="fact70" data-section="fact70">${tx(t, 'section.fact70.title')}</p>${fact.body.map((_, i) => tx(t, `section.fact70.body.${i}`, 'p', { class: 'body' })).join('')}${anchors ? `<p class="plist__links">${anchors}</p>` : ''}</td></tr>
<tr class="plist__cols"><th scope="col">${tx(t, 'v31.spec.colPos')}</th><th scope="col">${tx(t, 'v31.projects.colName')}</th><th scope="col">${tx(t, 'v31.projects.colStatus')}</th></tr>
</thead>
${rows}
${more}
</table>
</section>`;
}

// ---------- лайтбокс документов (концепт v3 §6, v3.1 §6) ----------

function lightbox(c: RenderContext, t: T): string {
  if (!c.content.certificates.length) return '';
  return `<dialog class="lightbox" data-lightbox-dialog aria-labelledby="lb-title">
<div class="lightbox__bar">
<p class="lightbox__title" id="lb-title" data-lb-title></p>
<span class="label lightbox__count" data-lb-count aria-live="polite"></span>
<button${attrs({ type: 'button', class: 'lightbox__btn', 'data-lb-step': '-1', 'aria-label': t('v31.lb.prev'), 'data-i18n-attr': 'aria-label:v31.lb.prev' })}>←</button>
<button${attrs({ type: 'button', class: 'lightbox__btn', 'data-lb-step': '1', 'aria-label': t('v31.lb.next'), 'data-i18n-attr': 'aria-label:v31.lb.next' })}>→</button>
${c.preview ? '' : `<a${attrs({ class: 'lightbox__pdf', href: '#', target: '_blank', rel: 'noopener', type: 'application/pdf', 'data-lb-pdf': true })}>${tx(t, 'v31.lb.pdf')}${newTab(t)} ${arrow('ne')}</a>`}
<button${attrs({ type: 'button', class: 'lightbox__btn lightbox__close', 'data-lb-close': true })}>${tx(t, 'v31.lb.close')} <span aria-hidden="true">✕</span></button>
</div>
<div class="lightbox__stage"><img class="lightbox__img" data-lb-img alt=""></div>
</dialog>`;
}

// ---------- главная ----------

function sectionOf(c: RenderContext, id: SectionId) {
  return c.content.site.sections.find((x) => x.id === id)!;
}

function homeMain(c: RenderContext, t: T) {
  return [heroSheet(c, t), routeSheets(c, t), projectsSheet(c, t)].join('\n');
}

// ---------- проекты и авторы ----------

function projectsMain(c: RenderContext, t: T) {
  // H1 — короткий «Все проекты», title вкладки — с именем (Ф7)
  return `<section class="sheet-block page" aria-labelledby="page-title">
${tx(t, 'ui.allProjects', 'h1', { id: 'page-title', class: 'h2' })}
${projectList(c.content.projects, t, 2)}
<p class="projects__more">${routeLink(c, t, 'home', 'ui.home')}</p>
</section>`;
}

function creditsMain(c: RenderContext, t: T) {
  return `<section class="sheet-block page" aria-labelledby="page-title">
${tx(t, 'ui.credits', 'h1', { id: 'page-title', class: 'h2' })}
${creditsBody(c, t, 2)}
</section>`;
}

export function renderPage(c: RenderContext): string {
  const t = translator(buildDictionaries(c.content)[c.lang]);
  if (c.route === 'home') return layout(c, homeMain(c, t), viewWindow(c, t));
  return layout(c, c.route === 'projects' ? projectsMain(c, t) : creditsMain(c, t));
}

// ---------- проекты ----------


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
<body class="theme-day">
<main id="main" class="lang-choice">
<div class="lang-choice__sheet">${body}</div>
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

/**
 * Переключение RU/EN без перезагрузки (R3).
 * Тексты берутся из встроенного словаря обоих языков; адрес меняется через
 * history.pushState (в превью-артефакте адрес не меняется: pushState там запрещён);
 * выбор запоминается в localStorage.
 * После смены языка на document отправляется событие `langchange`
 * (detail: { lang, previous }) — сцена слушает его и НЕ пересоздаётся.
 *
 * Анимация смены (motion langSwitch) — опция `transition`: получает функцию подмены
 * и вызывает её в нужный момент (по умолчанию — сразу).
 */
import type { Lang } from '../content/schema.ts';
import { LANG_META, LANG_STORAGE_KEY, otherLang } from '../shared/langs.ts';
import { parsePath, routePath } from '../shared/routes.ts';
import { readSiteData } from './site-data.ts';

export interface LangChangeDetail {
  lang: Lang;
  previous: Lang;
}

declare global {
  interface DocumentEventMap {
    langchange: CustomEvent<LangChangeDetail>;
  }
}

export interface I18nApi {
  readonly lang: Lang;
  setLang(lang: Lang, opts?: { push?: boolean }): void;
  t(key: string, lang?: Lang): string;
}

export interface I18nOptions {
  /** Обёртка подмены текста: вызвать swap() один раз (синхронно или позже) */
  transition?: (swap: () => void, info: LangChangeDetail) => void;
}

function remember(lang: Lang) {
  try {
    localStorage.setItem(LANG_STORAGE_KEY, lang);
  } catch {
    /* приватный режим или песочница — не критично */
  }
}

/** Подставить тексты языка lang во всё дерево root. */
export function applyTexts(root: ParentNode, dict: Record<string, string>) {
  root.querySelectorAll<HTMLElement>('[data-i18n]').forEach((el) => {
    const v = dict[el.dataset.i18n!];
    if (v !== undefined && el.textContent !== v) el.textContent = v;
  });
  root.querySelectorAll<HTMLElement>('[data-i18n-attr]').forEach((el) => {
    for (const pair of el.dataset.i18nAttr!.split(';')) {
      const [attr, key] = pair.split(':');
      const v = key ? dict[key] : undefined;
      if (attr && v !== undefined) el.setAttribute(attr, v);
    }
  });
}

export function initI18n(doc: Document = document, opts: I18nOptions = {}): I18nApi {
  const data = readSiteData(doc);
  if (!data) throw new Error('i18n: нет #site-data на странице');
  const { base, siteUrl, route, dict, preview } = data;
  let current: Lang = data.lang;
  let pending: Lang | null = null;

  const apply = (lang: Lang) => {
    applyTexts(doc, dict[lang]);
    doc.querySelectorAll<HTMLAnchorElement>('a[data-route]').forEach((a) => {
      a.setAttribute('href', routePath(lang, a.dataset.route as never, base) + (a.dataset.hash ?? ''));
    });
    doc.querySelectorAll<HTMLElement>('[data-abs-route]').forEach((el) => {
      const abs = siteUrl + routePath(lang, el.dataset.absRoute as never, base).slice(base.length);
      el.setAttribute(el.tagName === 'LINK' ? 'href' : 'content', abs);
    });
    doc.querySelectorAll<HTMLAnchorElement>('a[data-href-tpl]').forEach((a) => {
      a.setAttribute('href', a.dataset.hrefTpl!.replace('{lang}', lang));
    });
    doc.querySelectorAll<HTMLElement>('[data-lang-switch]').forEach((el) => {
      const on = el.dataset.langSwitch === lang;
      if (el.tagName === 'BUTTON') el.setAttribute('aria-pressed', String(on));
      else if (on) el.setAttribute('aria-current', 'true');
      else el.removeAttribute('aria-current');
    });
    doc.querySelector('meta[property="og:locale"]')?.setAttribute('content', LANG_META[lang].ogLocale);
    doc.querySelector('meta[property="og:locale:alternate"]')?.setAttribute('content', LANG_META[otherLang(lang)].ogLocale);
    doc.documentElement.lang = lang;
    const title = dict[lang][`meta.${route}.title`];
    if (title !== undefined) doc.title = title;
  };

  const setLang = (lang: Lang, { push = true } = {}) => {
    if (lang === current || lang === pending) return;
    const previous = current;
    pending = lang;
    const swap = () => {
      if (pending !== lang) return;
      pending = null;
      current = lang;
      apply(lang);
      remember(lang);
      if (push && !preview) {
        try {
          history.pushState({ lang }, '', routePath(lang, route, base) + location.hash);
        } catch {
          /* песочница запрещает менять адрес — язык всё равно сменён */
        }
      }
      doc.dispatchEvent(new CustomEvent<LangChangeDetail>('langchange', { detail: { lang, previous } }));
    };
    if (opts.transition) opts.transition(swap, { lang, previous });
    else swap();
  };

  doc.addEventListener('click', (e) => {
    const el = (e.target as Element | null)?.closest?.<HTMLElement>('[data-lang-switch]');
    if (!el || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    const lang = el.dataset.langSwitch as Lang;
    setLang(lang);
    // Явный выбор запоминаем, даже если язык уже текущий (пришли по автоопределению).
    remember(lang);
  });

  if (!preview) {
    window.addEventListener('popstate', () => {
      const parsed = parsePath(location.pathname, base);
      if (parsed) setLang(parsed.lang, { push: false });
    });
  }

  return {
    get lang() { return current; },
    setLang,
    t: (key, lang = current) => dict[lang][key] ?? '',
  };
}

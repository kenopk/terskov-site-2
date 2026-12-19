// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from 'vitest';
import { initDisclosures } from '../src/client/disclosure.ts';
import { initI18n } from '../src/client/i18n.ts';
import { renderPage } from '../src/render/pages.ts';
import type { RenderContext } from '../src/render/pages.ts';
import { sampleContent } from './fixtures.ts';

function load(route: RenderContext['route'] = 'home') {
  const html = renderPage({
    content: sampleContent(), lang: 'ru', route,
    config: { base: '/repo/', siteUrl: 'https://kenopk.github.io/repo/' },
    assets: { scripts: [], styles: [] },
  });
  history.replaceState(null, '', route === 'home' ? '/repo/ru/' : `/repo/ru/${route}/`);
  document.open();
  document.write(html);
  document.close();
  localStorage.clear();
}

const click = (el: Element, init: MouseEventInit = {}) =>
  el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0, ...init }));

describe('переключение языка без перезагрузки', () => {
  beforeEach(() => load());

  it('клик по EN меняет тексты, lang, title, адрес и запоминает выбор', () => {
    const api = initI18n();
    let detail: unknown = null;
    document.addEventListener('langchange', (e) => { detail = (e as CustomEvent).detail; });

    click(document.querySelector('[data-lang-switch="en"]')!);

    expect(api.lang).toBe('en');
    expect(document.documentElement.lang).toBe('en');
    expect(document.querySelector('h1')!.textContent).toBe('Alexander');
    expect(document.title).toBe('Home');
    expect(location.pathname).toBe('/repo/en/');
    expect(localStorage.getItem('lang')).toBe('en');
    expect(detail).toEqual({ lang: 'en', previous: 'ru' });
  });

  it('обновляет ссылки, атрибуты, canonical, og и переключатель', () => {
    initI18n();
    click(document.querySelector('[data-lang-switch="en"]')!);
    expect(document.querySelector('a[data-route="projects"]')!.getAttribute('href')).toBe('/repo/en/projects/');
    expect(document.querySelector('a[data-href-tpl]')!.getAttribute('href')).toBe('/repo/resume-en.pdf');
    expect(document.querySelector('link[rel=canonical]')!.getAttribute('href')).toBe('https://kenopk.github.io/repo/en/');
    expect(document.querySelector('meta[property="og:locale"]')!.getAttribute('content')).toBe('en_US');
    expect(document.querySelector('meta[property="og:locale:alternate"]')!.getAttribute('content')).toBe('ru_RU');
    expect(document.querySelector('[data-lang-switch="en"]')!.getAttribute('aria-current')).toBe('true');
    expect(document.querySelector('[data-lang-switch="ru"]')!.hasAttribute('aria-current')).toBe(false);
    // ссылки переключателя ведут на ту же страницу в каждом языке
    expect(document.querySelector('[data-lang-switch="ru"]')!.getAttribute('href')).toBe('/repo/ru/');
  });

  it('повторный клик по текущему языку ничего не делает', () => {
    initI18n();
    let fired = 0;
    document.addEventListener('langchange', () => fired++);
    click(document.querySelector('[data-lang-switch="ru"]')!);
    expect(fired).toBe(0);
  });

  it('клик с Ctrl/Cmd не перехватывается (открыть в новой вкладке)', () => {
    initI18n();
    const ev = new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true });
    document.querySelector('[data-lang-switch="en"]')!.dispatchEvent(ev);
    expect(ev.defaultPrevented).toBe(false);
    expect(document.documentElement.lang).toBe('ru');
  });

  it('«назад» в истории возвращает язык', () => {
    initI18n();
    click(document.querySelector('[data-lang-switch="en"]')!);
    history.replaceState(null, '', '/repo/ru/');
    window.dispatchEvent(new PopStateEvent('popstate'));
    expect(document.documentElement.lang).toBe('ru');
    expect(document.querySelector('h1')!.textContent).toBe('Александр');
  });

  it('работает и на странице проектов', () => {
    load('projects');
    initI18n();
    click(document.querySelector('[data-lang-switch="en"]')!);
    expect(location.pathname).toBe('/repo/en/projects/');
    expect(document.querySelector('[data-project="one-repo"] .project__title')!.textContent).toContain('One');
  });
});

describe('превью: язык без смены адреса', () => {
  it('кнопки RU/EN меняют тексты и aria-pressed, адрес не меняется', () => {
    const html = renderPage({
      content: sampleContent(), lang: 'ru', route: 'home', preview: true,
      config: { base: './', siteUrl: './' }, assets: { scripts: [], styles: [] },
    });
    history.replaceState(null, '', '/artifact/');
    document.open(); document.write(html); document.close();
    const api = initI18n();
    click(document.querySelector('[data-lang-switch="en"]')!);
    expect(api.lang).toBe('en');
    expect(document.querySelector('h1')!.textContent).toBe('Alexander');
    expect(location.pathname).toBe('/artifact/');
    expect(document.querySelector('[data-lang-switch="en"]')!.getAttribute('aria-pressed')).toBe('true');
    expect(document.querySelector('[data-lang-switch="ru"]')!.getAttribute('aria-pressed')).toBe('false');
  });

  it('переход с анимацией: подмена вызывается обёрткой transition', () => {
    load();
    let swap: (() => void) | null = null;
    const api = initI18n(document, { transition: (s) => { swap = s; } });
    click(document.querySelector('[data-lang-switch="en"]')!);
    expect(document.documentElement.lang).toBe('ru'); // ещё не подменили
    swap!();
    expect(api.lang).toBe('en');
    expect(document.documentElement.lang).toBe('en');
  });
});

describe('раскрытие списка ссылок', () => {
  beforeEach(() => load('projects'));

  it('с JS кнопка видна, список свёрнут; клик раскрывает и сворачивает', async () => {
    initDisclosures();
    const btn = document.querySelector<HTMLButtonElement>('button[data-disclosure]')!;
    const list = document.getElementById(btn.getAttribute('aria-controls')!)!;
    expect(btn.hidden).toBe(false);
    expect(btn.getAttribute('aria-expanded')).toBe('false');
    expect(list.hidden).toBe(true);
    click(btn);
    expect(btn.getAttribute('aria-expanded')).toBe('true');
    expect(list.hidden).toBe(false);
    click(btn);
    expect(btn.getAttribute('aria-expanded')).toBe('false');
    await new Promise((r) => setTimeout(r, 450)); // сворачивание анимируется, затем hidden
    expect(list.hidden).toBe(true);
  });

  it('Escape внутри списка сворачивает его и возвращает фокус на кнопку', () => {
    initDisclosures();
    const btn = document.querySelector<HTMLButtonElement>('button[data-disclosure]')!;
    const list = document.getElementById(btn.getAttribute('aria-controls')!)!;
    click(btn);
    const link = list.querySelector('a')!;
    link.focus();
    link.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(btn.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(btn);
  });
});

// @vitest-environment happy-dom
/**
 * Дымовой тест клиента целиком (src/main.ts) на странице-превью листа v3.1: прелоадер по событиям → передача,
 * смена языка, выбор проекта в перечне (окно «Вид А»), лайтбокс документа, палитра, «Пауза анимации» — без ошибок.
 * Раскладки в happy-dom нет, поэтому проверяем логику и состояния, а не картинку.
 */
import { describe, expect, it, vi } from 'vitest';
import { renderPage } from '../src/render/pages.ts';
import { sheetContent } from './fixtures.ts';

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe('клиент: главная (превью)', () => {
  it('прелоадер → передача → язык → проекты → документ, без ошибок', async () => {
    const errors: unknown[] = [];
    const spy = vi.spyOn(console, 'error').mockImplementation((...a) => { errors.push(a); });
    window.addEventListener('error', (e) => errors.push(e.error ?? e.message));
    const cert = (s: string) => ({ thumb: { src: `./${s}-t64.webp`, width: 64, height: 45 }, page: { src: `./${s}-p1.webp`, width: 1400, height: 990 }, pdf: null });
    const html = renderPage({
      content: sheetContent(), lang: 'ru', route: 'home', preview: true,
      config: { base: './', siteUrl: './' },
      assets: {
        scripts: [], styles: [], stills: { hero: { src: './h.webp' }, close: { src: './c.webp' } },
        certificates: { 'diploma-x': cert('diploma-x'), 'dpo-y': cert('dpo-y'), 'expert-z': cert('expert-z') },
      },
    });
    document.open(); document.write(html); document.close();
    document.documentElement.classList.add('repeat'); // короткий лог: ≤ 0,5 с

    await import('../src/main.ts');
    expect(document.documentElement.classList.contains('js')).toBe(true);
    expect(document.documentElement.classList.contains('is-loading')).toBe(true);

    for (let i = 0; i < 40 && !document.documentElement.classList.contains('is-ready'); i++) await wait(50);
    expect(document.documentElement.classList.contains('is-ready')).toBe(true);
    // О1: курсор — внутри последней строки лога, после текста
    const lines = document.querySelectorAll('.preloader__line');
    expect(lines.length).toBeGreaterThan(0);

    // смена языка: подмена текстов без перезагрузки
    document.querySelector<HTMLElement>('header [data-lang-switch="en"]')!.click();
    await wait(700);
    expect(document.documentElement.lang).toBe('en');
    expect(document.querySelector('h1')!.textContent).toBe('Terskov Aleksandr Ilyich');
    expect(document.querySelector('[data-live]')!.textContent).toBe('en');

    // перечень проектов: выбор строки — одна выбранная, окно знает выбранный проект
    const second = document.querySelector<HTMLButtonElement>('[data-project-select="many"]')!;
    second.click();
    expect(second.getAttribute('aria-pressed')).toBe('true');
    expect(document.querySelector('[data-project="one-repo"]')!.classList.contains('is-sel')).toBe(false);
    expect(document.querySelector<HTMLElement>('[data-scene-view]')!.dataset.project).toBe('many');

    // лайтбокс: миниатюра открывает <dialog> со страницей документа; ← → листают; закрытие возвращает фокус
    const dlg = document.querySelector<HTMLDialogElement>('[data-lightbox-dialog]')!;
    const thumb = document.querySelector<HTMLAnchorElement>('a[data-lightbox="1"]')!;
    thumb.click();
    expect(dlg.open).toBe(true);
    expect(dlg.querySelector<HTMLImageElement>('[data-lb-img]')!.getAttribute('src')).toBe('./dpo-y-p1.webp');
    expect(dlg.querySelector('[data-lb-title]')!.textContent).toContain('Document 2');
    dlg.querySelector<HTMLButtonElement>('[data-lb-step="1"]')!.click();
    expect(dlg.querySelector<HTMLImageElement>('[data-lb-img]')!.getAttribute('src')).toBe('./expert-z-p1.webp');
    dlg.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true }));
    expect(dlg.querySelector<HTMLImageElement>('[data-lb-img]')!.getAttribute('src')).toBe('./diploma-x-p1.webp');
    dlg.querySelector<HTMLButtonElement>('[data-lb-close]')!.click();
    expect(dlg.open).toBe(false);
    expect(document.activeElement).toBe(thumb);

    // палитра: кнопка видна с JS, авто → день → сумерки → ночь
    const theme = document.querySelector<HTMLButtonElement>('[data-theme-btn]')!;
    expect(theme.hidden).toBe(false);
    expect(document.documentElement.className).toMatch(/theme-(day|twilight|night)/);
    theme.click();
    expect(document.documentElement.classList.contains('theme-day')).toBe(true);
    theme.click();
    expect(document.documentElement.classList.contains('theme-twilight')).toBe(true);
    theme.click();
    expect(document.documentElement.classList.contains('theme-night')).toBe(true);
    theme.click();
    expect(localStorage.getItem('theme.mode')).toBeNull();

    // «Пауза анимации» (R31): видна без reduced motion, переключается и запоминается
    const pause = document.querySelector<HTMLButtonElement>('[data-motion-pause]')!;
    expect(document.querySelector<HTMLElement>('[data-motion-ctl]')!.hidden).toBe(false);
    expect(pause.hidden).toBe(false);
    const pauseLabel = pause.querySelector<HTMLElement>('.motion-ctl__label')!;
    pause.click();
    expect(pause.getAttribute('aria-pressed')).toBe('true');
    expect(pauseLabel.dataset.i18n).toBe('ui.motionResume');
    expect(localStorage.getItem('motion.paused')).toBe('1');
    pause.click();
    expect(pauseLabel.dataset.i18n).toBe('ui.motionPause');

    spy.mockRestore();
    // сцена (если уже есть в src/scene) в happy-dom без WebGL падает в запасной режим — это ожидаемо
    expect(errors.filter((e) => !(Array.isArray(e) && e[0] === 'scene:'))).toEqual([]);
  }, 10000);
});

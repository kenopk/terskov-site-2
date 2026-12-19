// @vitest-environment happy-dom
/**
 * Дымовой тест клиента целиком (src/main.ts) на странице-превью: прелоадер по событиям → передача,
 * анимации первого экрана, смена языка с анимацией, раскрытие «Все проекты» — без ошибок.
 * Раскладки в happy-dom нет, поэтому проверяем логику и состояния, а не картинку.
 */
import { describe, expect, it, vi } from 'vitest';
import { renderPage } from '../src/render/pages.ts';
import { sampleContent } from './fixtures.ts';

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe('клиент: главная (превью)', () => {
  it('прелоадер → передача → язык → проекты, без ошибок', async () => {
    const errors: unknown[] = [];
    const spy = vi.spyOn(console, 'error').mockImplementation((...a) => { errors.push(a); });
    window.addEventListener('error', (e) => errors.push(e.error ?? e.message));
    const html = renderPage({
      content: sampleContent(), lang: 'ru', route: 'home', preview: true,
      config: { base: './', siteUrl: './' },
      assets: { scripts: [], styles: [], stills: { hero: { src: './h.webp' }, close: { src: './c.webp' } } },
    });
    document.open(); document.write(html); document.close();
    document.documentElement.classList.add('repeat'); // короткий лог: ≤ 0,5 с

    await import('../src/main.ts');
    expect(document.documentElement.classList.contains('js')).toBe(true);
    expect(document.documentElement.classList.contains('is-loading')).toBe(true);

    for (let i = 0; i < 40 && !document.documentElement.classList.contains('is-ready'); i++) await wait(50);
    expect(document.documentElement.classList.contains('is-ready')).toBe(true);
    expect(document.querySelector('.preloader__log')?.textContent).toContain('ready');
    // без сцены — статичный кадр дрона
    expect(document.documentElement.classList.contains('no-scene')).toBe(true);
    expect(document.querySelector<HTMLButtonElement>('[data-closeup]')?.hidden).toBe(false);

    // смена языка с анимацией: подмена на 0,36 с
    document.querySelector<HTMLElement>('[data-lang-switch="en"]')!.click();
    await wait(700);
    expect(document.documentElement.lang).toBe('en');
    expect(document.querySelector('h1')!.textContent).toBe('Alexander');
    expect(document.querySelector('[data-live]')!.textContent).toBe('en');

    // «Все проекты» раскрываются на месте
    document.querySelector<HTMLButtonElement>('[data-reveal-projects]')!.click();
    expect(document.querySelectorAll('.project[data-extra]:not([hidden])').length).toBe(2);

    // статичный крупный план без сцены: выноски списком
    document.querySelector<HTMLButtonElement>('[data-closeup]')!.click();
    expect(document.querySelector('[data-scene-callouts]')!.classList.contains('is-static')).toBe(true);

    spy.mockRestore();
    // сцена (если уже есть в src/scene) в happy-dom без WebGL падает в запасной режим — это ожидаемо
    expect(errors.filter((e) => !(Array.isArray(e) && e[0] === 'scene:'))).toEqual([]);
  }, 10000);
});

// @vitest-environment happy-dom
/**
 * Дымовой тест клиента целиком (src/main.ts) на странице-превью: прелоадер по событиям → передача,
 * анимации первого экрана, смена языка с анимацией, витрина и «Пауза анимации» — без ошибок.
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

    // витрина: строка-суть переведена, у секций есть прогресс для CSS
    expect(document.querySelector('[data-exhibit="one-repo"] .exhibit__lead')!.textContent).toBe('Short');
    expect(document.querySelector<HTMLElement>('[data-exhibit="one-repo"]')!.style.getPropertyValue('--p')).not.toBe('');

    // «Пауза анимации» (R31): видна без reduced motion, переключается и запоминается
    const pause = document.querySelector<HTMLButtonElement>('[data-motion-pause]')!;
    expect(document.querySelector<HTMLElement>('[data-motion-ctl]')!.hidden).toBe(false);
    expect(pause.hidden).toBe(false);
    expect(document.querySelector<HTMLButtonElement>('[data-motion-enable]')!.hidden).toBe(true);
    const pauseLabel = pause.querySelector<HTMLElement>('.motion-ctl__label')!;
    expect(pauseLabel.dataset.i18n).toBe('ui.motionPause');
    pause.click();
    expect(pause.getAttribute('aria-pressed')).toBe('true');
    // QA B10: подпись говорит, что сделает нажатие
    expect(pauseLabel.dataset.i18n).toBe('ui.motionResume');
    expect(document.documentElement.classList.contains('motion-paused')).toBe(true);
    expect(localStorage.getItem('motion.paused')).toBe('1');
    pause.click();
    expect(document.documentElement.classList.contains('motion-paused')).toBe(false);
    expect(pauseLabel.dataset.i18n).toBe('ui.motionPause');

    // статичный крупный план без сцены: выноски списком
    document.querySelector<HTMLButtonElement>('[data-closeup]')!.click();
    expect(document.querySelector('[data-scene-callouts]')!.classList.contains('is-static')).toBe(true);

    spy.mockRestore();
    // сцена (если уже есть в src/scene) в happy-dom без WebGL падает в запасной режим — это ожидаемо
    expect(errors.filter((e) => !(Array.isArray(e) && e[0] === 'scene:'))).toEqual([]);
  }, 10000);
});

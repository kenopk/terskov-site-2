// @vitest-environment happy-dom
/**
 * Заявки сцены С-ФС32 и С-ФС33 (Ф1, слабый ПК):
 *  - С-ФС32: класс is-lowfx на <html> (ставит сцена в глубоком ярусе качества) снимает backdrop-filter со всех
 *    плашек из заявки — панели секций, витрина, контакты, шапка, кнопки героя, орбиты, маршрут, лента;
 *  - С-ФС33: событие scene:lowfps (сцена ушла в статику по низкому fps) → кнопка движения «Продолжить анимацию»
 *    без записи motion.paused; нажатие → onResume (в main.ts — remount(), тот же путь, что «Включить анимацию»).
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { renderPage } from '../src/render/pages.ts';
import { sampleContent } from './fixtures.ts';
import {
  initMotionControls, MOTION_PAUSED_KEY, resolveMotion, SCENE_LOWFPS_EVENT, store, type MotionControls,
} from '../src/client/motion-prefs.ts';

const RU: Record<string, string> = {
  'ui.motionPause': 'Пауза анимации', 'ui.motionResume': 'Продолжить анимацию', 'ui.motionEnable': 'Включить анимацию',
};
const EN: Record<string, string> = {
  'ui.motionPause': 'Pause animation', 'ui.motionResume': 'Resume animation', 'ui.motionEnable': 'Turn on animation',
};

describe('С-ФС32: is-lowfx — плашки поверх сцены без размытия', () => {
  const css = readFileSync(join(process.cwd(), 'src/styles/main.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const off = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .filter((m) => m[1]!.includes('.is-lowfx') && /backdrop-filter:\s*none/.test(m[2]!))
    .map((m) => m[1]!).join(',');
  const named: Array<[string, string]> = [
    ['панели секций и плашки витрины/контактов', '.plate__bg'],
    ['шапка', '.site-header__bg'], ['шапка: имя', '.site-header__name'], ['меню', '.site-nav'],
    ['кнопки героя и движения', '.motion-ctl__btn'], ['дымка героя', '.hero__haze'],
    ['бирки орбит', '.orbit-tag'], ['рамка орбит', '.skills-orbit__bg'],
    ['маршрут', '.waypoint__bg'], ['лента', '.ribbon__tag'], ['лента: кнопки', '.ribbon__btn'],
    ['стеклянные бирки', '.glass-tag'], ['выноски дрона', '.callout'], ['подвал', '.site-footer__bg'],
  ];
  it.each(named)('%s (%s)', (_what, cls) => {
    expect(off).toContain(cls);
  });

  it('фон плотнее: α 0,78 (как готовое правило для бирок)', () => {
    expect(css).toMatch(/:root\.is-lowfx \{ --plate-a: 0\.78; \}/);
  });

  it('стеклянные плашки есть в разметке главной', () => {
    const html = renderPage({
      content: sampleContent(), lang: 'ru', route: 'home',
      config: { base: '/', siteUrl: 'https://example.org/' },
      assets: { scripts: [], styles: [], stills: { hero: { src: '/h.webp' }, close: { src: '/c.webp' } } },
    });
    for (const cls of ['plate__bg', 'site-header__bg', 'hero__haze', 'motion-ctl__btn']) expect(html).toContain(cls);
  });
});

describe('С-ФС33: «Продолжить анимацию» после авто-статики (scene:lowfps)', () => {
  let ctl: MotionControls | null = null;
  afterEach(() => { ctl?.dispose(); ctl = null; store.set(MOTION_PAUSED_KEY, null); });

  const setup = (o: { paused?: boolean; reduced?: boolean; dict?: Record<string, string> } = {}) => {
    const dict = o.dict ?? RU;
    document.body.innerHTML = renderPage({
      content: sampleContent(), lang: 'ru', route: 'home',
      config: { base: '/', siteUrl: 'https://example.org/' },
      assets: { scripts: [], styles: [], stills: { hero: { src: '/h.webp' }, close: { src: '/c.webp' } } },
    }).replace(/^[\s\S]*<body[^>]*>|<\/body>[\s\S]*$/g, '');
    const calls = { enable: vi.fn(), pause: vi.fn(), resume: vi.fn() };
    if (o.paused) store.set(MOTION_PAUSED_KEY, '1');
    ctl = initMotionControls({
      prefs: resolveMotion(Boolean(o.reduced), false, Boolean(o.paused)),
      t: (k) => dict[k] ?? k,
      onEnable: calls.enable, onPause: calls.pause, onResume: calls.resume,
    });
    const pause = document.querySelector<HTMLButtonElement>('[data-motion-pause]')!;
    const label = pause.querySelector<HTMLElement>('.motion-ctl__label')!;
    return { calls, pause, label, enable: document.querySelector<HTMLButtonElement>('[data-motion-enable]')! };
  };
  const lowFps = () => document.dispatchEvent(new CustomEvent(SCENE_LOWFPS_EVENT, { detail: { reason: 'low-fps' } }));

  it('по событию кнопка — «Продолжить анимацию», как на паузе, но motion.paused не пишется', () => {
    const { pause, label, calls } = setup();
    expect(label.dataset.i18n).toBe('ui.motionPause');
    lowFps();
    expect(ctl!.stalled).toBe(true);
    expect(pause.hidden).toBe(false);
    expect(pause.getAttribute('aria-pressed')).toBe('true');
    expect(label.dataset.i18n).toBe('ui.motionResume');
    expect(label.textContent).toBe('Продолжить анимацию');
    expect(store.get(MOTION_PAUSED_KEY)).toBeNull();
    expect(ctl!.prefs.paused).toBe(false);
    expect(document.documentElement.classList.contains('motion-paused')).toBe(false);
    expect(calls.pause).not.toHaveBeenCalled();
  });

  it('нажатие → onResume (remount), не onPause; кнопка снова «Пауза анимации»', () => {
    const { pause, label, calls } = setup();
    lowFps();
    pause.click();
    expect(calls.resume).toHaveBeenCalledTimes(1);
    expect(calls.pause).not.toHaveBeenCalled();
    expect(ctl!.stalled).toBe(false);
    expect(pause.getAttribute('aria-pressed')).toBe('false');
    expect(label.textContent).toBe('Пауза анимации');
    expect(store.get(MOTION_PAUSED_KEY)).toBeNull();
    // дальше кнопка — обычная пауза
    pause.click();
    expect(calls.pause).toHaveBeenCalledWith(true);
    expect(calls.resume).toHaveBeenCalledTimes(1);
  });

  it('EN: существующий текст «Resume animation»', () => {
    const { label } = setup({ dict: EN });
    lowFps();
    expect(label.textContent).toBe('Resume animation');
  });

  it('пауза пользователя поверх авто-статики: нажатие перезапускает сцену и снимает паузу', () => {
    const { pause, calls } = setup({ paused: true });
    lowFps();
    pause.click();
    expect(calls.resume).toHaveBeenCalledTimes(1);
    expect(calls.pause).not.toHaveBeenCalled();
    expect(ctl!.prefs.paused).toBe(false);
    expect(store.get(MOTION_PAUSED_KEY)).toBeNull();
  });

  it('при «меньше движения» видна «Включить анимацию» — событие кнопку паузы не показывает', () => {
    const { pause, enable, calls } = setup({ reduced: true });
    lowFps();
    expect(pause.hidden).toBe(true);
    expect(enable.hidden).toBe(false);
    expect(ctl!.stalled).toBe(false);
    enable.click();
    expect(calls.enable).toHaveBeenCalledTimes(1);
  });

  it('main.ts: onResume ведёт в remount() — тот же путь, что «Включить анимацию»', () => {
    const src = readFileSync(join(process.cwd(), 'src/main.ts'), 'utf8');
    const resume = src.match(/onResume: \(\) => \{([\s\S]*?)\n {4}\},/)?.[1] ?? '';
    expect(resume).toMatch(/remount\?\.\(\)/);
    expect(resume).not.toMatch(/setPaused/);
    expect(src).toMatch(/remount = \(\) => \{\s*sceneApi\?\.destroy\?\.\(\);\s*sceneApi = null;\s*drone\.reset\(\);\s*void mount\(/);
  });
});

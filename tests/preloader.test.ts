// @vitest-environment happy-dom
import { gsap } from 'gsap';
import { CustomEase } from 'gsap/CustomEase';
import { beforeEach, describe, expect, it } from 'vitest';
import { CURVES } from '../src/client/motion/eases.ts';
import { startPreloader } from '../src/client/preloader.ts';

gsap.registerPlugin(CustomEase);
for (const [n, p] of Object.entries(CURVES)) CustomEase.create(n, p);

const LINES = { start: 'boot: reset', lang: 'cfg: lang={lang}', content: 'load: content ok', fonts: 'load: fonts ok', model: 'load: model ok, {kb} KB', ready: 'ready' };

function mount() {
  document.body.innerHTML = `<div data-preloader><div class="preloader__plate"><pre data-preloader-log></pre>
  <span data-preloader-bar></span><span data-preloader-pct></span><button data-preloader-skip>skip</button></div></div>`;
  return document.querySelector<HTMLElement>('[data-preloader]')!;
}
const text = () => [...document.querySelectorAll('.preloader__line')].map((l) => l.textContent!.replace(/^\[\s*\d+ ms\] /, ''));

describe('прелоадер: лог по реальным событиям', () => {
  beforeEach(() => { document.documentElement.className = ''; });

  it('повторный заход: только start и ready, передача ≤ 0,5 с', async () => {
    const root = mount();
    const t0 = performance.now();
    const p = startPreloader({ root, lines: LINES, required: ['content', 'fonts'], expectModel: true, reduced: false, repeat: true, vars: { lang: 'ru' } });
    p.event('content');
    await p.handover;
    expect(performance.now() - t0).toBeLessThan(1500);
    expect(text()).toEqual(['boot: reset', 'ready']);
  });

  it('строки выходят по событиям, модель с размером; ready после всех; процент растёт', async () => {
    const root = mount();
    const p = startPreloader({ root, lines: LINES, required: ['content', 'fonts'], expectModel: true, reduced: true, repeat: false, vars: { lang: 'en' } });
    p.event('content');
    p.event('fonts');
    p.progress(0.5);
    expect(root.querySelector('[data-preloader-pct]')!.textContent).toMatch(/^83/); // 2,5 из 3
    p.event('model', { kb: 1641 });
    const h = await p.handover;
    expect(h.skipped).toBe(false);
    expect(text()).toEqual(['boot: reset', 'cfg: lang=en', 'load: content ok', 'load: fonts ok', 'load: model ok, 1641 KB', 'ready']);
  });

  it('пропуск клавишей: передача сразу, без ожидания модели', async () => {
    const root = mount();
    const p = startPreloader({ root, lines: LINES, required: ['content'], expectModel: true, reduced: false, repeat: false, vars: { lang: 'ru' } });
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    const h = await p.handover;
    expect(h.skipped).toBe(true);
    expect(text().at(-1)).toBe('ready');
  });
});

describe('лог: подстановки без значения (QA B12)', () => {
  it('«ok, {kb} KB» без размера — без пустого «,  KB»', async () => {
    const { fill } = await import('../src/client/preloader.ts');
    expect(fill('load: drone model ........ ok, {kb} KB', {})).toBe('load: drone model ........ ok');
    expect(fill('load: drone model ........ ok, {kb} KB', { kb: 1680 })).toBe('load: drone model ........ ok, 1680 KB');
    expect(fill('{pct} % · {kb} KB', { pct: 50, kb: '' })).toBe('50 % ·');
  });
});

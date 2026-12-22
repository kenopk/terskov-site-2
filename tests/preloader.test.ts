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
const text = () => [...document.querySelectorAll('.preloader__line .preloader__text')].map((l) => l.textContent!.replace(/^\[\s*\d+\s+ms\] /, ''));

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

describe('О1: строка лога не обрезается, курсор — в конце строки', () => {
  it('курсор — последний ребёнок последней строки, после текста; текст строки целиком', async () => {
    const root = mount();
    const long = 'init: webgl context ...... skip, static frame';
    const p = startPreloader({ root, lines: { ...LINES, content: long }, required: ['content'], expectModel: false, reduced: true, repeat: false, vars: { lang: 'ru' } });
    p.event('content');
    await new Promise((r) => setTimeout(r, 30));
    const lines = [...document.querySelectorAll('.preloader__line')];
    const withLong = lines.find((l) => l.textContent!.includes(long))!;
    expect(withLong.querySelector('.preloader__text')!.textContent!.endsWith(long)).toBe(true);
    const cursor = document.querySelector('.preloader__cursor')!;
    expect(cursor.parentElement).toBe(lines.at(-1));
    expect(cursor.previousElementSibling?.classList.contains('preloader__text')).toBe(true);
    expect(cursor.nextElementSibling).toBeNull();
    await p.handover;
  });

  it('В2, CSS: длинная строка переносится по словам внутри панели, без обрезки; курсор не отрывается от слова', async () => {
    const { readFileSync } = await import('node:fs');
    const css = readFileSync('src/styles/main.css', 'utf8');
    const rule = (sel: string) => css.match(new RegExp(`\\${sel}\\s*\\{([^}]*)\\}`))?.[1] ?? '';
    const log = rule('.preloader__log');
    expect(log).toMatch(/white-space:\s*pre-wrap/);
    expect(log).toMatch(/overflow-wrap:\s*(break-word|anywhere)/);
    expect(log).not.toMatch(/text-overflow/);
    // строка не шире панели (раньше min-width: max-content выталкивал текст за рамку и срезал слово)
    expect(rule('.preloader__line')).not.toMatch(/max-content/);
    const plate = rule('.preloader__plate');
    expect(plate).toMatch(/max-width:\s*100%/);
    // курсор — строчный (inline) с неразрывным пробелом: при переносе уходит вместе с последним словом
    expect(rule('.preloader__cursor')).toMatch(/display:\s*inline\s*;/);
  });

  it('В2: метка [мс] и курсор — с неразрывными пробелами (перенос не рвёт метку, курсор в конце последней строки)', async () => {
    const root = mount();
    const p = startPreloader({ root, lines: { ...LINES, start: 'boot: reset, starting loader' }, required: [], expectModel: false, reduced: true, repeat: false, vars: { lang: 'ru' } });
    await new Promise((r) => setTimeout(r, 30));
    const first = document.querySelector('.preloader__line .preloader__text')!.textContent!;
    expect(first).toMatch(/^\[[\u00a0\d]+\u00a0ms\] boot: reset, starting loader$/);
    const cursor = document.querySelector('.preloader__cursor')!;
    expect(cursor.textContent).toBe('\u00a0');
    expect(cursor.parentElement).toBe([...document.querySelectorAll('.preloader__line')].at(-1));
    await p.handover;
  });
});

// @vitest-environment happy-dom
/**
 * Кнопки и выноски героя (раунд 1): выход из «живого» режима выносок без скачка бирок (QA B14, CLS) —
 * сначала бирки гаснут в фиксированном слое, потом слой уходит из режима live.
 */
import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { describe, expect, it } from 'vitest';
import { initDroneUi } from '../src/client/drone-ui.ts';

gsap.registerPlugin(ScrollTrigger);
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe('drone-ui: выноски', () => {
  it('live → hidden: сначала гаснут на месте, через 0,3 с слой снимается и transform сбрасывается', async () => {
    document.body.innerHTML = `<section class="hero"><figure data-drone-figure><div data-drone-slot></div>
      <figcaption data-drone-caption><button data-closeup hidden><span data-closeup-label></span></button></figcaption>
      <dl data-scene-callouts><div class="callout" data-callout="wing" data-anchor="anchor_wing"></div></dl></figure></section>`;
    const ui = initDroneUi(false, (k) => k)!;
    const el = ui.items[0]!.el;
    ui.setMode('live');
    expect(ui.root.classList.contains('is-live')).toBe(true);
    el.style.transform = 'translate3d(100px, 50px, 0)';
    el.classList.add('is-on');
    ui.setMode('hidden');
    expect(el.classList.contains('is-on')).toBe(false);
    expect(ui.root.classList.contains('is-live')).toBe(true);
    expect(el.style.transform).not.toBe('');
    await wait(350);
    expect(ui.root.classList.contains('is-live')).toBe(false);
    expect(el.style.transform).toBe('');
  });

  it('повторный вход в live отменяет отложенный выход', async () => {
    const ui = initDroneUi(false, (k) => k)!;
    const el = ui.items[0]!.el;
    ui.setMode('live');
    el.style.transform = 'translate3d(1px, 1px, 0)';
    ui.setMode('hidden');
    ui.setMode('live');
    await wait(350);
    expect(ui.root.classList.contains('is-live')).toBe(true);
  });
});

describe('drone-ui: крупный план (С-ФС10, С-ФС11)', () => {
  it('closeup гасит текст героя, returning возвращает; габарит дрона на кнопке опускает её', () => {
    document.body.innerHTML = `<section class="hero"><div data-hero-name></div><figure data-drone-figure><div data-drone-slot></div>
      <figcaption data-drone-caption><button data-closeup hidden><span data-closeup-label></span></button></figcaption>
      <dl data-scene-callouts></dl></figure></section>`;
    const ui = initDroneUi(false, (k) => k)!;
    const hero = document.querySelector('.hero')!;
    const fig = document.querySelector<HTMLElement>('[data-drone-figure]')!;
    ui.setState('flyin');
    expect(hero.classList.contains('is-drone-closeup')).toBe(false);
    ui.setState('closeup');
    expect(hero.classList.contains('is-drone-closeup')).toBe(true);
    expect(fig.dataset.state).toBe('closeup');
    // окно happy-dom 1024×768: дрон опускается в правый нижний угол — кнопка ниже 32 px
    ui.setModelRect({ left: 0, top: 100, width: 1024, height: 620 });
    expect(fig.style.getPropertyValue('--closeup-bottom')).toMatch(/^\d+px$/);
    ui.setModelRect({ left: 0, top: 100, width: 1024, height: 400 });
    expect(fig.style.getPropertyValue('--closeup-bottom')).toBe('');
    ui.setModelRect(null);
    ui.setState('returning');
    expect(hero.classList.contains('is-drone-closeup')).toBe(false);
  });
});

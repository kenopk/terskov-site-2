// @vitest-environment happy-dom
/** v3.2 «взлёт»: «вниз» на клавишах и колесе поднимает по странице; Home — к спавну, End — к контактам. */
import { describe, expect, it } from 'vitest';
import { clampY, initClimb, keyStep, wheelStep } from '../src/client/climb.ts';

describe('climb: шаги', () => {
  it('↓, PageDown и Space ведут вверх (отрицательный шаг), ↑ и Shift+Space — вниз', () => {
    expect(keyStep({ key: 'ArrowDown', shiftKey: false }, 800, 5000)).toBeLessThan(0);
    expect(keyStep({ key: 'ArrowUp', shiftKey: false }, 800, 5000)).toBeGreaterThan(0);
    expect(keyStep({ key: 'PageDown', shiftKey: false }, 800, 5000)).toBe(-680);
    expect(keyStep({ key: ' ', shiftKey: false }, 800, 5000)).toBe(-680);
    expect(keyStep({ key: ' ', shiftKey: true }, 800, 5000)).toBe(680);
    expect(keyStep({ key: 'Home', shiftKey: false }, 800, 5000)).toBe(5000);
    expect(keyStep({ key: 'End', shiftKey: false }, 800, 5000)).toBe(-5000);
    expect(keyStep({ key: 'a', shiftKey: false }, 800, 5000)).toBeNull();
  });
  it('колесо вниз — вверх по странице, с учётом deltaMode', () => {
    expect(wheelStep({ deltaY: 100, deltaMode: 0 }, 800)).toBe(-100);
    expect(wheelStep({ deltaY: 3, deltaMode: 1 }, 800)).toBe(-48);
    expect(wheelStep({ deltaY: -1, deltaMode: 2 }, 800)).toBe(800);
    expect(clampY(-5, 100)).toBe(0);
    expect(clampY(500, 100)).toBe(100);
  });
  it('клавиша на странице двигает вверх, в поле ввода и пробел на кнопке — не трогает', () => {
    let y = 3000;
    const calls: number[] = [];
    initClimb({ scroller: { y: () => y, limit: () => 4000, to: (v) => { calls.push(v); y = v; } }, invertWheel: false });
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'PageDown', cancelable: true }));
    expect(calls.at(-1)).toBeLessThan(3000);
    const input = document.createElement('input');
    document.body.append(input);
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
    const btn = document.createElement('button');
    document.body.append(btn);
    btn.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true }));
    expect(calls.length).toBe(1);
    expect(document.documentElement.classList.contains('is-climb')).toBe(true);
  });
});

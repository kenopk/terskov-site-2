/**
 * Ф1 (финальная приёмка): ПК владельца — Intel UHD 610, 1920×1056, dpr 1, 17 кадров/с. Сцена не должна уходить
 * в статику: под основной лестницей качества — глубокий ярус (профиль lite → render scale 0,8 → 0,7 → 0,6,
 * небо реже, без тени/следов, панели без размытия); статичный режим — только при fps < 12 дольше 6 с на самой
 * нижней ступени и никогда после возврата анимации посетителем (keepAlive).
 * Ф2: HUD дрона — только у видимого дрона на экране.
 */
import { describe, expect, it } from 'vitest';
import { deepLadder, DEEP_MIN_DPR, LowFpsWatch, QualityGovernor, type LowFpsVerdict } from '../../src/scene/core/quality.ts';
import { KEEP_ALIVE_KEY, resolveKeepAlive } from '../../src/scene/status.ts';
import { droneHudVisible } from '../../src/scene/controller.ts';

/** Как в controller.ts: регулятор (порог 20 мс, окно 45) + LowFpsWatch, десктоп dpr 1. */
function owner(o: { lite?: boolean; dprStart?: number; keepAlive?: boolean } = {}) {
  const g = new QualityGovernor({
    dprStart: o.dprStart ?? 1, minDpr: 1, step: 0.25, frameMsThreshold: 20, framesWindow: o.lite ? 30 : 45,
    desktop: !o.lite, lite: o.lite, deepFrameMs: 1000 / (o.lite ? 20 : 24),
  });
  const w = new LowFpsWatch({ fps: o.lite ? 20 : 24, noStatic: o.keepAlive });
  const verdicts: LowFpsVerdict[] = [];
  const run = (ms: number, secs: number) => {
    for (let t = 0; t < secs * 1000; t += ms) {
      g.frame(ms);
      const v = w.frame(ms, false, g.exhausted);
      if (v === 'deeper') g.deeper();
      if (v !== 'ok') verdicts.push(v);
      if (v === 'static') return;
    }
  };
  return { g, w, run, verdicts };
}

const key = (s: { dpr: number; skyScale: number; skyEvery: number }) => `${s.dpr}/${s.skyScale}/${s.skyEvery}`;

describe('Ф1: глубокий ярус лестницы качества', () => {
  it('десктоп dpr 1: основная лестница → профиль lite (небо 0,25) → render scale 0,8 → 0,7 → 0,6', () => {
    const g = new QualityGovernor({ dprStart: 1, minDpr: 1, step: 0.25, frameMsThreshold: 20, framesWindow: 45, desktop: true });
    expect(g.ladder.map(key)).toEqual(['1/0.5/1', '1/0.5/2', '1/0.25/1', '1/0.25/2', '0.8/0.25/2', '0.7/0.29/3', '0.6/0.33/3']);
    expect(g.deepIdx).toBe(2);
    g.ladder.forEach((s, i) => expect(s.level).toBe(i));
    // эффекты: основная лестница — полные; lite — облегчённые; render scale — минимум; панели без размытия — весь ярус
    expect(g.ladder.map((s) => s.fx)).toEqual([0, 0, 1, 1, 2, 2, 2]);
    expect(g.ladder.map((s) => s.lowfx)).toEqual([false, false, true, true, true, true, true]);
    // небо не мельче 0,2 CSS-пикселя
    expect(g.ladder.every((s) => s.skyScale * s.dpr >= 0.2 - 0.01)).toBe(true);
    expect(g.ladder.at(-1)!.dpr).toBe(DEEP_MIN_DPR);
  });

  it('телефон (lite): ярус начинается сразу с render scale', () => {
    expect(deepLadder(true).map((s) => s.dpr)).toEqual([0.8, 0.7, 0.6]);
    const g = new QualityGovernor({ dprStart: 3, minDpr: 1, step: 0.25, frameMsThreshold: 20, framesWindow: 30, lite: true });
    expect(g.ladder.slice(g.deepIdx).map((s) => s.dpr)).toEqual([0.8, 0.7, 0.6]);
  });

  it('нормальный ПК на 30–40 кадрах/с в глубокий ярус не попадает (картинку не мылим)', () => {
    for (const ms of [25, 33]) {
      const { g, run, verdicts } = owner({ dprStart: 1.5 });
      run(ms, 120);
      expect(g.deep).toBe(false);
      expect(g.state.dpr).toBeGreaterThanOrEqual(1);
      expect(verdicts).toEqual([]);
    }
  });

  it('ПК владельца, 17 кадров/с: за ≈ 8 с — профиль lite, дальше render scale до 0,6; статики нет', () => {
    const { g, run, verdicts } = owner();
    run(58, 8.5);
    expect(g.deep).toBe(true);
    expect(g.state.fx).toBeGreaterThanOrEqual(1);
    run(58, 120);
    expect(g.exhausted).toBe(true);
    expect(g.state.dpr).toBe(0.6);
    expect(verdicts).not.toContain('static');
  });

  it('render scale помог (40 кадров/с) — качество поднимается внутри яруса, но из яруса не выходит, пока нет запаса для основной лестницы', () => {
    const { g, run } = owner();
    run(58, 60);
    expect(g.exhausted).toBe(true);
    run(25, 60);
    expect(g.state.level).toBe(g.deepIdx);
    expect(g.deep).toBe(true);
    // запас для основной лестницы (≈ 80 кадров/с) — выход из яруса
    run(12, 30);
    expect(g.deep).toBe(false);
  });

  it('на нижней ступени: 13 кадров/с — живёт; 8 кадров/с дольше 6 с — статичный', () => {
    const a = owner();
    a.run(77, 180);
    expect(a.g.exhausted).toBe(true);
    expect(a.verdicts).not.toContain('static');
    const b = owner();
    b.run(125, 180);
    expect(b.verdicts.at(-1)).toBe('static');
    expect(b.g.exhausted).toBe(true);
  });

  it('keepAlive: даже 5 кадров/с — без статики', () => {
    const { g, run, verdicts } = owner({ keepAlive: true });
    run(200, 300);
    expect(verdicts).not.toContain('static');
    expect(g.exhausted).toBe(true);
  });

  it('телефон на 21–23 кадрах/с остаётся в своей лестнице (порог глубокого яруса — 20)', () => {
    const { g, run } = owner({ lite: true, dprStart: 3 });
    run(45, 120);
    expect(g.deep).toBe(false);
    expect(g.state.dpr).toBe(1);
  });
});

describe('Ф1: keepAlive на сеанс', () => {
  const mem = () => {
    const m = new Map<string, string>();
    return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), m };
  };
  it('первый запуск — нет; повторный после авто-статики по low-fps — да, и запоминается', () => {
    const s = mem();
    expect(resolveKeepAlive(null, s)).toBe(false);
    expect(resolveKeepAlive({ status: 'static', reason: 'reduced-motion' }, s)).toBe(false);
    expect(resolveKeepAlive({ status: 'static', reason: 'low-fps' }, s)).toBe(true);
    expect(s.m.get(KEEP_ALIVE_KEY)).toBe('1');
    // перезагрузка страницы в том же сеансе
    expect(resolveKeepAlive(null, s)).toBe(true);
  });
  it('без хранилища (песочница) — по факту повторного запуска', () => {
    expect(resolveKeepAlive({ status: 'static', reason: 'low-fps' }, null)).toBe(true);
  });
});

describe('Ф2: HUD дрона только у видимого дрона', () => {
  const W = 1920;
  const H = 1056;
  it('дрон на экране — HUD есть', () => {
    expect(droneHudVisible({ left: 700, top: 300, right: 1200, bottom: 600 }, W, H)).toBe(true);
  });
  it('дрон за краем, крошечный или огромный (пролёт сквозь камеру) — HUD нет', () => {
    expect(droneHudVisible({ left: -900, top: -400, right: -100, bottom: -50 }, W, H)).toBe(false);
    expect(droneHudVisible({ left: 1800, top: 100, right: 2600, bottom: 400 }, W, H)).toBe(false);
    expect(droneHudVisible({ left: 100, top: 100, right: 110, bottom: 105 }, W, H)).toBe(false);
    expect(droneHudVisible({ left: -2000, top: -2000, right: 4000, bottom: 3000 }, W, H)).toBe(false);
  });
});

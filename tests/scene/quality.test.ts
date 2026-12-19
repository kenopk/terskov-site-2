/**
 * Регулятор качества (R38): скользящее окно кадров переднего плана, паузы > 100 мс и скрытая вкладка не считаются,
 * снижение по лестнице, возврат при запасе через ~5 с (с удвоением после отката), на десктопе небо не ниже 0,5.
 */
import { describe, expect, it } from 'vitest';
import { QualityGovernor, qualityLadder } from '../../src/scene/core/quality.ts';

const opts = { dprStart: 1.75, minDpr: 1, step: 0.25, frameMsThreshold: 20, framesWindow: 45 };
const feed = (g: QualityGovernor, ms: number, n: number, hidden = false) => {
  const changes: string[] = [];
  for (let i = 0; i < n; i++) {
    const q = g.frame(ms, hidden);
    if (q) changes.push(`${q.dpr}/${q.skyScale}/${q.skyEvery}`);
  }
  return changes;
};

/** Кормить кадрами, пока качество не изменится (или max кадров). */
const untilChange = (g: QualityGovernor, ms: number, max = 2000) => {
  for (let i = 0; i < max; i++) if (g.frame(ms)) return i;
  return -1;
};

describe('лестница качества', () => {
  it('не десктоп: dpr до 1 → небо 0,35 → 0,25 → через кадр', () => {
    const l = qualityLadder(1.75, 1, 0.25, false).map((s) => `${s.dpr}/${s.skyScale}/${s.skyEvery}`);
    expect(l[0]).toBe('1.75/0.4/1');
    expect(l).toContain('1/0.35/1');
    expect(l).toContain('1/0.25/1');
    expect(l.at(-1)).toBe('1/0.25/2');
  });
  it('десктоп: небо не ниже 0,5 — после dpr 1 сразу «небо через кадр»', () => {
    const l = qualityLadder(1, 1, 0.25, true);
    expect(l.every((s) => s.skyScale * s.dpr >= 0.5 - 1e-9)).toBe(true);
    expect(l.at(-1)!.skyEvery).toBe(2);
  });
});

describe('QualityGovernor', () => {
  it('быстрые кадры — ничего не меняется', () => {
    const g = new QualityGovernor(opts);
    expect(feed(g, 16.7, 2000)).toEqual([]);
  });
  it('медленные кадры — шаг вниз; сцена не выключается', () => {
    const g = new QualityGovernor(opts);
    const ch = feed(g, 33, 2000);
    expect(ch[0]).toBe('1.5/0.4/1');
    // Ф1: сам регулятор останавливается на нижней ступени основной лестницы (30 кадров/с — не повод для render scale)
    expect(g.atBaseBottom).toBe(true);
    expect(g.deep).toBe(false);
    expect(g.exhausted).toBe(false);
  });
  it('паузы > 100 мс (троттлинг фонового окна, GC) и скрытая вкладка не считаются', () => {
    const g = new QualityGovernor(opts);
    for (let i = 0; i < 400; i++) expect(g.frame(i % 2 ? 16 : 140)).toBeNull();
    expect(feed(g, 40, 400, true)).toEqual([]);
    expect(g.state.level).toBe(0);
  });
  it('возврат качества при запасе через ≈ 5 с; не выше стартового', () => {
    const g = new QualityGovernor(opts);
    expect(untilChange(g, 33)).toBeGreaterThan(0); // снизили на шаг
    const low = g.state.level;
    expect(low).toBe(1);
    // окно и пауза после шага; запас копится только по кадрам с запасом
    expect(feed(g, 16.7, Math.round(4000 / 16.7))).toEqual([]);
    const up = feed(g, 16.7, Math.round(2500 / 16.7));
    expect(up.length).toBe(1);
    expect(g.state.level).toBe(0);
    feed(g, 16.7, 20000);
    expect(g.state.level).toBe(0);
  });
  it('после отката возврат ждёт вдвое дольше', () => {
    const g = new QualityGovernor(opts);
    untilChange(g, 33);
    expect(untilChange(g, 16.7)).toBeGreaterThan(0); // вернули
    expect(g.state.level).toBe(0);
    untilChange(g, 33); // сразу снова медленно — откат
    expect(g.state.level).toBe(1);
    const n = untilChange(g, 16.7, 4000);
    // ≈ 10 с запаса (+ окно и пауза) вместо 5
    expect(n * 16.7).toBeGreaterThan(9500);
    expect(g.state.level).toBe(0);
  });
  it('десктоп: небо не опускается ниже 0,5', () => {
    const g = new QualityGovernor({ ...opts, dprStart: 1, desktop: true });
    feed(g, 40, 3000);
    expect(g.state.skyScale).toBeGreaterThanOrEqual(0.5);
    expect(g.state.skyEvery).toBe(2);
  });
  it('стартовое качество low: dpr 1, небо 0,35 (на десктопе — 0,5), выше старта не поднимается', () => {
    expect(new QualityGovernor({ ...opts, low: true }).state).toMatchObject({ dpr: 1, skyScale: 0.35, skyEvery: 1 });
    const d = new QualityGovernor({ ...opts, low: true, desktop: true });
    expect(d.state).toMatchObject({ dpr: 1, skyScale: 0.5 });
    feed(d, 10, 5000);
    expect(d.state.dpr).toBe(1);
  });
  it('fps окна — в статистике (для window.__scene)', () => {
    const g = new QualityGovernor(opts);
    feed(g, 16.7, 60);
    expect(g.stats.fps).toBeGreaterThan(55);
  });
});

describe('R38, живая проверка: качество возвращается вверх', () => {
  it('60 Гц с редкими рывками (каждый 6-й кадр 33 мс): после старта со сбросом возврат через ≈ 5–7 с', () => {
    const g = new QualityGovernor({ ...opts, dprStart: 1, desktop: true });
    untilChange(g, 33); // просадка на старте (компиляция, загрузка моделей)
    expect(g.state.level).toBe(1);
    let n = -1;
    for (let i = 0; i < 1200; i++) {
      if (g.frame(i % 6 === 5 ? 33 : 16.7)) {
        n = i;
        break;
      }
    }
    expect(n).toBeGreaterThan(0);
    expect(g.state.level).toBe(0);
    // ≈ 5 с запаса + окно и пауза после шага; не дольше 8 с
    expect(n * 19.4).toBeLessThan(8000);
  });
  it('проба: на грани (19 мс, медиана выше 0,85 порога) снижать нечего — через ≈ 15 с шаг вверх всё равно', () => {
    const g = new QualityGovernor(opts);
    untilChange(g, 33);
    const n = untilChange(g, 19, 3000);
    expect(n * 19).toBeGreaterThan(14000);
    expect(n * 19).toBeLessThan(17500);
    expect(g.state.level).toBe(0);
  });
  it('устойчиво медленно — вверх не пробует (нет пилы)', () => {
    const g = new QualityGovernor(opts);
    untilChange(g, 33);
    const lvl = g.state.level;
    const ups = feed(g, 26, 6000).filter(Boolean);
    expect(g.state.level).toBeGreaterThanOrEqual(lvl);
    // только шаги вниз
    expect(ups.every((x, i, a) => i === 0 || x !== a[i - 1])).toBe(true);
  });
  it('проба, которая снова просела, — следующая ждёт вдвое дольше', () => {
    const g = new QualityGovernor(opts);
    untilChange(g, 33);
    untilChange(g, 19, 3000); // проба вверх
    expect(g.state.level).toBe(0);
    untilChange(g, 33); // откат сразу
    expect(g.state.level).toBe(1);
    const n = untilChange(g, 19, 4000);
    expect(n * 19).toBeGreaterThan(29000);
  });
});

/**
 * Витрина проектов — чистая логика: прогресс прокрутки → состояние кадра (появление, поворот, разлёт, подписи,
 * сборка, уход), ступенчатый разлёт частей, ленивая загрузка, сопровождение дрона; адаптивное качество.
 */
import { describe, expect, it } from 'vitest';
import { curves } from '../../motion-tokens.json';
import { makeEases } from '../../src/scene/core/easing.ts';
import { QualityGovernor } from '../../src/scene/core/quality.ts';
import {
  activeIndex,
  escortWeight,
  labelProgress,
  monotone,
  partProgress,
  pinWindow,
  planResidency,
  ranks,
  scrub,
  showcaseState,
  staticView,
  trackProgress,
} from '../../src/scene/core/showcase.ts';

const E = makeEases(curves);
const VH = 900;
const track = { top: 5000, height: 1.8 * VH };
const win = pinWindow(VH, track.height);
const at = (scrollY: number) => showcaseState(trackProgress(scrollY, VH, track), win, E);
/** прогресс внутри пина q → прокрутка */
const pinY = (q: number) => track.top + q * (track.height - VH);

describe('прогресс по треку', () => {
  it('окно видимости: 0 — верх трека у низа окна, 1 — низ трека ушёл вверх', () => {
    expect(trackProgress(track.top - VH, VH, track)).toBeCloseTo(0, 6);
    expect(trackProgress(track.top + track.height, VH, track)).toBeCloseTo(1, 6);
  });
  it('пин 180vh: [1/2,8; 1,8/2,8]', () => {
    expect(win.ps).toBeCloseTo(1 / 2.8, 6);
    expect(win.pe).toBeCloseTo(1.8 / 2.8, 6);
    expect(trackProgress(track.top, VH, track)).toBeCloseTo(win.ps, 6);
  });
  it('страница не сделала sticky (трек ≤ окна) — синтетическое окно в середине', () => {
    expect(pinWindow(VH, VH)).toEqual({ ps: 0.35, pe: 0.65 });
  });
});

describe('состояние кадра по прокрутке', () => {
  it('вне окна — скрыто', () => {
    expect(at(track.top - VH - 10).visible).toBe(false);
    expect(at(track.top + track.height + 10).visible).toBe(false);
  });

  it('вход: модель проявляется из глубины и уменьшенной, к пину — в полный размер', () => {
    const early = at(track.top - 0.8 * VH);
    const late = at(track.top - 0.05 * VH);
    expect(early.phase).toBe('enter');
    expect(early.opacity).toBeLessThan(late.opacity);
    expect(early.depth).toBeGreaterThan(late.depth);
    expect(early.scale).toBeLessThan(late.scale);
    const pinned = at(pinY(0));
    expect(pinned.opacity).toBeCloseTo(1, 3);
    expect(pinned.scale).toBeCloseTo(1, 3);
    expect(pinned.depth).toBeCloseTo(0, 3);
  });

  it('поворот по прокрутке монотонный и плавный (без скачков), медленнее на подписях', () => {
    let prev = -Infinity;
    let maxStep = 0;
    const steps: number[] = [];
    for (let y = track.top - VH + 1; y < track.top + track.height - 1; y += 9) {
      const s = at(y);
      expect(s.yawDeg).toBeGreaterThanOrEqual(prev - 1e-6);
      if (Number.isFinite(prev)) {
        maxStep = Math.max(maxStep, s.yawDeg - prev);
        steps.push(s.yawDeg - prev);
      }
      prev = s.yawDeg;
    }
    expect(maxStep).toBeLessThan(3); // ≤ 3° за 9 px прокрутки
    const total = at(track.top + track.height - 2).yawDeg - at(track.top - VH + 2).yawDeg;
    expect(total).toBeGreaterThan(150);
    // скорость поворота на подписях (q 0,45…0,6) меньше средней по пину
    const rate = (q0: number, q1: number) => (at(pinY(q1)).yawDeg - at(pinY(q0)).yawDeg) / (q1 - q0);
    expect(rate(0.45, 0.6)).toBeLessThan(rate(0, 1));
  });

  it('разлёт: собран → раскрыт → держит → собран обратно; подписи — на раскрытом', () => {
    const seq = [0, 0.05, 0.24, 0.45, 0.55, 0.8, 0.95, 1].map((q) => at(pinY(q)));
    expect(seq[0]!.explode).toBe(0);
    expect(seq[2]!.explode).toBeGreaterThan(0.2);
    expect(seq[2]!.phase).toBe('explode');
    expect(seq[3]!.explode).toBe(1);
    expect(seq[4]!.explode).toBe(1);
    expect(seq[4]!.labels).toBeGreaterThan(0.9);
    expect(seq[4]!.phase).toBe('labels');
    expect(seq[5]!.phase).toBe('collapse');
    expect(seq[5]!.labels).toBe(0);
    expect(seq[6]!.explode).toBe(0);
    expect(seq[7]!.explode).toBe(0);
    // кольцо видно на раскрытом виде
    expect(seq[4]!.ring).toBeGreaterThan(0.5);
    expect(seq[0]!.ring).toBe(0);
  });

  it('выход: модель поднимается, уходит вглубь и гаснет', () => {
    const a = at(track.top + track.height - VH + 0.1 * VH);
    const b = at(track.top + track.height - 0.2 * VH);
    expect(a.phase).toBe('exit');
    expect(b.rise).toBeGreaterThan(a.rise);
    expect(b.depth).toBeGreaterThan(a.depth);
    expect(b.opacity).toBeLessThan(a.opacity);
    expect(b.explode).toBe(0);
  });

  it('запасной кадр (без 3D): «разнесённый» в середине пина, иначе общий', () => {
    expect(staticView(trackProgress(pinY(0.1), VH, track), win)).toBe('hero');
    expect(staticView(trackProgress(pinY(0.5), VH, track), win)).toBe('exploded');
    expect(staticView(trackProgress(pinY(0.95), VH, track), win)).toBe('hero');
  });
});

describe('части и подписи', () => {
  it('ранги по extras.order: одинаковый порядок — один ранг', () => {
    expect(ranks([5, 1, 1, 9])).toEqual({ rank: [1, 0, 0, 2], n: 3 });
  });
  it('ступенчатый разлёт: ранние части уходят первыми, возвращаются последними; на краях все в 0 и 1', () => {
    const n = 4;
    for (let r = 0; r < n; r++) {
      expect(partProgress(0, r, n, E.traverse)).toBe(0);
      expect(partProgress(1, r, n, E.traverse)).toBe(1);
    }
    const mid = [0, 1, 2, 3].map((r) => partProgress(0.4, r, n, E.traverse));
    expect(mid[0]).toBeGreaterThan(mid[3]!);
    // одна часть — без ступеней
    expect(partProgress(0.5, 0, 1, (t) => t)).toBe(0.5);
  });
  it('подписи появляются по очереди, уходят вместе', () => {
    const n = 3;
    const show = [0, 1, 2].map((i) => labelProgress(0.5, false, i, n, E));
    expect(show[0]).toBeGreaterThan(show[2]!);
    const hide = [0, 1, 2].map((i) => labelProgress(0.5, true, i, n, E));
    expect(hide[0]).toBeCloseTo(hide[2]!, 9);
  });
  it('монотонная интерполяция не выходит за ключевые значения', () => {
    const f = monotone([0, 1, 2, 3], [0, 10, 10, 30]);
    for (let x = 0; x <= 3; x += 0.05) {
      const y = f(x);
      if (x >= 1 && x <= 2) expect(y).toBeCloseTo(10, 6);
      expect(y).toBeGreaterThanOrEqual(-1e-9);
      expect(y).toBeLessThanOrEqual(30 + 1e-9);
    }
  });
});

describe('ленивая загрузка и сопровождение', () => {
  const tracks = [0, 1, 2, 3, 4, 5, 6].map((i) => ({ top: 3000 + i * 1.8 * VH, height: 1.8 * VH }));
  it('текущий проект — чьё окно содержит прокрутку; до витрины — первый', () => {
    expect(activeIndex(0, VH, tracks)).toBe(0);
    expect(activeIndex(tracks[3]!.top + 100, VH, tracks)).toBe(3);
    expect(activeIndex(1e6, VH, tracks)).toBe(6);
  });
  it('грузим текущий, следующий, предыдущий; выгружаем дальше двух', () => {
    expect(planResidency(3, 7)).toEqual({ load: [3, 4, 2], unload: [0, 6] });
    expect(planResidency(0, 7).load).toEqual([0, 1]);
    expect(planResidency(-1, 7)).toEqual({ load: [], unload: [] });
  });
  it('сопровождение: 0 до витрины, 1 в середине, 0 после; плавно', () => {
    expect(escortWeight(0, VH, tracks, E.traverse)).toBe(0);
    expect(escortWeight(tracks[3]!.top, VH, tracks, E.traverse)).toBe(1);
    expect(escortWeight(tracks[6]!.top + tracks[6]!.height + 0.2 * VH, VH, tracks, E.traverse)).toBe(0);
    let prev = 0;
    for (let y = tracks[0]!.top - 1.5 * VH; y < tracks[0]!.top; y += 10) {
      const w = escortWeight(y, VH, tracks, E.traverse);
      expect(w - prev).toBeLessThan(0.04);
      prev = w;
    }
  });
  it('скраб догоняет цель плавно, большой скачок (якорь) — сразу', () => {
    let u = 0.4;
    u = scrub(u, 0.5, 1 / 60);
    expect(u).toBeGreaterThan(0.4);
    expect(u).toBeLessThan(0.5);
    expect(scrub(0.1, 0.9, 1 / 60)).toBe(0.9);
    expect(scrub(NaN, 0.3, 1 / 60)).toBe(0.3);
  });
});

describe('адаптивное качество', () => {
  const opts = { dprStart: 1.75, minDpr: 1, step: 0.25, frameMsThreshold: 20, framesWindow: 30 };
  const slow = (g: QualityGovernor, n: number) => {
    let last = null;
    for (let i = 0; i < n; i++) last = g.frame(33) ?? last;
    return last;
  };
  it('быстрые кадры — ничего не меняется', () => {
    const g = new QualityGovernor(opts);
    for (let i = 0; i < 500; i++) expect(g.frame(16)).toBeNull();
  });
  it('лестница: dpr до 1 → небо 0,35 → 0,25 → через кадр; сцена не выключается', () => {
    const g = new QualityGovernor(opts);
    const seen: string[] = [];
    for (let k = 0; k < 12; k++) {
      const q = slow(g, 90);
      if (q) seen.push(`${q.dpr}/${q.skyScale}/${q.skyEvery}`);
    }
    expect(seen[0]).toBe('1.5/0.4/1');
    expect(g.state.dpr).toBe(1);
    expect(g.state.skyScale).toBe(0.25);
    expect(g.state.skyEvery).toBe(2);
    expect(g.exhausted).toBe(true);
  });
  it('редкие долгие кадры (GC, вкладка проснулась > 200 мс) не считаются', () => {
    const g = new QualityGovernor(opts);
    for (let i = 0; i < 200; i++) expect(g.frame(i % 2 ? 16 : 500)).toBeNull();
  });
  it('стартовое качество low: dpr 1 и небо 0,35', () => {
    const g = new QualityGovernor({ ...opts, low: true });
    expect(g.state).toMatchObject({ dpr: 1, skyScale: 0.35, skyEvery: 1 });
  });
});

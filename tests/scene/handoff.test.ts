/**
 * N2 (раунд 2, живая проверка): на стыке проектов в кадре одна модель и один HUD. Уходящая модель гаснет до
 * середины стыка, входящая проявляется после — при любом нахлёсте треков (63 svh как сейчас, ≈ 300 px — заявка
 * full-stack, 0 — телефон). «Чей кадр» меняется ровно на стыке, когда обе модели погашены.
 */
import { describe, expect, it } from 'vitest';
import { curves } from '../../motion-tokens.json';
import { makeEases } from '../../src/scene/core/easing.ts';
import {
  HANDOFF,
  handoffGate,
  handoffWindows,
  pinWindow,
  showcaseJoints,
  showcaseOwner,
  showcaseState,
  trackProgress,
  type TrackGeom,
} from '../../src/scene/core/showcase.ts';

const E = makeEases(curves);
const VH = 900;

/** 7 проектов по 180 svh с нахлёстом overlap (доля окна). */
function tracks(overlap: number, n = 7, h = 1.8): TrackGeom[] {
  const out: TrackGeom[] = [];
  let top = 3 * VH;
  for (let i = 0; i < n; i++) {
    out.push({ top, height: h * VH });
    top += (h - overlap) * VH;
  }
  return out;
}

/** Итоговая видимость моделей (как в режиссёре): min(состояние по прогрессу, ворота передачи кадра). */
function opacities(y: number, t: TrackGeom[], hs = handoffWindows(t, VH)): number[] {
  return t.map((g, i) => Math.min(showcaseState(trackProgress(y, VH, g), pinWindow(VH, g.height), E).opacity, handoffGate(y, hs[i]!)));
}

describe('передача кадра на стыке проектов', () => {
  for (const overlap of [0.63, 300 / VH, 0]) {
    it(`нахлёст ${(overlap * VH).toFixed(0)} px: никогда две модели сразу; на стыке — ни одной`, () => {
      const t = tracks(overlap);
      const hs = handoffWindows(t, VH);
      const joints = showcaseJoints(t, VH);
      const end = t.at(-1)!.top + t.at(-1)!.height;
      for (let y = t[0]!.top - VH; y <= end; y += 4) {
        const vis = opacities(y, t, hs).filter((o) => o > 0.002);
        expect(vis.length, `y=${y}`).toBeLessThanOrEqual(1);
      }
      for (const j of joints) expect(Math.max(...opacities(j, t, hs))).toBe(0);
    });
  }

  it('A гаснет до стыка, B проявляется после; окна 0,12–0,3 экрана, зазор 2·gap', () => {
    const t = tracks(0.63);
    const hs = handoffWindows(t, VH);
    const joints = showcaseJoints(t, VH);
    joints.forEach((j, i) => {
      const out = hs[i]!.fadeOut!;
      const inn = hs[i + 1]!.fadeIn!;
      expect(out[1]).toBeCloseTo(j - HANDOFF.gapVh * VH, 6);
      expect(inn[0]).toBeCloseTo(j + HANDOFF.gapVh * VH, 6);
      for (const w of [out[1] - out[0], inn[1] - inn[0]]) {
        expect(w).toBeGreaterThanOrEqual(HANDOFF.minVh * VH - 1e-6);
        expect(w).toBeLessThanOrEqual(HANDOFF.maxVh * VH + 1e-6);
      }
    });
    expect(hs[0]!.fadeIn).toBeNull();
  });

  it('модель видна в своём пине целиком (передача кадра не съедает разлёт и действие)', () => {
    const t = tracks(300 / VH);
    const hs = handoffWindows(t, VH);
    t.forEach((g, i) => {
      for (let q = 0; q <= 1; q += 0.05) {
        const y = g.top + q * (g.height - VH);
        expect(handoffGate(y, hs[i]!), `#${i} q=${q.toFixed(2)}`).toBe(1);
      }
    });
  });

  it('последний проект гаснет сразу после пина — не наезжает на «Все проекты»', () => {
    const t = tracks(0.63);
    const hs = handoffWindows(t, VH);
    const last = t.at(-1)!;
    const pinEnd = last.top + last.height - VH;
    expect(handoffGate(pinEnd + HANDOFF.lastVh * VH, hs.at(-1)!)).toBe(0);
  });

  it('«чей кадр» меняется на стыке', () => {
    const t = tracks(0.63);
    const joints = showcaseJoints(t, VH);
    expect(showcaseOwner(t[0]!.top - VH, joints)).toBe(0);
    joints.forEach((j, i) => {
      expect(showcaseOwner(j - 1, joints)).toBe(i);
      expect(showcaseOwner(j, joints)).toBe(i + 1);
    });
    expect(showcaseOwner(1e9, joints)).toBe(t.length - 1);
  });
});

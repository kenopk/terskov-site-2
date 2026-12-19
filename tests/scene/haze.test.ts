/**
 * N3 (раунд 2, живая проверка): дымка на стыках проектов — мягкие облака, а не «зерно, как ТВ-помехи».
 * CPU-двойник шейдера (src/scene/sky/haze-model.ts) проверяется на гладкость в пикселях окна 1920×900:
 * соседние пиксели почти не отличаются, вторая разность ничтожна, а прежняя формула (белый шум из текстуры
 * билинейно) — в десятки раз «зернистее». Плюс: облако — это клубы (есть и плотные, и прозрачные места), не ровная вуаль.
 */
import { describe, expect, it } from 'vitest';
import { HAZE, hazeSample } from '../../src/scene/sky/haze-model.ts';
import { makeNoise, NOISE_SIZE } from '../../src/scene/sky/noise.ts';
import { HAZE_FRAG } from '../../src/scene/sky/sky-shader.ts';

const tex = makeNoise();
const W = 1920;
const H = 900;
const aspect = W / H;
const ndc = (px: number, py: number) => [(px / W) * 2 - 1, 1 - (py / H) * 2] as const;
const alphaAt = (px: number, py: number, t = 3.2) => {
  const [x, y] = ndc(px, py);
  return hazeSample(tex, x, y, t, aspect, 0.82).alpha;
};

/** Прежняя формула (раунд 2 до правки): texture(uNoise, p · 0.22 / 0.55) — линейная фильтрация белого шума. */
function oldAlpha(px: number, py: number, t = 3.2): number {
  const S = NOISE_SIZE;
  const bil = (u: number, v: number) => {
    const x = u * S - 0.5;
    const y = v * S - 0.5;
    const x0 = Math.floor(x);
    const y0 = Math.floor(y);
    const fx = x - x0;
    const fy = y - y0;
    const g = (i: number, j: number) => tex[(((j % S) + S) % S) * S + (((i % S) + S) % S)]! / 255;
    return g(x0, y0) * (1 - fx) * (1 - fy) + g(x0 + 1, y0) * fx * (1 - fy) + g(x0, y0 + 1) * (1 - fx) * fy + g(x0 + 1, y0 + 1) * fx * fy;
  };
  const [nx, ny] = ndc(px, py);
  const u = nx * 0.5 + 0.5;
  const v = ny * 0.5 + 0.5;
  const p = [u * aspect, v];
  const a = bil(p[0]! * 0.22, p[1]! * 0.22 + t * 0.09);
  const b = bil(p[0]! * 0.55 + t * 0.012, p[1]! * 0.55 + t * 0.2);
  const w = 0.55 * a + 0.45 * b;
  const edge = Math.min(1, Math.max(0, (Math.hypot(nx, ny * 0.85) - 0.15) / 1.1));
  return Math.min(0.94, Math.max(0, 0.82 * (0.62 + 0.75 * (w - 0.5) + 0.25 * edge)));
}

/** Средняя |вторая разность| по строкам и столбцам (пиксели окна) — мера «зерна». */
function grain(fn: (x: number, y: number) => number): { mean2: number; max1: number } {
  let s2 = 0;
  let n = 0;
  let max1 = 0;
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let k = 0; k < 1500; k++) {
    const x = 2 + Math.floor(rnd() * (W - 4));
    const y = 2 + Math.floor(rnd() * (H - 4));
    const c = fn(x, y);
    const l = fn(x - 1, y);
    const r = fn(x + 1, y);
    const u = fn(x, y - 1);
    const d = fn(x, y + 1);
    s2 += Math.abs(l + r - 2 * c) + Math.abs(u + d - 2 * c);
    n += 2;
    max1 = Math.max(max1, Math.abs(r - c), Math.abs(d - c));
  }
  return { mean2: s2 / n, max1 };
}

describe('дымка на стыках проектов (N3)', () => {
  it('без зерна: соседние пиксели 1920×900 отличаются меньше чем на 0,006 непрозрачности, вторая разность ≈ 0', () => {
    const g = grain(alphaAt);
    expect(g.max1).toBeLessThan(0.006);
    expect(g.mean2).toBeLessThan(2e-5);
  });
  it('прежняя формула была в десятки раз «зернистее» (это и видел QA)', () => {
    const was = grain(oldAlpha);
    const now = grain(alphaAt);
    expect(was.mean2 / now.mean2).toBeGreaterThan(30);
  });
  it('это облако, а не вуаль: есть клубы и просветы, непрозрачность не выше HAZE.max', () => {
    const vals: number[] = [];
    for (let y = 20; y < H; y += 40) for (let x = 20; x < W; x += 40) vals.push(alphaAt(x, y));
    const lo = Math.min(...vals);
    const hi = Math.max(...vals);
    expect(hi).toBeLessThanOrEqual(HAZE.max + 1e-9);
    expect(hi - lo).toBeGreaterThan(0.2);
  });
  it('шейдер собран из тех же констант (двойник не разошёлся)', () => {
    expect(HAZE_FRAG).toContain(`smoothstep(${HAZE.cover[0]}, ${HAZE.cover[1]}, d)`);
    expect(HAZE_FRAG).toContain(`min(${HAZE.max}, `);
    expect(HAZE_FRAG).not.toMatch(/texture\(uNoise, p \*/);
  });
});

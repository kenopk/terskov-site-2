/**
 * Дымка «прохода сквозь облачную гряду» между проектами (R33; раунд 2, N3 — было «зерно, как ТВ-помехи»).
 * CPU-двойник HAZE_FRAG (sky-shader.ts) — та же математика по шагам; на нём тесты «нет высокочастотного шума»
 * (tests/scene/haze.test.ts) и картинка для проверки глазами (scripts/scene/render-haze.ts).
 *
 * Почему было зерно: шум читался из текстуры белого шума 256² напрямую (≈ 6–16 px на тексель, билинейно) — это
 * помехи, а не облако. Теперь — сглаженный value-noise (эрмит, C¹) в 2–3 октавах с ячейкой не мельче ≈ 1/9 высоты
 * окна (≈ 100 px на 900): сигнал ограничен по частоте — «половинное разрешение и размытие» не нужны, их и так нет
 * в спектре. Форма — мягкие клубы (smoothstep плотности), два слоя с параллаксом плывут навстречу камере;
 * непрозрачность не выше HAZE_MAX.
 */
import { NOISE_SIZE } from './noise.ts';

/** Частоты, ячеек на высоту окна (самая мелкая — base · 2,03² ≈ 9,9). */
export const HAZE = {
  /** слой A (ближний, быстрее) */
  baseA: 2.4,
  /** слой B (дальний, крупнее и медленнее) */
  baseB: 1.25,
  lacunarity: 2.03,
  /** пороги клубов (smoothstep плотности) */
  cover: [0.36, 0.74] as const,
  /** скорость течения навстречу (доли высоты в секунду времени uT) */
  flowA: 0.09,
  flowB: 0.035,
  /** наибольшая непрозрачность */
  max: 0.6,
};

/** value-noise = texture(uNoise, (p + f + 0.5) / N).r при LINEAR + REPEAT, f — эрмит (как noise() шейдера неба). */
export function vnoise(tex: Uint8Array, x: number, y: number): number {
  const S = NOISE_SIZE;
  const px = Math.floor(x);
  const py = Math.floor(y);
  let fx = x - px;
  let fy = y - py;
  fx = fx * fx * (3 - 2 * fx);
  fy = fy * fy * (3 - 2 * fy);
  const x0 = ((px % S) + S) % S;
  const y0 = ((py % S) + S) % S;
  const x1 = (x0 + 1) % S;
  const y1 = (y0 + 1) % S;
  const a = tex[y0 * S + x0]!;
  const b = tex[y0 * S + x1]!;
  const c = tex[y1 * S + x0]!;
  const d = tex[y1 * S + x1]!;
  return (a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy) / 255;
}

function fbm(tex: Uint8Array, x: number, y: number, oct: number): number {
  let v = 0;
  let a = 0.5;
  let n = 0;
  for (let i = 0; i < oct; i++) {
    v += a * vnoise(tex, x, y);
    n += a;
    // поворот + масштаб (как в шейдере неба, но ×2,03 — без кратных частот)
    const nx = 1.624 * x - 1.218 * y;
    const ny = 1.218 * x + 1.624 * y;
    x = nx + 17.3;
    y = ny - 9.1;
    a *= 0.5;
  }
  return v / n;
}

const sstep = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

export interface HazeSample {
  alpha: number;
  /** доля «светлого» цвета (uColor) против тени (uShade) */
  lit: number;
}

/**
 * Дымка в точке экрана: ndc −1…1 (y вверх), t — время/прокрутка (uT), aspect — ширина/высота, haze — сила 0…1.
 */
export function hazeSample(tex: Uint8Array, ndcX: number, ndcY: number, t: number, aspect: number, haze: number): HazeSample {
  const H = HAZE;
  // координаты в высотах окна, центр экрана — 0
  const px = ndcX * 0.5 * aspect;
  const py = ndcY * 0.5;
  // слой A: ближний — крупнее по экрану растёт к краям (лёгкая «перспектива» пролёта), бежит вниз быстрее
  const r = Math.hypot(px / Math.max(aspect * 0.5, 1e-3), py / 0.5);
  const zoomA = 1 / (1 + 0.18 * r);
  const da = fbm(tex, px * H.baseA * zoomA + 3.7, (py + t * H.flowA) * H.baseA * zoomA - 1.9, 3);
  const db = fbm(tex, px * H.baseB + 41.2 + t * 0.006, (py + t * H.flowB) * H.baseB + 12.5, 2);
  const d = 0.6 * da + 0.4 * db;
  const cover = sstep(H.cover[0], H.cover[1], d);
  // гуще у краёв (камера внутри гряды, центр чуть прозрачнее)
  const edge = sstep(0.2, 1.3, Math.hypot(ndcX, ndcY * 0.85));
  const alpha = Math.min(H.max, Math.max(0, haze * (0.28 + 0.6 * cover + 0.18 * edge)));
  return { alpha, lit: 0.5 + 0.5 * cover };
}

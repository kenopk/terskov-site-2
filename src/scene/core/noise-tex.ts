/**
 * Процедурная бесшовная текстура шума (без загрузок): значение-шум с периодической решёткой, 4–5 октав.
 * Один раз при запуске окна «Вид А» — общая для облаков, травы и тумана. Чистая логика (tests/scene/view-world.test.ts).
 */

/** Детерминированный ГПСЧ (mulberry32). */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * size × size байт (0…255), бесшовно по обеим осям. octaves — октавы с удвоением частоты, base — ячеек решётки
 * на первой октаве (делитель size).
 */
export function fbmTexture(size = 128, octaves = 5, base = 4, seed = 7): Uint8Array {
  const out = new Float32Array(size * size);
  const r = rng(seed);
  let amp = 1;
  let total = 0;
  for (let o = 0; o < octaves; o++) {
    const cells = base << o;
    if (cells > size) break;
    const lat = new Float32Array(cells * cells);
    for (let i = 0; i < lat.length; i++) lat[i] = r();
    const step = size / cells;
    for (let y = 0; y < size; y++) {
      const gy = y / step;
      const y0 = Math.floor(gy);
      const fy = gy - y0;
      const sy = fy * fy * (3 - 2 * fy);
      const r0 = (y0 % cells) * cells;
      const r1 = ((y0 + 1) % cells) * cells;
      for (let x = 0; x < size; x++) {
        const gx = x / step;
        const x0 = Math.floor(gx);
        const fx = gx - x0;
        const sx = fx * fx * (3 - 2 * fx);
        const c0 = x0 % cells;
        const c1 = (x0 + 1) % cells;
        const a = lat[r0 + c0]! + (lat[r0 + c1]! - lat[r0 + c0]!) * sx;
        const b = lat[r1 + c0]! + (lat[r1 + c1]! - lat[r1 + c0]!) * sx;
        out[y * size + x]! += (a + (b - a) * sy) * amp;
      }
    }
    total += amp;
    amp *= 0.5;
  }
  // растянуть на весь диапазон: контраст для порога облаков
  let lo = Infinity;
  let hi = -Infinity;
  for (const v of out) {
    lo = Math.min(lo, v);
    hi = Math.max(hi, v);
  }
  void total;
  const k = hi > lo ? 255 / (hi - lo) : 0;
  const bytes = new Uint8Array(size * size);
  for (let i = 0; i < out.length; i++) bytes[i] = Math.round((out[i]! - lo) * k);
  return bytes;
}

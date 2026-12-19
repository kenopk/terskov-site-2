/**
 * Текстура шума 256×256 (8 бит) — общая для шейдера неба и его CPU-порта: одинаковые облака
 * в WebGL и в запасном кадре. Значения из детерминированного генератора (mulberry32).
 */
export const NOISE_SIZE = 256;
export const NOISE_SEED = 0x5eed1e;

export function makeNoise(size = NOISE_SIZE, seed = NOISE_SEED): Uint8Array {
  let a = seed >>> 0;
  const rnd = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const out = new Uint8Array(size * size);
  for (let i = 0; i < out.length; i++) out[i] = Math.floor(rnd() * 256);
  return out;
}

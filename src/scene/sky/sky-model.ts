/**
 * Модель неба: цвета пресетов → «униформы» (линейный цвет) и CPU-двойник шейдера (sky-shader.ts).
 * Каждая строка shadeSky повторяет GLSL по порядку операций: правка одного требует правки другого.
 * Используется: сцена (униформы), scripts/scene/render-fallback.mjs (запасной кадр), тесты.
 * Только «стираемый» TypeScript — Node исполняет файл без сборки.
 */
import { NOISE_SIZE } from './noise.ts';
import { SKY_GEOMETRY, SKY_PRESETS, type SkyPreset } from './presets.ts';

export type C3 = [number, number, number];

const srgbToLinear = (c: number): number => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
export const linearToSrgb = (c: number): number => {
  const x = c < 0 ? 0 : c > 1 ? 1 : c;
  return x <= 0.0031308 ? x * 12.92 : 1.055 * x ** (1 / 2.4) - 0.055;
};
export function hexToLinear(hex: string): C3 {
  const h = hex.replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map((x) => x + x).join('') : h, 16);
  return [srgbToLinear(((n >> 16) & 255) / 255), srgbToLinear(((n >> 8) & 255) / 255), srgbToLinear((n & 255) / 255)];
}

export interface SkyUniforms {
  zenith: C3; sky: C3; horizon: C3; horizonSun: C3; sunGlow: C3; sunDisc: C3;
  cloudLit: C3; cloudShade: C3; cloudDeep: C3;
  sunDir: C3; sunIntensity: number; cover: number; cirrus: number; stars: number;
  droneSun: number; droneAmbient: number;
}

const COLOR_KEYS = ['zenith', 'sky', 'horizon', 'horizonSun', 'sunGlow', 'sunDisc', 'cloudLit', 'cloudShade', 'cloudDeep'] as const;

export function sunDirection(azDeg: number, elDeg: number): C3 {
  const az = (azDeg * Math.PI) / 180;
  const el = (elDeg * Math.PI) / 180;
  return [Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el)];
}

export function presetUniforms(p: SkyPreset): SkyUniforms {
  const u = {} as SkyUniforms;
  for (const k of COLOR_KEYS) u[k] = hexToLinear(p[k]);
  return {
    ...u,
    sunDir: sunDirection(p.sunAzDeg, p.sunElDeg),
    sunIntensity: p.sunIntensity, cover: p.cover, cirrus: p.cirrus, stars: p.stars,
    droneSun: p.droneSun, droneAmbient: p.droneAmbient,
  };
}

/** Смесь двух пресетов (цвета — в линейном пространстве, углы солнца — по углам). */
export function mixPresets(a: SkyPreset, b: SkyPreset, t: number): SkyUniforms {
  const L = (x: number, y: number) => x + (y - x) * t;
  const ua = presetUniforms(a);
  const ub = presetUniforms(b);
  const out = {} as SkyUniforms;
  for (const k of COLOR_KEYS) out[k] = [L(ua[k][0], ub[k][0]), L(ua[k][1], ub[k][1]), L(ua[k][2], ub[k][2])];
  return {
    ...out,
    sunDir: sunDirection(L(a.sunAzDeg, b.sunAzDeg), L(a.sunElDeg, b.sunElDeg)),
    sunIntensity: L(a.sunIntensity, b.sunIntensity), cover: L(a.cover, b.cover), cirrus: L(a.cirrus, b.cirrus),
    stars: L(a.stars, b.stars), droneSun: L(a.droneSun, b.droneSun), droneAmbient: L(a.droneAmbient, b.droneAmbient),
  };
}

export const presetFor = (id: string): SkyPreset => SKY_PRESETS[id] ?? SKY_PRESETS.hero!;

// ---------------------------------------------------------------- CPU-двойник шейдера

const fract = (x: number) => x - Math.floor(x);
const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
const smoothstep = (a: number, b: number, x: number) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const mix3 = (a: C3, b: C3, t: number): C3 => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];

export class SkyCpu {
  private readonly tex: Uint8Array;
  /** шагов марша по облакам (в шейдере — SKY_GEOMETRY.steps; CPU может брать больше) */
  readonly steps: number;
  constructor(noise: Uint8Array, steps = SKY_GEOMETRY.steps) {
    this.tex = noise;
    this.steps = steps;
  }

  /** = texture(uNoise, (p + f + 0.5) / 256).r при LINEAR + REPEAT */
  private noise(x: number, y: number): number {
    const S = NOISE_SIZE;
    const px = Math.floor(x), py = Math.floor(y);
    let fx = x - px, fy = y - py;
    fx = fx * fx * (3 - 2 * fx);
    fy = fy * fy * (3 - 2 * fy);
    const x0 = ((px % S) + S) % S, y0 = ((py % S) + S) % S;
    const x1 = (x0 + 1) % S, y1 = (y0 + 1) % S;
    const t = this.tex;
    const a = t[y0 * S + x0]!, b = t[y0 * S + x1]!, c = t[y1 * S + x0]!, d = t[y1 * S + x1]!;
    return (a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy) / 255;
  }

  private fbm(x: number, y: number, oct: number): number {
    let v = 0, a = 0.5, n = 0;
    for (let i = 0; i < 5; i++) {
      if (i >= oct) break;
      const nn = this.noise(x, y);
      v += a * nn;
      n += a;
      const nx = 1.6 * x - 1.2 * y;
      const ny = 1.2 * x + 1.6 * y;
      x = nx; y = ny;
      a *= 0.5;
    }
    return v / n;
  }

  /** Цвет атмосферы без облаков (rd — единичный вектор). */
  atmosphere(rd: C3, U: SkyUniforms): C3 {
    const h = clamp01(rd[1]);
    let col = mix3(U.horizon, U.sky, smoothstep(0, 0.18, h));
    col = mix3(col, U.zenith, smoothstep(0.1, 0.62, h));
    const lxz = Math.hypot(rd[0], rd[2]) || 1;
    const sxz = Math.hypot(U.sunDir[0], U.sunDir[2]) || 1;
    const s = (rd[0] * U.sunDir[0] + rd[2] * U.sunDir[2]) / (lxz * sxz);
    const warm = (s * 0.5 + 0.5) ** 8 * Math.exp(-h * 22);
    col = mix3(col, U.horizonSun, clamp01(warm));
    return col;
  }

  /** alt — высота над облаками (uAlt шейдера, R33): 1 — как в hero. */
  shade(rd: C3, U: SkyUniforms, flow: [number, number], fragX: number, fragY: number, alt = 1): C3 {
    const G = SKY_GEOMETRY;
    const e = rd[1];
    const mu = Math.max(rd[0] * U.sunDir[0] + rd[1] * U.sunDir[1] + rd[2] * U.sunDir[2], 0);
    const horizonCol = this.atmosphere([rd[0], 0, rd[2]], U);
    let col: C3;

    if (e >= 0) {
      col = this.atmosphere(rd, U);
      // звёзды
      if (U.stars > 0.001 && e > 0.12) {
        const qx = Math.atan2(rd[0], -rd[2]) * 180;
        const qy = e * 180;
        const cx = Math.floor(qx), cy = Math.floor(qy);
        const r = this.tex[(((cy % 256) + 256) % 256) * 256 + (((cx % 256) + 256) % 256)]! / 255;
        if (r > 0.975) {
          const jx = fract(r * 37.1), jy = fract(r * 91.7);
          const dx = qx - cx - 0.25 - 0.5 * jx, dy = qy - cy - 0.25 - 0.5 * jy;
          const star = Math.max(0, 1 - Math.hypot(dx, dy) * 4.5) ** 3 * (0.4 + 0.6 * fract(r * 13.3));
          const k = star * U.stars * smoothstep(0.2, 0.75, e);
          col = [col[0] + k, col[1] + k, col[2] + k * 1.05];
        }
      }
      // перистые: вытянутые под углом 12° (тот же угол, что наклон шрифта и скос плашек)
      if (U.cirrus > 0.001) {
        const t = G.cirrusHeight / Math.max(e, 0.02);
        const px = rd[0] * t * 0.05 + flow[0] * 0.15;
        const py = rd[2] * t * 0.05 + flow[1] * 0.15;
        const rx = px * 0.978 + py * 0.208, ry = -px * 0.208 + py * 0.978;
        const n = this.fbm(rx * 0.3 + 3.1, ry * 3.2 - 1.7, 4);
        const m = this.noise(rx * 0.6 + 9.4, ry * 0.6 - 4.2);
        const a = smoothstep(0.56, 0.8, n) * smoothstep(0.35, 0.75, m) * U.cirrus * smoothstep(0.015, 0.1, e) * (1 - smoothstep(0.35, 0.8, e));
        const cc = mix3(U.cloudLit, U.sunGlow, 0.5 * mu * mu);
        col = mix3(col, cc, a * 0.42);
      }
    } else {
      // море облаков: слой-«плита» между двумя плоскостями, марш по лучу (STEPS шагов).
      // Облако — карта высот из fbm: столб занят от низа плиты до высоты h(x,z); мягкие края.
      const ne = -e;
      col = mix3(horizonCol, U.cloudDeep, smoothstep(0, 0.3, ne));
      const sl = Math.hypot(U.sunDir[0], U.sunDir[2]) || 1;
      const sx = U.sunDir[0] / sl, sz = U.sunDir[2] / sl;
      const edge = mix(0.62, 0.4, U.cover);
      // нижняя подстилка: плоский тусклый слой в просветах (глубина)
      {
        const t2 = (G.deck * alt) / ne;
        const n2 = this.fbm((rd[0] * t2 - flow[0] * 0.8) * 0.3 + 17.3, (rd[2] * t2 - flow[1] * 0.8) * 0.3 - 8.1, 3);
        const deckA = smoothstep(0.38, 0.62, n2) * Math.exp(-t2 * G.fogK * 1.5);
        col = mix3(col, mix3(U.cloudDeep, U.cloudShade, smoothstep(0.45, 0.75, n2)), deckA * 0.85);
      }
      const slabTop = G.slabTop * alt;
      const slabBottom = G.slabBottom * alt;
      const tEnter = slabTop / ne;
      if (tEnter < G.tMax) {
        // Облака — карта высот (столб от низа плиты до hh·толщина). Марш по лучу без случайного сдвига
        // (нет «песка»), мягкая граница ±soft, накопление по закону Бугера, освещение в каждой точке.
        const tExit = Math.min(slabBottom / ne, G.tMax * 1.2);
        const steps = this.steps;
        const dt = (tExit - tEnter) / steps;
        const thick = slabBottom - slabTop;
        const sample = (t: number) => {
          const qx = (rd[0] * t - flow[0]) * G.cloudScale;
          const qz = (rd[2] * t - flow[1]) * G.cloudScale;
          const oct = t < 16 ? 4 : 3;
          const wx = qx + 0.3 * this.noise(qx * 0.4 + 7.1, qz * 0.4);
          const wz = qz + 0.3 * this.noise(qx * 0.4, qz * 0.4 + 3.7);
          const h = this.fbm(wx, wz, oct);
          const hh = clamp01(((h - edge) / (1 - edge)) * 1.9) ** 0.6;
          const diff = -slabBottom + hh * thick - rd[1] * t;
          return { diff, hh, wx, wz };
        };
        let acc = 0;
        let cr = 0, cg = 0, cb = 0;
        let t = tEnter + dt * 0.5;
        for (let i = 0; i < 48; i++) {
          if (i >= steps || acc > 0.97) break;
          const sm = sample(t);
          const dens = smoothstep(-G.soft, G.soft, sm.diff) * smoothstep(0.05, 0.3, sm.hh);
          if (dens > 0.01) {
            // освещение в каждой точке марша (сглаживает «срезы» по шагам): высота столба + склон к солнцу
            const hs = this.fbm(sm.wx + sx * 0.35, sm.wz + sz * 0.35, 2);
            const hc = this.fbm(sm.wx, sm.wz, 2);
            const slope = clamp01(0.5 + (hc - hs) * 5.5);
            const lit = clamp01(0.62 * sm.hh + 0.5 * slope - 0.06);
            let c0 = mix3(U.cloudShade, U.cloudLit, lit);
            const glow = (0.3 * mu ** 4 * lit + 0.25 * (1 - sm.hh) * mu ** 8) * U.sunIntensity;
            c0 = [c0[0] + U.sunGlow[0] * glow, c0[1] + U.sunGlow[1] * glow, c0[2] + U.sunGlow[2] * glow];
            const fog = 1 - Math.exp(-t * G.fogK);
            const c = mix3(c0, horizonCol, fog);
            const a = (1 - Math.exp(-dens * G.sigma * dt)) * (1 - acc);
            cr += c[0] * a; cg += c[1] * a; cb += c[2] * a;
            acc += a;
          }
          t += dt;
        }
        const fade = 1 - smoothstep(G.tMax * 0.55, G.tMax, tEnter);
        col = [
          mix(col[0], col[0] * (1 - acc) + cr, fade),
          mix(col[1], col[1] * (1 - acc) + cg, fade),
          mix(col[2], col[2] * (1 - acc) + cb, fade),
        ];
      }
    }
    // ореол и диск солнца
    const broad = clamp01(U.sunIntensity * (0.28 * mu ** 10 + 0.3 * mu ** 40));
    col = mix3(col, U.sunGlow, broad);
    const g = U.sunIntensity * 0.7 * mu ** 300;
    col = [col[0] + U.sunDisc[0] * g, col[1] + U.sunDisc[1] * g, col[2] + U.sunDisc[2] * g];
    const disc = smoothstep(0.99987, 0.99995, mu) * (e > -0.002 ? 1 : 0);
    col = mix3(col, U.sunDisc, disc);
    // дизеринг ±0,5/255 (в шейдере — тот же хеш по пикселю)
    const dz = (fract(Math.sin(fragX * 12.9898 + fragY * 78.233) * 43758.5453) - 0.5) / 255;
    return [linearToSrgb(col[0]) + dz, linearToSrgb(col[1]) + dz, linearToSrgb(col[2]) + dz];
  }
}

/** Базис «камеры неба»: камера сцены, наклонённая вверх на SKY_GEOMETRY.pitchUpDeg. */
export function skyBasis(extraPitchDeg = 0, yawDeg = 0): { right: C3; up: C3; fwd: C3 } {
  const p = ((SKY_GEOMETRY.pitchUpDeg + extraPitchDeg) * Math.PI) / 180;
  const y = (yawDeg * Math.PI) / 180;
  const fwd: C3 = [-Math.sin(y) * Math.cos(p), Math.sin(p), -Math.cos(y) * Math.cos(p)];
  const right: C3 = [Math.cos(y), 0, -Math.sin(y)];
  const up: C3 = [
    right[1] * fwd[2] - right[2] * fwd[1],
    right[2] * fwd[0] - right[0] * fwd[2],
    right[0] * fwd[1] - right[1] * fwd[0],
  ];
  return { right, up, fwd };
}

/** Рендер кадра неба на CPU (RGBA8, sRGB). */
export function renderSkyCpu(
  width: number,
  height: number,
  U: SkyUniforms,
  noise: Uint8Array,
  opts: { flow?: [number, number]; basis?: { right: C3; up: C3; fwd: C3 }; steps?: number; alt?: number } = {},
): Uint8ClampedArray {
  const cpu = new SkyCpu(noise, opts.steps);
  const basis = opts.basis ?? skyBasis();
  const flow = opts.flow ?? [0, 0];
  const tanY = Math.tan((SKY_GEOMETRY.vfovDeg * Math.PI) / 360);
  const tanX = tanY * (width / height);
  const out = new Uint8ClampedArray(width * height * 4);
  for (let j = 0; j < height; j++) {
    const ndcY = 1 - ((j + 0.5) / height) * 2;
    for (let i = 0; i < width; i++) {
      const ndcX = ((i + 0.5) / width) * 2 - 1;
      let rx = basis.fwd[0] + ndcX * tanX * basis.right[0] + ndcY * tanY * basis.up[0];
      let ry = basis.fwd[1] + ndcX * tanX * basis.right[1] + ndcY * tanY * basis.up[1];
      let rz = basis.fwd[2] + ndcX * tanX * basis.right[2] + ndcY * tanY * basis.up[2];
      const l = Math.hypot(rx, ry, rz);
      rx /= l; ry /= l; rz /= l;
      const c = cpu.shade([rx, ry, rz], U, flow, i + 0.5, height - j - 0.5, opts.alt ?? 1);
      const o = (j * width + i) * 4;
      out[o] = Math.round(c[0] * 255);
      out[o + 1] = Math.round(c[1] * 255);
      out[o + 2] = Math.round(c[2] * 255);
      out[o + 3] = 255;
    }
  }
  return out;
}

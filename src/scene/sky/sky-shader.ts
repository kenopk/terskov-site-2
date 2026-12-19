/**
 * Шейдер неба (GLSL ES 3.00). CPU-двойник — sky-model.ts (SkyCpu.shade): та же математика по шагам.
 * Константы геометрии подставляются из presets.ts (SKY_GEOMETRY), шум — текстура из noise.ts.
 * Вывод — сразу sRGB (без тональной компрессии three.js): что задано в пресетах, то и на экране.
 */
import { HAZE } from './haze-model.ts';
import { NOISE_SIZE } from './noise.ts';
import { SKY_GEOMETRY } from './presets.ts';

const f = (x: number) => (Number.isInteger(x) ? `${x}.0` : String(x));

export function skyDefines(): string {
  const G = SKY_GEOMETRY;
  return [
    `#define NOISE_SIZE ${f(NOISE_SIZE)}`,
    `#define CIRRUS_H ${f(G.cirrusHeight)}`,
    `#define SLAB_TOP ${f(G.slabTop)}`,
    `#define SLAB_BOTTOM ${f(G.slabBottom)}`,
    `#define DECK ${f(G.deck)}`,
    `#define CLOUD_SCALE ${f(G.cloudScale)}`,
    `#define SOFT ${f(G.soft)}`,
    `#define SIGMA ${f(G.sigma)}`,
    `#define STEPS ${Math.round(G.steps)}`,
    `#define FOG_K ${f(G.fogK)}`,
    `#define T_MAX ${f(G.tMax)}`,
  ].join('\n');
}

export const SKY_VERT = /* glsl */ `
in vec3 position;
out vec2 vNdc;
void main() {
  vNdc = position.xy;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

/** Общая часть: шум, fbm, атмосфера. */
const COMMON = /* glsl */ `
precision highp float;
precision highp int;
precision highp sampler2D;

uniform sampler2D uNoise;
uniform vec3 uZenith;
uniform vec3 uSky;
uniform vec3 uHorizon;
uniform vec3 uHorizonSun;
uniform vec3 uSunGlow;
uniform vec3 uSunDisc;
uniform vec3 uCloudLit;
uniform vec3 uCloudShade;
uniform vec3 uCloudDeep;
uniform vec3 uSunDir;
uniform float uSunIntensity;
uniform float uCover;
uniform float uCirrus;
uniform float uStars;

float noise(vec2 x) {
  vec2 p = floor(x);
  vec2 f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return texture(uNoise, (p + f + 0.5) / NOISE_SIZE).r;
}

float fbm(vec2 p, int oct) {
  float v = 0.0;
  float a = 0.5;
  float n = 0.0;
  for (int i = 0; i < 5; i++) {
    if (i >= oct) break;
    v += a * noise(p);
    n += a;
    p = vec2(1.6 * p.x - 1.2 * p.y, 1.2 * p.x + 1.6 * p.y);
    a *= 0.5;
  }
  return v / n;
}

vec3 atmosphere(vec3 rd) {
  float h = clamp(rd.y, 0.0, 1.0);
  vec3 col = mix(uHorizon, uSky, smoothstep(0.0, 0.18, h));
  col = mix(col, uZenith, smoothstep(0.1, 0.62, h));
  float lxz = length(rd.xz);
  float sxz = length(uSunDir.xz);
  float s = dot(rd.xz, uSunDir.xz) / (max(lxz, 1e-6) * max(sxz, 1e-6));
  float warm = pow(clamp(s * 0.5 + 0.5, 0.0, 1.0), 8.0) * exp(-h * 22.0);
  col = mix(col, uHorizonSun, clamp(warm, 0.0, 1.0));
  return col;
}

vec3 toSrgb(vec3 c) {
  c = clamp(c, 0.0, 1.0);
  vec3 lo = c * 12.92;
  vec3 hi = 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055;
  return mix(hi, lo, vec3(lessThanEqual(c, vec3(0.0031308))));
}
`;

export const SKY_FRAG = /* glsl */ `
${COMMON}
uniform vec3 uRight;
uniform vec3 uUp;
uniform vec3 uFwd;
uniform vec2 uTan;
uniform vec2 uFlow;
// высота над облаками (R33): 1 — как в hero, меньше — ближе к кромке облаков (масштаб глубины плиты)
uniform float uAlt;
// R40: шагов марша облаков (≤ 48; профиль lite — меньше). По умолчанию — STEPS.
uniform float uSteps;
// R42: тень дрона на облаках — центр на плоскости верха облаков (x, z неба) и радиусы по x и z; сила (0 — нет)
uniform vec4 uShadow;
uniform float uShadowK;

in vec2 vNdc;
out vec4 fragColor;

void main() {
  vec3 rd = normalize(uFwd + vNdc.x * uTan.x * uRight + vNdc.y * uTan.y * uUp);
  vec2 fragXY = gl_FragCoord.xy;
  float e = rd.y;
  float mu = max(dot(rd, uSunDir), 0.0);
  vec3 horizonCol = atmosphere(vec3(rd.x, 0.0, rd.z));
  vec3 col;

  if (e >= 0.0) {
    col = atmosphere(rd);
    // звёзды
    if (uStars > 0.001 && e > 0.12) {
      vec2 q = vec2(atan(rd.x, -rd.z) * 180.0, e * 180.0);
      vec2 cell = floor(q);
      ivec2 ci = ivec2(mod(cell, 256.0));
      float r = texelFetch(uNoise, ci, 0).r;
      if (r > 0.975) {
        vec2 j = vec2(fract(r * 37.1), fract(r * 91.7));
        vec2 dd = q - cell - 0.25 - 0.5 * j;
        float star = pow(max(0.0, 1.0 - length(dd) * 4.5), 3.0) * (0.4 + 0.6 * fract(r * 13.3));
        float k = star * uStars * smoothstep(0.2, 0.75, e);
        col += vec3(k, k, k * 1.05);
      }
    }
    // перистые: вытянуты под углом 12°
    if (uCirrus > 0.001) {
      float t = CIRRUS_H / max(e, 0.02);
      vec2 pp = rd.xz * t * 0.05 + uFlow * 0.15;
      vec2 rr = vec2(pp.x * 0.978 + pp.y * 0.208, -pp.x * 0.208 + pp.y * 0.978);
      float n = fbm(vec2(rr.x * 0.3 + 3.1, rr.y * 3.2 - 1.7), 4);
      float m = noise(vec2(rr.x * 0.6 + 9.4, rr.y * 0.6 - 4.2));
      float a = smoothstep(0.56, 0.8, n) * smoothstep(0.35, 0.75, m) * uCirrus * smoothstep(0.015, 0.1, e) * (1.0 - smoothstep(0.35, 0.8, e));
      vec3 cc = mix(uCloudLit, uSunGlow, 0.5 * mu * mu);
      col = mix(col, cc, a * 0.42);
    }
  } else {
    // море облаков: «плита» между двумя плоскостями, марш по лучу
    float ne = -e;
    col = mix(horizonCol, uCloudDeep, smoothstep(0.0, 0.3, ne));
    vec2 s2 = uSunDir.xz / max(length(uSunDir.xz), 1e-6);
    float edge = mix(0.62, 0.4, uCover);
    {
      float t2 = DECK * uAlt / ne;
      float n2 = fbm((rd.xz * t2 - uFlow * 0.8) * 0.3 + vec2(17.3, -8.1), 3);
      float deckA = smoothstep(0.38, 0.62, n2) * exp(-t2 * FOG_K * 1.5);
      col = mix(col, mix(uCloudDeep, uCloudShade, smoothstep(0.45, 0.75, n2)), deckA * 0.85);
    }
    float slabTop = SLAB_TOP * uAlt;
    float slabBottom = SLAB_BOTTOM * uAlt;
    float tEnter = slabTop / ne;
    if (tEnter < T_MAX) {
      // облака — карта высот; марш без случайного сдвига, мягкая граница, закон Бугера
      float tExit = min(slabBottom / ne, T_MAX * 1.2);
      float steps = clamp(uSteps, 6.0, 48.0);
      float dt = (tExit - tEnter) / steps;
      float thick = slabBottom - slabTop;
      float acc = 0.0;
      vec3 sum = vec3(0.0);
      float t = tEnter + dt * 0.5;
      for (int i = 0; i < 48; i++) {
        if (float(i) >= steps || acc > 0.97) break;
        vec2 q = (rd.xz * t - uFlow) * CLOUD_SCALE;
        int oct = t < 16.0 ? 4 : 3;
        vec2 w = q + 0.3 * vec2(noise(q * 0.4 + vec2(7.1, 0.0)), noise(q * 0.4 + vec2(0.0, 3.7)));
        float h = fbm(w, oct);
        float hh = pow(clamp(((h - edge) / (1.0 - edge)) * 1.9, 0.0, 1.0), 0.6);
        float diff = -slabBottom + hh * thick - rd.y * t;
        float dens = smoothstep(-SOFT, SOFT, diff) * smoothstep(0.05, 0.3, hh);
        if (dens > 0.01) {
          float hs = fbm(w + s2 * 0.35, 2);
          float hc = fbm(w, 2);
          float slope = clamp(0.5 + (hc - hs) * 5.5, 0.0, 1.0);
          float lit = clamp(0.62 * hh + 0.5 * slope - 0.06, 0.0, 1.0);
          vec3 c = mix(uCloudShade, uCloudLit, lit);
          c += uSunGlow * ((0.3 * pow(mu, 4.0) * lit + 0.25 * (1.0 - hh) * pow(mu, 8.0)) * uSunIntensity);
          float fog = 1.0 - exp(-t * FOG_K);
          c = mix(c, horizonCol, fog);
          float a = (1.0 - exp(-dens * SIGMA * dt)) * (1.0 - acc);
          sum += c * a;
          acc += a;
        }
        t += dt;
      }
      float fade = 1.0 - smoothstep(T_MAX * 0.55, T_MAX, tEnter);
      col = mix(col, col * (1.0 - acc) + sum, fade);
      // R42: мягкая тень дрона на облаках (солнце слева — тень правее); эллипс в плоскости облаков
      if (uShadowK > 0.001) {
        vec2 d = (rd.xz * tEnter - uShadow.xy) / uShadow.zw;
        float sh = uShadowK * exp(-dot(d, d)) * (0.35 + 0.65 * clamp(acc * 1.3, 0.0, 1.0)) * fade;
        col = mix(col, col * vec3(0.6, 0.65, 0.8), clamp(sh, 0.0, 0.6));
      }
    }
  }
  // ореол и диск солнца
  float broad = clamp(uSunIntensity * (0.28 * pow(mu, 10.0) + 0.3 * pow(mu, 40.0)), 0.0, 1.0);
  col = mix(col, uSunGlow, broad);
  col += uSunDisc * (uSunIntensity * 0.7 * pow(mu, 300.0));
  float disc = smoothstep(0.99987, 0.99995, mu) * (e > -0.002 ? 1.0 : 0.0);
  col = mix(col, uSunDisc, disc);
  float dz = (fract(sin(fragXY.x * 12.9898 + fragXY.y * 78.233) * 43758.5453) - 0.5) / 255.0;
  fragColor = vec4(toSrgb(col) + dz, 1.0);
}
`;

/** Окружение для PMREM (отражения и рассеянный свет на дроне): атмосфера + светлое «море облаков» снизу. */
export const ENV_VERT = /* glsl */ `
in vec3 position;
uniform mat4 modelViewMatrix;
uniform mat4 projectionMatrix;
out vec3 vDir;
void main() {
  vDir = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

export const ENV_FRAG = /* glsl */ `
${COMMON}
in vec3 vDir;
out vec4 fragColor;
void main() {
  vec3 rd = normalize(vDir);
  float mu = max(dot(rd, uSunDir), 0.0);
  vec3 col;
  if (rd.y >= 0.0) col = atmosphere(rd);
  else {
    vec3 hz = atmosphere(vec3(rd.x, 0.0, rd.z));
    vec3 floorCol = mix(uCloudShade, uCloudLit, 0.55);
    col = mix(hz, floorCol, smoothstep(0.0, 0.25, -rd.y));
  }
  col = mix(col, uSunGlow, clamp(uSunIntensity * 0.4 * pow(mu, 10.0), 0.0, 1.0));
  // окружение — в линейном пространстве (PMREM, освещение PBR)
  fragColor = vec4(col, 1.0);
}
`;

/**
 * Растяжка низкого разрешения неба на экран (sRGB как есть). В витрине проектов — лёгкое размытие
 * (9 выборок в радиусе uBlur текселей цели неба) и затемнение к ультрамарину с виньеткой (uDim 0…1):
 * модель читается контрастнее, палитра та же.
 */
export const BLIT_FRAG = /* glsl */ `
precision highp float;
uniform sampler2D uTex;
uniform vec2 uTexel;
uniform float uBlur;
uniform float uDim;
in vec2 vNdc;
out vec4 fragColor;
void main() {
  vec2 uv = vNdc * 0.5 + 0.5;
  vec3 c = texture(uTex, uv).rgb;
  if (uBlur > 0.01) {
    vec2 d = uTexel * uBlur;
    vec3 acc = c * 0.25;
    acc += (texture(uTex, uv + vec2(d.x, 0.0)).rgb + texture(uTex, uv - vec2(d.x, 0.0)).rgb
          + texture(uTex, uv + vec2(0.0, d.y)).rgb + texture(uTex, uv - vec2(0.0, d.y)).rgb) * 0.125;
    acc += (texture(uTex, uv + d).rgb + texture(uTex, uv - d).rgb
          + texture(uTex, uv + vec2(d.x, -d.y)).rgb + texture(uTex, uv + vec2(-d.x, d.y)).rgb) * 0.0625;
    c = acc;
  }
  if (uDim > 0.001) {
    float v = smoothstep(0.35, 1.45, length(vNdc * vec2(1.0, 0.8)));
    vec3 deep = c * vec3(0.52, 0.58, 0.78);
    c = mix(c, deep, uDim * (0.55 + 0.45 * v));
  }
  fragColor = vec4(c, 1.0);
}
`;

/**
 * Дымка «прохода сквозь облачную гряду» между проектами витрины (R33; раунд 2, N3): полноэкранный слой поверх всего
 * (неба, дрона, моделей) — мягкие клубы из сглаженного value-noise (эрмит) в 2–3 октавах с ячейкой не мельче ≈ 1/9
 * высоты окна: без зерна и высокочастотного шума. Два слоя с параллаксом плывут навстречу камере. uHaze 0…1.
 * CPU-двойник (та же математика) — sky/haze-model.ts, константы — HAZE оттуда. Цвет — sRGB (вывод как у неба).
 */
export const HAZE_FRAG = /* glsl */ `
precision highp float;
uniform sampler2D uNoise;
uniform float uHaze;
uniform float uT;
uniform vec3 uColor;
uniform vec3 uShade;
uniform float uAspect;
in vec2 vNdc;
out vec4 fragColor;
#define NOISE_SIZE ${f(NOISE_SIZE)}
float vnoise(vec2 x) {
  vec2 p = floor(x);
  vec2 f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return texture(uNoise, (p + f + 0.5) / NOISE_SIZE).r;
}
float hfbm(vec2 p, int oct) {
  float v = 0.0;
  float a = 0.5;
  float n = 0.0;
  for (int i = 0; i < 3; i++) {
    if (i >= oct) break;
    v += a * vnoise(p);
    n += a;
    p = vec2(1.624 * p.x - 1.218 * p.y + 17.3, 1.218 * p.x + 1.624 * p.y - 9.1);
    a *= 0.5;
  }
  return v / n;
}
void main() {
  vec2 q = vec2(vNdc.x * 0.5 * uAspect, vNdc.y * 0.5);
  float r = length(vec2(q.x / max(uAspect * 0.5, 1e-3), q.y / 0.5));
  float zoomA = 1.0 / (1.0 + 0.18 * r);
  float da = hfbm(vec2(q.x * ${f(HAZE.baseA)} * zoomA + 3.7, (q.y + uT * ${f(HAZE.flowA)}) * ${f(HAZE.baseA)} * zoomA - 1.9), 3);
  float db = hfbm(vec2(q.x * ${f(HAZE.baseB)} + 41.2 + uT * 0.006, (q.y + uT * ${f(HAZE.flowB)}) * ${f(HAZE.baseB)} + 12.5), 2);
  float d = 0.6 * da + 0.4 * db;
  float cover = smoothstep(${f(HAZE.cover[0])}, ${f(HAZE.cover[1])}, d);
  float edge = smoothstep(0.2, 1.3, length(vNdc * vec2(1.0, 0.85)));
  float alpha = min(${f(HAZE.max)}, max(0.0, uHaze * (0.28 + 0.6 * cover + 0.18 * edge)));
  if (alpha < 0.003) discard;
  vec3 col = mix(uShade, uColor, 0.5 + 0.5 * cover);
  fragColor = vec4(col, alpha);
}
`;

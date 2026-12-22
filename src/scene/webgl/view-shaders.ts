/**
 * Шейдеры окна «Вид А»: небо (градиент, солнце/луна, звёзды), земля (поля, дорога, взлётная площадка с «H»),
 * облака (плоские спрайты ярусов по текстуре шума), туман внутри облачного слоя, огни дрона, тень на площадке.
 * Всё процедурно, без загрузок. Цвета приходят в линейном пространстве; на выходе — colorspace_fragment
 * (палитра концепта совпадает с экраном: тонмаппинг у мира выключен, он только у дрона и моделей).
 * Ни свечений, ни ореолов интерфейса (R48): диск солнца — физический, звёзды и огни — точки без гало.
 */

export const FULLSCREEN_VERT = /* glsl */ `
varying vec2 vNdc;
void main() {
  vNdc = position.xy;
  gl_Position = vec4(position.xy, 1.0, 1.0);
}
`;

export const SKY_FRAG = /* glsl */ `
uniform mat4 uInvVP;
uniform vec3 uCam;
uniform vec3 uZenith;
uniform vec3 uHorizon;
uniform vec3 uHaze;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform float uSunDisc;
uniform float uStars;
uniform float uMist;
uniform vec3 uMistColor;
varying vec2 vNdc;

float hash3(vec3 p) {
  p = fract(p * 0.3183099 + 0.1);
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}

void main() {
  vec4 w = uInvVP * vec4(vNdc, 1.0, 1.0);
  vec3 dir = normalize(w.xyz / w.w - uCam);
  float h = dir.y;
  vec3 col = mix(uZenith, uHorizon, pow(1.0 - clamp(h, 0.0, 1.0), 4.0));
  col = mix(col, uHaze, smoothstep(0.0, -0.06, h));
  float sd = dot(dir, normalize(uSunDir));
  // диск: солнце ≈ 1,1°, луна ≈ 1,3°, с мягким краем в 1–2 px
  float rad = mix(1.3, 1.1, uSunDisc) * 0.5;
  float disc = smoothstep(cos(radians(rad + 0.12)), cos(radians(rad)), sd) * step(-0.01, h);
  col = mix(col, uSunColor * mix(1.0, 1.7, uSunDisc), disc);
  // рассеяние у солнца — только днём и в сумерках, слабое (это небо, а не «свечение» интерфейса)
  col += uSunColor * pow(max(sd, 0.0), 48.0) * 0.18 * uSunDisc;
  if (uStars > 0.001 && h > 0.0) {
    vec3 g = dir * 380.0;
    vec3 c = floor(g);
    float n = hash3(c);
    float star = step(0.9972, n);
    float d = length(fract(g) - 0.5);
    float pt = 1.0 - smoothstep(0.08, 0.32, d);
    col += vec3(star * pt * uStars * (0.55 + 0.45 * fract(n * 91.0))) * smoothstep(0.0, 0.12, h);
  }
  col = mix(col, uMistColor, uMist);
  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}
`;

export const GROUND_VERT = /* glsl */ `
varying vec3 vWorld;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vWorld = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}
`;

export const GROUND_FRAG = /* glsl */ `
uniform sampler2D uNoise;
uniform vec3 uCam;
uniform vec2 uPad;
uniform vec3 uGrass;
uniform vec3 uGrass2;
uniform vec3 uF0;
uniform vec3 uF1;
uniform vec3 uF2;
uniform vec3 uF3;
uniform vec3 uConcrete;
uniform vec3 uAsphalt;
uniform vec3 uMarking;
uniform vec3 uHaze;
uniform float uHazeDens;
uniform float uLights;
uniform float uMist;
uniform vec3 uMistColor;
varying vec3 vWorld;

float tex(vec2 p) { return texture2D(uNoise, p).r; }
float hash2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
// полоса шириной 2·hw вокруг d = 0, со сглаживанием по экранной производной
float band(float d, float hw) { float fw = fwidth(d); return 1.0 - smoothstep(hw - fw, hw + fw, abs(d)); }
// прямоугольник: центр c, полуразмеры hs
float box(vec2 q, vec2 c, vec2 hs) { vec2 d = abs(q - c) - hs; float m = max(d.x, d.y); float fw = fwidth(m); return 1.0 - smoothstep(-fw, fw, m); }

void main() {
  vec2 p = vWorld.xz;
  vec2 q = p - uPad;
  // поля: ячейки ≈ 160 м, края изломаны крупным шумом
  vec2 fp = p / 160.0 + (vec2(tex(p * 0.00035), tex(p * 0.00035 + 0.37)) - 0.5) * 1.6;
  vec2 cell = floor(fp);
  float hs = hash2(cell);
  vec3 field = hs < 0.25 ? uF0 : hs < 0.5 ? uF1 : hs < 0.75 ? uF2 : uF3;
  float fwF = fwidth(fp.x) + fwidth(fp.y);
  float ang = hash2(cell + 7.1) * 3.14159;
  float stripes = 0.5 + 0.5 * sin(dot(p, vec2(cos(ang), sin(ang))) * 1.3);
  field *= 0.93 + 0.12 * stripes * (1.0 - smoothstep(0.01, 0.06, fwF));
  vec2 fe = abs(fract(fp) - 0.5);
  float far = smoothstep(0.12, 0.6, fwF);
  float hedge = smoothstep(0.465, 0.5, max(fe.x, fe.y)) * (1.0 - far);
  field = mix(field, uGrass * 0.62, hedge * 0.7);
  field = mix(field, (uF0 + uF1 + uF2 + uF3) * 0.25, far);
  float dn = tex(p * 0.021) * 0.6 + tex(p * 0.17) * 0.4;
  vec3 col = field * (0.86 + 0.28 * dn);
  // аэродромное поле вокруг площадки: скошенная трава полосами
  float af = 1.0 - smoothstep(110.0, 135.0, max(abs(q.x), abs(q.y)));
  vec3 mow = mix(uGrass, uGrass2, step(0.5, fract(q.x / 7.0))) * (0.9 + 0.2 * tex(p * 0.07));
  col = mix(col, mow, af);
  // дорога вдоль поля и рулёжка от площадки к дороге
  float road = band(p.x - (uPad.x + 70.0), 3.6);
  float taxi = band(q.y, 2.6) * step(7.0, q.x) * step(q.x, 70.0);
  vec3 asph = uAsphalt * (0.92 + 0.16 * dn);
  col = mix(col, asph, max(road, taxi));
  float dash = band(p.x - (uPad.x + 70.0), 0.09) * step(0.5, fract(p.y / 9.0));
  col = mix(col, uMarking * 0.85, dash * 0.8);
  // площадка: бетон 16 × 16 м, швы плит 4 м
  float pad = box(q, vec2(0.0), vec2(8.0));
  vec3 conc = uConcrete * (0.9 + 0.14 * tex(p * 0.6));
  float joints = max(band(fract(q.x / 4.0 + 0.5) - 0.5, 0.004), band(fract(q.y / 4.0 + 0.5) - 0.5, 0.004));
  conc *= 1.0 - 0.18 * joints;
  col = mix(col, conc, pad);
  // разметка: окружность и «H» (читается со стороны камеры: верх буквы — к горизонту)
  float ring = band(length(q) - 5.6, 0.16);
  float hm = max(max(box(q, vec2(-1.25, 0.0), vec2(0.3, 2.0)), box(q, vec2(1.25, 0.0), vec2(0.3, 2.0))), box(q, vec2(0.0), vec2(1.0, 0.28)));
  float edge = band(max(abs(q.x), abs(q.y)) - 7.7, 0.1);
  col = mix(col, uMarking, max(max(ring, hm), edge) * pad);
  // огни: по краю площадки (8 шт.) и вдоль дороги — точки без ореола, только когда темно
  if (uLights > 0.01) {
    float a = atan(q.y, q.x);
    float seg = 6.2831853 / 8.0;
    float ai = (floor(a / seg + 0.5)) * seg;
    vec2 lp = vec2(cos(ai), sin(ai)) * 7.9;
    float l1 = 1.0 - smoothstep(0.09, 0.2, length(q - lp));
    float ry = fract(p.y / 40.0) - 0.5;
    float l2 = (1.0 - smoothstep(0.25, 0.6, length(vec2(p.x - (uPad.x + 74.5), ry * 40.0)))) * (1.0 - af * 0.0);
    col += vec3(1.0, 0.78, 0.42) * max(l1, l2) * uLights * 1.4;
  }
  float dist = length(vWorld - uCam);
  col = mix(col, uHaze, 1.0 - exp(-dist * uHazeDens));
  col = mix(col, uMistColor, uMist);
  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}
`;

export const CLOUD_VERT = /* glsl */ `
attribute vec3 iOffset;
attribute vec2 iScale;
attribute float iRot;
attribute float iSeed;
varying vec2 vUv;
varying vec3 vWorld;
varying float vSeed;
void main() {
  vec2 p = position.xz * iScale;
  float c = cos(iRot);
  float s = sin(iRot);
  p = vec2(c * p.x - s * p.y, s * p.x + c * p.y);
  vec3 w = vec3(p.x, 0.0, p.y) + iOffset;
  vUv = uv;
  vWorld = w;
  vSeed = iSeed;
  gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
}
`;

export const CLOUD_FRAG = /* glsl */ `
uniform sampler2D uNoise;
uniform vec3 uCam;
uniform vec3 uLit;
uniform vec3 uShade;
uniform vec3 uBase;
uniform vec3 uHaze;
uniform float uHazeDens;
uniform float uCoverage;
uniform float uOpacity;
uniform float uMist;
uniform vec3 uMistColor;
varying vec2 vUv;
varying vec3 vWorld;
varying float vSeed;
void main() {
  vec2 c = vUv - 0.5;
  float shape = 1.0 - smoothstep(0.3, 1.0, length(c) * 2.0);
  float n = texture2D(uNoise, vUv * 0.85 + vSeed).r * 0.62 + texture2D(uNoise, vUv * 2.2 + vSeed * 1.7).r * 0.38;
  float d = n * shape;
  float a = smoothstep(uCoverage, uCoverage + 0.2, d);
  if (a < 0.004) discard;
  float above = step(vWorld.y, uCam.y);
  vec3 top = mix(uShade, uLit, smoothstep(0.32, 0.85, n));
  vec3 bot = mix(uBase, uShade, smoothstep(0.15, 0.7, 1.0 - d));
  vec3 col = mix(bot, top, above);
  float dist = length(vWorld - uCam);
  col = mix(col, uHaze, (1.0 - exp(-dist * uHazeDens * 0.7)) * 0.85);
  a *= uOpacity * smoothstep(8.0, 70.0, abs(vWorld.y - uCam.y)) * (1.0 - smoothstep(9000.0, 15000.0, dist));
  col = mix(col, uMistColor, uMist * 0.5);
  gl_FragColor = vec4(col, a);
  #include <colorspace_fragment>
}
`;

export const MIST_FRAG = /* glsl */ `
uniform sampler2D uNoise;
uniform float uMist;
uniform float uFlow;
uniform float uAspect;
uniform vec3 uColor;
varying vec2 vNdc;
void main() {
  vec2 uv = vNdc * vec2(uAspect, 1.0) * 0.45;
  float n = texture2D(uNoise, uv + vec2(0.13, uFlow)).r * 0.6 + texture2D(uNoise, uv * 2.3 + vec2(0.71, uFlow * 1.6)).r * 0.4;
  // потолок 0,6: дрон в облаке остаётся читаемым
  float a = uMist * mix(0.3, 0.6, n);
  gl_FragColor = vec4(uColor, a);
  #include <colorspace_fragment>
}
`;

export const LIGHTS_VERT = /* glsl */ `
attribute vec3 color;
attribute float pulse;
uniform float uSize;
uniform float uTime;
varying vec3 vColor;
varying float vA;
void main() {
  vColor = color;
  // белый проблеск — мягкая пульсация 0,5 Гц с плавным спадом (не строб)
  float s = 0.5 + 0.5 * sin(6.2831853 * 0.5 * uTime);
  vA = mix(1.0, 0.25 + 0.75 * s * s * s, pulse);
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = uSize;
  gl_Position = projectionMatrix * mv;
}
`;

export const LIGHTS_FRAG = /* glsl */ `
uniform float uIntensity;
varying vec3 vColor;
varying float vA;
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  float a = (1.0 - smoothstep(0.55, 1.0, d)) * vA * uIntensity;
  if (a < 0.01) discard;
  gl_FragColor = vec4(vColor, a);
  #include <colorspace_fragment>
}
`;

export const SHADOW_VERT = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
`;

export const SHADOW_FRAG = /* glsl */ `
uniform float uAlpha;
varying vec2 vUv;
void main() {
  vec2 c = (vUv - 0.5) * 2.0;
  float a = (1.0 - smoothstep(0.15, 1.0, length(c * vec2(1.0, 2.6)))) * uAlpha;
  gl_FragColor = vec4(0.0, 0.0, 0.0, a);
}
`;

/** Окружение для PBR дрона и моделей: градиент неба/горизонта/земли на большой сфере (PMREM). */
export const ENV_VERT = /* glsl */ `
varying vec3 vDir;
void main() { vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
`;

export const ENV_FRAG = /* glsl */ `
uniform vec3 uZenith;
uniform vec3 uHorizon;
uniform vec3 uGround;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
varying vec3 vDir;
void main() {
  float h = vDir.y;
  vec3 col = h > 0.0 ? mix(uHorizon, uZenith, pow(h, 0.6)) : mix(uHorizon, uGround, pow(-h, 0.5));
  col += uSunColor * pow(max(dot(normalize(vDir), normalize(uSunDir)), 0.0), 32.0) * 2.0;
  gl_FragColor = vec4(col, 1.0);
}
`;

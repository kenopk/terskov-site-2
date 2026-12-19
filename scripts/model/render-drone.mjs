// Программный рендер drone.glb без WebGL (Node): растеризация треугольников, z-буфер,
// PBR-подобное освещение (Ламберт + GGX-блик), солнце слева сверху (~27°, как на фото поля),
// голубое заполнение от неба, зелёный отражённый снизу, тени от солнца (карта теней + PCF),
// суперсэмплинг, прозрачный фон. PNG пишет sharp.
//
// Запуск: node scripts/model/render-drone.mjs [имя ракурса ...]
//   ракурсы VTOL: hero, close, bank-left, bank-right, far, top (по умолчанию все) → assets/models/renders/vtol-<имя>.png
//   ENV: SS=4 (суперсэмплинг; 2 — черновик), GLB=путь к модели, OUT=папка, PREFIX=префикс файлов,
//        VIEWSET=quad — старые ракурсы архивного квадрокоптера, NOSHADOW=1 — без теней

import * as THREE from 'three';
import sharp from 'sharp';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadGlb } from './inspect-glb.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const GLB = resolve(process.env.GLB ?? resolve(here, '../../assets/models/drone.glb'));
const OUT = resolve(process.env.OUT ?? resolve(here, '../../assets/models/renders'));
const SS = Number(process.env.SS ?? 4);
const NEAR = 0.02;

const deg = THREE.MathUtils.degToRad;

/**
 * Ракурсы. Поворот модели: R = Ry(yaw)·Rx(pitch)·Rz(roll) (pitch > 0 — нос вниз, roll > 0 — крен на правый борт).
 * Камера: высота elev над горизонтом, азимут az (0 — камера перед носом при yaw = 0).
 * Солнце задано относительно камеры: слева, над горизонтом sunElev, чуть со стороны зрителя.
 */
const QUAD_VIEWS = {
  hero: { w: 1600, h: 1000, yaw: -34, pitch: 0, roll: 0, elev: 21, az: 0, fill: 0.84 },
  left: { w: 1600, h: 1000, yaw: 56, pitch: 10, roll: 14, elev: 15, az: 0, fill: 0.84 },
  right: { w: 1600, h: 1000, yaw: -56, pitch: 10, roll: -14, elev: 15, az: 0, fill: 0.84 },
  top: { w: 1600, h: 1600, yaw: -14, pitch: 0, roll: 0, elev: 80, az: 180, fill: 0.86 },
};
/**
 * Ракурсы самолётного VTOL. cam (необязательно): явная камера — target [x,y,z] в координатах модели
 * после поворота, dist — расстояние, ppu — пикселей вывода на единицу на глубине target; target задаётся в координатах модели до поворота, shift [dx, dy] — сдвиг кадра (доли ширины/высоты).
 * haze — доля дымки (цвет горизонта), для дальнего плана.
 */
const VTOL_VIEWS = {
  hero: { w: 2000, h: 1250, yaw: -28, pitch: -3, roll: 0, elev: -11, az: 0, fill: 0.86 },
  close: { w: 2400, h: 1500, yaw: -30, pitch: -3, roll: 0, elev: -14, az: 0, cam: { target: [0.06, -0.035, 0.13], dist: 0.5, ppu: 6900, shift: [0.0, 0.0] } },
  'bank-left': { w: 2000, h: 1250, yaw: -52, pitch: -4, roll: -22, elev: -9, az: 0, fill: 0.84 },
  'bank-right': { w: 2000, h: 1250, yaw: 52, pitch: -4, roll: 22, elev: -9, az: 0, fill: 0.84 },
  far: { w: 1200, h: 750, yaw: -20, pitch: -3, roll: -6, elev: -4, az: 0, fill: 0.24, haze: 0.28 },
  top: { w: 1600, h: 1600, yaw: 0, pitch: 0, roll: 0, elev: 88, az: 180, fill: 0.88 },
};
export const VIEWS = process.env.VIEWSET === 'quad' ? QUAD_VIEWS : VTOL_VIEWS;
const PREFIX = process.env.PREFIX ?? (process.env.VIEWSET === 'quad' ? 'drone' : 'vtol');

const LIGHT = {
  sunElev: 27, // градусов над горизонтом
  sunSide: 1.0, // доля «слева» в горизонтальной проекции
  sunFront: 0.35, // доля «со стороны зрителя»
  sun: [1.0, 0.95, 0.86],
  sunI: 5.2,
  zenith: [0.34, 0.48, 0.86],
  horizon: [0.78, 0.84, 0.94],
  ground: [0.13, 0.145, 0.11],
  ambSky: [0.52, 0.6, 0.76],
  ambGround: [0.22, 0.24, 0.19],
  ambI: 0.46,
  envI: 0.75,
  exposure: 1.5,
};

// ------------------------------------------------------------------ сцена → треугольники
async function loadTriangles() {
  const gltf = await loadGlb(GLB);
  const scene = gltf.scene;
  scene.updateMatrixWorld(true);
  const tris = []; // плоские массивы на треугольник
  const P = [];
  const N = [];
  const M = []; // индекс материала на треугольник
  const mats = [];
  const matIdx = new Map();
  scene.traverse((o) => {
    if (!o.isMesh) return;
    const mat = o.material;
    if (!matIdx.has(mat.name)) {
      matIdx.set(mat.name, mats.length);
      mats.push({
        name: mat.name,
        color: [mat.color.r, mat.color.g, mat.color.b],
        metal: mat.metalness,
        rough: mat.roughness,
        opacity: mat.transparent ? mat.opacity : 1,
        transparent: !!mat.transparent,
      });
    }
    const mi = matIdx.get(mat.name);
    const g = o.geometry;
    const pos = g.getAttribute('position');
    const nor = g.getAttribute('normal');
    const nm = new THREE.Matrix3().getNormalMatrix(o.matrixWorld);
    const v = new THREE.Vector3();
    const base = P.length / 3;
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld);
      P.push(v.x, v.y, v.z);
      v.fromBufferAttribute(nor, i).applyMatrix3(nm).normalize();
      N.push(v.x, v.y, v.z);
    }
    const ix = g.index.array;
    for (let i = 0; i < ix.length; i += 3) {
      tris.push(base + ix[i], base + ix[i + 1], base + ix[i + 2]);
      M.push(mi);
    }
  });
  return { P: new Float32Array(P), N: new Float32Array(N), T: new Uint32Array(tris), M: new Uint8Array(M), mats };
}

// ------------------------------------------------------------------ математика
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (a) => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
const smooth = (e0, e1, x) => {
  const t = clamp01((x - e0) / (e1 - e0));
  return t * t * (3 - 2 * t);
};

function envRadiance(y) {
  // небо: светлее у горизонта, насыщенно-синее в зените; земля — тёмно-зелёная
  if (y >= 0) {
    const t = Math.pow(y, 0.55);
    return mix(LIGHT.horizon, LIGHT.zenith, t);
  }
  const t = smooth(0, -0.25, y);
  return mix(mix(LIGHT.horizon, LIGHT.ground, 0.6), LIGHT.ground, t);
}
function envBlur(y, rough) {
  const k = 0.08 + rough * 0.7;
  const a = envRadiance(Math.max(-1, Math.min(1, y - k)));
  const b = envRadiance(y);
  const c = envRadiance(Math.max(-1, Math.min(1, y + k)));
  return [(a[0] + 2 * b[0] + c[0]) / 4, (a[1] + 2 * b[1] + c[1]) / 4, (a[2] + 2 * b[2] + c[2]) / 4];
}
function irradiance(ny) {
  // полусферическое освещение (небо сверху, отражённый зелёный снизу)
  const t = 0.5 + 0.5 * ny;
  return mix(LIGHT.ambGround, LIGHT.ambSky, t * t * (3 - 2 * t));
}

function aces(x) {
  const a = 2.51;
  const b = 0.03;
  const c = 2.43;
  const d = 0.59;
  const e = 0.14;
  return clamp01((x * (a * x + b)) / (x * (c * x + d) + e));
}
const srgb = (x) => (x <= 0.0031308 ? 12.92 * x : 1.055 * Math.pow(x, 1 / 2.4) - 0.055);

// ------------------------------------------------------------------ рендер одного ракурса
function renderView(scene, view) {
  const { P, N, T, M, mats } = scene;
  const W = view.w * SS;
  const H = view.h * SS;

  // поворот модели
  const R = new THREE.Matrix4()
    .makeRotationY(deg(view.yaw))
    .multiply(new THREE.Matrix4().makeRotationX(deg(view.pitch)))
    .multiply(new THREE.Matrix4().makeRotationZ(deg(view.roll)));
  const nv = P.length / 3;
  const WP = new Float32Array(P.length); // мировые позиции
  const WN = new Float32Array(N.length);
  const tmp = new THREE.Vector3();
  const Rn = new THREE.Matrix3().setFromMatrix4(R);
  for (let i = 0; i < nv; i++) {
    tmp.set(P[i * 3], P[i * 3 + 1], P[i * 3 + 2]).applyMatrix4(R);
    WP[i * 3] = tmp.x;
    WP[i * 3 + 1] = tmp.y;
    WP[i * 3 + 2] = tmp.z;
    tmp.set(N[i * 3], N[i * 3 + 1], N[i * 3 + 2]).applyMatrix3(Rn).normalize();
    WN[i * 3] = tmp.x;
    WN[i * 3 + 1] = tmp.y;
    WN[i * 3 + 2] = tmp.z;
  }

  // камера
  const dist = view.cam ? view.cam.dist : 3.4;
  const e = deg(view.elev);
  const az = deg(view.az);
  // цель камеры задаётся в координатах модели (до поворота) и поворачивается вместе с ней
  const tgt = view.cam ? new THREE.Vector3(...view.cam.target).applyMatrix4(R) : new THREE.Vector3(0, 0, 0);
  const camPos = new THREE.Vector3(Math.sin(az) * Math.cos(e), Math.sin(e), Math.cos(az) * Math.cos(e)).multiplyScalar(dist).add(tgt);
  const camM = new THREE.Matrix4().lookAt(camPos, tgt, new THREE.Vector3(0, 1, 0));
  const right = new THREE.Vector3().setFromMatrixColumn(camM, 0);
  const upv = new THREE.Vector3().setFromMatrixColumn(camM, 1);
  const back = new THREE.Vector3().setFromMatrixColumn(camM, 2); // от сцены к камере
  // солнце относительно камеры: слева, со стороны зрителя, над горизонтом
  const rightH = new THREE.Vector3(right.x, 0, right.z).normalize();
  const backH = new THREE.Vector3(back.x, 0, back.z);
  if (backH.lengthSq() < 1e-6) backH.copy(upv).setY(0);
  backH.normalize();
  const horiz = rightH.clone().multiplyScalar(-LIGHT.sunSide).addScaledVector(backH, LIGHT.sunFront).normalize();
  const se = deg(LIGHT.sunElev);
  const Ldir = horiz.multiplyScalar(Math.cos(se)).add(new THREE.Vector3(0, Math.sin(se), 0)).normalize();
  const L = [Ldir.x, Ldir.y, Ldir.z];

  // координаты вида
  const VX = new Float32Array(nv);
  const VY = new Float32Array(nv);
  const VZ = new Float32Array(nv); // расстояние вдоль взгляда (>0)
  for (let i = 0; i < nv; i++) {
    const x = WP[i * 3] - camPos.x;
    const y = WP[i * 3 + 1] - camPos.y;
    const z = WP[i * 3 + 2] - camPos.z;
    VX[i] = x * right.x + y * right.y + z * right.z;
    VY[i] = x * upv.x + y * upv.y + z * upv.z;
    VZ[i] = -(x * back.x + y * back.y + z * back.z);
  }
  // подбор фокусного и центра кадра, чтобы дрон занял долю fill (или явная камера)
  let f;
  let cx;
  let cy;
  if (view.cam) {
    f = view.cam.ppu * SS * dist;
    const sh = view.cam.shift ?? [0, 0];
    cx = W / 2 + sh[0] * W;
    cy = H / 2 + sh[1] * H;
  } else {
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (let i = 0; i < nv; i++) {
      const sx = VX[i] / VZ[i];
      const sy = VY[i] / VZ[i];
      if (sx < minX) minX = sx;
      if (sx > maxX) maxX = sx;
      if (sy < minY) minY = sy;
      if (sy > maxY) maxY = sy;
    }
    f = Math.min((W * view.fill) / (maxX - minX), (H * view.fill) / (maxY - minY));
    cx = W / 2 - f * (minX + maxX) / 2;
    cy = H / 2 + f * (minY + maxY) / 2;
  }
  const SX = new Float32Array(nv);
  const SY = new Float32Array(nv);
  for (let i = 0; i < nv; i++) {
    SX[i] = cx + (f * VX[i]) / VZ[i];
    SY[i] = cy - (f * VY[i]) / VZ[i];
  }

  // ---------------- карта теней (ортографическая из направления солнца)
  const SM = 3072;
  const lz = Ldir.clone();
  const lx = new THREE.Vector3(0, 1, 0).cross(lz);
  if (lx.lengthSq() < 1e-6) lx.set(1, 0, 0);
  lx.normalize();
  const ly = new THREE.Vector3().crossVectors(lz, lx).normalize();
  let r0 = 0;
  for (let i = 0; i < nv; i++) r0 = Math.max(r0, Math.hypot(WP[i * 3], WP[i * 3 + 1], WP[i * 3 + 2]));
  const sScale = SM / (2 * r0 * 1.02);
  const LX = new Float32Array(nv);
  const LY = new Float32Array(nv);
  const LZ = new Float32Array(nv);
  for (let i = 0; i < nv; i++) {
    const x = WP[i * 3];
    const y = WP[i * 3 + 1];
    const z = WP[i * 3 + 2];
    LX[i] = SM / 2 + (x * lx.x + y * lx.y + z * lx.z) * sScale;
    LY[i] = SM / 2 - (x * ly.x + y * ly.y + z * ly.z) * sScale;
    LZ[i] = x * lz.x + y * lz.y + z * lz.z; // больше — ближе к солнцу
  }
  const shadowOpaque = new Float32Array(SM * SM).fill(-Infinity);
  const shadowProp = new Float32Array(SM * SM).fill(-Infinity);
  const ntri = T.length / 3;
  for (let t = 0; t < ntri; t++) {
    const buf = mats[M[t]].transparent ? shadowProp : shadowOpaque;
    rasterTri(LX, LY, T[t * 3], T[t * 3 + 1], T[t * 3 + 2], SM, SM, (px, py, b0, b1, b2, ia, ib, ic) => {
      const z = b0 * LZ[ia] + b1 * LZ[ib] + b2 * LZ[ic];
      const k = py * SM + px;
      if (z > buf[k]) buf[k] = z;
    });
  }
  function shadowAt(x, y, z, nDotL) {
    const u = SM / 2 + (x * lx.x + y * lx.y + z * lx.z) * sScale;
    const v = SM / 2 - (x * ly.x + y * ly.y + z * ly.z) * sScale;
    const d = x * lz.x + y * lz.y + z * lz.z;
    const bias = (1.6 + 3.5 * Math.sqrt(Math.max(0, 1 - nDotL * nDotL)) / Math.max(nDotL, 0.15)) / sScale;
    let lit = 0;
    let n = 0;
    const ui = Math.floor(u);
    const vi = Math.floor(v);
    for (let dy = -2; dy <= 2; dy++) {
      for (let dx = -2; dx <= 2; dx++) {
        const px = ui + dx;
        const py = vi + dy;
        n++;
        if (px < 0 || py < 0 || px >= SM || py >= SM) {
          lit++;
          continue;
        }
        const k = py * SM + px;
        let s = 1;
        if (shadowOpaque[k] > d + bias) s = 0;
        else if (shadowProp[k] > d + bias) s = 0.3;
        lit += s;
      }
    }
    return lit / n;
  }

  // ---------------- непрозрачный проход: z-буфер + G-буфер
  const depth = new Float32Array(W * H).fill(Infinity);
  const triId = new Int32Array(W * H).fill(-1);
  const bA = new Float32Array(W * H);
  const bB = new Float32Array(W * H);
  const transparent = [];
  for (let t = 0; t < ntri; t++) {
    if (VZ[T[t * 3]] < NEAR || VZ[T[t * 3 + 1]] < NEAR || VZ[T[t * 3 + 2]] < NEAR) continue;
    if (mats[M[t]].transparent) {
      transparent.push(t);
      continue;
    }
    rasterTri(SX, SY, T[t * 3], T[t * 3 + 1], T[t * 3 + 2], W, H, (px, py, b0, b1, b2, ia, ib, ic) => {
      // перспективно-корректные барицентрические
      const w0 = b0 / VZ[ia];
      const w1 = b1 / VZ[ib];
      const w2 = b2 / VZ[ic];
      const s = w0 + w1 + w2;
      const z = 1 / s;
      const k = py * W + px;
      if (z < depth[k]) {
        depth[k] = z;
        triId[k] = t;
        bA[k] = w1 / s;
        bB[k] = w2 / s;
      }
    });
  }

  const camArr = [camPos.x, camPos.y, camPos.z];
  function shadeSample(t, u, v) {
    const ia = T[t * 3];
    const ib = T[t * 3 + 1];
    const ic = T[t * 3 + 2];
    const a = 1 - u - v;
    const p = [
      a * WP[ia * 3] + u * WP[ib * 3] + v * WP[ic * 3],
      a * WP[ia * 3 + 1] + u * WP[ib * 3 + 1] + v * WP[ic * 3 + 1],
      a * WP[ia * 3 + 2] + u * WP[ib * 3 + 2] + v * WP[ic * 3 + 2],
    ];
    let n = norm([
      a * WN[ia * 3] + u * WN[ib * 3] + v * WN[ic * 3],
      a * WN[ia * 3 + 1] + u * WN[ib * 3 + 1] + v * WN[ic * 3 + 1],
      a * WN[ia * 3 + 2] + u * WN[ib * 3 + 2] + v * WN[ic * 3 + 2],
    ]);
    const V = norm([camArr[0] - p[0], camArr[1] - p[1], camArr[2] - p[2]]);
    let nv_ = dot(n, V);
    if (nv_ < 0) {
      n = [-n[0], -n[1], -n[2]];
      nv_ = -nv_;
    }
    nv_ = Math.max(nv_, 1e-3);
    const m = mats[M[t]];
    const base = m.color;
    const rough = Math.max(0.04, m.rough);
    const metal = m.metal;
    const F0 = mix([0.04, 0.04, 0.04], base, metal);
    const diff = [base[0] * (1 - metal), base[1] * (1 - metal), base[2] * (1 - metal)];
    const out = [0, 0, 0];
    // прямой свет солнца
    const nl = dot(n, L);
    if (nl > 0) {
      const sh = process.env.NOSHADOW ? 1 : shadowAt(p[0], p[1], p[2], nl);
      if (sh > 0) {
        const Hh = norm([L[0] + V[0], L[1] + V[1], L[2] + V[2]]);
        const nh = Math.max(0, dot(n, Hh));
        const vh = Math.max(0, dot(V, Hh));
        const a2 = rough * rough * rough * rough;
        const dd = nh * nh * (a2 - 1) + 1;
        const Dg = a2 / (Math.PI * dd * dd);
        const kk = ((rough + 1) * (rough + 1)) / 8;
        const G = (nl / (nl * (1 - kk) + kk)) * (nv_ / (nv_ * (1 - kk) + kk));
        const fw = Math.pow(1 - vh, 5);
        const spec = (Dg * G) / (4 * nl * nv_);
        for (let c = 0; c < 3; c++) {
          const F = F0[c] + (1 - F0[c]) * fw;
          const kd = 1 - F;
          out[c] += (kd * diff[c] / Math.PI + F * spec) * LIGHT.sun[c] * LIGHT.sunI * nl * sh;
        }
      }
    }
    // заполняющий свет неба и отражение окружения
    const irr = irradiance(n[1]);
    const R = [2 * nv_ * n[0] - V[0], 2 * nv_ * n[1] - V[1], 2 * nv_ * n[2] - V[2]];
    const env = envBlur(R[1], rough);
    const fr = Math.pow(1 - nv_, 5);
    // грубая «окклюзия»: нижние и обращённые внутрь поверхности получают меньше неба
    const occ = 0.75 + 0.25 * clamp01(0.5 + 0.5 * n[1]);
    for (let c = 0; c < 3; c++) {
      const Fr = F0[c] + (Math.max(1 - rough, F0[c]) - F0[c]) * fr;
      out[c] += diff[c] * irr[c] * LIGHT.ambI * occ * (1 - Fr) + env[c] * Fr * LIGHT.envI * occ;
    }
    return out;
  }

  // RGBA с premultiplied alpha в линейном пространстве
  const col = new Float32Array(W * H * 3);
  const alp = new Float32Array(W * H);
  for (let k = 0; k < W * H; k++) {
    const t = triId[k];
    if (t < 0) continue;
    const c = shadeSample(t, bA[k], bB[k]);
    col[k * 3] = c[0];
    col[k * 3 + 1] = c[1];
    col[k * 3 + 2] = c[2];
    alp[k] = 1;
  }

  // ---------------- прозрачный проход (пропеллеры): сортировка от дальних к ближним, без задних граней
  const tz = transparent.map((t) => {
    const ia = T[t * 3];
    const ib = T[t * 3 + 1];
    const ic = T[t * 3 + 2];
    return [t, (VZ[ia] + VZ[ib] + VZ[ic]) / 3];
  });
  tz.sort((p1, p2) => p2[1] - p1[1]);
  for (const [t] of tz) {
    const ia = T[t * 3];
    const ib = T[t * 3 + 1];
    const ic = T[t * 3 + 2];
    const area = (SX[ib] - SX[ia]) * (SY[ic] - SY[ia]) - (SX[ic] - SX[ia]) * (SY[ib] - SY[ia]);
    if (area >= 0) continue; // экранная ось Y вниз: передние грани (CCW в мире) дают area < 0
    const op = mats[M[t]].opacity;
    rasterTri(SX, SY, ia, ib, ic, W, H, (px, py, b0, b1, b2) => {
      const w0 = b0 / VZ[ia];
      const w1 = b1 / VZ[ib];
      const w2 = b2 / VZ[ic];
      const s = w0 + w1 + w2;
      const z = 1 / s;
      const k = py * W + px;
      if (z >= depth[k]) return;
      const c = shadeSample(t, w1 / s, w2 / s);
      col[k * 3] = c[0] * op + col[k * 3] * (1 - op);
      col[k * 3 + 1] = c[1] * op + col[k * 3 + 1] * (1 - op);
      col[k * 3 + 2] = c[2] * op + col[k * 3 + 2] * (1 - op);
      alp[k] = op + alp[k] * (1 - op);
    });
  }

  // ---------------- тонмаппинг каждого сэмпла и усреднение SS×SS
  const w = view.w;
  const h = view.h;
  const outBuf = Buffer.alloc(w * h * 4);
  const inv = 1 / (SS * SS);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const k = (y * SS + sy) * W + (x * SS + sx);
          const al = alp[k];
          if (al <= 0) continue;
          // цвет хранится premultiplied; тонмаппим «прямой» цвет и снова умножаем
          const hz = view.haze ?? 0;
          const cr = (col[k * 3] / al) * (1 - hz) + LIGHT.horizon[0] * 0.62 * hz;
          const cg = (col[k * 3 + 1] / al) * (1 - hz) + LIGHT.horizon[1] * 0.62 * hz;
          const cb = (col[k * 3 + 2] / al) * (1 - hz) + LIGHT.horizon[2] * 0.62 * hz;
          r += srgb(aces(cr * LIGHT.exposure)) * al;
          g += srgb(aces(cg * LIGHT.exposure)) * al;
          b += srgb(aces(cb * LIGHT.exposure)) * al;
          a += al;
        }
      }
      const o = (y * w + x) * 4;
      if (a > 0) {
        outBuf[o] = Math.round(clamp01(r / a) * 255);
        outBuf[o + 1] = Math.round(clamp01(g / a) * 255);
        outBuf[o + 2] = Math.round(clamp01(b / a) * 255);
        outBuf[o + 3] = Math.round(clamp01(a * inv) * 255);
      }
    }
  }
  return { data: outBuf, w, h, L, f: view.cam ? view.cam.ppu : f / SS / 3.4 };
}

/** Растеризация треугольника по центрам пикселей; cb(px, py, b0, b1, b2, ia, ib, ic). */
function rasterTri(X, Y, ia, ib, ic, W, H, cb) {
  const x0 = X[ia];
  const y0 = Y[ia];
  const x1 = X[ib];
  const y1 = Y[ib];
  const x2 = X[ic];
  const y2 = Y[ic];
  const area = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0);
  if (Math.abs(area) < 1e-12) return;
  const minx = Math.max(0, Math.floor(Math.min(x0, x1, x2)));
  const maxx = Math.min(W - 1, Math.ceil(Math.max(x0, x1, x2)));
  const miny = Math.max(0, Math.floor(Math.min(y0, y1, y2)));
  const maxy = Math.min(H - 1, Math.ceil(Math.max(y0, y1, y2)));
  const inv = 1 / area;
  for (let py = miny; py <= maxy; py++) {
    const sy = py + 0.5;
    for (let px = minx; px <= maxx; px++) {
      const sx = px + 0.5;
      const b0 = ((x1 - sx) * (y2 - sy) - (x2 - sx) * (y1 - sy)) * inv;
      if (b0 < 0) continue;
      const b1 = ((x2 - sx) * (y0 - sy) - (x0 - sx) * (y2 - sy)) * inv;
      if (b1 < 0) continue;
      const b2 = 1 - b0 - b1;
      if (b2 < 0) continue;
      cb(px, py, b0, b1, b2, ia, ib, ic);
    }
  }
}

async function main() {
  const names = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(VIEWS);
  const scene = await loadTriangles();
  mkdirSync(OUT, { recursive: true });
  for (const name of names) {
    const view = VIEWS[name];
    if (!view) throw new Error(`нет ракурса ${name}`);
    const t0 = Date.now();
    const img = renderView(scene, view);
    const file = resolve(OUT, `${PREFIX}-${name}.png`);
    await sharp(img.data, { raw: { width: img.w, height: img.h, channels: 4 } }).png({ compressionLevel: 9, palette: false }).toFile(file);
    console.log(`${file}  ${img.w}×${img.h}  ppu ${img.f.toFixed(0)}  ${((Date.now() - t0) / 1000).toFixed(1)} с  солнце(мир) [${img.L.map((x) => x.toFixed(2)).join(', ')}]`);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

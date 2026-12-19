// Студийный программный рендер моделей проектов (без WebGL): растеризация, z-буфер, PBR (Ламберт + GGX),
// свет «как в студии»: ключевой слева сверху (с тенью), контровой сзади справа, мягкий заполняющий справа,
// окружение — серая студия с софтбоксами (дают блики на металле и глянце), «небесная» затенённость (AO) по карте
// сверху, мягкая контактная тень на прозрачном фоне. Разнесённый вид — по extras.explode деталей.
//
// Запуск: node scripts/model/render-studio.mjs [slug ...]   → assets/models/projects/<slug>/render-{hero,exploded}.png
// ENV: SS=3 (суперсэмплинг; 2 — черновик), VIEWS=hero,exploded, OUT=папка (по умолчанию — папка модели), W=1600, H=1000

import * as THREE from 'three';
import sharp from 'sharp';
import { existsSync, readdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadGlb } from './inspect-glb.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(here, '../../assets/models/projects');
const SS = Number(process.env.SS ?? 3);
const OW = Number(process.env.W ?? 1600);
const OH = Number(process.env.H ?? 1000);
const deg = THREE.MathUtils.degToRad;

const LIGHT = {
  key: { dir: [-0.62, 0.7, 0.42], col: [1.0, 0.97, 0.92], I: 3.4 }, // в системе камеры: x вправо, y вверх, z к зрителю
  rim: { dir: [0.55, 0.45, -0.75], col: [0.92, 0.96, 1.0], I: 2.2 },
  fill: { dir: [0.85, 0.15, 0.5], col: [0.95, 0.97, 1.0], I: 0.55 },
  ambI: 0.5,
  envI: 1.0,
  exposure: 1.15,
  shadowAlpha: 0.3,
};

async function loadScene(file, explodeK) {
  const gltf = await loadGlb(file);
  const scene = gltf.scene;
  scene.traverse((o) => {
    const e = o.userData?.explode;
    if (Array.isArray(e) && explodeK) o.position.add(new THREE.Vector3(e[0], e[1], e[2]).multiplyScalar(explodeK));
  });
  scene.updateMatrixWorld(true);
  const rootExtras = scene.children[0]?.userData ?? {};
  const P = [];
  const N = [];
  const T = [];
  const M = [];
  const mats = [];
  const matIdx = new Map();
  scene.traverse((o) => {
    if (!o.isMesh) return;
    const mat = o.material;
    if (!matIdx.has(mat.name)) {
      matIdx.set(mat.name, mats.length);
      mats.push({ name: mat.name, color: [mat.color.r, mat.color.g, mat.color.b], metal: mat.metalness, rough: mat.roughness, emissive: [mat.emissive.r, mat.emissive.g, mat.emissive.b] });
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
      T.push(base + ix[i], base + ix[i + 1], base + ix[i + 2]);
      M.push(mi);
    }
  });
  return { P: new Float32Array(P), N: new Float32Array(N), T: new Uint32Array(T), M: new Uint8Array(M), mats, rootExtras };
}

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (a) => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
function aces(x) {
  return clamp01((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14));
}
const srgb = (x) => (x <= 0.0031308 ? 12.92 * x : 1.055 * Math.pow(x, 1 / 2.4) - 0.055);

function rasterTri(X, Y, ia, ib, ic, W, H, cb) {
  const x0 = X[ia], y0 = Y[ia], x1 = X[ib], y1 = Y[ib], x2 = X[ic], y2 = Y[ic];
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

/** Ортографическая карта глубины вдоль направления света d (в мире). */
function shadowMap(WP, T, nv, d, SM, r0) {
  const lz = new THREE.Vector3(...d).normalize();
  const lx = new THREE.Vector3(0, 1, 0).cross(lz);
  if (lx.lengthSq() < 1e-6) lx.set(1, 0, 0);
  lx.normalize();
  const ly = new THREE.Vector3().crossVectors(lz, lx).normalize();
  const sc = SM / (2 * r0 * 1.04);
  const LX = new Float32Array(nv), LY = new Float32Array(nv), LZ = new Float32Array(nv);
  for (let i = 0; i < nv; i++) {
    const x = WP[i * 3], y = WP[i * 3 + 1], z = WP[i * 3 + 2];
    LX[i] = SM / 2 + (x * lx.x + y * lx.y + z * lx.z) * sc;
    LY[i] = SM / 2 - (x * ly.x + y * ly.y + z * ly.z) * sc;
    LZ[i] = x * lz.x + y * lz.y + z * lz.z;
  }
  const buf = new Float32Array(SM * SM).fill(-Infinity);
  for (let t = 0; t < T.length / 3; t++)
    rasterTri(LX, LY, T[t * 3], T[t * 3 + 1], T[t * 3 + 2], SM, SM, (px, py, b0, b1, b2, ia, ib, ic) => {
      const z = b0 * LZ[ia] + b1 * LZ[ib] + b2 * LZ[ic];
      const k = py * SM + px;
      if (z > buf[k]) buf[k] = z;
    });
  return {
    /** доля освещённости (0…1) в точке p, ядро (2k+1)², шаг step текселей */
    lit(x, y, z, bias, k = 2, step = 1) {
      const u = SM / 2 + (x * lx.x + y * lx.y + z * lx.z) * sc;
      const v = SM / 2 - (x * ly.x + y * ly.y + z * ly.z) * sc;
      const dd = x * lz.x + y * lz.y + z * lz.z + bias / sc;
      let lit = 0, n = 0;
      const ui = Math.floor(u), vi = Math.floor(v);
      for (let dy = -k; dy <= k; dy++)
        for (let dx = -k; dx <= k; dx++) {
          const px = ui + dx * step, py = vi + dy * step;
          n++;
          if (px < 0 || py < 0 || px >= SM || py >= SM) { lit++; continue; }
          if (!(buf[py * SM + px] > dd)) lit++;
        }
      return lit / n;
    },
    /** высота ближайшего к свету препятствия над точкой (для контактной тени): возвращает depth или -Infinity */
    depthAt(x, y, z) {
      const u = Math.floor(SM / 2 + (x * lx.x + y * lx.y + z * lx.z) * sc);
      const v = Math.floor(SM / 2 - (x * ly.x + y * ly.y + z * ly.z) * sc);
      if (u < 0 || v < 0 || u >= SM || v >= SM) return -Infinity;
      return buf[v * SM + u];
    },
    sc,
  };
}

function renderView(scene, view) {
  const { P, N, T, M, mats } = scene;
  const W = OW * SS, H = OH * SS;
  const R = new THREE.Matrix4().makeRotationY(deg(view.yaw)).multiply(new THREE.Matrix4().makeRotationX(deg(view.pitch ?? 0)));
  const Rn = new THREE.Matrix3().setFromMatrix4(R);
  const nv = P.length / 3;
  const WP = new Float32Array(P.length), WN = new Float32Array(N.length);
  const tmp = new THREE.Vector3();
  let minY = Infinity;
  let r0 = 0;
  for (let i = 0; i < nv; i++) {
    tmp.set(P[i * 3], P[i * 3 + 1], P[i * 3 + 2]).applyMatrix4(R);
    WP[i * 3] = tmp.x; WP[i * 3 + 1] = tmp.y; WP[i * 3 + 2] = tmp.z;
    minY = Math.min(minY, tmp.y);
    r0 = Math.max(r0, tmp.length());
    tmp.set(N[i * 3], N[i * 3 + 1], N[i * 3 + 2]).applyMatrix3(Rn).normalize();
    WN[i * 3] = tmp.x; WN[i * 3 + 1] = tmp.y; WN[i * 3 + 2] = tmp.z;
  }
  const groundY = minY - 0.002;
  // камера
  const dist = view.dist ?? 4.2;
  const e = deg(view.elev);
  const camPos = new THREE.Vector3(0, Math.sin(e), Math.cos(e)).multiplyScalar(dist);
  const camM = new THREE.Matrix4().lookAt(camPos, new THREE.Vector3(), new THREE.Vector3(0, 1, 0));
  const right = new THREE.Vector3().setFromMatrixColumn(camM, 0);
  const upv = new THREE.Vector3().setFromMatrixColumn(camM, 1);
  const back = new THREE.Vector3().setFromMatrixColumn(camM, 2);
  const toWorld = (d) => norm([right.x * d[0] + upv.x * d[1] + back.x * d[2], right.y * d[0] + upv.y * d[1] + back.y * d[2], right.z * d[0] + upv.z * d[1] + back.z * d[2]]);
  const Lk = toWorld(LIGHT.key.dir), Lr = toWorld(LIGHT.rim.dir), Lf = toWorld(LIGHT.fill.dir);
  // ключевой свет — не ниже 35° над горизонтом (тень ложится на «пол»)
  const VX = new Float32Array(nv), VY = new Float32Array(nv), VZ = new Float32Array(nv);
  for (let i = 0; i < nv; i++) {
    const x = WP[i * 3] - camPos.x, y = WP[i * 3 + 1] - camPos.y, z = WP[i * 3 + 2] - camPos.z;
    VX[i] = x * right.x + y * right.y + z * right.z;
    VY[i] = x * upv.x + y * upv.y + z * upv.z;
    VZ[i] = -(x * back.x + y * back.y + z * back.z);
  }
  let minX = Infinity, maxX = -Infinity, mnY = Infinity, mxY = -Infinity;
  for (let i = 0; i < nv; i++) {
    const sx = VX[i] / VZ[i], sy = VY[i] / VZ[i];
    if (sx < minX) minX = sx;
    if (sx > maxX) maxX = sx;
    if (sy < mnY) mnY = sy;
    if (sy > mxY) mxY = sy;
  }
  const fill = view.fill ?? 0.8;
  const f = Math.min((W * fill) / (maxX - minX), (H * fill) / (mxY - mnY));
  const cx = W / 2 - (f * (minX + maxX)) / 2;
  const cy = H / 2 + (f * (mnY + mxY)) / 2 + (view.shiftY ?? 0) * H;
  const SX = new Float32Array(nv), SY = new Float32Array(nv);
  for (let i = 0; i < nv; i++) {
    SX[i] = cx + (f * VX[i]) / VZ[i];
    SY[i] = cy - (f * VY[i]) / VZ[i];
  }

  const SM = 3072;
  const rr = Math.max(r0, Math.hypot(r0, groundY));
  const shKey = shadowMap(WP, T, nv, Lk, SM, rr * 1.15);
  const shTop = shadowMap(WP, T, nv, [0.0001, 1, 0.0002], 2048, rr * 1.15);

  // z-буфер
  const depth = new Float32Array(W * H).fill(Infinity);
  const triId = new Int32Array(W * H).fill(-1);
  const bA = new Float32Array(W * H), bB = new Float32Array(W * H);
  const ntri = T.length / 3;
  for (let t = 0; t < ntri; t++) {
    rasterTri(SX, SY, T[t * 3], T[t * 3 + 1], T[t * 3 + 2], W, H, (px, py, b0, b1, b2, ia, ib, ic) => {
      const w0 = b0 / VZ[ia], w1 = b1 / VZ[ib], w2 = b2 / VZ[ic];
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

  const cam = [camPos.x, camPos.y, camPos.z];
  // окружение студии: светлый потолок, тёмный пол, софтбоксы в направлениях ключевого и контрового
  function env(Rv, rough) {
    const y = Rv[1];
    const t = clamp01(0.5 + 0.5 * y);
    let base = mix([0.09, 0.095, 0.1], [0.6, 0.62, 0.65], Math.pow(t, 1.4));
    const w = 0.015 + rough * rough * 0.9;
    const nrm = Math.min(1.5, 0.035 / w); // шире блик — ниже пик (сохранение энергии)
    const k1 = Math.exp((dot(Rv, Lk) - 1) / w) * 6.0;
    const k2 = Math.exp((dot(Rv, Lr) - 1) / (w * 1.4)) * 3.5;
    const k3 = Math.exp((dot(Rv, Lf) - 1) / (w * 2)) * 0.8;
    const s = (k1 + k2 + k3) * nrm;
    return [base[0] + s, base[1] + s, base[2] + s * 1.02];
  }
  function shade(t, u, v) {
    const ia = T[t * 3], ib = T[t * 3 + 1], ic = T[t * 3 + 2];
    const a = 1 - u - v;
    const p = [a * WP[ia * 3] + u * WP[ib * 3] + v * WP[ic * 3], a * WP[ia * 3 + 1] + u * WP[ib * 3 + 1] + v * WP[ic * 3 + 1], a * WP[ia * 3 + 2] + u * WP[ib * 3 + 2] + v * WP[ic * 3 + 2]];
    let n = norm([a * WN[ia * 3] + u * WN[ib * 3] + v * WN[ic * 3], a * WN[ia * 3 + 1] + u * WN[ib * 3 + 1] + v * WN[ic * 3 + 1], a * WN[ia * 3 + 2] + u * WN[ib * 3 + 2] + v * WN[ic * 3 + 2]]);
    const V = norm([cam[0] - p[0], cam[1] - p[1], cam[2] - p[2]]);
    let nv_ = dot(n, V);
    if (nv_ < 0) { n = [-n[0], -n[1], -n[2]]; nv_ = -nv_; }
    nv_ = Math.max(nv_, 1e-3);
    const m = mats[M[t]];
    const rough = Math.max(0.05, m.rough);
    const metal = m.metal;
    const F0 = mix([0.04, 0.04, 0.04], m.color, metal);
    const diff = [m.color[0] * (1 - metal), m.color[1] * (1 - metal), m.color[2] * (1 - metal)];
    const out = [0, 0, 0];
    const light = (L, col, I, sh) => {
      const nl = dot(n, L);
      if (nl <= 0 || sh <= 0) return;
      const Hh = norm([L[0] + V[0], L[1] + V[1], L[2] + V[2]]);
      const nh = Math.max(0, dot(n, Hh));
      const vh = Math.max(0, dot(V, Hh));
      const a2 = rough ** 4;
      const dd = nh * nh * (a2 - 1) + 1;
      const D = a2 / (Math.PI * dd * dd);
      const kk = ((rough + 1) ** 2) / 8;
      const G = (nl / (nl * (1 - kk) + kk)) * (nv_ / (nv_ * (1 - kk) + kk));
      const fw = Math.pow(1 - vh, 5);
      const spec = (D * G) / (4 * nl * nv_);
      for (let c = 0; c < 3; c++) {
        const F = F0[c] + (1 - F0[c]) * fw;
        out[c] += ((1 - F) * diff[c] / Math.PI + F * spec) * col[c] * I * nl * sh;
      }
    };
    const nlk = dot(n, Lk);
    const sk = nlk > 0 ? shKey.lit(p[0], p[1], p[2], 1.2 + 2.5 * Math.sqrt(Math.max(0, 1 - nlk * nlk)) / Math.max(nlk, 0.2), 2, 1) : 0;
    light(Lk, LIGHT.key.col, LIGHT.key.I, sk);
    light(Lr, LIGHT.rim.col, LIGHT.rim.I, 1);
    light(Lf, LIGHT.fill.col, LIGHT.fill.I, 1);
    // затенённость от «потолка» (карта сверху, широкое ядро)
    const ao = 0.35 + 0.65 * shTop.lit(p[0], p[1], p[2], 2.0, 3, 3);
    const tUp = clamp01(0.5 + 0.5 * n[1]);
    const irr = mix([0.06, 0.065, 0.07], [0.62, 0.64, 0.67], tUp);
    const Rv = [2 * nv_ * n[0] - V[0], 2 * nv_ * n[1] - V[1], 2 * nv_ * n[2] - V[2]];
    const en = env(Rv, rough);
    const fr = Math.pow(1 - nv_, 5);
    for (let c = 0; c < 3; c++) {
      const Fr = F0[c] + (Math.max(1 - rough, F0[c]) - F0[c]) * fr;
      out[c] += diff[c] * irr[c] * LIGHT.ambI * ao * (1 - Fr) + en[c] * Fr * LIGHT.envI * (0.4 + 0.6 * ao);
      out[c] += m.emissive[c] * 1.6;
    }
    return out;
  }

  // тонмаппинг по сэмплам и усреднение
  const outBuf = Buffer.alloc(OW * OH * 4);
  const inv = 1 / (SS * SS);
  // контактная тень на «полу» y = groundY: пересечение луча с плоскостью
  const camInvF = 1 / f;
  function groundShadow(px, py) {
    // центр выходного пикселя в координатах сэмплов
    const sx = (px + 0.5) * SS, sy = (py + 0.5) * SS;
    const vx = (sx - cx) * camInvF, vy = -(sy - cy) * camInvF; // направление в системе камеры (z = −1)
    const d = [right.x * vx + upv.x * vy - back.x, right.y * vx + upv.y * vy - back.y, right.z * vx + upv.z * vy - back.z];
    if (d[1] >= -1e-6) return 0;
    const tt = (groundY - camPos.y) / d[1];
    const g = [camPos.x + d[0] * tt, groundY, camPos.z + d[2] * tt];
    const sKey = shKey.lit(g[0], g[1], g[2], 2.5, 4, 5);
    // контакт: высота предмета над полом
    let occ = 0, n = 0;
    for (let dz = -3; dz <= 3; dz++)
      for (let dx = -3; dx <= 3; dx++) {
        const q = shTop.depthAt(g[0] + dx * 0.006, g[1], g[2] + dz * 0.006);
        n++;
        if (q > -Infinity) occ += Math.exp(-(q - groundY) / 0.05);
      }
    const contact = occ / n;
    const fade = 1 - Math.min(1, Math.max(0, (Math.hypot(g[0], g[2]) - r0 * 0.55) / (r0 * 0.5)));
    return fade * clamp01((1 - sKey) * (view.keyShadow ?? 0.55) + contact * 0.75) * LIGHT.shadowAlpha;
  }
  for (let y = 0; y < OH; y++) {
    for (let x = 0; x < OW; x++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let sy = 0; sy < SS; sy++)
        for (let sx = 0; sx < SS; sx++) {
          const k = (y * SS + sy) * W + (x * SS + sx);
          const t = triId[k];
          if (t < 0) continue;
          const c = shade(t, bA[k], bB[k]);
          r += srgb(aces(c[0] * LIGHT.exposure));
          g += srgb(aces(c[1] * LIGHT.exposure));
          b += srgb(aces(c[2] * LIGHT.exposure));
          a += 1;
        }
      const al = a * inv;
      const o = (y * OW + x) * 4;
      let sa = 0;
      if (al < 1 && view.ground !== false) sa = groundShadow(x, y);
      const A = al + sa * (1 - al);
      if (A > 0) {
        // объект поверх чёрной тени (premultiplied → прямой цвет)
        outBuf[o] = Math.round(clamp01((r * inv) / A) * 255);
        outBuf[o + 1] = Math.round(clamp01((g * inv) / A) * 255);
        outBuf[o + 2] = Math.round(clamp01((b * inv) / A) * 255);
        outBuf[o + 3] = Math.round(clamp01(A) * 255);
      }
    }
  }
  return outBuf;
}

export const DEFAULT_VIEWS = {
  hero: { yaw: -32, elev: 32, explode: 0, fill: 0.78 },
  exploded: { yaw: -32, elev: 40, explode: 1, fill: 0.84, keyShadow: 0.3 },
};

async function main() {
  const slugs = process.argv.slice(2).length ? process.argv.slice(2) : readdirSync(ROOT).filter((d) => existsSync(resolve(ROOT, d, 'model.glb')));
  const want = (process.env.VIEWS ?? 'hero,exploded').split(',');
  for (const slug of slugs) {
    const file = resolve(ROOT, slug, 'model.glb');
    for (const name of want) {
      const t0 = Date.now();
      const probe = await loadScene(file, 0);
      const hint = probe.rootExtras.view ?? {};
      // подсказка модели: { yaw, elev } для обоих кадров и/или { hero: {...}, exploded: {...} }
      const view = { ...DEFAULT_VIEWS[name] };
      if (hint.yaw !== undefined) view.yaw = hint.yaw;
      if (hint.elev !== undefined) view.elev = name === 'hero' ? hint.elev : hint.elev + 8;
      Object.assign(view, hint[name] ?? {});
      const scene = name === 'hero' ? probe : await loadScene(file, view.explode);
      const buf = renderView(scene, view);
      const out = resolve(process.env.OUT ?? resolve(ROOT, slug), `render-${name}.png`);
      await sharp(buf, { raw: { width: OW, height: OH, channels: 4 } }).png({ compressionLevel: 9 }).toFile(out);
      console.log(`${out}  ${((Date.now() - t0) / 1000).toFixed(1)} с`);
    }
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

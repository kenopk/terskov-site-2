// Общие помощники процедурной геометрии (Three.js BufferGeometry) для scripts/model/*.
// Все функции возвращают геометрию в координатах модели: +Y вверх, +Z вперёд, +X — левый борт.

import * as THREE from 'three';
import { mergeGeometries, mergeVertices, toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';

export const v3 = (x, y, z) => new THREE.Vector3(x, y, z);
export const deg = THREE.MathUtils.degToRad;
export const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
export const smooth = (e0, e1, x) => {
  const t = clamp01((x - e0) / (e1 - e0));
  return t * t * (3 - 2 * t);
};
export const lerp = (a, b, t) => a + (b - a) * t;

/** sRGB-hex → линейный [r, g, b] (как ждёт glTF baseColorFactor). */
export const lin = (hex) => {
  const c = new THREE.Color(hex);
  return [c.r, c.g, c.b];
};

/** Подготовка части: без индексов и uv, вырожденные треугольники убраны, нормали с порогом излома (градусы). */
export function prep(geom, matrix, crease = 40) {
  let g = geom.index ? geom.toNonIndexed() : geom.clone();
  if (matrix) g.applyMatrix4(matrix);
  for (const k of Object.keys(g.attributes)) if (k !== 'position') g.deleteAttribute(k);
  g = dropDegenerate(g);
  // toCreasedNormals склеивает вершины по сетке 0.01 ед. — для модели размахом 1 это слишком грубо:
  // временно увеличиваем в 1000 раз (нормали от равномерного масштаба не меняются)
  g.scale(1000, 1000, 1000);
  g = toCreasedNormals(g, deg(crease));
  g.scale(0.001, 0.001, 0.001);
  return g;
}

export function dropDegenerate(g) {
  const p = g.getAttribute('position').array;
  const keep = [];
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  for (let i = 0; i < p.length; i += 9) {
    a.set(p[i], p[i + 1], p[i + 2]);
    b.set(p[i + 3], p[i + 4], p[i + 5]);
    c.set(p[i + 6], p[i + 7], p[i + 8]);
    const area2 = b.sub(a).cross(c.sub(a)).length();
    if (area2 > 1e-13) for (let k = 0; k < 9; k++) keep.push(p[i + k]);
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(keep, 3));
  return out;
}

/** Слияние частей одного узла/материала в индексированную сетку. */
export function finalize(list) {
  return mergeVertices(mergeGeometries(list, false), 1e-6);
}

/** Тело вращения по профилю [r, y] вокруг локальной оси Y. */
export function lathe(profile, segs = 48) {
  return new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(Math.max(r, 0), y)), segs);
}

/** Профиль цилиндра со скруглёнными кромками (r, y0..y1, радиусы скругления снизу/сверху). */
export function roundedCylProfile(r, y0, y1, bBottom, bTop, steps = 4) {
  const p = [[0, y0]];
  for (let i = 0; i <= steps; i++) {
    const a = -Math.PI / 2 + (i / steps) * (Math.PI / 2);
    p.push([r - bBottom + Math.cos(a) * bBottom, y0 + bBottom + Math.sin(a) * bBottom]);
  }
  for (let i = 0; i <= steps; i++) {
    const a = (i / steps) * (Math.PI / 2);
    p.push([r - bTop + Math.cos(a) * bTop, y1 - bTop + Math.sin(a) * bTop]);
  }
  p.push([0, y1]);
  return p;
}

/** Профиль трубки (кольцо): внутренний и внешний радиус, y0..y1, со скруглением кромок. */
export function ringProfile(rIn, rOut, y0, y1, b = 0.0004, steps = 3) {
  const p = [];
  const arc = (cx, cy, a0, a1) => {
    for (let i = 0; i <= steps; i++) {
      const a = a0 + ((a1 - a0) * i) / steps;
      p.push([cx + Math.cos(a) * b, cy + Math.sin(a) * b]);
    }
  };
  arc(rIn + b, y0 + b, Math.PI, Math.PI * 1.5);
  arc(rOut - b, y0 + b, -Math.PI / 2, 0);
  arc(rOut - b, y1 - b, 0, Math.PI / 2);
  arc(rIn + b, y1 - b, Math.PI / 2, Math.PI);
  p.push([...p[0]]);
  return p;
}

/** Матрица: локальная ось Y → dir, локальная Z → как можно ближе к up; перенос в pos. */
export function alongMatrix(dir, up, pos, scale = v3(1, 1, 1)) {
  const y = dir.clone().normalize();
  let x = new THREE.Vector3().crossVectors(y, up);
  if (x.lengthSq() < 1e-10) x = new THREE.Vector3().crossVectors(y, v3(1, 0, 0));
  x.normalize();
  const z = new THREE.Vector3().crossVectors(x, y).normalize();
  const m = new THREE.Matrix4().makeBasis(x, y, z);
  m.multiply(new THREE.Matrix4().makeScale(scale.x, scale.y, scale.z));
  m.premultiply(new THREE.Matrix4().makeTranslation(pos.x, pos.y, pos.z));
  return m;
}

export const T = (x, y, z) => new THREE.Matrix4().makeTranslation(x, y, z);

function roundedRectShape(w, l, r) {
  const s = new THREE.Shape();
  const x = -w / 2;
  const y = -l / 2;
  s.moveTo(x + r, y);
  s.lineTo(x + w - r, y);
  s.quadraticCurveTo(x + w, y, x + w, y + r);
  s.lineTo(x + w, y + l - r);
  s.quadraticCurveTo(x + w, y + l, x + w - r, y + l);
  s.lineTo(x + r, y + l);
  s.quadraticCurveTo(x, y + l, x, y + l - r);
  s.lineTo(x, y + r);
  s.quadraticCurveTo(x, y, x + r, y);
  return s;
}

/** Скруглённый брусок с центром в начале: w по X, h по Y, l по Z; скругление в плане r, фаска b. */
export function roundedBox(w, h, l, r, b, segs = 4) {
  const shape = roundedRectShape(w - 2 * b, l - 2 * b, Math.max(0.0002, Math.min(r - b, (w - 2 * b) / 2 - 1e-5, (l - 2 * b) / 2 - 1e-5)));
  const g = new THREE.ExtrudeGeometry(shape, {
    depth: Math.max(1e-5, h - 2 * b),
    bevelEnabled: b > 0,
    bevelThickness: b,
    bevelSize: b,
    bevelSegments: segs,
    curveSegments: 4,
    steps: 1,
  });
  g.applyMatrix4(new THREE.Matrix4().makeRotationX(-Math.PI / 2));
  g.translate(0, -(h - 2 * b) / 2, 0);
  return g;
}

/**
 * Лофт по кольцам (массив массивов Vector3 одинаковой длины, кольца замкнуты).
 * caps: закрыть торцы веером от центра кольца. Обход выравнивается наружу по знаку объёма.
 */
export function loft(rings, { capStart = true, capEnd = true, closedRing = true } = {}) {
  const M = rings[0].length;
  const pos = [];
  for (const r of rings) {
    if (r.length !== M) throw new Error('loft: кольца разной длины');
    for (const p of r) pos.push(p.x, p.y, p.z);
  }
  const idx = [];
  const K = closedRing ? M : M - 1;
  for (let i = 0; i < rings.length - 1; i++) {
    for (let k = 0; k < K; k++) {
      const a = i * M + k;
      const b = i * M + ((k + 1) % M);
      const c = (i + 1) * M + k;
      const d = (i + 1) * M + ((k + 1) % M);
      idx.push(a, c, b, b, c, d);
    }
  }
  const cap = (ri, flip) => {
    const r = rings[ri];
    const c = new THREE.Vector3();
    for (const p of r) c.add(p);
    c.divideScalar(r.length);
    const ci = pos.length / 3;
    pos.push(c.x, c.y, c.z);
    for (let k = 0; k < M; k++) {
      const a = ri * M + k;
      const b = ri * M + ((k + 1) % M);
      if (flip) idx.push(ci, a, b);
      else idx.push(ci, b, a);
    }
  };
  if (capStart) cap(0, true);
  if (capEnd) cap(rings.length - 1, false);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  if (capStart || capEnd) orientOutward(g);
  return g;
}

export function flipWinding(g) {
  const ix = g.index.array;
  for (let i = 0; i < ix.length; i += 3) [ix[i + 1], ix[i + 2]] = [ix[i + 2], ix[i + 1]];
  return g;
}

export function orientOutward(g) {
  if (signedVolume(g) < 0) flipWinding(g);
  return g;
}

/** Ориентированный объём сетки; centroidOut получает [vol, Σv·cx, Σv·cy, Σv·cz]. */
export function signedVolume(g, centroidOut) {
  const p = g.getAttribute('position');
  const ix = g.index ? g.index.array : null;
  const n = ix ? ix.length : p.count;
  let vol = 0;
  let cx = 0;
  let cy = 0;
  let cz = 0;
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  const t = new THREE.Vector3();
  for (let i = 0; i < n; i += 3) {
    a.fromBufferAttribute(p, ix ? ix[i] : i);
    b.fromBufferAttribute(p, ix ? ix[i + 1] : i + 1);
    c.fromBufferAttribute(p, ix ? ix[i + 2] : i + 2);
    const v = a.dot(t.crossVectors(b, c)) / 6;
    vol += v;
    cx += (v * (a.x + b.x + c.x)) / 4;
    cy += (v * (a.y + b.y + c.y)) / 4;
    cz += (v * (a.z + b.z + c.z)) / 4;
  }
  if (centroidOut) centroidOut.push(vol, cx, cy, cz);
  return vol;
}

/**
 * Трубка по кривой (провод, антенна, обводка): радиус r, radial сегментов,
 * торцы закрыты полусферическими «каплями» не делаем — закрываем плоско.
 */
export function tube(curve, r, tubular = 64, radial = 8, closed = false) {
  const g = new THREE.TubeGeometry(curve, tubular, r, radial, closed);
  if (closed) return g;
  // плоские торцы
  const pos = g.getAttribute('position');
  const rings = [];
  for (const i of [0, tubular]) {
    const ring = [];
    for (let k = 0; k < radial; k++) ring.push(new THREE.Vector3().fromBufferAttribute(pos, i * (radial + 1) + k));
    rings.push(ring);
  }
  const caps = [];
  for (const [ri, flip] of [
    [0, false],
    [1, true],
  ]) {
    const ring = rings[ri];
    const c = ri === 0 ? curve.getPointAt(0) : curve.getPointAt(1);
    const arr = [];
    for (let k = 0; k < radial; k++) {
      const a = ring[k];
      const b = ring[(k + 1) % radial];
      if (flip) arr.push(c.x, c.y, c.z, a.x, a.y, a.z, b.x, b.y, b.z);
      else arr.push(c.x, c.y, c.z, b.x, b.y, b.z, a.x, a.y, a.z);
    }
    const cg = new THREE.BufferGeometry();
    cg.setAttribute('position', new THREE.Float32BufferAttribute(arr, 3));
    caps.push(cg);
  }
  const ng = g.toNonIndexed();
  for (const k of Object.keys(ng.attributes)) if (k !== 'position') ng.deleteAttribute(k);
  return mergeGeometries([ng, ...caps], false);
}

/** NACA 4-digit: полутолщина и средняя линия для доли хорды p. */
export function naca(p, t, m = 0, pc = 0.4) {
  const yt = 5 * t * (0.2969 * Math.sqrt(p) - 0.126 * p - 0.3516 * p * p + 0.2843 * p ** 3 - 0.1036 * p ** 4);
  let yc = 0;
  if (m > 0) yc = p < pc ? (m / (pc * pc)) * (2 * pc * p - p * p) : (m / ((1 - pc) ** 2)) * (1 - 2 * pc + 2 * pc * p - p * p);
  return { yt, yc };
}

/**
 * Доли хорды для кольца профиля на отрезке [p0, p1]: верх от p0 к p1, затем низ от p1 к p0.
 * Возвращает массив { p, side } (side = +1 верх, −1 низ). Сгущение к передней кромке (косинус).
 */
export function airfoilStations(p0, p1, n) {
  const out = [];
  const sp = (k) => {
    if (p0 === 0) {
      const s = (1 - Math.cos((k / n) * Math.PI)) / 2;
      return p0 + (p1 - p0) * s;
    }
    const s = (1 - Math.cos((k / n) * Math.PI)) / 2;
    return p0 + (p1 - p0) * s;
  };
  for (let k = 0; k <= n; k++) out.push({ p: sp(k), side: +1 });
  for (let k = n; k >= 0; k--) {
    if (p0 === 0 && k === 0) continue; // передняя кромка уже есть
    if (p1 === 1 && k === n) continue; // задняя кромка уже есть (острая)
    out.push({ p: sp(k), side: -1 });
  }
  return out;
}

// АРХИВ. Процедурная временная модель квадрокоптера → assets/models/archive/quad.glb
// Запуск: node scripts/model/build-drone.mjs  (из корня рабочей копии)
//
// Система координат (glTF): +Y вверх, +Z вперёд (нос), +X — левый борт дрона
// (собственная левая сторона аппарата; при виде спереди она на экране справа).
// Габарит по диагонали от кончика лопасти до кончика ≈ 1.0 единица.
// Центр масс (однородная плотность) — в начале координат.

import * as THREE from 'three';
import { mergeGeometries, mergeVertices, toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { writeGlb } from './glb-writer.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const OUT = resolve(here, '../../assets/models/archive/quad.glb'); // архив: квадрокоптер заменён самолётным VTOL (build-vtol.mjs)

// ---------------------------------------------------------------- размеры
const D = {
  motorAxis: 0.215, // |x| = |z| центра мотора → колёсная база по диагонали 0.608
  propR: 0.19, // радиус пропеллера (диаметр 0.38)
  bodyHalfW: 0.07, // полуширина корпуса сзади (без фаски)
  bodyHalfWFront: 0.054, // полуширина спереди
  bodyHalfL: 0.138, // полудлина корпуса (без фаски)
  bodyDepth: 0.04, // прямая часть боковины
  bodyBevel: 0.015, // фаска/скругление корпуса
  armY: 0.0,
  armRRoot: 0.0135,
  armRTip: 0.0105,
  armFlat: 0.72, // сплюснутость сечения луча по вертикали
  podR: 0.029,
  podH: 0.022,
  hubY: 0.046, // высота ступицы пропеллера над осью луча
};
const MOTORS = [
  // имя, знак x, знак z, направление вращения при взгляде сверху (схема quad X как у PX4)
  { id: 'FL', sx: +1, sz: +1, spin: 'cw' },
  { id: 'FR', sx: -1, sz: +1, spin: 'ccw' },
  { id: 'RL', sx: +1, sz: -1, spin: 'ccw' },
  { id: 'RR', sx: -1, sz: -1, spin: 'cw' },
];

// ---------------------------------------------------------------- материалы
const lin = (hex) => {
  const c = new THREE.Color(hex); // three конвертирует sRGB-hex в линейное при ColorManagement
  return [c.r, c.g, c.b];
};
const MATERIALS = [
  { name: 'frame', baseColor: [...lin('#3a3e44'), 1], metallic: 0.0, roughness: 0.7 },
  { name: 'battery', baseColor: [...lin('#50555c'), 1], metallic: 0.0, roughness: 0.5 },
  { name: 'metal_bell', baseColor: [...lin('#b4b8bd'), 1], metallic: 1.0, roughness: 0.38 },
  { name: 'metal_dark', baseColor: [...lin('#55595f'), 1], metallic: 1.0, roughness: 0.45 },
  { name: 'prop', baseColor: [...lin('#202328'), 0.86], metallic: 0.0, roughness: 0.32, alphaMode: 'BLEND' },
  { name: 'lens_glass', baseColor: [...lin('#0a0c10'), 1], metallic: 0.0, roughness: 0.06 },
  // Акцент: нейтральный светло-серый. Цвет задаёт концептолог (design-tokens) в сцене по имени материала.
  { name: 'accent', baseColor: [...lin('#d9dbde'), 1], metallic: 0.0, roughness: 0.45 },
];

// ---------------------------------------------------------------- помощники
const SEG = 48; // сегменты окружностей у крупных тел вращения
const v3 = (x, y, z) => new THREE.Vector3(x, y, z);

/** Подготовка: без индексов, без uv, нормали с порогом излома. */
function prep(geom, matrix, crease = 40) {
  let g = geom.index ? geom.toNonIndexed() : geom.clone();
  if (matrix) g.applyMatrix4(matrix);
  g.deleteAttribute('uv');
  g.deleteAttribute('normal');
  for (const k of Object.keys(g.attributes)) if (k !== 'position') g.deleteAttribute(k);
  g = dropDegenerate(g);
  g = toCreasedNormals(g, THREE.MathUtils.degToRad(crease));
  return g;
}

/** Убирает вырожденные треугольники (точки на оси тел вращения и т. п.), иначе нормали нулевые. */
function dropDegenerate(g) {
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
    if (area2 > 1e-12) for (let k = 0; k < 9; k++) keep.push(p[i + k]);
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(keep, 3));
  return out;
}

/** Тело вращения по профилю [r, y]; профиль идёт от оси (r=0) снизу к оси сверху. */
function lathe(profile, segs = SEG) {
  return new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), segs);
}

/** Профиль цилиндра со скруглёнными кромками (r, y0..y1, радиус скругления b). */
function roundedCylProfile(r, y0, y1, bBottom, bTop, steps = 4) {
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

/** Суперэллипс в плане (x, z) с сужением к носу; возвращает THREE.Shape в координатах (x, -z). */
function squircleShape(halfWRear, halfWFront, halfL, n = 3.4, pts = 72) {
  const s = new THREE.Shape();
  for (let i = 0; i < pts; i++) {
    const t = (i / pts) * Math.PI * 2;
    const c = Math.cos(t);
    const sn = Math.sin(t);
    const z = halfL * Math.sign(sn) * Math.abs(sn) ** (2 / n);
    const k = (z / halfL + 1) / 2; // 0 сзади … 1 спереди
    const hw = halfWRear + (halfWFront - halfWRear) * (k * k * (3 - 2 * k));
    const x = hw * Math.sign(c) * Math.abs(c) ** (2 / n);
    if (i === 0) s.moveTo(x, -z);
    else s.lineTo(x, -z);
  }
  s.closePath();
  return s;
}

/** Выдавливание плоской формы вверх (+Y), центр по высоте = yCenter. */
function extrudeUp(shape, depth, bevel, yCenter, bevelSegments = 5) {
  const g = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: bevel > 0,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelOffset: 0,
    bevelSegments,
    curveSegments: 6,
    steps: 1,
  });
  const m = new THREE.Matrix4().makeRotationX(-Math.PI / 2);
  m.premultiply(new THREE.Matrix4().makeTranslation(0, yCenter - depth / 2, 0));
  g.applyMatrix4(m);
  return g;
}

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

/** Скруглённый брусок: w по X, h по Y, l по Z; скругление в плане r, фаска b. */
function roundedBox(w, h, l, r, b, center) {
  const shape = roundedRectShape(w - 2 * b, l - 2 * b, Math.max(0.0005, r - b));
  const g = extrudeUp(shape, h - 2 * b, b, 0, 4);
  g.translate(center.x, center.y, center.z);
  return g;
}

/** Матрица: локальная ось Y → направление dir, локальная Z → up; перенос в pos. */
function alongMatrix(dir, up, pos, scale = v3(1, 1, 1)) {
  const y = dir.clone().normalize();
  const x = new THREE.Vector3().crossVectors(y, up).normalize();
  const z = new THREE.Vector3().crossVectors(x, y).normalize();
  const m = new THREE.Matrix4().makeBasis(x, y, z);
  m.multiply(new THREE.Matrix4().makeScale(scale.x, scale.y, scale.z));
  m.premultiply(new THREE.Matrix4().makeTranslation(pos.x, pos.y, pos.z));
  return m;
}

// ---------------------------------------------------------------- лопасть пропеллера
/**
 * Одна лопасть вдоль +X. spin 'ccw' (против часовой при взгляде сверху) → передняя кромка к −Z.
 * Сечение — симметричный профиль NACA 00xx с небольшой кривизной, крутка по шагу винта.
 */
function bladeGeometry(spin) {
  const r0 = 0.006;
  const R = D.propR;
  const pitch = 0.17; // шаг винта в единицах модели
  const NS = 18; // сечений по радиусу
  const NC = 8; // точек на сторону профиля
  const positions = [];
  const rings = [];
  for (let i = 0; i <= NS; i++) {
    const u = i / NS;
    const s = 1 - (1 - u) ** 1.6; // гуще к законцовке
    const r = r0 + (R - r0) * s;
    const ss = (r - r0) / (R - r0);
    // хорда: узко у ступицы, максимум ~35 %, эллиптическая законцовка
    let c = 0.013 + (0.038 - 0.013) * THREE.MathUtils.smoothstep(ss, 0.0, 0.32);
    c *= 1 - 0.28 * THREE.MathUtils.smoothstep(ss, 0.35, 0.85);
    if (ss > 0.78) c *= Math.sqrt(Math.max(0, 1 - ((ss - 0.78) / 0.22) ** 2));
    c = Math.max(c, 0.0012);
    const theta = Math.min(THREE.MathUtils.degToRad(32), Math.atan(pitch / (2 * Math.PI * Math.max(r, 0.02))));
    const tRel = 0.11 - 0.05 * ss; // относительная толщина
    const sweep = 0.14 * ss * ss; // смещение хорды назад к законцовке (доли хорды у корня)
    const cone = 0.012 * ss * ss; // небольшой подъём законцовки
    const chordDir = v3(0, -Math.sin(theta), Math.cos(theta)); // от передней кромки к задней
    const normal = v3(0, Math.cos(theta), Math.sin(theta));
    const ring = [];
    const pushPt = (p, yy) => {
      const along = (p - 0.3) * c + sweep * 0.033;
      const P = v3(r, cone, 0).addScaledVector(chordDir, along).addScaledVector(normal, yy * c);
      ring.push(positions.length / 3);
      positions.push(P.x, P.y, P.z);
    };
    const yt = (p) => 5 * tRel * (0.2969 * Math.sqrt(p) - 0.126 * p - 0.3516 * p * p + 0.2843 * p ** 3 - 0.1036 * p ** 4);
    const yc = (p) => 0.035 * 4 * p * (1 - p);
    // верх: от передней кромки к задней
    for (let k = 0; k <= NC; k++) {
      const p = (1 - Math.cos((k / NC) * Math.PI)) / 2;
      pushPt(p, yc(p) + yt(p));
    }
    // низ: от задней кромки к передней (без повтора крайних точек)
    for (let k = NC - 1; k >= 1; k--) {
      const p = (1 - Math.cos((k / NC) * Math.PI)) / 2;
      pushPt(p, yc(p) - yt(p));
    }
    rings.push(ring);
  }
  const idx = [];
  const M = rings[0].length;
  for (let i = 0; i < NS; i++) {
    for (let k = 0; k < M; k++) {
      const a = rings[i][k];
      const b = rings[i][(k + 1) % M];
      const c = rings[i + 1][k];
      const d = rings[i + 1][(k + 1) % M];
      idx.push(a, c, b, b, c, d);
    }
  }
  // торцы: веер от центра сечения
  for (const [ring, flip] of [
    [rings[0], true],
    [rings[NS], false],
  ]) {
    let cx = 0;
    let cy = 0;
    let cz = 0;
    for (const vi of ring) {
      cx += positions[vi * 3];
      cy += positions[vi * 3 + 1];
      cz += positions[vi * 3 + 2];
    }
    const ci = positions.length / 3;
    positions.push(cx / ring.length, cy / ring.length, cz / ring.length);
    for (let k = 0; k < ring.length; k++) {
      const a = ring[k];
      const b = ring[(k + 1) % ring.length];
      if (flip) idx.push(ci, a, b);
      else idx.push(ci, b, a);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setIndex(idx);
  orientOutward(g);
  if (spin === 'cw') {
    // зеркало по Z меняет направление вращения; меняем обход треугольников
    g.applyMatrix4(new THREE.Matrix4().makeScale(1, 1, -1));
    const ix = g.index.array;
    for (let i = 0; i < ix.length; i += 3) [ix[i + 1], ix[i + 2]] = [ix[i + 2], ix[i + 1]];
  }
  return g;
}

/** Ориентирует обход замкнутой сетки так, чтобы объём был положительным (нормали наружу). */
function orientOutward(g) {
  if (signedVolume(g) < 0) {
    const ix = g.index.array;
    for (let i = 0; i < ix.length; i += 3) [ix[i + 1], ix[i + 2]] = [ix[i + 2], ix[i + 1]];
  }
}

function signedVolume(g, centroidOut) {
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
  for (let i = 0; i < n; i += 3) {
    a.fromBufferAttribute(p, ix ? ix[i] : i);
    b.fromBufferAttribute(p, ix ? ix[i + 1] : i + 1);
    c.fromBufferAttribute(p, ix ? ix[i + 2] : i + 2);
    const v = a.dot(new THREE.Vector3().crossVectors(b, c)) / 6;
    vol += v;
    cx += v * (a.x + b.x + c.x) / 4;
    cy += v * (a.y + b.y + c.y) / 4;
    cz += v * (a.z + b.z + c.z) / 4;
  }
  if (centroidOut) centroidOut.push(vol, cx, cy, cz);
  return vol;
}

function propGeometry(spin) {
  const parts = [];
  // ступица: невысокий купол
  parts.push(prep(lathe([[0, 0], [0.0115, 0], [0.0125, 0.002], [0.0125, 0.007], [0.0105, 0.0105], [0.006, 0.0125], [0, 0.013]], 40), null, 35));
  const blade = bladeGeometry(spin);
  for (const ang of [0, Math.PI]) {
    const m = new THREE.Matrix4().makeRotationY(ang).premultiply(new THREE.Matrix4().makeTranslation(0, 0.0062, 0));
    parts.push(prep(blade, m, 55));
  }
  return parts;
}

// ---------------------------------------------------------------- сборка частей
/** Мир частей: имя узла → { материал → [геометрии в координатах узла] } */
const parts = new Map();
function add(node, material, geom) {
  if (!parts.has(node)) parts.set(node, new Map());
  const m = parts.get(node);
  if (!m.has(material)) m.set(material, []);
  m.get(material).push(geom);
}

// Корпус
const bodyShape = squircleShape(D.bodyHalfW, D.bodyHalfWFront, D.bodyHalfL);
add('frame', 'frame', prep(extrudeUp(bodyShape, D.bodyDepth, D.bodyBevel, 0, 5), null, 35));
// Пояс-акцент по середине высоты корпуса
const belt = D.bodyBevel + 0.0016;
add('frame', 'accent', prep(extrudeUp(squircleShape(D.bodyHalfW + belt, D.bodyHalfWFront + belt, D.bodyHalfL + belt), 0.0045, 0, 0.0, 1), null, 35));
// Нижняя панель (чуть утоплена, тёмный металл не нужен — оставим раму; даёт ступеньку силуэта)
add('frame', 'frame', prep(extrudeUp(squircleShape(D.bodyHalfW - 0.012, D.bodyHalfWFront - 0.012, D.bodyHalfL - 0.02), 0.004, 0.004, -D.bodyDepth / 2 - D.bodyBevel - 0.002, 3), null, 35));

// Лучи, гондолы моторов, опоры
const up = v3(0, 1, 0);
for (const mo of MOTORS) {
  const mx = mo.sx * D.motorAxis;
  const mz = mo.sz * D.motorAxis;
  const dir = v3(mx, 0, mz).normalize();
  const rStart = 0.06;
  const rEnd = Math.hypot(mx, mz) - D.podR * 0.6;
  const len = rEnd - rStart;
  const mid = dir.clone().multiplyScalar((rStart + rEnd) / 2).setY(D.armY);
  const arm = new THREE.CylinderGeometry(D.armRTip, D.armRRoot, len, 36, 1, false);
  add('frame', 'frame', prep(arm, alongMatrix(dir, up, mid, v3(1, 1, D.armFlat)), 40));
  // гондола под мотор
  const pod = lathe(roundedCylProfile(D.podR, -D.podH / 2, D.podH / 2, 0.006, 0.004, 3));
  add('frame', 'frame', prep(pod, new THREE.Matrix4().makeTranslation(mx, D.armY, mz), 40));
  // опора: слегка наружу, с круглой «пяткой»
  const footTop = v3(mx, D.armY - D.podH / 2 + 0.002, mz);
  const footDir = v3(dir.x * 0.18, -1, dir.z * 0.18).normalize();
  const legLen = 0.034;
  const legMid = footTop.clone().addScaledVector(footDir, legLen / 2);
  add('frame', 'frame', prep(new THREE.CylinderGeometry(0.0105, 0.0068, legLen, 24, 1, true), alongMatrix(footDir.clone().negate(), dir, legMid), 40));
  const heel = footTop.clone().addScaledVector(footDir, legLen);
  add('frame', 'frame', prep(new THREE.SphereGeometry(0.0078, 16, 8), new THREE.Matrix4().makeTranslation(heel.x, heel.y, heel.z), 60));

  // Мотор (узел motor_XX в центре мотора на оси луча)
  const node = `motor_${mo.id}`;
  const y0 = D.podH / 2 - 0.002;
  add(node, 'metal_dark', prep(lathe(roundedCylProfile(0.0255, y0, y0 + 0.008, 0.001, 0.001, 2)), null, 40));
  add(node, 'metal_bell', prep(lathe(roundedCylProfile(0.0275, y0 + 0.008, D.hubY - 0.005, 0.0008, 0.0045, 5)), null, 40));
  add(node, 'accent', prep(lathe([[0.0272, y0 + 0.0115], [0.0283, y0 + 0.0115], [0.0283, y0 + 0.0145], [0.0272, y0 + 0.0145]], 48), null, 40));
  add(node, 'metal_bell', prep(lathe(roundedCylProfile(0.0065, D.hubY - 0.0055, D.hubY + 0.0005, 0.0005, 0.0015, 2), 32), null, 40));

  // Пропеллер (узел prop_XX — ось вращения = ось мотора, начало узла на высоте ступицы)
  for (const g of propGeometry(mo.spin)) add(`prop_${mo.id}`, 'prop', g);
}

// Аккумулятор: сверху, повторяет форму корпуса в плане, ближе к хвосту
const batt = { hwRear: 0.055, hwFront: 0.047, hl: 0.095, h: 0.022, z: -0.022, bevel: 0.007 };
const bodyTop = D.bodyDepth / 2 + D.bodyBevel;
const battY = bodyTop - 0.006 + batt.h / 2;
add('battery', 'battery', prep(extrudeUp(squircleShape(batt.hwRear - batt.bevel, batt.hwFront - batt.bevel, batt.hl - batt.bevel, 3.0, 64), batt.h - 2 * batt.bevel, batt.bevel, battY, 4).translate(0, 0, batt.z), null, 35));
// фиксатор аккумулятора — акцент (у переднего края)
add('battery', 'accent', prep(roundedBox(0.036, 0.005, 0.01, 0.004, 0.0018, v3(0, battY + batt.h / 2 + 0.0006, batt.z + batt.hl - 0.018)), null, 35));

// Подвес камеры: шея, ось крена, корпус камеры, объектив
const cam = { y: -0.052, z: 0.118 };
add('gimbal', 'frame', prep(new THREE.CylinderGeometry(0.0095, 0.0105, 0.022, 32), new THREE.Matrix4().makeTranslation(0, -0.034, cam.z - 0.004), 40));
add('gimbal', 'metal_dark', prep(new THREE.CylinderGeometry(0.0115, 0.0115, 0.054, 36), alongMatrix(v3(1, 0, 0), up, v3(0, cam.y, cam.z)), 40));
add('camera', 'frame', prep(roundedBox(0.044, 0.036, 0.04, 0.012, 0.006, v3(0, cam.y, cam.z + 0.004)), null, 35));
const lensZ = cam.z + 0.004 + 0.02;
add('camera', 'metal_dark', prep(lathe(roundedCylProfile(0.0128, 0, 0.0055, 0.0005, 0.0012, 2), 40), alongMatrix(v3(0, 0, 1), up, v3(0, cam.y, lensZ - 0.001)), 40));
add('camera', 'lens_glass', prep(lathe([[0, 0], [0.0098, 0], [0.0098, 0.0058], [0.006, 0.0068], [0, 0.007]], 40), alongMatrix(v3(0, 0, 1), up, v3(0, cam.y, lensZ - 0.0005)), 30));

// ---------------------------------------------------------------- геометрия узлов
function finalize(list) {
  const merged = mergeGeometries(list, false);
  return mergeVertices(merged, 1e-5);
}

/** Смещения узлов, в координатах которых заданы части (до центровки). */
const nodeOrigin = {
  frame: v3(0, 0, 0),
  battery: v3(0, 0, 0),
  gimbal: v3(0, cam.y, cam.z),
  camera: v3(0, 0, 0), // потомок gimbal
};
for (const mo of MOTORS) {
  nodeOrigin[`motor_${mo.id}`] = v3(mo.sx * D.motorAxis, D.armY, mo.sz * D.motorAxis);
  nodeOrigin[`prop_${mo.id}`] = v3(0, D.hubY, 0);
}
// части заданы: моторы — относительно центра мотора, пропеллер — относительно ступицы,
// подвес и камера — в координатах дрона; переводим подвес/камеру в локальные
const gimbalShift = new THREE.Matrix4().makeTranslation(0, -cam.y, -cam.z);

const geo = new Map();
for (const [node, byMat] of parts) {
  const out = [];
  for (const [mat, list] of byMat) {
    let g = finalize(list);
    if (node === 'gimbal' || node === 'camera') g.applyMatrix4(gimbalShift);
    const vol = signedVolume(g);
    if (vol <= 0) console.warn(`! ${node}/${mat}: объём ${vol.toExponential(2)} — грани вывернуты?`);
    out.push({ material: mat, geometry: g });
  }
  geo.set(node, out);
}

// ---------------------------------------------------------------- центр масс
function worldOffset(node) {
  if (node.startsWith('prop_')) return nodeOrigin[`motor_${node.slice(5)}`].clone().add(nodeOrigin[node]);
  if (node === 'camera') return nodeOrigin.gimbal.clone();
  return nodeOrigin[node].clone();
}
let V = 0;
const C = v3(0, 0, 0);
for (const [node, list] of geo) {
  const off = worldOffset(node);
  for (const { geometry } of list) {
    const acc = [];
    signedVolume(geometry, acc);
    const [vol, cx, cy, cz] = acc;
    V += vol;
    C.add(v3(cx + vol * off.x, cy + vol * off.y, cz + vol * off.z));
  }
}
C.divideScalar(V);
const centerShift = C.clone().negate();

// ---------------------------------------------------------------- якоря выносок (в координатах дрона до центровки)
const anchorFR = v3(-D.motorAxis, 0, D.motorAxis);
const diagFR = anchorFR.clone().normalize();
const anchors = {
  anchor_prop: anchorFR.clone().addScaledVector(diagFR, D.propR * 0.78).setY(D.hubY + 0.01),
  anchor_motor: v3(D.motorAxis, D.armY + D.hubY - 0.012, -D.motorAxis).addScaledVector(v3(1, 0, -1).normalize(), 0.028),
  anchor_frame: v3(-D.motorAxis, 0, -D.motorAxis).multiplyScalar(0.55).setY(D.armY + D.armRRoot * D.armFlat),
  anchor_battery: v3(0, battY + batt.h / 2, batt.z - 0.02),
  anchor_camera: v3(0, cam.y, lensZ + 0.007),
};

// ---------------------------------------------------------------- дерево узлов
const meshOf = (node) => geo.get(node) ?? [];
const t = (vec) => [vec.x, vec.y, vec.z].map((x) => Math.round(x * 1e6) / 1e6);
const root = {
  name: 'drone',
  extras: {
    temporary: true,
    units: '1 единица ≈ габарит по диагонали (кончик лопасти — кончик лопасти)',
    forward: '+Z',
    up: '+Y',
  },
  children: [
    { name: 'frame', translation: t(centerShift), mesh: meshOf('frame') },
    { name: 'battery', translation: t(centerShift), mesh: meshOf('battery') },
    {
      name: 'gimbal',
      translation: t(nodeOrigin.gimbal.clone().add(centerShift)),
      mesh: meshOf('gimbal'),
      children: [{ name: 'camera', mesh: meshOf('camera') }],
    },
    ...MOTORS.map((mo) => ({
      name: `motor_${mo.id}`,
      translation: t(nodeOrigin[`motor_${mo.id}`].clone().add(centerShift)),
      mesh: meshOf(`motor_${mo.id}`),
      meshKey: 'mesh_motor',
      children: [
        {
          name: `prop_${mo.id}`,
          translation: t(nodeOrigin[`prop_${mo.id}`]),
          extras: { spin: mo.spin, spinAxis: 'local +Y', note: 'направление при взгляде сверху' },
          mesh: meshOf(`prop_${mo.id}`),
          meshKey: `mesh_prop_${mo.spin}`,
        },
      ],
    })),
    ...Object.entries(anchors).map(([name, p]) => ({ name, translation: t(p.clone().add(centerShift)) })),
  ],
};

const glb = writeGlb(root, MATERIALS);
mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, glb);
console.log(`drone.glb: ${(glb.byteLength / 1024).toFixed(1)} КиБ → ${OUT}`);
console.log(`центр масс до центровки: [${t(C).join(', ')}], объём ${V.toFixed(6)}`);

// Процедурная временная модель БПЛА самолётного типа (VTOL-«квадроплан», двухбалочная схема)
// → assets/models/drone.glb
// Запуск: node scripts/model/build-vtol.mjs   (из корня рабочей копии)
//   ENV: OUT=путь к .glb, STATS=1 — треугольники по узлам
//
// Схема (решение руководителя R18): высокоплан с прямым крылом большого удлинения,
// фюзеляж-гондола, две хвостовые балки, 4 подъёмных мотора на балках (2 перед крылом, 2 за ним),
// толкающий винт в хвосте гондолы, оперение на балках. Гражданский облик, оригинальная форма.
//
// Оси (glTF): +Y вверх, +Z вперёд (нос), +X — левый борт аппарата (при виде спереди он справа на экране).
// Размах крыла (габарит по X) = 1.0 единица. Центр масс (однородная плотность замкнутых тел) — в начале.

import * as THREE from 'three';
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { writeGlb } from './glb-writer.mjs';
import {
  v3, deg, smooth, lerp, lin, prep, finalize, lathe, roundedCylProfile, ringProfile,
  alongMatrix, T, roundedBox, loft, signedVolume, tube, naca, airfoilStations, flipWinding,
} from './geom.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const OUT = resolve(process.env.OUT ?? resolve(here, '../../assets/models/drone.glb'));

// ================================================================ размеры (единица = размах крыла)
const W = {
  half: 0.5, // полуразмах
  yRoot: 0.04, // высота хорды крыла над осью фюзеляжа (высокоплан)
  zQC: 0.03, // положение четверти хорды
  cRoot: 0.088,
  cMid: 0.088, // постоянная хорда центроплана до балок
  cTip: 0.051,
  xBreak: 0.17, // излом (балки)
  xTipStart: 0.468, // начало законцовки
  dihedral: deg(2.2),
  tRoot: 0.145,
  tTip: 0.11,
  camber: 0.028,
  twistRoot: deg(2.0),
  twistTip: deg(-0.5),
  ail0: 0.285, // элерон: от
  ail1: 0.448, // до
  ailHinge: 0.74, // доля хорды оси элерона
};
const BOOM = { x: 0.17, r: 0.0102, zFront: 0.252, zBack: -0.402 };
const LIFT = { zF: 0.222, zR: -0.2, propR: 0.094, spin: { FL: 'cw', FR: 'ccw', RL: 'ccw', RR: 'cw' } };
const FUS = { zn: 0.248, zt: -0.168, A: 0.031, Btop: 0.032, Bbot: 0.039, rt: 0.0158, n: 2.5 };
const PUSH = { r: 0.064, y: 0.012 };

// ================================================================ материалы (sRGB → линейные)
const MATERIALS = [
  { name: 'body', baseColor: [...lin('#eef0f1'), 1], metallic: 0, roughness: 0.38 },
  { name: 'body_grey', baseColor: [...lin('#c4c9ce'), 1], metallic: 0, roughness: 0.45 },
  { name: 'panel_line', baseColor: [...lin('#6f767d'), 1], metallic: 0, roughness: 0.6 },
  { name: 'carbon', baseColor: [...lin('#24272c'), 1], metallic: 0.25, roughness: 0.42 },
  { name: 'metal_dark', baseColor: [...lin('#41464d'), 1], metallic: 1, roughness: 0.42 },
  { name: 'metal_bell', baseColor: [...lin('#aeb3b9'), 1], metallic: 1, roughness: 0.3 },
  { name: 'black_matte', baseColor: [...lin('#202226'), 1], metallic: 0, roughness: 0.62 },
  { name: 'prop', baseColor: [...lin('#1c1f23'), 1], metallic: 0, roughness: 0.5 },
  { name: 'lens_glass', baseColor: [...lin('#05070b'), 1], metallic: 0, roughness: 0.03 },
  { name: 'lens_coating', baseColor: [...lin('#3a5b8c'), 1], metallic: 0.85, roughness: 0.12 },
  { name: 'wire_red', baseColor: [...lin('#c8281f'), 1], metallic: 0, roughness: 0.45 },
  { name: 'wire_black', baseColor: [...lin('#18191b'), 1], metallic: 0, roughness: 0.5 },
  { name: 'wire_yellow', baseColor: [...lin('#e2b21a'), 1], metallic: 0, roughness: 0.45 },
  { name: 'connector', baseColor: [...lin('#d9a72a'), 1], metallic: 0, roughness: 0.55 },
  // Акцент: нейтральный. Цвет задаёт концептолог токеном в сцене по имени материала.
  { name: 'accent', baseColor: [...lin('#b9bec4'), 1], metallic: 0, roughness: 0.4 },
];

// ================================================================ части: узел → материал → [геометрии в координатах модели]
const parts = new Map();
const solid = new Set(); // узлы/материалы, учитываемые в центре масс (замкнутые тела)
function add(node, material, geom, { crease = 35, matrix = null, mass = true } = {}) {
  if (!parts.has(node)) parts.set(node, new Map());
  const m = parts.get(node);
  if (!m.has(material)) m.set(material, []);
  m.get(material).push(prep(geom, matrix, crease));
  if (mass) solid.add(`${node}/${material}`);
}

// ================================================================ крыло
function chordAt(ax) {
  if (ax <= W.xBreak) return W.cMid;
  const t = Math.min(1, (ax - W.xBreak) / (W.xTipStart - W.xBreak));
  return lerp(W.cMid, W.cTip, t);
}
function wingStation(ax) {
  const s = Math.min(1, ax / W.half);
  const c = chordAt(Math.min(ax, W.xTipStart));
  return {
    c,
    zLE: W.zQC + 0.25 * c,
    y0: W.yRoot + ax * Math.tan(W.dihedral),
    t: lerp(W.tRoot, W.tTip, s),
    twist: lerp(W.twistRoot, W.twistTip, s * s),
  };
}
/** Точка поверхности крыла: x (со знаком), доля хорды p, side +1 верх / −1 низ; st — станция (можно подменить для законцовки). */
function wingPoint(x, p, side, st = wingStation(Math.abs(x))) {
  const { yt, yc } = naca(p, st.t, W.camber, 0.4);
  const zc = st.zLE - p * st.c;
  const yy = (yc + side * yt) * st.c;
  const zq = st.zLE - 0.25 * st.c;
  const dz = zc - zq;
  const ca = Math.cos(st.twist);
  const sa = Math.sin(st.twist);
  return v3(x, st.y0 + dz * sa + yy * ca, zq + dz * ca - yy * sa);
}
function wingRing(x, p0, p1, st) {
  return airfoilStations(p0, p1, 19).map(({ p, side }) => wingPoint(x, p, side, st));
}
function spanSamples(a, b, n, ease = 0) {
  const out = [];
  for (let i = 0; i <= n; i++) {
    let t = i / n;
    if (ease) t = (1 - Math.cos(t * Math.PI)) / 2;
    out.push(lerp(a, b, t));
  }
  return out;
}
// центроплан + внутренние части до элеронов: от −ail0 до +ail0, полная хорда
add('wing', 'body', loft(spanSamples(-W.ail0, W.ail0, 32).map((x) => wingRing(x, 0, 1))), { crease: 30 });
for (const sgn of [1, -1]) {
  const side = sgn > 0 ? 'L' : 'R';
  // часть крыла перед элероном (доля хорды 0…ailHinge−зазор), торец плоский
  const xs = spanSamples(W.ail0, W.ail1, 18).map((x) => x * sgn);
  add('wing', 'body', loft(xs.map((x) => wingRing(x, 0, W.ailHinge - 0.006))), { crease: 30 });
  // часть за элероном до законцовки
  add('wing', 'body', loft(spanSamples(W.ail1, W.xTipStart, 4).map((x) => wingRing(x * sgn, 0, 1))), { crease: 30 });
  // законцовка (accent): хорда эллиптически сужается, передняя кромка уходит назад, конец приподнят
  const tipRings = [];
  const NT = 14;
  for (let i = 0; i <= NT; i++) {
    const u = i / NT;
    const ax = lerp(W.xTipStart, W.half, Math.sin((u * Math.PI) / 2));
    const st0 = wingStation(W.xTipStart);
    const k = Math.sqrt(Math.max(0.02, 1 - u * u)); // эллипс
    const c = st0.c * lerp(1, 0.38, 1 - k) * (u > 0.999 ? 0.9 : 1);
    const zTE = st0.zLE - st0.c; // задняя кромка почти прямая
    const st = {
      c,
      zLE: zTE + c + 0.004 * u,
      y0: wingStation(ax).y0 + 0.011 * u * u,
      t: st0.t * lerp(1, 0.35, u * u),
      twist: st0.twist,
    };
    tipRings.push(wingRing(ax * sgn, 0, 1, st));
  }
  add('wing', 'accent', loft(tipRings), { crease: 30 });
  // элерон: отдельный узел, ось — по линии шарнира
  const ailRings = spanSamples(W.ail0 + 0.002, W.ail1 - 0.002, 16).map((x) => wingRing(x * sgn, W.ailHinge + 0.004, 1));
  add(`aileron_${side}`, 'body', loft(ailRings), { crease: 30 });
}
// полоса-акцент на верхней поверхности центроплана (узкая лента вдоль размаха, чуть над обшивкой)
{
  const rings = [];
  for (const x of spanSamples(-0.24, 0.24, 30)) {
    const ring = [];
    const N = 6;
    for (let k = 0; k <= N; k++) {
      const p = lerp(0.1, 0.16, k / N);
      ring.push(wingPoint(x, p, 1).add(v3(0, 0.00035, 0)));
    }
    for (let k = N; k >= 0; k--) {
      const p = lerp(0.1, 0.16, k / N);
      ring.push(wingPoint(x, p, 1).add(v3(0, -0.0012, 0)));
    }
    rings.push(ring);
  }
  add('wing', 'accent', loft(rings), { crease: 40, mass: false });
}

// ================================================================ фюзеляж-гондола
function fusSection(z) {
  const u = (FUS.zn - z) / (FUS.zn - FUS.zt); // 0 нос … 1 хвост
  const nose = u < 0.36 ? Math.pow(Math.max(0, 1 - (1 - u / 0.36) ** 2), 0.62) : 1;
  const s = smooth(0.5, 1, u);
  const tail = Math.pow(Math.cos((s * Math.PI) / 2), 1.15);
  const hump = 0.013 * smooth(-0.085, -0.02, z) * (1 - smooth(0.035, 0.1, z)); // наплыв под крыло
  const a = Math.max(0.0005, FUS.rt + (FUS.A * nose - FUS.rt) * tail - (1 - tail) * 0);
  const mixT = (big) => Math.max(0.0005, lerp(FUS.rt, big * nose, tail));
  return {
    u,
    a: Math.max(a, 0.0005),
    bTop: mixT(FUS.Btop + hump),
    bBot: mixT(FUS.Bbot * lerp(1, 0.86, smooth(0.0, 0.25, 1 - u))),
    yc: lerp(-0.004, PUSH.y, smooth(0.45, 1, u)) + 0.003 * (1 - smooth(0, 0.2, u)),
    n: lerp(2.2, FUS.n, smooth(0, 0.25, u)),
  };
}
function fusPoint(z, th, out = 0) {
  const s = fusSection(z);
  const c = Math.cos(th);
  const sn = Math.sin(th);
  const e = 2 / s.n;
  const x = (s.a + out) * Math.sign(c) * Math.abs(c) ** e;
  const b = (sn >= 0 ? s.bTop : s.bBot) + out;
  return v3(x, s.yc + b * Math.sign(sn) * Math.abs(sn) ** e, z);
}
/** Высота верхней/нижней поверхности фюзеляжа над точкой x (|x| < a). */
function fusY(z, x, top = true) {
  const s = fusSection(z);
  const q = Math.min(0.999, Math.abs(x) / s.a);
  const yy = Math.pow(1 - q ** s.n, 1 / s.n);
  return s.yc + (top ? s.bTop : -s.bBot) * yy;
}
{
  const NZ = 72;
  const NA = 72;
  const rings = [];
  for (let i = 0; i <= NZ; i++) {
    const t = i / NZ;
    const tt = t < 0.5 ? 0.5 * Math.pow(2 * t, 1.6) : 1 - 0.5 * Math.pow(2 * (1 - t), 1.25);
    const z = lerp(FUS.zn - 0.0008, FUS.zt, tt);
    const ring = [];
    for (let k = 0; k < NA; k++) ring.push(fusPoint(z, (k / NA) * Math.PI * 2));
    rings.push(ring);
  }
  add('fuselage', 'body', loft(rings), { crease: 50 });
}
// линии стыков панелей (узкие тёмные полосы, наполовину утоплены в обшивку)
function surfaceLine(points, r = 0.00062, closed = false) {
  const curve = new THREE.CatmullRomCurve3(points, closed, 'centripetal');
  const g = tube(curve, r, Math.max(16, points.length * 2), 4, closed);
  add('fuselage', 'panel_line', g, { crease: 70, mass: false });
}
{
  // шов носового обтекателя
  for (const z of [0.172, -0.128]) {
    const pts = [];
    for (let k = 0; k < 64; k++) pts.push(fusPoint(z, (k / 64) * Math.PI * 2, 0.0001));
    surfaceLine(pts, 0.0006, true);
  }
  // люк сверху перед крылом (скруглённый прямоугольник по поверхности)
  const hatch = (z0, z1, hx, rr) => {
    const pts = [];
    const N = 10;
    const corner = (cz, cx, a0) => {
      for (let i = 0; i <= N; i++) {
        const a = a0 + (i / N) * (Math.PI / 2);
        const z = cz + Math.cos(a) * rr;
        const x = cx + Math.sin(a) * rr;
        pts.push(v3(x, fusY(z, x, true) + 0.0001, z));
      }
    };
    corner(z0 - rr, hx - rr, 0);
    corner(z1 + rr, hx - rr, Math.PI / 2);
    corner(z1 + rr, -hx + rr, Math.PI);
    corner(z0 - rr, -hx + rr, Math.PI * 1.5);
    surfaceLine(pts, 0.00058, true);
    return [v3(hx - rr * 0.8, 0, z0 - rr * 0.8), v3(-hx + rr * 0.8, 0, z0 - rr * 0.8), v3(hx - rr * 0.8, 0, z1 + rr * 0.8), v3(-hx + rr * 0.8, 0, z1 + rr * 0.8)];
  };
  const screwsTop = hatch(0.158, 0.088, 0.024, 0.006);
  // боковые лючки (обслуживание), по обоим бортам
  for (const sgn of [1, -1]) {
    const pts = [];
    const N = 8;
    const rr = 0.005;
    const z0 = -0.012;
    const z1 = -0.092;
    const y0 = -0.018;
    const y1 = 0.012;
    const P = (z, y) => {
      // x на боковой поверхности при высоте y
      const s = fusSection(z);
      const b = y > s.yc ? s.bTop : s.bBot;
      const q = Math.min(0.999, Math.abs(y - s.yc) / b);
      return v3(sgn * (s.a * Math.pow(1 - q ** s.n, 1 / s.n) + 0.0001), y, z);
    };
    const corner = (cz, cy, a0) => {
      for (let i = 0; i <= N; i++) {
        const a = a0 + (i / N) * (Math.PI / 2);
        pts.push(P(cz + Math.cos(a) * rr, cy + Math.sin(a) * rr));
      }
    };
    corner(z0 - rr, y1 - rr, 0);
    corner(z1 + rr, y1 - rr, Math.PI / 2);
    corner(z1 + rr, y0 + rr, Math.PI);
    corner(z0 - rr, y0 + rr, Math.PI * 1.5);
    surfaceLine(pts, 0.00055, true);
    for (const [cz, cy] of [
      [z0 - 0.003, y1 - 0.003],
      [z1 + 0.003, y1 - 0.003],
      [z0 - 0.003, y0 + 0.003],
      [z1 + 0.003, y0 + 0.003],
    ]) {
      const p = P(cz, cy);
      add('fuselage', 'metal_bell', lathe(roundedCylProfile(0.0014, -0.0004, 0.0005, 0.0001, 0.0004, 2), 12), {
        matrix: alongMatrix(v3(sgn, 0, 0), v3(0, 1, 0), p),
        mass: false,
      });
    }
  }
  for (const s of screwsTop) {
    const y = fusY(s.z, s.x, true);
    add('fuselage', 'metal_bell', lathe(roundedCylProfile(0.0014, -0.0004, 0.0005, 0.0001, 0.0004, 2), 12), { matrix: T(s.x, y, s.z), mass: false });
  }
}

// ================================================================ пилоны балок и балки
const yBoom = (() => {
  // балка подвешена под крылом: зазор под нижней поверхностью
  const low = Math.min(...[0.2, 0.3, 0.4, 0.5].map((p) => wingPoint(BOOM.x, p, -1).y));
  return low - 0.0145;
})();
for (const sgn of [1, -1]) {
  const bx = BOOM.x * sgn;
  const side = sgn > 0 ? 'L' : 'R';
  // пилон: вертикальный обтекатель с симметричным профилем, от оси балки до хорды крыла
  const rings = [];
  const st = wingStation(BOOM.x);
  const pc = 0.074;
  const pz = st.zLE - 0.006;
  for (const y of spanSamples(yBoom, st.y0, 8)) {
    const ring = airfoilStations(0, 1, 16).map(({ p, side: sd }) => {
      const { yt } = naca(p, 0.26);
      return v3(bx + sd * yt * pc, y, pz - p * pc);
    });
    rings.push(ring);
  }
  add(`boom_${side}`, 'body', loft(rings), { crease: 30 });
  // балка: углепластиковая труба с белыми обтекателями-наконечниками
  const L = BOOM.zFront - BOOM.zBack;
  const tubeG = lathe([[0, 0], [BOOM.r, 0], [BOOM.r, L - 0.03], [0, L - 0.03]], 40);
  add(`boom_${side}`, 'carbon', tubeG, { matrix: alongMatrix(v3(0, 0, 1), v3(0, 1, 0), v3(bx, yBoom, BOOM.zBack + 0.004)), crease: 40 });
  // носовой обтекатель балки
  const cone = [];
  for (let i = 0; i <= 14; i++) {
    const t = i / 14;
    cone.push([BOOM.r * 1.01 * Math.pow(Math.max(0, 1 - t * t), 0.7), 0.024 * t]);
  }
  cone.unshift([0, -0.004]);
  cone.splice(1, 0, [BOOM.r * 1.01, -0.004]);
  add(`boom_${side}`, 'body', lathe(cone, 40), { matrix: alongMatrix(v3(0, 0, 1), v3(0, 1, 0), v3(bx, yBoom, BOOM.zFront - 0.024)), crease: 40 });
  // законцовка балки сзади (под оперение)
  add(`boom_${side}`, 'body', lathe([[0, -0.002], [BOOM.r * 1.04, -0.002], [BOOM.r * 1.04, 0.026], [BOOM.r * 0.7, 0.036], [0, 0.04]], 40), {
    matrix: alongMatrix(v3(0, 0, -1), v3(0, 1, 0), v3(bx, yBoom, BOOM.zBack + 0.03)),
    crease: 40,
  });
}

// ================================================================ подъёмные моторы, винты
const MOTOR_ORIGIN = {};
for (const [id, sx, z] of [
  ['FL', 1, LIFT.zF],
  ['FR', -1, LIFT.zF],
  ['RL', 1, LIFT.zR],
  ['RR', -1, LIFT.zR],
]) MOTOR_ORIGIN[id] = v3(BOOM.x * sx, yBoom, z);

const M = { clampH: 0.027, clampW: 0.027, clampL: 0.03, plateY: 0.0145, plateR: 0.021, baseH: 0.004, bellR: 0.0168, bellH: 0.0165 };
M.hubY = M.plateY + 0.003 + M.baseH + M.bellH + 0.004;
{
  // хомут на балке + площадка мотора + статор/колокол (в координатах мотора, ось +Y)
  add('mesh_lift_motor', 'metal_dark', roundedBox(M.clampW, M.clampH, M.clampL, 0.008, 0.0025), { crease: 35 });
  add('mesh_lift_motor', 'metal_dark', lathe(roundedCylProfile(M.plateR, M.plateY - 0.002, M.plateY + 0.003, 0.0006, 0.0008, 2), 48));
  // винты крепления площадки (4) и стяжные винты хомута (2 с каждой стороны)
  for (let i = 0; i < 4; i++) {
    const a = Math.PI / 4 + (i * Math.PI) / 2;
    const px = Math.cos(a) * 0.0188;
    const pz = Math.sin(a) * 0.0188;
    add('mesh_lift_motor', 'metal_bell', lathe([[0, 0], [0.0021, 0], [0.0021, 0.0008], [0.0016, 0.0016], [0, 0.0018]], 16), { matrix: T(px, M.plateY + 0.003, pz), crease: 50 });
    add('mesh_lift_motor', 'black_matte', lathe([[0, 0], [0.0009, 0], [0.0009, 0.0019], [0, 0.0019]], 6), { matrix: T(px, M.plateY + 0.0032, pz), crease: 20 });
  }
  for (const sx of [1, -1]) {
    for (const zz of [-0.008, 0.008]) {
      add('mesh_lift_motor', 'metal_bell', lathe([[0, 0], [0.0022, 0], [0.0022, 0.0012], [0.0017, 0.0019], [0, 0.002]], 16), {
        matrix: alongMatrix(v3(sx, 0, 0), v3(0, 1, 0), v3((sx * M.clampW) / 2 - sx * 0.0003, 0.004, zz)),
        crease: 50,
      });
    }
  }
  const y0 = M.plateY + 0.003;
  add('mesh_lift_motor', 'metal_dark', lathe(roundedCylProfile(0.0155, y0, y0 + M.baseH, 0.0004, 0.0006, 2), 48));
  // колокол: рёбра охлаждения как чередование радиусов
  const bell = [[0, y0 + M.baseH + 0.0006]];
  const yb0 = y0 + M.baseH + 0.0006;
  const yb1 = yb0 + M.bellH;
  bell.push([M.bellR - 0.0006, yb0], [M.bellR, yb0 + 0.0008]);
  for (let i = 0; i < 2; i++) {
    const yy = lerp(yb0 + 0.004, yb1 - 0.0065, i);
    bell.push([M.bellR, yy], [M.bellR - 0.0007, yy + 0.0006], [M.bellR - 0.0007, yy + 0.0014], [M.bellR, yy + 0.002]);
  }
  bell.push([M.bellR, yb1 - 0.0025], [M.bellR - 0.0022, yb1], [0.006, yb1], [0, yb1 + 0.0003]);
  add('mesh_lift_motor', 'metal_bell', lathe(bell, 44), { crease: 40 });
  add('mesh_lift_motor', 'accent', lathe(ringProfile(M.bellR - 0.0001, M.bellR + 0.0004, yb0 + 0.0012, yb0 + 0.0038, 0.0002, 1), 44), { crease: 50, mass: false });
  // адаптер винта
  add('mesh_lift_motor', 'metal_bell', lathe(roundedCylProfile(0.0045, yb1, M.hubY - 0.0035, 0.0002, 0.0006, 2), 24), { crease: 40 });
}

/** Лопасть вдоль +X, ось вращения +Y. spin 'ccw' при взгляде сверху → передняя кромка к −Z. */
function bladeGeometry(R, spin, { rootR = 0.006, pitch = R * 0.9, cMax = R * 0.2, cRoot = R * 0.075 } = {}) {
  const NS = 22;
  const NC = 9;
  const rings = [];
  for (let i = 0; i <= NS; i++) {
    const u = i / NS;
    const s = 1 - (1 - u) ** 1.5;
    const r = rootR + (R - rootR) * s;
    const ss = (r - rootR) / (R - rootR);
    let c = cRoot + (cMax - cRoot) * smooth(0, 0.3, ss);
    c *= 1 - 0.32 * smooth(0.35, 0.9, ss);
    if (ss > 0.8) c *= Math.sqrt(Math.max(0, 1 - ((ss - 0.8) / 0.2) ** 2));
    c = Math.max(c, R * 0.008);
    const theta = Math.min(deg(30), Math.atan(pitch / (2 * Math.PI * Math.max(r, R * 0.12))));
    const tRel = 0.12 - 0.05 * ss;
    const sweep = 0.12 * ss * ss;
    const chordDir = v3(0, -Math.sin(theta), Math.cos(theta));
    const normal = v3(0, Math.cos(theta), Math.sin(theta));
    const ring = [];
    const pt = (p, yy) => v3(r, 0.04 * R * ss * ss, 0).addScaledVector(chordDir, (p - 0.3) * c + sweep * cMax * 0.2).addScaledVector(normal, yy * c);
    const yt = (p) => naca(p, tRel).yt;
    const yc = (p) => 0.035 * 4 * p * (1 - p);
    for (let k = 0; k <= NC; k++) {
      const p = (1 - Math.cos((k / NC) * Math.PI)) / 2;
      ring.push(pt(p, yc(p) + yt(p)));
    }
    for (let k = NC - 1; k >= 1; k--) {
      const p = (1 - Math.cos((k / NC) * Math.PI)) / 2;
      ring.push(pt(p, yc(p) - yt(p)));
    }
    rings.push(ring);
  }
  const g = loft(rings);
  if (spin === 'cw') {
    g.applyMatrix4(new THREE.Matrix4().makeScale(1, 1, -1));
    flipWinding(g);
  }
  return g;
}
function propParts(node, R, spin, hubR, axisMatrix = null) {
  const hub = lathe([[0, -0.0022], [hubR, -0.0022], [hubR * 1.05, 0], [hubR * 1.05, 0.0035], [hubR * 0.8, 0.0058], [hubR * 0.35, 0.0068], [0, 0.007]], 40);
  add(node, 'prop', hub, { crease: 35, matrix: axisMatrix });
  const blade = bladeGeometry(R, spin, { rootR: hubR * 0.7 });
  for (const ang of [0, Math.PI]) {
    const m = new THREE.Matrix4().makeRotationY(ang).premultiply(T(0, 0.0012, 0));
    if (axisMatrix) m.premultiply(axisMatrix);
    add(node, 'prop', blade, { crease: 55, matrix: m });
  }
  // метка-акцент на законцовках лопастей (видна при вращении кольцом)
  return null;
}
propParts('mesh_lift_prop_cw', LIFT.propR, 'cw', 0.0075);
propParts('mesh_lift_prop_ccw', LIFT.propR, 'ccw', 0.0075);

// ================================================================ толкающий мотор и винт (ось +Z, винт сзади)
const PUSH_Z = FUS.zt - 0.002;
{
  // мотораму-кольцо и мотор (в координатах узла pusher_motor: начало на оси у торца гондолы, ось −Z назад)
  const axisBack = alongMatrix(v3(0, 0, -1), v3(0, 1, 0), v3(0, 0, 0));
  add('pusher_motor', 'metal_dark', lathe(roundedCylProfile(FUS.rt * 0.98, -0.001, 0.004, 0.0004, 0.0006, 2), 48), { matrix: axisBack });
  const bell = [[0, 0.004], [0.0158, 0.004], [0.0162, 0.005]];
  for (let i = 0; i < 4; i++) {
    const yy = 0.006 + i * 0.0026;
    bell.push([0.0162, yy], [0.0155, yy + 0.0007], [0.0155, yy + 0.0014], [0.0162, yy + 0.002]);
  }
  bell.push([0.0162, 0.0175], [0.014, 0.0195], [0.005, 0.0198], [0, 0.0199]);
  add('pusher_motor', 'metal_bell', lathe(bell, 44), { matrix: axisBack, crease: 40 });
  for (let i = 0; i < 4; i++) {
    const a = Math.PI / 4 + (i * Math.PI) / 2;
    add('pusher_motor', 'metal_bell', lathe([[0, 0], [0.0016, 0], [0.0016, 0.0007], [0.0012, 0.0013], [0, 0.0014]], 12), {
      matrix: alongMatrix(v3(0, 0, -1), v3(0, 1, 0), v3(Math.cos(a) * 0.0128, Math.sin(a) * 0.0128, -0.004)),
      crease: 50,
    });
  }
}
{
  // винт: в локальных координатах лопасти вдоль X, ось Y → поворачиваем ось на −Z (поток назад)
  const axis = new THREE.Matrix4().makeRotationX(-Math.PI / 2); // +Y → −Z
  propParts('pusher_prop', PUSH.r, 'ccw', 0.0085, axis);
  // кок винта
  const spinner = [];
  for (let i = 0; i <= 12; i++) {
    const t = i / 12;
    spinner.push([0.0105 * Math.cos((t * Math.PI) / 2) ** 0.8, 0.002 + 0.022 * Math.sin((t * Math.PI) / 2)]);
  }
  spinner.unshift([0, 0.002]);
  add('pusher_prop', 'body', lathe(spinner, 40), { matrix: axis, crease: 40 });
}

// ================================================================ хвостовое оперение (H: стабилизатор между балками + кили на балках)
// Перевёрнутое V тоже пробовали: снизу (а сайт видит дрон в небе снизу) оно читается как пластина, H — как самолёт.
const TAIL_Z = BOOM.zBack + 0.074; // передняя кромка стабилизатора
/**
 * Лофт тонкой несущей поверхности по станциям { le: точка передней кромки, c: хорда, t: отн. толщина }.
 * Хорда идёт по −Z, толщина — по normal. p0..p1 — участок хорды (для отделения рулей).
 */
function surfaceLoft(stations, normal, p0 = 0, p1 = 1, n = 12) {
  const rings = stations.map(({ le, c, t }) =>
    airfoilStations(p0, p1, n).map(({ p, side }) => {
      const { yt } = naca(p, t);
      return v3(le.x, le.y, le.z - p * c).addScaledVector(normal, side * yt * c);
    }),
  );
  return loft(rings);
}
const tailNodes = [];
{
  const yS = yBoom + 0.003; // стабилизатор на балках
  const cS = 0.064;
  const stab = (x) => ({ le: v3(x, yS, TAIL_Z), c: cS, t: 0.1 });
  // киль: станции снизу вверх, с наклоном передней кромки и скруглённой верхушкой
  const finSt = (y) => {
    const h = y - yBoom;
    const top = 0.078;
    const bot = -0.03;
    let c;
    let zLE;
    if (h >= 0) {
      c = lerp(0.086, 0.05, h / top);
      zLE = TAIL_Z + 0.016 - 0.42 * h;
    } else {
      c = lerp(0.086, 0.052, h / bot);
      zLE = TAIL_Z + 0.016 + 0.3 * h; // h < 0 → назад
    }
    return { le: v3(0, y, zLE), c, t: 0.095, zTE: zLE - c };
  };
  const tipRings = (y0, dir, len, n) => {
    // скругление законцовки: хорда сужается к задней кромке по эллипсу, толщина — тоже
    const out = [];
    const s0 = finSt(y0);
    for (let i = 1; i <= n; i++) {
      const u = i / n;
      const k = Math.sqrt(Math.max(0, 1 - u * u));
      const c = s0.c * lerp(0.3, 1, k);
      out.push({ le: v3(0, y0 + dir * len * Math.sin((u * Math.PI) / 2), s0.zTE + c), c, t: s0.t * lerp(0.4, 1, k) });
    }
    return out;
  };
  for (const sgn of [1, -1]) {
    const side = sgn > 0 ? 'L' : 'R';
    const bx = BOOM.x * sgn;
    const ex0 = 0.012 * sgn;
    const ex1 = (BOOM.x - 0.014) * sgn;
    // половина стабилизатора (от оси до балки)
    add(`tail_${side}`, 'body', surfaceLoft([stab(0), stab(ex0)], v3(0, 1, 0)), { crease: 30 });
    add(`tail_${side}`, 'body', surfaceLoft(spanSamples(ex0, ex1, 6).map(stab), v3(0, 1, 0), 0, 0.68), { crease: 30 });
    add(`tail_${side}`, 'body', surfaceLoft([stab(ex1), stab(bx)], v3(0, 1, 0)), { crease: 30 });
    const elevator = surfaceLoft(spanSamples(ex0 + 0.0015 * sgn, ex1 - 0.0015 * sgn, 6).map(stab), v3(0, 1, 0), 0.695, 1);
    add(`elevator_${side}`, 'body', elevator, { crease: 30 });
    // киль (accent): нижняя часть, корень, верхняя часть до руля, руль, скругления
    const fin = (y) => {
      const st = finSt(y);
      st.le.x = bx;
      return st;
    };
    const tipT = tipRings(yBoom + 0.078, 1, 0.006, 5).map((st) => ({ ...st, le: st.le.setX(bx) }));
    const tipB = tipRings(yBoom - 0.03, -1, 0.005, 4).map((st) => ({ ...st, le: st.le.setX(bx) })).reverse();
    const yR0 = yBoom + 0.016;
    const yR1 = yBoom + 0.07;
    add(`tail_${side}`, 'accent', surfaceLoft([...tipB, ...spanSamples(yBoom - 0.03, yR0, 8).map(fin)], v3(1, 0, 0)), { crease: 30 });
    add(`tail_${side}`, 'accent', surfaceLoft(spanSamples(yR0, yR1, 10).map(fin), v3(1, 0, 0), 0, 0.66), { crease: 30 });
    add(`tail_${side}`, 'accent', surfaceLoft([...spanSamples(yR1, yBoom + 0.078, 3).map(fin), ...tipT], v3(1, 0, 0)), { crease: 30 });
    add(`rudder_${side}`, 'accent', surfaceLoft(spanSamples(yR0 + 0.0015, yR1 - 0.0015, 10).map(fin), v3(1, 0, 0), 0.675, 1), { crease: 30 });
    const hinge = (st, p) => v3(st.le.x, st.le.y, st.le.z - p * st.c);
    tailNodes.push({
      side,
      surfaces: [
        { name: `elevator_${side}`, h0: hinge(stab(ex0), 0.69), h1: hinge(stab(ex1), 0.69) },
        { name: `rudder_${side}`, h0: hinge(fin(yR0), 0.67), h1: hinge(fin(yR1), 0.67) },
      ],
    });
  }
}

// ================================================================ подвес камеры (шар под носом)
const GIM = (() => {
  const z = 0.168;
  const bottom = fusY(z, 0, false);
  return { z, mountY: bottom, ballR: 0.0255, ballY: bottom - 0.0075 - 0.0255 };
})();
{
  // узел gimbal: начало на оси поворота (вертикаль через центр шара); детали в координатах модели, сдвиг — ниже
  const { z, mountY, ballR, ballY } = GIM;
  // фланец крепления к фюзеляжу и поворотное кольцо
  add('gimbal', 'black_matte', lathe(roundedCylProfile(0.018, mountY - 0.0035, mountY + 0.006, 0.0008, 0.0002, 3), 48), { matrix: T(0, 0, z) });
  add('gimbal', 'metal_dark', lathe(roundedCylProfile(0.0145, mountY - 0.0065, mountY - 0.0033, 0.0006, 0.0006, 2), 48), { matrix: T(0, 0, z) });
  // вилка: перемычка и два плеча
  const armX = ballR + 0.0032;
  const armTop = mountY - 0.0065;
  add('gimbal', 'black_matte', roundedBox(2 * armX + 0.006, 0.0045, 0.016, 0.004, 0.0012), { matrix: T(0, armTop - 0.0022, z) });
  for (const sx of [1, -1]) {
    const h = armTop - ballY + 0.006;
    add('gimbal', 'black_matte', roundedBox(0.0042, h, 0.015, 0.0035, 0.0012), { matrix: T(sx * armX, armTop - h / 2, z) });
    // крышка оси тангажа
    add('gimbal', 'metal_dark', lathe(roundedCylProfile(0.0062, 0, 0.0024, 0.0003, 0.0007, 2), 32), {
      matrix: alongMatrix(v3(sx, 0, 0), v3(0, 1, 0), v3(sx * (armX + 0.0019), ballY, z)),
    });
  }
  // шар камеры (узел camera, начало в центре шара)
  add('camera', 'black_matte', new THREE.SphereGeometry(ballR, 56, 32), { matrix: T(0, ballY, z), crease: 60 });
  // пояс шара (шов корпуса)
  add('camera', 'metal_dark', lathe(ringProfile(ballR - 0.0006, ballR + 0.0006, -0.0012, 0.0012, 0.0002, 2), 64), {
    matrix: alongMatrix(v3(1, 0, 0), v3(0, 1, 0), v3(0, ballY, z)),
    crease: 50,
  });
  // объектив вперёд (+Z): посадочное кольцо, рифлёное кольцо фокуса, бленда, стекло
  const fw = (zz) => alongMatrix(v3(0, 0, 1), v3(0, 1, 0), v3(0, ballY - 0.002, z + zz));
  add('camera', 'metal_dark', lathe(roundedCylProfile(0.0142, 0.016, 0.0275, 0.0004, 0.0008, 2), 64), { matrix: fw(0) });
  // рифление: кольцо с продольными рёбрами
  {
    const N = 48;
    const rings = [];
    for (const yy of [0.0205, 0.0212, 0.0248, 0.0255]) {
      const ring = [];
      for (let k = 0; k < N * 2; k++) {
        const a = (k / (N * 2)) * Math.PI * 2;
        const edge = yy === 0.0205 || yy === 0.0255;
        const r = edge ? 0.0143 : k % 2 ? 0.0151 : 0.0146;
        ring.push(v3(Math.cos(a) * r, yy, Math.sin(a) * r));
      }
      rings.push(ring);
    }
    add('camera', 'black_matte', loft(rings), { matrix: fw(0), crease: 30 });
  }
  // бленда: труба с раструбом
  add('camera', 'black_matte', lathe([[0.0118, 0.0265], [0.0133, 0.0265], [0.0136, 0.033], [0.0148, 0.0368], [0.0148, 0.0378], [0.0141, 0.0378], [0.0128, 0.0345], [0.0118, 0.0335]], 64).toNonIndexed(), {
    matrix: fw(0),
    crease: 40,
    mass: false,
  });
  // внутреннее кольцо с «просветлением» и линза
  add('camera', 'lens_coating', lathe(ringProfile(0.0082, 0.0119, 0.0262, 0.0272, 0.0002, 2), 64), { matrix: fw(0), crease: 40 });
  add('camera', 'lens_glass', lathe([[0, 0.025], [0.0088, 0.025], [0.0088, 0.0272], [0.0072, 0.0285], [0.0045, 0.0292], [0, 0.0295]], 64), { matrix: fw(0), crease: 60 });
  // второе окно (дальномер/ИК) сбоку над объективом
  const fw2 = alongMatrix(v3(0, 0, 1), v3(0, 1, 0), v3(-0.0168, ballY + 0.0118, z));
  add('camera', 'metal_dark', lathe(roundedCylProfile(0.0046, 0.014, 0.0198, 0.0003, 0.0005, 2), 32), { matrix: fw2 });
  add('camera', 'lens_glass', lathe([[0, 0.019], [0.0032, 0.019], [0.0032, 0.0203], [0.0018, 0.0208], [0, 0.021]], 32), { matrix: fw2, crease: 60 });
}

// ================================================================ антенны, трубка Пито
const GNSS = (() => {
  const z = 0.122;
  return { z, y: fusY(z, 0, true) };
})();
{
  const { z, y } = GNSS;
  add('gnss_antenna', 'body_grey', lathe(roundedCylProfile(0.0065, y - 0.002, y + 0.006, 0.0005, 0.001, 2), 32), { matrix: T(0, 0, z) });
  add('gnss_antenna', 'black_matte', lathe(roundedCylProfile(0.0148, y + 0.006, y + 0.0098, 0.0006, 0.0006, 2), 56), { matrix: T(0, 0, z) });
  add('gnss_antenna', 'body_grey', lathe([[0, y + 0.0098], [0.0142, y + 0.0098], [0.0142, y + 0.0112], [0.012, y + 0.0138], [0.006, y + 0.0152], [0, y + 0.0155]], 56), { matrix: T(0, 0, z), crease: 30 });
  add('gnss_antenna', 'accent', lathe(ringProfile(0.0034, 0.0052, y + 0.0151, y + 0.0157, 0.0001, 1), 32), { matrix: T(0, 0, z), mass: false });
}
const WHIP = (() => {
  const z = -0.085;
  return { z, y: fusY(z, 0, true) };
})();
{
  const { z, y } = WHIP;
  add('fuselage', 'black_matte', roundedBox(0.009, 0.004, 0.014, 0.003, 0.0012), { matrix: T(0, y + 0.0012, z) });
  const dir = v3(0, Math.cos(deg(24)), -Math.sin(deg(24)));
  const len = 0.058;
  add('fuselage', 'black_matte', lathe([[0, 0], [0.0021, 0], [0.0021, 0.008], [0.0013, 0.011], [0.0011, len], [0.0016, len + 0.0005], [0.0016, len + 0.0028], [0, len + 0.0034]], 16), {
    matrix: alongMatrix(dir, v3(0, 0, 1), v3(0, y + 0.003, z)),
    crease: 40,
  });
}
const PITOT = (() => {
  const z = 0.19;
  const s = fusSection(z);
  return { z, x: s.a * 0.92, y: s.yc + 0.004 };
})();
{
  const { z, x, y } = PITOT;
  // основание-обтекатель на левом борту носа и Г-образная трубка вперёд
  add('fuselage', 'body_grey', roundedBox(0.0045, 0.0042, 0.012, 0.002, 0.0012, 3), { matrix: T(x + 0.0008, y, z - 0.002) });
  const elbow = v3(x + 0.0095, y, z + 0.004);
  add('fuselage', 'metal_bell', tube(new THREE.CatmullRomCurve3([v3(x + 0.002, y, z - 0.004), v3(x + 0.0075, y, z - 0.002), elbow]), 0.0013, 12, 10), { crease: 60 });
  add('fuselage', 'metal_bell', lathe([[0, -0.001], [0.0016, -0.001], [0.0016, 0.052], [0.0011, 0.0575], [0.0005, 0.0578], [0.0005, 0.0574], [0, 0.0574]], 20), {
    matrix: alongMatrix(v3(0, 0, 1), v3(0, 1, 0), elbow),
    crease: 40,
  });
}

// ================================================================ проводка (жгуты по сплайнам, стяжки, разъёмы)
const WIRE_R = 0.00118;
const WIRE_MATS = ['wire_red', 'wire_black', 'wire_yellow'];
/** Жгут из трёх перевитых проводов вдоль кривой. */
function harness(points, { twist = 0.016, spread = WIRE_R * 1.15, samples = 0 } = {}) {
  const curve = new THREE.CatmullRomCurve3(points, false, 'centripetal');
  const len = curve.getLength();
  const n = samples || Math.max(40, Math.round(len / 0.003));
  const frames = curve.computeFrenetFrames(n, false);
  // стабильная рамка: нормаль, ближайшая к «вверх» (параллельный перенос Френе даёт кручение, тут оно не страшно)
  for (let w = 0; w < 3; w++) {
    const pts = [];
    for (let i = 0; i <= n; i++) {
      const u = i / n;
      const p = curve.getPointAt(u);
      const ang = (u * len * Math.PI * 2) / twist + (w * Math.PI * 2) / 3;
      const N = frames.normals[i];
      const B = frames.binormals[i];
      pts.push(p.clone().addScaledVector(N, Math.cos(ang) * spread).addScaledVector(B, Math.sin(ang) * spread));
    }
    const c = new THREE.CatmullRomCurve3(pts, false, 'catmullrom', 0.5);
    add('wiring', WIRE_MATS[w], tube(c, WIRE_R, n, 5), { crease: 75, mass: false });
  }
  return curve;
}
/** Стяжка вокруг балки и жгута: петля, обтягивающая трубу и выпирающая над жгутом (сторона inward), + замок. */
function zipTie(center, inward) {
  const pts = [];
  const N = 40;
  const base = Math.atan2(0, inward); // угол на жгут в плоскости XY (ось балки — Z)
  for (let k = 0; k < N; k++) {
    const a = (k / N) * Math.PI * 2;
    const d = Math.cos(a - base);
    const r = BOOM.r + 0.0009 + 0.0052 * Math.pow(Math.max(0, d), 6);
    pts.push(center.clone().add(v3(Math.cos(a) * r, Math.sin(a) * r, 0)));
  }
  add('wiring', 'black_matte', tube(new THREE.CatmullRomCurve3(pts, true, 'centripetal'), 0.00075, 40, 4, true), { crease: 50, mass: false });
  const ha = base + (inward > 0 ? -1 : 1) * 1.9;
  const hr = BOOM.r + 0.0022;
  const head = center.clone().add(v3(Math.cos(ha) * hr, Math.sin(ha) * hr, 0));
  const radial = v3(Math.cos(ha), Math.sin(ha), 0);
  add('wiring', 'black_matte', roundedBox(0.0032, 0.0028, 0.0034, 0.0008, 0.0005, 2), {
    matrix: alongMatrix(radial, v3(0, 0, 1), head),
    mass: false,
  });
}
/** Разъём (пара корпусов) по направлению dir в точке p. */
function connector(p, dir, mat = 'connector') {
  const d = dir.clone().normalize();
  const m = alongMatrix(d, v3(0, 1, 0), p);
  add('wiring', mat, roundedBox(0.0062, 0.0098, 0.0044, 0.0012, 0.0007, 2), { matrix: m, mass: false });
  add('wiring', mat, roundedBox(0.0058, 0.0016, 0.0040, 0.001, 0.0003), { matrix: m.clone().multiply(T(0, 0, 0)), mass: false });
  // защёлка
  add('wiring', 'black_matte', roundedBox(0.0022, 0.004, 0.0012, 0.0005, 0.0003), { matrix: m.clone().multiply(T(0, 0.001, 0.0026)), mass: false });
}
/** Проходная втулка в обшивке. */
function grommet(p, normal) {
  add('wiring', 'black_matte', lathe(ringProfile(0.0028, 0.0052, -0.0006, 0.0014, 0.0004, 1), 24), { matrix: alongMatrix(normal, v3(0, 0, 1), p), crease: 50, mass: false });
}
const wireAnchor = {};
for (const sgn of [1, -1]) {
  const side = sgn > 0 ? 'L' : 'R';
  const bx = BOOM.x * sgn;
  const inX = bx - sgn * (BOOM.r + 0.0028); // внутренняя сторона балки
  const pylonX = bx - sgn * 0.0118;
  const st = wingStation(BOOM.x);
  for (const front of [true, false]) {
    const mz = front ? LIFT.zF : LIFT.zR;
    const dirZ = front ? -1 : 1; // к пилону
    const zUp = front ? st.zLE - 0.034 : st.zLE - 0.074; // где поднимаемся по пилону
    const zWing = front ? st.zLE - 0.03 : st.zLE - 0.07;
    const wingLow = (x, z) => {
      const s = wingStation(Math.abs(x));
      const p = (s.zLE - z) / s.c;
      return wingPoint(x, Math.min(0.95, Math.max(0.05, p)), -1, s).y - 0.0032;
    };
    // вход в борт фюзеляжа: точка на боковой поверхности на 45 % высоты верхней половины
    const fz = fusSection(zWing);
    const fy = fz.yc + 0.45 * fz.bTop;
    const fusX = sgn * fz.a * Math.pow(1 - 0.45 ** fz.n, 1 / fz.n);
    const pts = [
      v3(bx - sgn * 0.009, yBoom + M.plateY - 0.001, mz + dirZ * 0.006),
      v3(bx - sgn * 0.0135, yBoom + 0.0075, mz + dirZ * 0.016),
      v3(inX, yBoom + 0.002, mz + dirZ * 0.03),
      v3(inX, yBoom + 0.0015, lerp(mz, zUp, 0.5)),
      v3(inX, yBoom + 0.002, zUp - dirZ * 0.02),
      v3(pylonX - sgn * 0.0012, yBoom + 0.01, zUp - dirZ * 0.004),
      v3(pylonX - sgn * 0.0012, lerp(yBoom, st.y0, 0.6), zUp),
      v3(pylonX - sgn * 0.004, wingLow(pylonX - sgn * 0.004, zWing) - 0.0005, zWing),
      v3(lerp(pylonX, fusX, 0.5), wingLow(lerp(pylonX, fusX, 0.5), zWing), zWing),
      v3(fusX + sgn * 0.016, wingLow(fusX + sgn * 0.016, zWing) - 0.0008, zWing),
      v3(fusX + sgn * 0.005, fy + 0.0035, zWing),
      v3(fusX - sgn * 0.004, fy, zWing),
    ];
    harness(pts);
    // разъём на балке перед подъёмом на пилон
    const cz = lerp(mz, zUp, 0.68);
    connector(v3(inX - sgn * 0.0004, yBoom + 0.0016, cz), v3(0, 0, dirZ));
    // стяжки по балке
    for (const t of [0.3, 0.88]) {
      const z = lerp(mz + dirZ * 0.03, zUp - dirZ * 0.02, t);
      if (Math.abs(z - cz) < 0.012) continue;
      zipTie(v3(bx, yBoom, z), -sgn);
    }
    // втулка в борту фюзеляжа
    grommet(v3(fusX, fy, zWing), v3(sgn, 0.25, 0).normalize());
    wireAnchor[`${side}${front ? 'F' : 'R'}`] = { connector: v3(inX, yBoom, cz), wing: pts[8] };
  }
}
// кабель подвеса: петля от вилки к разъёму на брюхе
{
  const { z, mountY } = GIM;
  const pts = [v3(0.006, mountY - 0.008, z - 0.008), v3(0.012, mountY - 0.016, z - 0.016), v3(0.011, mountY - 0.014, z - 0.032), v3(0.006, fusY(z - 0.04, 0.006, false) - 0.002, z - 0.043)];
  const c = new THREE.CatmullRomCurve3(pts, false, 'centripetal');
  add('wiring', 'wire_black', tube(c, 0.0016, 40, 10), { crease: 75, mass: false });
  const cp = v3(0.006, fusY(z - 0.047, 0.006, false) - 0.0008, z - 0.047);
  add('wiring', 'black_matte', roundedBox(0.008, 0.0042, 0.011, 0.002, 0.0009), { matrix: T(cp.x, cp.y, cp.z), mass: false });
}

// ================================================================ сборка узлов, центр масс
/** Начала узлов (в координатах модели до центровки) и родители. */
const ORIGIN = {
  fuselage: v3(0, 0, 0),
  wing: v3(0, 0, 0),
  boom_L: v3(0, 0, 0),
  boom_R: v3(0, 0, 0),
  wiring: v3(0, 0, 0),
  gimbal: v3(0, GIM.mountY, GIM.z),
  camera: v3(0, GIM.ballY, GIM.z), // родитель gimbal
  gnss_antenna: v3(0, GNSS.y, GNSS.z),
  pusher_motor: v3(0, PUSH.y, PUSH_Z),
  pusher_prop: v3(0, PUSH.y, PUSH_Z - 0.021), // родитель pusher_motor
};
const ailHinge = {};
for (const sgn of [1, -1]) {
  const side = sgn > 0 ? 'L' : 'R';
  const a = wingPoint(W.ail0 * sgn, W.ailHinge, 1);
  const b = wingPoint(W.ail0 * sgn, W.ailHinge, -1);
  const c = wingPoint(W.ail1 * sgn, W.ailHinge, 1);
  const d = wingPoint(W.ail1 * sgn, W.ailHinge, -1);
  const p0 = a.clone().add(b).multiplyScalar(0.5);
  const p1 = c.clone().add(d).multiplyScalar(0.5);
  ORIGIN[`aileron_${side}`] = p0;
  ailHinge[side] = p1.sub(p0).normalize();
}
for (const tn of tailNodes) {
  ORIGIN[`tail_${tn.side}`] = v3(0, 0, 0);
  for (const sf of tn.surfaces) {
    ORIGIN[sf.name] = sf.h0;
    sf.axis = sf.h1.clone().sub(sf.h0).normalize();
  }
}
const PARENT = {
  camera: 'gimbal',
  pusher_prop: 'pusher_motor',
  aileron_L: 'wing',
  aileron_R: 'wing',
  elevator_L: 'tail_L',
  elevator_R: 'tail_R',
  rudder_L: 'tail_L',
  rudder_R: 'tail_R',
};
function worldOrigin(node) {
  return ORIGIN[node] ?? v3(0, 0, 0);
}

const LOCAL_NODES = new Set(['pusher_motor', 'pusher_prop']);
const geo = new Map(); // узел → [{material, geometry}] в локальных координатах узла
for (const [node, byMat] of parts) {
  const out = [];
  let o = v3(0, 0, 0);
  // mesh_* и толкающий мотор/винт заданы сразу в локальных координатах узла
  if (!node.startsWith('mesh_') && !LOCAL_NODES.has(node)) o = worldOrigin(node);
  for (const [mat, list] of byMat) {
    const g = finalize(list);
    g.translate(-o.x, -o.y, -o.z);
    out.push({ material: mat, geometry: g });
  }
  geo.set(node, out);
}

// центр масс по замкнутым телам (провода, линии стыков и тонкие детали не учитываются)
let V = 0;
const C = v3(0, 0, 0);
const massOf = (node, offset) => {
  for (const { material, geometry } of geo.get(node) ?? []) {
    if (!solid.has(`${node}/${material}`)) continue;
    const acc = [];
    signedVolume(geometry, acc);
    const [vol, cx, cy, cz] = acc;
    V += vol;
    C.add(v3(cx + vol * offset.x, cy + vol * offset.y, cz + vol * offset.z));
  }
};
for (const node of geo.keys()) {
  if (node.startsWith('mesh_')) continue;
  massOf(node, worldOrigin(node));
}
for (const id of Object.keys(MOTOR_ORIGIN)) {
  massOf('mesh_lift_motor', MOTOR_ORIGIN[id]);
  massOf(`mesh_lift_prop_${LIFT.spin[id]}`, MOTOR_ORIGIN[id].clone().add(v3(0, M.hubY, 0)));
}
C.divideScalar(V);
const shift = C.clone().negate();

// проверка ориентации замкнутых частей
for (const [node, list] of geo) {
  for (const { material, geometry } of list) {
    if (!solid.has(`${node}/${material}`)) continue;
    const vol = signedVolume(geometry);
    if (vol <= 0) console.warn(`! ${node}/${material}: объём ${vol.toExponential(2)} — грани вывернуты?`);
  }
}

// ================================================================ якоря выносок (координаты модели до центровки)
const anchors = {
  anchor_camera: v3(0, GIM.ballY - 0.002, GIM.z + 0.042),
  anchor_wing: wingPoint(0.36, 0.42, 1).add(v3(0, 0.003, 0)),
  anchor_lift_motor: MOTOR_ORIGIN.FL.clone().add(v3(0.02, M.hubY - 0.012, 0.0)),
  anchor_pusher: v3(0, PUSH.y + PUSH.r * 0.55, PUSH_Z - 0.024),
  anchor_gnss: v3(0, GNSS.y + 0.017, GNSS.z),
  anchor_wiring: wireAnchor.LF.connector.clone().add(v3(-0.004, -0.002, 0)),
};

// ================================================================ дерево узлов → GLB
const meshOf = (node) => geo.get(node) ?? [];
const r6 = (x) => Math.round(x * 1e6) / 1e6;
const t = (vec) => [vec.x, vec.y, vec.z].map(r6);
const local = (node) => {
  const o = worldOrigin(node);
  const p = PARENT[node];
  if (p) return o.clone().sub(worldOrigin(p));
  return o.clone().add(shift);
};
const simple = (name, extra = {}) => ({ name, translation: t(local(name)), mesh: meshOf(name), ...extra });

const PROP_PHASE = { FL: 62, FR: -48, RL: 18, RR: -76 }; // начальный угол лопастей (только для вида)
const quatY = (d) => {
  const q = new THREE.Quaternion().setFromAxisAngle(v3(0, 1, 0), deg(d));
  return [q.x, q.y, q.z, q.w].map(r6);
};
const liftNodes = Object.entries(MOTOR_ORIGIN).map(([id, o]) => ({
  name: `lift_motor_${id}`,
  translation: t(o.clone().add(shift)),
  mesh: meshOf('mesh_lift_motor'),
  meshKey: 'mesh_lift_motor',
  extras: { role: 'lift', axis: 'local +Y' },
  children: [
    {
      name: `lift_prop_${id}`,
      translation: [0, r6(M.hubY), 0],
      rotation: quatY(PROP_PHASE[id]),
      mesh: meshOf(`mesh_lift_prop_${LIFT.spin[id]}`),
      meshKey: `mesh_lift_prop_${LIFT.spin[id]}`,
      extras: { spin: LIFT.spin[id], spinAxis: 'local +Y', note: 'направление при взгляде сверху' },
    },
  ],
}));

const root = {
  name: 'drone',
  extras: {
    temporary: true,
    type: 'VTOL quadplane, twin boom, pusher',
    units: '1 единица = размах крыла',
    forward: '+Z',
    up: '+Y',
    tail: 'H',
  },
  children: [
    simple('fuselage'),
    {
      ...simple('wing'),
      children: ['L', 'R'].map((s) => ({
        name: `aileron_${s}`,
        translation: t(local(`aileron_${s}`)),
        mesh: meshOf(`aileron_${s}`),
        extras: { hingeAxis: t(ailHinge[s]), note: 'ось шарнира в координатах узла; отклонение — поворот вокруг неё' },
      })),
    },
    simple('boom_L'),
    simple('boom_R'),
    ...tailNodes.map((tn) => ({
      name: `tail_${tn.side}`,
      translation: t(local(`tail_${tn.side}`)),
      mesh: meshOf(`tail_${tn.side}`),
      children: tn.surfaces.map((sf) => ({
        name: sf.name,
        translation: t(local(sf.name)),
        mesh: meshOf(sf.name),
        extras: { hingeAxis: t(sf.axis), note: 'ось шарнира в координатах узла' },
      })),
    })),
    ...liftNodes,
    {
      ...simple('pusher_motor', { extras: { role: 'cruise', axis: 'local +Z' } }),
      children: [simple('pusher_prop', { rotation: (() => { const q = new THREE.Quaternion().setFromAxisAngle(v3(0, 0, 1), deg(35)); return [q.x, q.y, q.z, q.w].map(r6); })(), extras: { spin: 'ccw', spinAxis: 'local +Z', note: 'направление при взгляде сзади' } })],
    },
    { ...simple('gimbal', { extras: { yawAxis: 'local +Y' } }), children: [simple('camera', { extras: { pitchAxis: 'local +X', lens: '+Z' } })] },
    simple('gnss_antenna'),
    simple('wiring'),
    ...Object.entries(anchors).map(([name, p]) => ({ name, translation: t(p.clone().add(shift)) })),
  ],
};

const glb = writeGlb(root, MATERIALS, { quantizeNormals: true });
mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, glb);
let tris = 0;
const count = (g) => g.index.count / 3;
for (const [node, list] of geo) {
  const mult = node === 'mesh_lift_motor' ? 4 : node.startsWith('mesh_lift_prop') ? 2 : 1;
  for (const { geometry } of list) tris += count(geometry) * mult;
}
if (process.env.STATS) for (const [node, list] of geo) for (const { material, geometry } of list) console.log(`  ${node}/${material}: ${count(geometry)} тр., ${geometry.getAttribute("position").count} верш.`);
console.log(`drone.glb: ${(glb.byteLength / 1024).toFixed(1)} КиБ → ${OUT}`);
console.log(`треугольников при отрисовке: ${tris}; центр масс до центровки [${t(C).join(', ')}]; высота балок y=${yBoom.toFixed(4)}`);

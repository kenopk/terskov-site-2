// Общие примитивы для временных моделей проектов (платы, микросхемы, разъёмы, корпуса).
// Все размеры — в миллиметрах; build-projects.mjs потом нормирует модель (наибольший габарит = 1).
// Система координат детали: +Y вверх, +Z — «лицевая» сторона (к зрителю), плата лежит в плоскости XZ,
// её верхняя поверхность — y = 0 (плата занимает y ∈ [−t, 0]).

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { prep, finalize, roundedBox, lathe, roundedCylProfile, ringProfile, tube, lin, T, v3, deg } from './geom.mjs';

// ------------------------------------------------------------------ материалы (общие для всех 7 моделей)
// Фирменный цвет маски — глубокий ультрамарин (рядом с токеном color.ink #0B1E6B, но светлее, чтобы читался на свету).
export const PALETTE = {
  mask: { hex: '#0f286f', metallic: 0, roughness: 0.34 },
  trace: { hex: '#173891', metallic: 0, roughness: 0.26 },
  fr4: { hex: '#b7a777', metallic: 0, roughness: 0.6 },
  silk: { hex: '#f1f3f6', metallic: 0, roughness: 0.55 },
  gold: { hex: '#e3b45c', metallic: 1, roughness: 0.26 },
  copper: { hex: '#d0804e', metallic: 1, roughness: 0.3 },
  tin: { hex: '#cdd1d6', metallic: 1, roughness: 0.24 },
  steel: { hex: '#bfc5cc', metallic: 1, roughness: 0.2 },
  steel_dark: { hex: '#7e858e', metallic: 1, roughness: 0.32 },
  ic: { hex: '#17191d', metallic: 0, roughness: 0.34 },
  ic_mark: { hex: '#2c3036', metallic: 0, roughness: 0.75 },
  ceramic: { hex: '#2b2c30', metallic: 0, roughness: 0.5 },
  cap_tan: { hex: '#a98c66', metallic: 0, roughness: 0.5 },
  plastic_black: { hex: '#1c1e22', metallic: 0, roughness: 0.55 },
  plastic_white: { hex: '#e6e2d8', metallic: 0, roughness: 0.48 },
  plastic_dark: { hex: '#2b2f36', metallic: 0, roughness: 0.42 },
  plastic_grey: { hex: '#8d939b', metallic: 0, roughness: 0.5 },
  glass_dark: { hex: '#07090d', metallic: 0, roughness: 0.05 },
  accent: { hex: '#ff4f00', metallic: 0, roughness: 0.42 },
  rubber: { hex: '#ff4f00', metallic: 0, roughness: 0.68 },
  flex: { hex: '#cf8a2e', metallic: 0, roughness: 0.38 },
  ribbon: { hex: '#a7acb2', metallic: 0, roughness: 0.6 },
  aluminium: { hex: '#cdd2d9', metallic: 1, roughness: 0.34 },
  screen: { hex: '#0c1119', metallic: 0, roughness: 0.12 },
  screen_ui: { hex: '#1b2433', metallic: 0, roughness: 0.4, emissive: '#0f1726' },
  screen_panel: { hex: '#243149', metallic: 0, roughness: 0.4, emissive: '#18233a' },
  screen_dim: { hex: '#5d7694', metallic: 0, roughness: 0.5, emissive: '#34506f' },
  screen_line: { hex: '#bfeaff', metallic: 0, roughness: 0.5, emissive: '#8fdcff' },
  screen_accent: { hex: '#ff7a3d', metallic: 0, roughness: 0.5, emissive: '#ff4f00' },
  led_lens: { hex: '#f4f1ea', metallic: 0, roughness: 0.2 },
  // ---- R36 «действие устройства»: материалы, которые зажигает сцена. В файле emissiveStrength = 0
  // (KHR_materials_emissive_strength → в Three.js emissiveIntensity = 0), цвет свечения уже задан;
  // glow — подсказка сцене: рекомендуемая интенсивность во время действия.
  print_ridge: { hex: '#ff6a1f', metallic: 0, roughness: 0.4, emissive: '#ff4f00', doubleSided: true }, // гребни «отпечатка» (узел finger): светятся всегда, HUD-оранжевый
  sensor_glow: { hex: '#c9d6df', metallic: 0, roughness: 0.32, emissive: '#3fb8ff', emissiveStrength: 0, glow: 3 }, // световод вокруг сенсора
  lock_led: { hex: '#dfeee2', metallic: 0, roughness: 0.18, emissive: '#2bff6a', emissiveStrength: 0, glow: 4 }, // светодиод «замок открыт»
  led_glow: { hex: '#dfeee2', metallic: 0, roughness: 0.18, emissive: '#2bff6a', emissiveStrength: 0, glow: 4 }, // светодиод считывателя
  oled_screen_mat: { hex: '#04060a', metallic: 0, roughness: 0.16, emissive: '#bfeeff', emissiveStrength: 0, glow: 2.2 }, // активная зона OLED (UV 0..1)
};

export function gltfMaterials(used) {
  return [...used].map((name) => {
    const p = PALETTE[name];
    if (!p) throw new Error(`нет материала ${name}`);
    const m = { name, baseColor: [...lin(p.hex), 1], metallic: p.metallic, roughness: p.roughness };
    if (p.emissive) m.emissive = lin(p.emissive);
    if (p.emissiveStrength !== undefined) m.emissiveStrength = p.emissiveStrength;
    if (p.doubleSided) m.doubleSided = true;
    if (p.glow !== undefined) m.extras = { glow: { color: p.emissive, intensity: p.glow, note: 'в файле интенсивность 0; сцена зажигает во время действия (R36)' } };
    return m;
  });
}

// ------------------------------------------------------------------ модель: детали, слои, якоря
export class Model {
  constructor(slug, title) {
    this.slug = slug;
    this.title = title;
    this.parts = [];
    this.anchors = [];
    this.used = new Set();
  }
  /**
   * layer: base | components | connectors | extras; explode — мм (null — деталь не разлетается), order — порядок разлёта (1…).
   * opt (необязательно): pivot [x,y,z] мм — начало узла (иначе центр габаритов детали); parent — имя детали-родителя
   * (узел станет её ребёнком и поедет вместе с ней); bounds: false — не учитывать при нормировке габарита
   * (палец, который появляется только в действии); action — «действие устройства» (R36), координаты в мм:
   * {type:'approach', target:[x,y,z]} — куда приходит начало узла; {type:'rotate', axis, angle} — градусы;
   * {type:'press', axis, depth} — ход в мм.
   */
  part(name, layer, explode = [0, 0, 0], order = 1, extra = {}, opt = {}) {
    if (this.parts.some((p) => p.name === name)) throw new Error(`повтор детали ${name}`);
    const p = { name, layer, explode, order, extra, opt, items: [] };
    p.add = (mat, geom, matrix, crease = 35) => {
      this.used.add(mat);
      p.items.push({ mat, geom: prep(geom, matrix, crease) });
      return p;
    };
    /** Сетка «как есть»: сохраняет нормали и UV (экран OLED под CanvasTexture). */
    p.addRaw = (mat, geom, matrix) => {
      this.used.add(mat);
      let g = geom.index ? geom.toNonIndexed() : geom.clone();
      if (matrix) g.applyMatrix4(matrix);
      for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
      p.items.push({ mat, geom: g, raw: true });
      return p;
    };
    this.parts.push(p);
    return p;
  }
  /** Якорь подписи: точка в мм (в положении «собрано»), привязан к детали follows (движется вместе с ней). */
  anchor(name, pos, ru, en, follows) {
    this.anchors.push({ name: `anchor_${name}`, pos, label: { ru, en }, follows });
  }
}

// ------------------------------------------------------------------ геометрия
const box = (w, h, l) => new THREE.BoxGeometry(w, h, l);
export { box };
export const rbox = (w, h, l, r = 0.2, b = 0.08, segs = 2) => roundedBox(w, h, l, Math.max(r, b + 0.01), b, segs);
export const at = (x, y, z) => T(x, y, z);
export const rotY = (a, x = 0, y = 0, z = 0) => new THREE.Matrix4().makeRotationY(a).premultiply(T(x, y, z));
export const rotX = (a, x = 0, y = 0, z = 0) => new THREE.Matrix4().makeRotationX(a).premultiply(T(x, y, z));
export const rotZ = (a, x = 0, y = 0, z = 0) => new THREE.Matrix4().makeRotationZ(a).premultiply(T(x, y, z));
export const merge = (list) => mergeGeometries(list.map((g) => (g.index ? g.toNonIndexed() : g)).map(strip), false);
function strip(g) {
  for (const k of Object.keys(g.attributes)) if (k !== 'position') g.deleteAttribute(k);
  return g;
}
const place = (g, m) => {
  const c = g.clone();
  c.applyMatrix4(m);
  return c;
};
export { place };

function rrShape(w, l, r, cx = 0, cz = 0) {
  const s = new THREE.Shape();
  const x = cx - w / 2;
  const y = -cz - l / 2;
  r = Math.min(r, w / 2 - 1e-4, l / 2 - 1e-4);
  s.moveTo(x + r, y);
  s.lineTo(x + w - r, y);
  s.absarc(x + w - r, y + r, r, -Math.PI / 2, 0, false);
  s.lineTo(x + w, y + l - r);
  s.absarc(x + w - r, y + l - r, r, 0, Math.PI / 2, false);
  s.lineTo(x + r, y + l);
  s.absarc(x + r, y + l - r, r, Math.PI / 2, Math.PI, false);
  s.lineTo(x, y + r);
  s.absarc(x + r, y + r, r, Math.PI, Math.PI * 1.5, false);
  return s;
}
function holePath(x, z, d) {
  const h = new THREE.Path();
  h.absarc(x, -z, d / 2, 0, Math.PI * 2, true);
  return h;
}
/** Плоский контур (форма в плане) → тело от y0 до y1, с фаской b. outline: {w,l,r} или {circle: R}. */
export function slab(outline, y0, y1, { holes = [], b = 0, curve = 6 } = {}) {
  const s = outline.circle ? new THREE.Shape().absarc(outline.cx ?? 0, -(outline.cz ?? 0), outline.circle, 0, Math.PI * 2, false) : rrShape(outline.w - 2 * b, outline.l - 2 * b, Math.max(0.05, outline.r - b), outline.cx ?? 0, outline.cz ?? 0);
  if (outline.circle && b) s.curves = [new THREE.EllipseCurve(outline.cx ?? 0, -(outline.cz ?? 0), outline.circle - b, outline.circle - b, 0, Math.PI * 2, false, 0)];
  for (const hh of holes) s.holes.push(holePath(hh.x, hh.z, hh.d + 2 * b));
  const g = new THREE.ExtrudeGeometry(s, { depth: Math.max(1e-4, y1 - y0 - 2 * b), bevelEnabled: b > 0, bevelThickness: b, bevelSize: b, bevelSegments: 2, curveSegments: curve, steps: 1 });
  g.applyMatrix4(new THREE.Matrix4().makeRotationX(-Math.PI / 2));
  g.translate(0, y0 + b, 0);
  return g;
}

/**
 * Печатная плата: сердечник FR4 (виден по торцу), маска сверху и снизу, крепёжные отверстия с золотым пояском.
 * Возвращает { core, mask, gold } — геометрии для разных материалов. Верх платы — y = 0.
 */
export function board(outline, t = 1.6, holes = []) {
  const m = 0.035;
  const core = slab(outline, -t + m, -m, { holes, curve: 10 });
  const mask = merge([slab(outline, -m, 0, { holes, curve: 10 }), slab(outline, -t, -t + m, { holes, curve: 10 })]);
  const gold = [];
  for (const h of holes) {
    const ring = lathe([[h.d / 2, 0], [h.d / 2 + (h.ring ?? 0.9), 0], [h.d / 2 + (h.ring ?? 0.9), 0.04], [h.d / 2, 0.04], [h.d / 2, 0]], 20);
    gold.push(place(ring, at(h.x, 0, h.z)), place(ring, at(h.x, -t - 0.04, h.z)));
    gold.push(place(lathe([[h.d / 2 - 0.03, 0], [h.d / 2 - 0.03, t]], 20), at(h.x, -t, h.z)));
  }
  return { core, mask, gold: gold.length ? merge(gold) : null };
}

/** Площадка (золото) на верхнем слое. */
export const pad = (x, z, w, l, y = 0) => place(box(w, 0.035, l), at(x, y + 0.0175, z));

/** Шелкография: контур прямоугольника линиями ширины lw (без текста). */
export function silkRect(x, z, w, l, lw = 0.15, y = 0) {
  const h = 0.02;
  const yy = y + h / 2 + 0.002;
  return merge([
    place(box(w, h, lw), at(x, yy, z - l / 2)),
    place(box(w, h, lw), at(x, yy, z + l / 2)),
    place(box(lw, h, l), at(x - w / 2, yy, z)),
    place(box(lw, h, l), at(x + w / 2, yy, z)),
  ]);
}
/** Уголки шелкографии (только углы контура). */
export function silkCorners(x, z, w, l, k = 1.2, lw = 0.15, y = 0) {
  const h = 0.02;
  const yy = y + h / 2 + 0.002;
  const out = [];
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) {
      out.push(place(box(k, h, lw), at(x + sx * (w / 2 - k / 2), yy, z + sz * (l / 2))));
      out.push(place(box(lw, h, k), at(x + sx * (w / 2), yy, z + sz * (l / 2 - k / 2))));
    }
  return merge(out);
}
export function silkDot(x, z, r = 0.35, y = 0) {
  return place(new THREE.CylinderGeometry(r, r, 0.02, 14), at(x, y + 0.012, z));
}
/** Линия шелкографии от (x0,z0) до (x1,z1). */
export function silkLine(x0, z0, x1, z1, lw = 0.15, y = 0) {
  const len = Math.hypot(x1 - x0, z1 - z0);
  const g = box(len, 0.02, lw);
  return place(g, rotY(-Math.atan2(z1 - z0, x1 - x0), (x0 + x1) / 2, y + 0.012, (z0 + z1) / 2));
}

/** Вывод «крыло чайки» (gull-wing) для QFP/SOT: профиль в плоскости X–Y, наружу по +X, ширина w по Z. */
function gullLead(len, h, w, t = 0.13) {
  const s = new THREE.Shape();
  const k = len * 0.35;
  // верхняя кромка от корпуса наружу
  const pts = [
    [0, h], [k * 0.6, h], [k, h * 0.65], [k * 1.15, t * 0.9], [k * 1.4, t], [len, t],
    [len, 0], [k * 1.3, 0], [k * 1.05, t * 0.4], [k * 0.85, h - t * 0.9], [k * 0.5, h - t], [0, h - t],
  ];
  s.moveTo(pts[0][0], pts[0][1]);
  for (const p of pts.slice(1)) s.lineTo(p[0], p[1]);
  const g = new THREE.ExtrudeGeometry(s, { depth: w, bevelEnabled: false, curveSegments: 2 });
  g.translate(0, 0, -w / 2);
  return g;
}

/** Корпус QFP/LQFP: квадрат size, n выводов на сторону, шаг pitch. Возвращает { body, leads, mark }. */
export function qfp(size, n, pitch, h = 1.4, leadOut = 1.0, x = 0, z = 0) {
  const standoff = 0.12;
  const body = place(rbox(size, h, size, 0.35, 0.18, 2), at(x, standoff + h / 2, z));
  const lead = gullLead(leadOut, standoff + h * 0.45, pitch * 0.45);
  const leads = [];
  const span = (n - 1) * pitch;
  for (let side = 0; side < 4; side++) {
    const rot = new THREE.Matrix4().makeRotationY((side * Math.PI) / 2);
    for (let i = 0; i < n; i++) {
      const m = new THREE.Matrix4().makeTranslation(size / 2 - 0.05, 0, -span / 2 + i * pitch).premultiply(rot).premultiply(at(x, 0, z));
      leads.push(place(lead, m));
    }
  }
  const mark = place(lathe([[0, 0], [size * 0.045, 0], [size * 0.045, 0.012], [0, 0.012]], 18), at(x - size / 2 + size * 0.14, standoff + h - 0.004, z + size / 2 - size * 0.14));
  return { body, leads: merge(leads), mark };
}

/** Корпус QFN/LGA: тонкий квадрат с торцевыми площадками. */
export function qfn(w, l, h = 0.85, x = 0, z = 0, n = 0) {
  const body = place(rbox(w, h, l, 0.12, 0.06, 1), at(x, h / 2 + 0.02, z));
  const pads = [];
  if (n) {
    const p = (w * 0.8) / n;
    for (let i = 0; i < n; i++) {
      const o = -w * 0.4 + p * (i + 0.5);
      pads.push(place(box(p * 0.5, 0.2, 0.12), at(x + o, 0.12, z + l / 2 + 0.03)), place(box(p * 0.5, 0.2, 0.12), at(x + o, 0.12, z - l / 2 - 0.03)));
      pads.push(place(box(0.12, 0.2, p * 0.5), at(x + w / 2 + 0.03, 0.12, z + o)), place(box(0.12, 0.2, p * 0.5), at(x - w / 2 - 0.03, 0.12, z + o)));
    }
  }
  return { body, pads: pads.length ? merge(pads) : null };
}

/** SMD-пассивный компонент (резистор/конденсатор): корпус + 2 лужёных торца. Ось — X (или Z при rot). */
export function chip(x, z, L = 1.6, W = 0.8, H = 0.5, rot = 0) {
  const e = L * 0.2;
  const m = rotY(rot, x, 0, z);
  return {
    body: place(box(L - 2 * e + 0.02, H * 0.96, W * 0.98), new THREE.Matrix4().makeTranslation(0, H / 2, 0).premultiply(m)),
    ends: merge([-1, 1].map((s) => place(box(e, H, W), new THREE.Matrix4().makeTranslation(s * (L / 2 - e / 2), H / 2, 0).premultiply(m)))),
  };
}

/** SOT-23 / SOT-223-подобный корпус с выводами. */
export function sot(x, z, w, l, h, nBottom = 2, nTop = 1, tabTop = false, rot = 0) {
  const m = rotY(rot, x, 0, z);
  const body = place(rbox(w, h, l, 0.1, 0.06, 1), new THREE.Matrix4().makeTranslation(0, 0.08 + h / 2, 0).premultiply(m));
  const leads = [];
  const lw = Math.min(0.45, (w / Math.max(nBottom, 1)) * 0.4);
  const lead = gullLead(0.9, 0.08 + h * 0.45, lw, 0.12);
  const row = (n, side, wide) => {
    for (let i = 0; i < n; i++) {
      const o = n === 1 ? 0 : -w * 0.35 + (i * w * 0.7) / (n - 1);
      const g = wide ? gullLead(0.9, 0.08 + h * 0.45, w * 0.55, 0.12) : lead;
      const r = new THREE.Matrix4().makeRotationY(side > 0 ? -Math.PI / 2 : Math.PI / 2);
      leads.push(place(g, new THREE.Matrix4().makeTranslation(o, 0, side * (l / 2 - 0.05)).multiply(r).premultiply(m)));
    }
  };
  row(nBottom, 1, false);
  row(nTop, -1, tabTop);
  return { body, leads: merge(leads) };
}

/** Штыревая гребёнка: nx × nz штырей, шаг p; основание чёрное, штыри золотые (над и под платой). */
export function header(x, z, nx, nz, { p = 2.54, above = 6, below = 2.6, baseH = 2.5, y = 0, rot = 0 } = {}) {
  const m = rotY(rot, x, y, z);
  const base = [];
  for (let i = 0; i < nx; i++)
    for (let k = 0; k < nz; k++) base.push(place(box(p - 0.14, baseH, p - 0.1), at((i - (nx - 1) / 2) * p, baseH / 2, (k - (nz - 1) / 2) * p)));
  const pins = [];
  const pin = new THREE.BoxGeometry(0.64, above + below, 0.64);
  const tip = new THREE.CylinderGeometry(0.18, 0.45, 0.5, 4, 1);
  tip.rotateY(Math.PI / 4);
  for (let i = 0; i < nx; i++)
    for (let k = 0; k < nz; k++) {
      const px = (i - (nx - 1) / 2) * p;
      const pz = (k - (nz - 1) / 2) * p;
      pins.push(place(pin, at(px, (above - below) / 2 - 0.25, pz)));
      pins.push(place(tip, at(px, above - 0.25 + 0.25, pz)));
    }
  return { base: place(merge(base), m), pins: place(merge(pins), m) };
}

/** Разъём USB (обобщённый, симметричный): металлический корпус + тёмный проём спереди (+Z) и язычок. */
export function usb(x, z, { w = 8.9, h = 3.2, l = 7.4, y = 0, rot = 0 } = {}) {
  const m = rotY(rot, x, y, z);
  const shell = place(merge([
    rbox(w, h, l, h / 2 - 0.02, 0.22, 3),
    place(box(w * 0.18, 0.4, 1.4), at(-w / 2 - 0.4, -h / 2 + 0.2, -l * 0.15)),
    place(box(w * 0.18, 0.4, 1.4), at(w / 2 + 0.4, -h / 2 + 0.2, -l * 0.15)),
  ]), new THREE.Matrix4().makeTranslation(0, h / 2, 0).premultiply(m));
  const mouth = place(merge([
    place(rbox(w - 0.7, h - 0.7, 0.3, (h - 0.7) / 2 - 0.02, 0.06, 2), at(0, 0, l / 2 - 0.1)),
  ]), new THREE.Matrix4().makeTranslation(0, h / 2, 0).premultiply(m));
  const tongue = place(rbox(w - 2.6, 0.6, 1.2, 0.2, 0.1, 1), new THREE.Matrix4().makeTranslation(0, h / 2, l / 2 - 0.1).premultiply(m));
  return { shell, mouth, tongue };
}

/** Разъём «JST-подобный» с шагом 1.25…2 мм: белый корпус с проёмом на +Z, n контактов. */
export function jst(x, z, n, { p = 1.25, h = 4.2, l = 4.4, y = 0, rot = 0, mat = 'plastic_white' } = {}) {
  const w = (n - 1) * p + 3.0;
  const m = rotY(rot, x, y, z);
  const housing = place(merge([
    rbox(w, h, l, 0.3, 0.15, 1),
  ]), new THREE.Matrix4().makeTranslation(0, h / 2, 0).premultiply(m));
  const hole = place(rbox(w - 1.2, h - 1.4, 0.2, 0.2, 0.05, 1), new THREE.Matrix4().makeTranslation(0, h / 2 + 0.15, l / 2 + 0.02).premultiply(m));
  const pins = [];
  for (let i = 0; i < n; i++) pins.push(place(box(0.3, 0.12, 1.4), at(-((n - 1) * p) / 2 + i * p, 0.06, -l / 2 - 0.55)));
  pins.push(place(box(1.0, 0.12, 1.6), at(-w / 2 + 0.6, 0.06, l / 2 - 0.9)), place(box(1.0, 0.12, 1.6), at(w / 2 - 0.6, 0.06, l / 2 - 0.9)));
  return { housing, hole, pins: place(merge(pins), m), w, mat };
}

/** Тактовая кнопка 6×6: металлическая рамка, тёмный корпус, круглый толкатель. */
export function tact(x, z, { s = 6, capR = 1.75, capH = 1.4, y = 0 } = {}) {
  const body = place(rbox(s, 1.9, s, 0.3, 0.15, 1), at(x, y + 0.95, z));
  const frame = place(merge([
    place(slab({ w: s + 0.1, l: s + 0.1, r: 0.4 }, 0, 0.12, { holes: [{ x: 0, z: 0, d: capR * 2 + 0.6 }] }), at(0, 1.9, 0)),
    ...[-1, 1].flatMap((sx) => [-1, 1].map((sz) => place(box(0.7, 0.9, 0.25), at(sx * (s / 2 - 0.6), 0.3, sz * (s / 2 + 0.12))))),
  ]), at(x, y, z));
  const cap = place(lathe(roundedCylProfile(capR, 0, capH, 0.05, 0.35, 3), 32), at(x, y + 1.95, z));
  return { body, frame, cap };
}

/** Кварц в металлическом корпусе (SMD HC-49 или 3225). */
export function crystal(x, z, { w = 11.4, l = 4.7, h = 3.6, rot = 0, y = 0 } = {}) {
  const r = Math.min(w, l) / 2 - 0.05;
  const m = rotY(rot, x, y, z);
  const can = place(rbox(w, h, l, r, Math.min(0.5, h * 0.2), 3), new THREE.Matrix4().makeTranslation(0, 0.25 + h / 2, 0).premultiply(m));
  const base = place(rbox(w + 0.4, 0.25, l + 0.4, r * 0.6, 0.05, 1), new THREE.Matrix4().makeTranslation(0, 0.125, 0).premultiply(m));
  return { can, base };
}

/** Экранированный радиомодуль: плата модуля, металлический экран, антенна-«меандр» на свободном краю платы модуля. */
export function shieldModule(x, z, { w = 18, l = 25.5, can = 17.6, canL = 17, h = 2.6, y = 0 } = {}) {
  const pcb = place(slab({ w, l, r: 0.4 }, -0.8, 0), at(x, y + 0.8, z));
  const canG = place(merge([
    rbox(can - 0.6, h, canL - 0.6, 0.6, 0.35, 2),
  ]), at(x, y + 0.8 + h / 2, z + (l - canL) / 2 - 0.4));
  // меандр антенны (медь)
  const ant = [];
  const az = z - l / 2 + (l - canL) / 2;
  const top = y + 0.8;
  const segs = 7;
  for (let i = 0; i < segs; i++) {
    const xx = x - w * 0.36 + (i * w * 0.72) / (segs - 1);
    ant.push(place(box(0.5, 0.04, (l - canL) * 0.55), at(xx, top + 0.02, az - 0.2)));
    if (i < segs - 1) ant.push(place(box((w * 0.72) / (segs - 1) + 0.5, 0.04, 0.5), at(xx + (w * 0.36) / (segs - 1), top + 0.02, az - 0.2 + (i % 2 ? 1 : -1) * (l - canL) * 0.275)));
  }
  // торцевые полуотверстия (золото) по бокам модуля
  const castel = [];
  for (const sx of [-1, 1])
    for (let i = 0; i < 9; i++) castel.push(place(box(0.9, 0.06, 0.9), at(x + sx * (w / 2 - 0.45), top + 0.03, z + l / 2 - 1.5 - i * 1.27)));
  for (let i = 0; i < 6; i++) castel.push(place(box(0.9, 0.06, 0.9), at(x - 3.2 + i * 1.27, top + 0.03, z + l / 2 - 0.45)));
  return { pcb, can: canG, antenna: merge(ant), castel: merge(castel) };
}

/** Плоский шлейф/гибкий кабель по кривой: прямоугольное сечение w×t; up — нормаль к плоскости ленты. */
export function ribbon(points, w, t, up = v3(0, 1, 0), samples = 48, fixedSide = null) {
  const curve = new THREE.CatmullRomCurve3(points, false, 'centripetal');
  const rings = [];
  const N = samples;
  const frames = [];
  for (let i = 0; i <= N; i++) {
    const u = i / N;
    const p = curve.getPointAt(u);
    const tg = curve.getTangentAt(u).normalize();
    let side = fixedSide ? fixedSide.clone() : new THREE.Vector3().crossVectors(tg, up);
    if (side.lengthSq() < 1e-8) side = new THREE.Vector3(1, 0, 0);
    side.normalize();
    const n = new THREE.Vector3().crossVectors(side, tg).normalize();
    frames.push({ p, side, n });
  }
  const pos = [];
  const idx = [];
  const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  for (const f of frames)
    for (const [a, b] of corners) {
      const q = f.p.clone().addScaledVector(f.side, (a * w) / 2).addScaledVector(f.n, (b * t) / 2);
      pos.push(q.x, q.y, q.z);
    }
  for (let i = 0; i < N; i++)
    for (let k = 0; k < 4; k++) {
      const a = i * 4 + k;
      const b = i * 4 + ((k + 1) % 4);
      const c = a + 4;
      const d = b + 4;
      idx.push(a, b, c, b, d, c);
    }
  // торцы
  idx.push(0, 2, 1, 0, 3, 2);
  const e = N * 4;
  idx.push(e, e + 1, e + 2, e, e + 2, e + 3);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  return { geom: g, curve };
}

/** Полоса на плоскости экрана (2 треугольника), для условных обозначений: в плоскости XY при z. */
export function strokeXY(x0, y0, x1, y1, w, z = 0, d = 0.05) {
  const len = Math.hypot(x1 - x0, y1 - y0);
  const g = new THREE.BoxGeometry(len + w, w, d);
  return place(g, new THREE.Matrix4().makeRotationZ(Math.atan2(y1 - y0, x1 - x0)).premultiply(at((x0 + x1) / 2, (y0 + y1) / 2, z)));
}
export function discXY(x, y, r, z = 0, d = 0.05, segs = 20) {
  const g = new THREE.CylinderGeometry(r, r, d, segs);
  g.rotateX(Math.PI / 2);
  return place(g, at(x, y, z));
}
export function ringXY(x, y, r, w, z = 0, d = 0.05, segs = 40) {
  const s = new THREE.Shape();
  s.absarc(0, 0, r + w / 2, 0, Math.PI * 2, false);
  const h = new THREE.Path();
  h.absarc(0, 0, r - w / 2, 0, Math.PI * 2, true);
  s.holes.push(h);
  const e = new THREE.ExtrudeGeometry(s, { depth: d, bevelEnabled: false, curveSegments: segs });
  e.translate(0, 0, -d / 2);
  return place(e, at(x, y, z));
}

export { lathe, roundedCylProfile, ringProfile, tube, v3, deg, finalize };

/** Добавить в деталь части составного компонента: obj {ключ: геометрия}, mats {ключ: материал}. */
export function put(part, obj, mats, crease = 35) {
  for (const [k, mat] of Object.entries(mats)) if (obj[k]) part.add(mat, obj[k], null, crease);
  return part;
}
/** Плата целиком в деталь: сердечник, маска, золотые пояски отверстий. */
export function putBoard(part, b) {
  part.add('fr4', b.core, null, 30);
  part.add('mask', b.mask, null, 30);
  if (b.gold) part.add('gold', b.gold, null, 30);
  return part;
}

/** Набор SMD-пассивов в деталь: list [[x, z, rot?, kind?('r'|'c'|'led'), L?, W?]]. */
export function putPassives(part, list, y = 0) {
  const r = [];
  const c = [];
  const l = [];
  const ends = [];
  for (const [x, z, rot = 0, kind = 'r', L = 1.0, W = 0.5] of list) {
    const ch = chip(x, z, L, W, kind === 'led' ? 0.6 : 0.4, rot);
    if (y) {
      ch.body.translate(0, y, 0);
      ch.ends.translate(0, y, 0);
    }
    (kind === 'c' ? c : kind === 'led' ? l : r).push(ch.body);
    ends.push(ch.ends);
  }
  if (r.length) part.add('ceramic', merge(r));
  if (c.length) part.add('cap_tan', merge(c));
  if (l.length) part.add('led_lens', merge(l));
  part.add('tin', merge(ends));
  return part;
}

/** Плоское кольцо-«дорожка» по контуру скруглённого прямоугольника (антенна-катушка): ширина дорожки lw. */
export function traceLoop(w, l, r, lw, y = 0, h = 0.04, cx = 0, cz = 0) {
  const s = rrShape(w + lw, l + lw, r + lw / 2, 0, 0);
  const inner = rrShape(w - lw, l - lw, Math.max(0.1, r - lw / 2), 0, 0);
  const hole = new THREE.Path(inner.getPoints(6).reverse());
  s.holes.push(hole);
  const g = new THREE.ExtrudeGeometry(s, { depth: h, bevelEnabled: false, curveSegments: 6 });
  g.applyMatrix4(new THREE.Matrix4().makeRotationX(-Math.PI / 2));
  g.translate(cx, y, cz);
  return g;
}

/** Штыревой ряд «под платой» (пластик снизу, штыри вниз, кончики видны над платой). */
export function headerBelow(x, z, nx, nz, t = 1.6, opt = {}) {
  return header(x, z, nx, nz, { y: -t - 2.5, above: 2.5 + t + 0.9, below: opt.below ?? 6, ...opt });
}

/** Дорожка под маской (слегка выступает и светлее маски): ломаная в плоскости XZ, точки [[x, z], …]. */
export function trace(pts, w = 0.25, y = 0) {
  const out = [];
  const h = 0.03;
  for (let i = 1; i < pts.length; i++) {
    const [x0, z0] = pts[i - 1];
    const [x1, z1] = pts[i];
    const len = Math.hypot(x1 - x0, z1 - z0);
    if (len < 1e-6) continue;
    out.push(place(box(len + (i > 1 ? w * 0.42 : 0) + (i < pts.length - 1 ? w * 0.42 : 0), h, w), rotY(-Math.atan2(z1 - z0, x1 - x0), (x0 + x1) / 2 + (((i < pts.length - 1 ? 1 : 0) - (i > 1 ? 1 : 0)) * w * 0.21 * (x1 - x0)) / len, y + h / 2, (z0 + z1) / 2 + (((i < pts.length - 1 ? 1 : 0) - (i > 1 ? 1 : 0)) * w * 0.21 * (z1 - z0)) / len)));
  }
  return merge(out);
}

/** Пучок дорожек «веером» от ряда выводов (x_i, z0) к ряду (u_i, z1) с изломами 45°: n дорожек, шаги a и b. */
export function fanout(n, xa, pa, za, xb, pb, zb, w = 0.22) {
  const out = [];
  const dir = Math.sign(zb - za) || 1;
  for (let i = 0; i < n; i++) {
    const x0 = xa + i * pa;
    const x1 = xb + i * pb;
    const dx = Math.abs(x1 - x0);
    const zm = za + dir * (0.8 + i * 0.0);
    const zk = zm + dir * dx;
    if (Math.abs(zk - za) > Math.abs(zb - za)) {
      out.push(trace([[x0, za], [x1, zb]], w));
      continue;
    }
    out.push(trace([[x0, za], [x0, zm], [x1, zk], [x1, zb]], w));
  }
  return merge(out);
}

/**
 * Шина дорожек: из точек (from[i], za) в (to[i], zb) — выход по Z, горизонтальный перегон на своём уровне,
 * скосы 45°, без пересечений. z0 — уровень перегона для крайней дорожки, dz — шаг уровней. m — матрица (поворот/перенос).
 */
export function bus(from, to, za, zb, z0, dz, w = 0.22, m = null) {
  const n = from.length;
  const dir = Math.sign(zb - za) || 1;
  const left = [];
  const right = [];
  for (let i = 0; i < n; i++) (to[i] < from[i] ? left : right).push(i);
  const out = [];
  const lvl = (k) => z0 + dir * k * dz;
  const route = (i, k) => {
    const x0 = from[i];
    const x1 = to[i];
    const s = Math.sign(x1 - x0);
    const zm = lvl(k);
    const c = Math.min(0.6, Math.abs(x1 - x0) / 2);
    if (Math.abs(x1 - x0) < 0.05) out.push(trace([[x0, za], [x1, zb]], w));
    else out.push(trace([[x0, za], [x0, zm - dir * c], [x0 + s * c, zm], [x1 - s * c, zm], [x1, zm + dir * c], [x1, zb]], w));
  };
  // влево: самая левая цель — ближний уровень
  left.sort((a, b) => to[a] - to[b]).forEach((i, k) => route(i, k));
  right.sort((a, b) => to[b] - to[a]).forEach((i, k) => route(i, k));
  const g = merge(out);
  return m ? place(g, m) : g;
}

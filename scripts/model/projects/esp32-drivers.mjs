// Временная модель: «набор» — отладочная плата с Wi-Fi-модулем под экраном и четыре модуля
// (кнопка, датчик влажности, дисплей, карта памяти). Обобщённо, без маркировок и надписей.
import * as THREE from 'three';
import { Model, board, putBoard, put, putPassives, pad, silkRect, silkCorners, qfn, sot, usb, tact, crystal, shieldModule, headerBelow, merge, place, at, box, rbox, slab, strokeXY } from '../pcb-kit.mjs';

const T = 1.6;

/** Маленький модуль: плата + 4-штырьковый ряд снизу у заднего края. Возвращает части. */
function moduleBoard(m, name, cx, cz, w, l, ex = {}) {
  const holes = [
    { x: cx - w / 2 + 2.6, z: cz + l / 2 - 2.6, d: 2.2, ring: 0.7 },
    { x: cx + w / 2 - 2.6, z: cz + l / 2 - 2.6, d: 2.2, ring: 0.7 },
  ];
  const base = m.part(`${name}_board`, 'base', [0, 0, 0], 0);
  putBoard(base, board({ w, l, r: 1.6, cx, cz }, T, holes));
  const pads = [];
  for (let i = 0; i < 4; i++) pads.push(place(new THREE.CylinderGeometry(0.85, 0.85, 0.04, 10), at(cx - 3.81 + i * 2.54, 0.02, cz - l / 2 + 2.2)));
  base.add('gold', merge(pads));
  base.add('silk', silkRect(cx, cz - l / 2 + 2.2, 11.2, 2.9, 0.15));
  const hdr = m.part(`${name}_header`, 'connectors', ex.header ?? [0, -7, 0], 2);
  put(hdr, headerBelow(cx, cz - l / 2 + 2.2, 4, 1, T), { base: 'plastic_black', pins: 'gold' });
  return { base, hdr };
}

export function esp32Drivers() {
  const m = new Model('esp32-drivers', { ru: 'Драйверы и примеры для ESP32', en: 'ESP32 drivers and examples' });
  m.view = { yaw: -24, elev: 36, exploded: { elev: 44 } };

  // ================= отладочная плата (сзади, по центру)
  const DW = 54;
  const DL = 27;
  const DZ = -16;
  const db = m.part('devboard', 'base', [0, 0, 0], 0);
  putBoard(db, board({ w: DW, l: DL, r: 1.2, cz: DZ }, T, [-1, 1].flatMap((sx) => [-1, 1].map((sz) => ({ x: sx * (DW / 2 - 2.4), z: DZ + sz * (DL / 2 - 2.4), d: 2.2, ring: 0.7 })))));
  const dpads = [];
  for (const sz of [-1, 1]) for (let i = 0; i < 19; i++) dpads.push(place(new THREE.CylinderGeometry(0.85, 0.85, 0.04, 10), at(-22.86 + i * 2.54, 0.02, DZ + sz * (DL / 2 - 1.6))));
  db.add('gold', merge(dpads));
  db.add('silk', merge([silkRect(0, DZ + DL / 2 - 1.6, 49.2, 2.9, 0.15), silkRect(0, DZ - DL / 2 + 1.6, 49.2, 2.9, 0.15), silkCorners(-10, DZ, 19, 19.5, 1.4)]));

  // модуль: плата модуля + экран; под экраном — микросхема, кварц, пассивы (видны в разнесённом виде)
  const MX = -11;
  // поворачиваем модуль антенной к −X (к краю платы): строим заново с поворотом вокруг его центра
  const rotM = (g) => place(g, new THREE.Matrix4().makeTranslation(-MX, 0, -DZ).premultiply(new THREE.Matrix4().makeRotationY(Math.PI / 2)).premultiply(at(MX, 0, DZ)));
  const sm2 = shieldModule(MX, DZ, { w: 18, l: 22, can: 16, canL: 15.6, h: 2.4 });
  const modPcb = m.part('wifi_module', 'components', [0, 5, 0], 2);
  modPcb.add('mask', rotM(sm2.pcb));
  modPcb.add('copper', rotM(sm2.antenna));
  modPcb.add('gold', rotM(sm2.castel));
  const inner = qfn(5, 5, 0.85, 0, 0, 6);
  const xt = crystal(4.5, -3.2, { w: 3.2, l: 2.5, h: 0.75 });
  const lift = (g) => rotM(place(g, at(MX + 2, 0.8, DZ + 2)));
  modPcb.add('ic', lift(inner.body));
  modPcb.add('tin', lift(inner.pads));
  modPcb.add('steel', lift(xt.can));
  modPcb.add('ceramic', lift(xt.base));
  const mp = m.part('wifi_module_passives', 'components', [0, 9, 0], 2);
  putPassives(mp, [[-4.5, 1, 0, 'c'], [-4.5, 2.5, 0, 'c'], [-4.5, -1, 0, 'r'], [3.8, 2.5, Math.PI / 2, 'c'], [2, -4.5, 0, 'r'], [0, -4.5, 0, 'c']].map(([x, z, r, k]) => {
    const p = new THREE.Vector3(x + MX + 2, 0, z + DZ + 2).sub(new THREE.Vector3(MX, 0, DZ)).applyAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 2).add(new THREE.Vector3(MX, 0, DZ));
    return [p.x, p.z, r + Math.PI / 2, k];
  }), 0.8);
  const can = m.part('shield', 'components', [0, 16, 0], 1);
  can.add('steel', rotM(sm2.can), null, 30);

  // элементы платы: стабилизатор, кнопки, USB, светодиод, пассивы
  const parts = m.part('devboard_parts', 'components', [0, 7, 0], 3);
  const reg = sot(9, DZ - 6, 6.5, 3.5, 1.6, 3, 1, true, 0);
  const usbBridge = qfn(4, 4, 0.85, 12, DZ + 3, 5);
  parts.add('ic', merge([reg.body, usbBridge.body]));
  parts.add('tin', merge([reg.leads, usbBridge.pads]));
  putPassives(parts, [[4, DZ - 7, 0, 'c', 1.6, 0.8], [4, DZ - 4.5, 0, 'c', 1.6, 0.8], [14, DZ - 6, Math.PI / 2, 'c', 1.6, 0.8], [6, DZ + 4, 0, 'r'], [6, DZ + 5.6, 0, 'r'], [17, DZ + 3, Math.PI / 2, 'r'], [5, DZ + 0.8, 0, 'led', 1.6, 0.8], [5, DZ - 1.6, 0, 'led', 1.6, 0.8]]);
  const btns = m.part('devboard_buttons', 'components', [0, 11, 0], 2);
  for (const z of [DZ - 6.5, DZ + 6.5]) put(btns, tact(20.2, z, { s: 4.6, capR: 1.2, capH: 0.9 }), { body: 'plastic_black', frame: 'steel', cap: 'plastic_dark' });
  const u = m.part('devboard_usb', 'connectors', [9, 2, 0], 2);
  put(u, usb(DW / 2 - 2.9, DZ, { w: 8.9, h: 3.2, l: 7.2, rot: Math.PI / 2 }), { shell: 'steel', mouth: 'plastic_black', tongue: 'plastic_black' });
  const dh = m.part('devboard_headers', 'connectors', [0, -9, 0], 2);
  for (const sz of [-1, 1]) put(dh, headerBelow(0, DZ + sz * (DL / 2 - 1.6), 19, 1, T), { base: 'plastic_black', pins: 'gold' });

  // ================= модули (передний ряд)
  const ZM = 20;
  // 1) кнопка
  {
    const cx = -42;
    const w = 17;
    const l = 21;
    moduleBoard(m, 'button', cx, ZM, w, l);
    const c = m.part('button_parts', 'components', [0, 9, 0], 3);
    const tc = tact(cx, ZM + 2.5, { s: 6, capR: 1.8, capH: 1.6 });
    put(c, tc, { body: 'plastic_black', frame: 'steel' });
    // колпачок — отдельный узел: действие «нажатие» (R36), при разлёте поднимается выше корпуса кнопки
    const capN = m.part('button_cap', 'components', [0, 14, 0], 3, {}, { action: { type: 'press', axis: [0, -1, 0], depth: 1.0, note: 'ход колпачка вниз; ход утрирован для читаемости' } });
    capN.add('accent', tc.cap, null, 35);
    putPassives(c, [[cx - 4.5, ZM + 7.4, 0, 'r'], [cx + 4.5, ZM + 7.4, 0, 'c']]);
    m.anchor('button', [cx, 3.6, ZM + 2.5], 'Кнопка', 'Button', 'button_parts');
  }
  // 2) датчик влажности
  {
    const cx = -14;
    const w = 17;
    const l = 25;
    moduleBoard(m, 'humidity', cx, ZM, w, l);
    const c = m.part('humidity_sensor', 'components', [0, 12, 0], 2);
    const hz = ZM + 3.4;
    const H = 5.2;
    c.add('plastic_white', place(rbox(12, H, 15, 0.8, 0.45, 2), at(cx, H / 2 + 0.2, hz)), null, 30);
    // решётка из щелей (тёмные вставки на верхней грани)
    const slots = [];
    for (let i = 0; i < 4; i++) for (let k = 0; k < 5; k++) slots.push(place(box(1.6, 0.2, 1.7), at(cx - 3.6 + i * 2.4, H + 0.13, hz - 4.8 + k * 2.4)));
    c.add('plastic_dark', merge(slots));
    const legs = [];
    for (let i = 0; i < 4; i++) legs.push(place(box(0.5, 1.2, 0.3), at(cx - 3.81 + i * 2.54, 0.5, hz - 7.6)));
    c.add('tin', merge(legs));
    const cp = m.part('humidity_parts', 'components', [0, 6, 0], 3);
    putPassives(cp, [[cx - 5.5, ZM + 11.2, 0, 'r'], [cx + 5.5, ZM + 11.2, 0, 'c']]);
    m.anchor('humidity', [cx, H + 0.4, hz], 'Датчик влажности', 'Humidity sensor', 'humidity_sensor');
  }
  // 3) дисплей
  {
    const cx = 14;
    const w = 26;
    const l = 26;
    moduleBoard(m, 'display', cx, ZM, w, l);
    const d = m.part('display_panel', 'components', [0, 10, 0], 2);
    const pz = ZM + 2.6;
    // стекло панели (тёмное, глянец) на подложке, рамка-«бортик»
    d.add('plastic_black', place(rbox(25, 0.9, 16.5, 0.4, 0.15, 1), at(cx, 0.45, pz)), null, 30);
    d.add('glass_dark', place(rbox(24.4, 0.7, 15.6, 0.3, 0.12, 1), at(cx, 1.2, pz)), null, 30);
    d.add('flex', place(box(11, 0.12, 2.6), at(cx, 0.08, pz + 9.4)));
    // активная зона OLED — отдельная плоскость с UV 0..1 (u → +X, v = 1 у дальнего края −Z: «верх» экрана
    // при взгляде спереди). Материал oled_screen_mat: чёрный, emissive погашен; сцена кладёт CanvasTexture
    // с синусоидой в emissiveMap (R36). Пропорция 2:1, как у дисплея 128×64.
    const AW = 21.6;
    const AH = 10.8;
    const scr = m.part('oled_screen', 'components', [0, 10, 0], 2, { aspect: 2, pixels: [128, 64], uv: 'u→+X, v=1 у края −Z (верх экрана); CanvasTexture с flipY=true по умолчанию — изображение прямое' });
    scr.addRaw('oled_screen_mat', new THREE.PlaneGeometry(AW, AH, 1, 1), new THREE.Matrix4().makeRotationX(-Math.PI / 2).premultiply(at(cx, 1.565, pz - 1.0)));
    m.anchor('display', [cx, 1.6, pz], 'Дисплей', 'Display', 'display_panel');
  }
  // 4) карта памяти
  {
    const cx = 42;
    const w = 21;
    const l = 27;
    moduleBoard(m, 'sd', cx, ZM, w, l);
    const s = m.part('sd_socket', 'connectors', [0, 7, 0], 2);
    const sz = ZM + 4.2;
    s.add('steel', place(rbox(14.6, 1.8, 15.2, 0.5, 0.2, 1), at(cx, 0.9, sz)), null, 30);
    s.add('plastic_black', place(box(14.0, 1.0, 0.6), at(cx, 0.75, sz + 7.4)));
    const card = m.part('sd_card', 'extras', [0, 4, 12], 1);
    card.add('plastic_dark', place(rbox(11, 0.8, 15, 0.5, 0.15, 1), at(cx, 1.0, sz + 6.0)), null, 30);
    const cp = m.part('sd_parts', 'components', [0, 6, 0], 3);
    const reg = sot(cx - 6, ZM - 8, 2.9, 1.6, 1.0, 3, 2, false, 0);
    cp.add('ic', reg.body);
    cp.add('tin', reg.leads);
    putPassives(cp, [[cx + 3, ZM - 8.2, 0, 'c'], [cx + 6, ZM - 8.2, 0, 'r'], [cx + 8, ZM - 6.5, Math.PI / 2, 'r']]);
    m.anchor('sd', [cx, 1.8, sz], 'Карта памяти', 'Memory card', 'sd_socket');
  }

  m.anchor('wifi', [MX, 3.2, DZ], 'Модуль Wi-Fi', 'Wi-Fi module', 'shield');
  m.demo = {
    note: 'R36: сценарий действия, секунды от начала фазы turn; синусоиду рисует сцена в CanvasTexture (emissiveMap материала oled_screen_mat)',
    steps: [
      { at: 0, dur: 0.12, node: 'button_cap', do: 'press' },
      { at: 0.12, dur: 0.18, node: 'button_cap', do: 'release' },
      { at: 0.15, dur: 0.3, material: 'oled_screen_mat', intensity: 2.2, map: 'sine' },
      { at: 0.15, dur: 3.0, material: 'oled_screen_mat', do: 'scroll-sine' },
    ],
  };
  return m;
}

/** Плоская линия на высоте y в плоскости XZ (для «изображения» на экране дисплея). */
function placeFlat(x0, z0, x1, z1, w, y) {
  const len = Math.hypot(x1 - x0, z1 - z0);
  return place(box(len + w * 0.9, 0.04, w), new THREE.Matrix4().makeRotationY(-Math.atan2(z1 - z0, x1 - x0)).premultiply(at((x0 + x1) / 2, y, (z0 + z1) / 2)));
}
void slab;
void strokeXY;
void pad;

// Временная модель: круглый ёмкостный сенсор отпечатка + маленькая плата МК, соединённые гибким шлейфом.
import * as THREE from 'three';
import { fingerprintPattern } from './fingerprint-pattern.mjs';
import { Model, board, putBoard, put, putPassives, silkRect, qfn, usb, tact, crystal, shieldModule, ribbon, merge, place, at, box, rbox, lathe, v3, deg } from '../pcb-kit.mjs';

export function fingerprintLogin() {
  const m = new Model('fingerprint-login', { ru: 'Вход по отпечатку пальца', en: 'Fingerprint login' });
  m.view = { yaw: -26, elev: 34 };
  const T = 1.6;

  // ================= сенсор
  const SX = -19;
  const SZ = 3;
  const R = 14;
  const y0 = -T;
  const housing = m.part('sensor_housing', 'base', [0, 0, 0], 0);
  housing.add('plastic_dark', lathe([
    [0, y0], [R - 0.8, y0], [R, y0 + 0.6], [R, 4.2], [R - 0.3, 4.9], [R - 1.1, 5.2], [12.8, 5.2], [12.8, 4.6], [0, 4.6],
  ], 64).translate(SX, 0, SZ), null, 40);
  // язычок выхода шлейфа
  housing.add('plastic_dark', place(rbox(5, 2.2, 8.4, 0.6, 0.3, 2), at(SX + R - 0.6, y0 + 1.1, SZ)), null, 30);

  const die = m.part('sensor_die', 'components', [0, 7, 0], 3);
  die.add('ic', place(rbox(12.6, 0.5, 12.6, 0.4, 0.1, 1), at(SX, 4.85, SZ)), null, 30);
  // тонкая решётка матрицы (золото) — без надписей
  const grid = [];
  for (let i = 0; i < 9; i++) {
    grid.push(place(box(10.6, 0.03, 0.12), at(SX, 5.12, SZ - 5.2 + i * 1.3)));
    grid.push(place(box(0.12, 0.03, 10.6), at(SX - 5.2 + i * 1.3, 5.12, SZ)));
  }
  die.add('gold', merge(grid));

  const ring = m.part('sensor_ring', 'components', [0, 14, 0], 2);
  ring.add('steel', lathe([
    [10.9, 4.8], [12.7, 4.8], [12.75, 6.3], [12.55, 6.85], [12.1, 7.05], [11.45, 7.05], [11.0, 6.75], [10.9, 6.3], [10.9, 4.8],
  ], 72).translate(SX, 0, SZ), null, 50);

  // световод-подсветка между стеклом и стальным кольцом (материал sensor_glow, сцена зажигает при касании)
  ring.add('sensor_glow', lathe([
    [10.25, 5.0], [10.95, 5.0], [10.95, 6.62], [10.85, 6.78], [10.5, 6.82], [10.25, 6.72], [10.25, 5.0],
  ], 72).translate(SX, 0, SZ), null, 50);

  const glass = m.part('sensor_glass', 'components', [0, 22, 0], 1);
  glass.add('glass_dark', lathe([[0, 5.3], [10.2, 5.3], [10.2, 6.35], [9.95, 6.6], [0, 6.7]], 72).translate(SX, 0, SZ), null, 50);

  // ================= плата МК
  const BX = 15;
  const BZ = -1;
  const BW = 24;
  const BL = 36;
  const pcb = m.part('board', 'base', [0, 0, 0], 0);
  putBoard(pcb, board({ w: BW, l: BL, r: 1.6, cx: BX, cz: BZ }, T, [-1, 1].map((sx) => ({ x: BX + sx * (BW / 2 - 2.2), z: BZ - BL / 2 + 2.2, d: 2.0, ring: 0.6 }))));
  const cast = [];
  for (const sx of [-1, 1]) for (let i = 0; i < 11; i++) cast.push(place(box(1.4, 0.04, 1.0), at(BX + sx * (BW / 2 - 0.7), 0.02, BZ - 12 + i * 2.54)));
  pcb.add('gold', merge(cast));
  pcb.add('silk', silkRect(BX, BZ - 6.5, 15, 20, 0.15));

  const MZ = BZ - 6.5;
  const sm = shieldModule(BX, MZ, { w: 14, l: 19, can: 13, canL: 13.4, h: 2.4 });
  const mod = m.part('mcu_module', 'components', [0, 5, 0], 2);
  mod.add('mask', sm.pcb);
  mod.add('copper', sm.antenna);
  mod.add('gold', sm.castel);
  const chipQ = qfn(4.5, 4.5, 0.8, BX, MZ + 2.2, 5);
  const xt = crystal(BX + 4, MZ - 0.4, { w: 2.5, l: 2.0, h: 0.7 });
  for (const g of [chipQ.body, chipQ.pads, xt.can, xt.base]) g.translate(0, 0.8, 0);
  mod.add('ic', chipQ.body);
  mod.add('tin', chipQ.pads);
  mod.add('steel', xt.can);
  mod.add('ceramic', xt.base);
  const can = m.part('mcu_shield', 'components', [0, 12, 0], 1);
  can.add('steel', sm.can, null, 30);

  const parts = m.part('board_parts', 'components', [0, 6, 0], 3);
  putPassives(parts, [[BX - 6, BZ + 6, 0, 'c', 1.6, 0.8], [BX - 6, BZ + 8, 0, 'c', 1.6, 0.8], [BX + 6.5, BZ + 6, Math.PI / 2, 'r'], [BX + 8.2, BZ + 6, Math.PI / 2, 'r']]);
  const reg = qfn(3, 3, 0.9, BX, BZ + 8.5, 3);
  parts.add('ic', reg.body);
  parts.add('tin', reg.pads);
  // индикатор замка: светодиод 3 мм (материал lock_led, сцена зажигает зелёным после касания пальца)
  const lock = m.part('lock_indicator', 'components', [0, 8, 0], 3);
  const LX = BX + 1.5;
  const LZ = BZ + 5.4;
  lock.add('lock_led', lathe([
    [0, 1.0], [1.5, 1.0], [1.5, 3.6], [1.42, 4.0], [1.2, 4.4], [0.85, 4.7], [0.45, 4.86], [0, 4.9],
  ], 36).translate(LX, 0, LZ), null, 40);
  lock.add('lock_led', lathe([[0, 0], [1.78, 0], [1.8, 0.1], [1.8, 0.95], [1.7, 1.05], [0, 1.05]], 36).translate(LX, 0, LZ), null, 40);
  const btn = m.part('board_buttons', 'components', [0, 9, 0], 2);
  for (const sx of [-1, 1]) put(btn, tact(BX + sx * 6.4, BZ + 13.2, { s: 4.4, capR: 1.1, capH: 0.9 }), { body: 'plastic_black', frame: 'steel', cap: 'plastic_dark' });
  const u = m.part('usb', 'connectors', [0, 2, 9], 2);
  put(u, usb(BX, BZ + BL / 2 - 3.1, { w: 8.9, h: 3.2, l: 7.0 }), { shell: 'steel', mouth: 'plastic_black', tongue: 'plastic_black' });

  // разъём шлейфа (ZIF): чёрный корпус + светлый фиксатор
  const fx = BX - 7.4;
  const fz = BZ + 3;
  const fpc = m.part('fpc_connector', 'connectors', [0, 5, 0], 3);
  fpc.add('plastic_black', place(rbox(3.6, 1.6, 9.6, 0.3, 0.15, 1), at(fx, 0.8, fz)), null, 30);
  fpc.add('plastic_white', place(rbox(1.4, 0.7, 9.0, 0.2, 0.1, 1), at(fx - 1.9, 0.75, fz)), null, 30);

  // ================= гибкий шлейф (между сенсором и платой)
  const cable = m.part('flex_cable', 'extras', [0, 3, 0], 4);
  const pts = [v3(SX + R + 1.7, y0 + 1.3, SZ), v3(SX + R + 4.2, 1.2, SZ - 0.1), v3(SX + R + 7.6, 2.3, (SZ + fz) / 2), v3(fx - 4.2, 1.7, fz + 0.05), v3(fx - 2.2, 1.0, fz)];
  const rb = ribbon(pts, 6.4, 0.16, v3(0, 1, 0), 48, v3(0, 0, 1));
  cable.add('flex', rb.geom, null, 60);
  // золотые контакты на концах шлейфа
  cable.add('gold', merge([place(box(1.6, 0.05, 5.2), at(fx - 2.4 + 0.2, 1.1, fz))]));

  // ================= «отпечаток» вместо пальца (раунд 3, правка 3): плоский папиллярный рисунок, сгенерированный кодом
  // (поле фазы витков ядра + дуг основания → гребни cos(2πφ/шаг) > порог, обрезка по контуру подушечки, минуции —
  // разрывы гребней). Светящиеся оранжевые линии (HUD), без подложки; лежит на стекле по его куполу. Подушечка
  // 15,5 × 18,6 мм — внутри стекла Ø 20,4 мм (0,91 × Ø). Начало узла — точка касания (центр стекла); в покое рисунок
  // висит над стеклом на 9 мм и «печатается» на него вертикально (старт внутри рамки HUD собранной модели).
  {
    const GLASS_R = 9.95; // рабочий радиус купола стекла (см. sensor_glass)
    const glassY = (r) => 6.7 - (0.1 * Math.min(r, GLASS_R)) / GLASS_R; // верх стекла: 6,70 в центре → 6,60 у края
    const contact = v3(SX, 6.72, SZ); // центр стекла
    const rest = v3(0, 9, 0); // смещение покоя от точки касания, мм
    const yaw = deg(-14); // ось подушечки чуть повёрнута — естественнее, чем строго по оси датчика
    const cs = Math.cos(yaw);
    const sn = Math.sin(yaw);
    const tris = fingerprintPattern();
    const pos = new Float32Array(tris.length * 9);
    let k = 0;
    for (const tri of tris) {
      // u — поперёк пальца (+X), v — к кончику (−Z)
      const p3 = tri.map(([u, v]) => {
        const x = u * cs + v * sn;
        const z = u * sn - v * cs;
        return [SX + x + rest.x, glassY(Math.hypot(x, z)) + 0.05 + rest.y, SZ + z + rest.z];
      });
      // лицом вверх (+Y): (b − a) × (c − a) по Y > 0
      const ny = (p3[1][2] - p3[0][2]) * (p3[2][0] - p3[0][0]) - (p3[1][0] - p3[0][0]) * (p3[2][2] - p3[0][2]);
      for (const q of ny >= 0 ? p3 : [p3[0], p3[2], p3[1]]) for (const c of q) pos[k++] = c;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const finger = m.part('finger', 'extras', null, 0, {}, {
      pivot: contact.clone().add(rest).toArray(),
      bounds: false,
      action: { type: 'approach', target: contact.toArray(), hidden: true, note: 'папиллярный рисунок ложится на стекло сенсора; вне действия узел скрыт' },
    });
    finger.add('print_ridge', g, null, 10);
  }
  m.demo = {
    note: 'R36: сценарий действия, секунды от начала фазы turn',
    steps: [
      { at: 0, dur: 0.7, node: 'finger', do: 'approach', ease: 'power2.out' },
      { at: 0.7, dur: 0.35, material: 'sensor_glow', intensity: 3 },
      { at: 1.25, dur: 0.15, material: 'lock_led', intensity: 4 },
      { at: 2.4, dur: 0.6, node: 'finger', do: 'retreat' },
      { at: 2.6, dur: 0.5, material: 'sensor_glow', intensity: 0 },
    ],
  };

  m.anchor('fingerprint', [SX, 6.7, SZ], 'Сенсор отпечатка', 'Fingerprint sensor', 'sensor_glass');
  m.anchor('mcu', [BX, 3.2, MZ], 'Микроконтроллер', 'Microcontroller', 'mcu_shield');
  m.anchor('cable', [-1, 4.7, SZ + 1.2], 'Шлейф', 'Flat cable', 'flex_cable');
  m.anchor('usb', [BX, 3.2, BZ + BL / 2], 'USB', 'USB', 'usb');
  void THREE;
  return m;
}

// Временная модель: круглый ёмкостный сенсор отпечатка + маленькая плата МК, соединённые гибким шлейфом.
import * as THREE from 'three';
import { Model, board, putBoard, put, putPassives, silkRect, qfn, usb, tact, crystal, shieldModule, ribbon, merge, place, at, box, rbox, lathe, v3 } from '../pcb-kit.mjs';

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

  const glass = m.part('sensor_glass', 'components', [0, 22, 0], 1);
  glass.add('glass_dark', lathe([[0, 5.3], [10.9, 5.3], [10.9, 6.35], [10.6, 6.6], [0, 6.7]], 72).translate(SX, 0, SZ), null, 50);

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
  putPassives(parts, [[BX - 6, BZ + 6, 0, 'c', 1.6, 0.8], [BX - 6, BZ + 8, 0, 'c', 1.6, 0.8], [BX + 6.5, BZ + 6, Math.PI / 2, 'r'], [BX + 8.2, BZ + 6, Math.PI / 2, 'r'], [BX + 2, BZ + 4.8, 0, 'led', 1.6, 0.8]]);
  const reg = qfn(3, 3, 0.9, BX, BZ + 8.5, 3);
  parts.add('ic', reg.body);
  parts.add('tin', reg.pads);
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

  m.anchor('fingerprint', [SX, 6.7, SZ], 'Сенсор отпечатка', 'Fingerprint sensor', 'sensor_glass');
  m.anchor('mcu', [BX, 3.2, MZ], 'Микроконтроллер', 'Microcontroller', 'mcu_shield');
  m.anchor('cable', [-1, 4.7, SZ + 1.2], 'Шлейф', 'Flat cable', 'flex_cable');
  m.anchor('usb', [BX, 3.2, BZ + BL / 2], 'USB', 'USB', 'usb');
  void THREE;
  return m;
}

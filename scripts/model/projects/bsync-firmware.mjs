// Временная модель: компактный модуль с МК + отдельный адаптер USB-JTAG в корпусе, плоский шлейф между ними.
import * as THREE from 'three';
import { Model, board, putBoard, put, putPassives, bus, rotY, silkRect, silkCorners, silkDot, qfp, qfn, crystal, usb, header, ribbon, merge, place, at, box, rbox, v3 } from '../pcb-kit.mjs';

export function bsyncFirmware() {
  const m = new Model('bsync-firmware', { ru: 'Прошивка модуля BSync', en: 'Flashing the BSync module' });
  m.view = { yaw: -36, elev: 30 };
  const T = 1.6;
  // разлёт вбок (С-3Д3): начинка модуля уходит влево, крышка адаптера — вправо и чуть назад, шлейф — между ними;
  // подъём небольшой — разнесённый вид шире, чем выше
  const EX = { mod: -26, in: 0, usb: 10, sock: 0, cab: -12, cabY: 12, top: 48, topY: 6, topZ: -12 };

  // ================= модуль (спереди)
  const MX = -4;
  const MZ = 28;
  const MW = 28;
  const ML = 28;
  const mb = m.part('module_board', 'base', [0, 0, 0], 0);
  putBoard(mb, board({ w: MW, l: ML, r: 1.2, cx: MX, cz: MZ }, T));
  // торцевые контакты («зубцы»): площадка сверху + металлизация на торце
  const cast = [];
  for (const sx of [-1, 1])
    for (let i = 0; i < 9; i++) {
      const z = MZ - 10.2 + i * 2.54;
      cast.push(place(box(1.6, 0.05, 1.2), at(MX + sx * (MW / 2 - 0.8), 0.025, z)), place(box(0.06, T, 1.2), at(MX + sx * (MW / 2 + 0.03), -T / 2, z)));
    }
  for (let i = 0; i < 9; i++) {
    const x = MX - 10.2 + i * 2.54;
    cast.push(place(box(1.2, 0.05, 1.6), at(x, 0.025, MZ + ML / 2 - 0.8)), place(box(1.2, T, 0.06), at(x, -T / 2, MZ + ML / 2 + 0.03)));
  }
  mb.add('gold', merge(cast));
  const pins9 = Array.from({ length: 9 }, (_, i) => -2 + i * 0.5);
  const toR = Array.from({ length: 9 }, (_, i) => 12.2 - i * 2.54);
  const toF = Array.from({ length: 9 }, (_, i) => -10.2 + i * 2.54);
  const cM = at(MX, 0, MZ + 2);
  mb.add('trace', merge([
    bus(pins9, toR, 4.6, MW / 2 - 1.7, 5.8, 0.5, 0.22, rotY(Math.PI / 2).premultiply(cM)),
    bus(pins9, toR.map((v) => -v), 4.6, MW / 2 - 1.7, 5.8, 0.5, 0.22, rotY(-Math.PI / 2).premultiply(cM)),
    bus(pins9, toF, 4.6, ML / 2 - 2 - 1.7, 5.8, 0.5, 0.22, cM),
  ]));
  mb.add('silk', merge([silkCorners(MX, MZ + 2, 10.4, 10.4, 1.3), silkDot(MX - 4.4, MZ + 6.4, 0.35), silkRect(MX + 4, MZ - 10, 8.6, 4.4, 0.12)]));

  const mcu = m.part('module_mcu', 'components', [EX.mod, 11, 4], 2);
  put(mcu, qfp(7, 12, 0.5, 1.4, 1.0, MX, MZ + 2), { body: 'ic', leads: 'tin', mark: 'ic_mark' });
  const mp = m.part('module_parts', 'components', [EX.mod, 6, 4], 3);
  const xt = crystal(MX - 8.6, MZ - 6, { w: 3.2, l: 2.5, h: 0.75 });
  mp.add('steel', xt.can);
  mp.add('ceramic', xt.base);
  const list = [];
  for (let i = 0; i < 4; i++) list.push([MX - 8.6, MZ - 1 + i * 2, 0, i % 2 ? 'c' : 'r'], [MX + 8.6, MZ - 1 + i * 2, 0, i % 2 ? 'r' : 'c']);
  list.push([MX - 3, MZ + 9.6, 0, 'c'], [MX + 1, MZ + 9.6, 0, 'c'], [MX - 4.5, MZ - 6.2, Math.PI / 2, 'r'], [MX - 2.6, MZ - 6.2, Math.PI / 2, 'led', 1.6, 0.8]);
  putPassives(mp, list);
  const mh = m.part('module_header', 'connectors', [EX.mod, 4, 4], 3);
  put(mh, header(MX + 4, MZ - 10, 5, 2, { p: 1.27, above: 3.2, below: 2.0, baseH: 1.6 }), { base: 'plastic_black', pins: 'gold' });

  // ================= адаптер USB-JTAG (сзади), корпус из двух половин
  const AX = 6;
  const AZ = -18;
  const AW = 44;
  const AL = 22;
  const yb0 = -T;
  const shellB = m.part('adapter_shell_bottom', 'base', [0, 0, 0], 0);
  shellB.add('plastic_dark', place(rbox(AW, 4.6, AL, 3.0, 1.0, 3), at(AX, yb0 + 2.3, AZ)), null, 35);
  const shellT = m.part('adapter_shell_top', 'extras', [EX.top, EX.topY, EX.topZ], 1);
  shellT.add('plastic_dark', place(rbox(AW, 4.4, AL, 3.0, 1.0, 3), at(AX, yb0 + 4.85 + 2.2, AZ)), null, 35);
  shellT.add('accent', place(rbox(AW - 10, 0.08, 1.2, 0.5, 0.02, 1), at(AX, yb0 + 9.28, AZ + AL / 2 - 4)), null, 35);
  shellT.add('led_lens', place(new THREE.CylinderGeometry(0.7, 0.7, 0.1, 16), at(AX - AW / 2 + 6, yb0 + 9.3, AZ - 4)));
  // внутренняя плата: микросхема-мост, кварц, пассивы
  const ib = m.part('adapter_board', 'components', [EX.in, 6, 0], 3);
  putBoard(ib, board({ w: AW - 4, l: AL - 4, r: 1.0, cx: AX, cz: AZ }, 1.0));
  for (const it of ib.items) it.geom.translate(0, yb0 + 3.0, 0);
  const ia = m.part('adapter_chip', 'components', [EX.in, 12, 0], 2);
  const q = qfn(6, 6, 0.9, AX + 2, AZ, 6);
  for (const g of [q.body, q.pads]) g.translate(0, yb0 + 3.0, 0);
  ia.add('ic', q.body);
  ia.add('tin', q.pads);
  const ap = m.part('adapter_parts', 'components', [EX.in, 9, 0], 3);
  const axt = crystal(AX - 9, AZ - 3, { w: 3.2, l: 2.5, h: 0.75, y: yb0 + 3.0 });
  ap.add('steel', axt.can);
  ap.add('ceramic', axt.base);
  const al = [];
  for (let i = 0; i < 4; i++) al.push([AX + 8, AZ - 4 + i * 2.4, 0, i % 2 ? 'c' : 'r'], [AX - 13 + (i % 2) * 2.2, AZ + 2 + Math.floor(i / 2) * 2, 0, 'c']);
  putPassives(ap, al, yb0 + 3.0);
  // USB (торец −X) и экранированная колодка 2×5 (торец +Z)
  const u = m.part('adapter_usb', 'connectors', [EX.usb, 2, 9], 3);
  put(u, usb(AX + AW / 2 - 1.5, AZ, { w: 8.9, h: 3.2, l: 7.6, y: yb0 + 3.0, rot: Math.PI / 2 }), { shell: 'steel', mouth: 'plastic_black', tongue: 'plastic_black' });
  const sh = m.part('adapter_socket', 'connectors', [EX.sock, 3, 8], 3);
  const SZ0 = AZ + AL / 2 + 1.2;
  sh.add('plastic_black', merge([
    place(rbox(11.6, 5.6, 7.2, 0.5, 0.25, 1), at(0, 0, 0)),
  ]).translate(0, yb0 + 3.0 + 2.8, SZ0), null, 30);
  sh.add('plastic_dark', place(rbox(9.6, 3.6, 0.4, 0.3, 0.1, 1), at(0, yb0 + 3.0 + 2.8, SZ0 + 3.45)), null, 30);

  // ================= шлейф с двумя вилками (одна деталь)
  const cab = m.part('jtag_cable', 'extras', [EX.cab, EX.cabY, 4], 2);
  const hx = MX + 4;
  const plugTop = 1.6 + 3.2 + 0.6;
  cab.add('plastic_black', place(rbox(8.4, 4.6, 5.2, 0.4, 0.2, 1), at(hx, 1.6 + 0.6 + 2.3, MZ - 10)), null, 30);
  cab.add('plastic_black', place(rbox(8.4, 3.0, 6.0, 0.4, 0.2, 1), at(hx, yb0 + 3.0 + 2.8, SZ0 + 5.2)), null, 30);
  const ye = yb0 + 3.0 + 2.8;
  const pts = [v3(hx, plugTop + 0.3, MZ - 10), v3(hx, plugTop + 4.0, MZ - 10.6), v3(hx, plugTop + 6.0, MZ - 15), v3(hx, ye + 3.6, SZ0 + 13.5), v3(hx, ye + 0.6, SZ0 + 10.2), v3(hx, ye, SZ0 + 8.2)];
  const W = 6.4;
  const r1 = ribbon(pts, W, 0.9, v3(0, 1, 0), 64, v3(1, 0, 0));
  cab.add('ribbon', r1.geom, null, 60);
  const r2 = ribbon(pts.map((p) => p.clone().add(v3(-W / 2 + 0.45, 0, 0))), 0.9, 0.94, v3(0, 1, 0), 64, v3(1, 0, 0));
  cab.add('accent', r2.geom, null, 60);

  m.anchor('mcu', [MX, 1.6, MZ + 2], 'Микроконтроллер', 'Microcontroller', 'module_mcu');
  m.anchor('module', [MX - MW / 2 + 1, 0.1, MZ + ML / 2 - 1], 'Модуль', 'Module', 'module_board');
  m.anchor('adapter', [AX + 10, yb0 + 9.1, AZ], 'Адаптер USB-JTAG', 'USB-JTAG adapter', 'adapter_shell_top');
  m.anchor('cable', [hx, plugTop + 6.4, MZ - 15], 'Шлейф', 'Ribbon cable', 'jtag_cable');
  m.anchor('usb', [AX + AW / 2 + 2, yb0 + 4.6, AZ], 'USB', 'USB', 'adapter_usb');
  return m;
}

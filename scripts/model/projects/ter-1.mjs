// Временная модель: отладочная плата с МК в корпусе LQFP в центре, гребёнки по краям, USB, кнопка сброса, кварц.
// Обобщённо: число выводов, номиналы и маркировки не показаны.
import * as THREE from 'three';
import { Model, board, putBoard, put, putPassives, pad, silkRect, silkCorners, silkDot, qfp, sot, usb, tact, crystal, header, bus, trace, rotY, merge, place, at } from '../pcb-kit.mjs';

export function ter1() {
  const m = new Model('ter-1', { ru: 'ter-1 — отладочная плата', en: 'ter-1 development board' });
  m.view = { yaw: -30, elev: 34 };
  const W = 68;
  const L = 44;
  const T = 1.6;
  const holes = [-1, 1].flatMap((sx) => [-1, 1].map((sz) => ({ x: sx * (W / 2 - 3.2), z: sz * (L / 2 - 3.2), d: 3.2, ring: 1.0 })));
  const base = m.part('board', 'base', [0, 0, 0], 0);
  putBoard(base, board({ w: W, l: L, r: 2.5 }, T, holes));

  // площадки МК и прочие
  const pads = [];
  for (let side = 0; side < 4; side++) {
    const r = new THREE.Matrix4().makeRotationY((side * Math.PI) / 2);
    for (let i = 0; i < 16; i++) pads.push(place(pad(5.45, -3.75 + i * 0.5, 1.1, 0.28), r));
  }
  const vg = new THREE.CylinderGeometry(0.25, 0.25, 0.04, 8);
  for (let i = 0; i < 22; i++) {
    const a = (i / 22) * Math.PI * 2;
    pads.push(place(vg, at(Math.cos(a) * 9.2, 0.02, Math.sin(a) * 9.2)));
  }
  base.add('gold', merge(pads));
  // дорожки: МК → гребёнки (спереди и сзади), → отладочный разъём, питание от USB
  const mcuPins = Array.from({ length: 16 }, (_, i) => -3.75 + i * 0.5);
  const hdrPins = Array.from({ length: 16 }, (_, i) => -26.67 + (i + 3) * 2.54);
  const tr = [
    bus(mcuPins, hdrPins, 6.1, L / 2 - 3.6 - 1.3, 7.6, 0.55, 0.22),
    bus(mcuPins, hdrPins, 6.1, L / 2 - 3.6 - 1.3, 7.6, 0.55, 0.22, rotY(Math.PI)),
    bus([-0.75, -0.25, 0.25, 0.75], [-3.81, -1.27, 1.27, 3.81], 6.1, W / 2 - 5.5 - 1.6, 9.5, 0.6, 0.22, rotY(Math.PI / 2)),
    trace([[-27, 4], [-25, 4], [-22, 7]], 0.9),
    trace([[-22, 11], [-22, 13.5], [-14, 13.5], [-9.5, 9]], 0.6),
    trace([[-27, 3], [-24, 0], [-22, 0]], 0.6),
  ];
  base.add('trace', merge(tr));
  base.add('silk', merge([
    silkCorners(0, 0, 13.2, 13.2, 1.6),
    silkDot(-5.7, 5.7, 0.4),
    silkRect(0, -(L / 2 - 3.6), 57, 3.1, 0.15),
    silkRect(0, L / 2 - 3.6, 57, 3.1, 0.15),
    silkRect(W / 2 - 5.5, 0, 3.1, 11.2, 0.15),
  ]));

  // ================= компоненты
  const mcu = m.part('mcu', 'components', [0, 18, 0], 2);
  put(mcu, qfp(10, 16, 0.5, 1.4, 1.0), { body: 'ic', leads: 'tin', mark: 'ic_mark' });

  const xt = m.part('crystal', 'components', [0, 11, 0], 3);
  put(xt, crystal(0, -11.2, { w: 11.4, l: 4.7, h: 3.4 }), { can: 'steel', base: 'ceramic' });

  const reg = m.part('regulator', 'components', [0, 9, 0], 3);
  const r1 = sot(-22, 9, 6.5, 3.5, 1.6, 3, 1, true, 0);
  const r2 = sot(-22, -1, 2.9, 1.6, 1.0, 3, 2, false, Math.PI);
  reg.add('ic', merge([r1.body, r2.body]));
  reg.add('tin', merge([r1.leads, r2.leads]));

  const pas = m.part('passives', 'components', [0, 7, 0], 4);
  const list = [];
  for (let i = 0; i < 5; i++) list.push([-4 + i * 2, 8.4, 0, i % 2 ? 'r' : 'c'], [-4 + i * 2, -8.4, 0, i % 2 ? 'c' : 'r'], [8.4, -4 + i * 2, Math.PI / 2, i % 2 ? 'r' : 'c'], [-8.4, -4 + i * 2, Math.PI / 2, 'c']);
  list.push([-7.6, -11.2, Math.PI / 2, 'c'], [7.6, -11.2, Math.PI / 2, 'c']);
  list.push([-17, 9, Math.PI / 2, 'c', 2.0, 1.25], [-27, 9, Math.PI / 2, 'c', 2.0, 1.25], [-17, -1, Math.PI / 2, 'c'], [-27, -2, Math.PI / 2, 'r']);
  list.push([16, 11, 0, 'led', 1.6, 0.8], [16, 13, 0, 'led', 1.6, 0.8], [19, 11, 0, 'r'], [19, 13, 0, 'r']);
  list.push([14, -6, 0, 'r'], [14, -4, 0, 'c']);
  putPassives(pas, list);

  const btn = m.part('reset_button', 'components', [0, 12, 0], 2);
  put(btn, tact(16, -2, { s: 6, capR: 1.75, capH: 1.5 }), { body: 'plastic_black', frame: 'steel', cap: 'accent' });

  // ================= разъёмы
  const hf = m.part('header_front', 'connectors', [0, 4, 12], 3);
  put(hf, header(0, L / 2 - 3.6, 22, 1, { above: 6, below: 2.8 }), { base: 'plastic_black', pins: 'gold' });
  const hb = m.part('header_back', 'connectors', [0, 4, -12], 3);
  put(hb, header(0, -(L / 2 - 3.6), 22, 1, { above: 6, below: 2.8 }), { base: 'plastic_black', pins: 'gold' });
  const hs = m.part('header_debug', 'connectors', [9, 4, 0], 3);
  put(hs, header(W / 2 - 5.5, 0, 1, 4, { above: 6, below: 2.8 }), { base: 'plastic_black', pins: 'gold' });
  const u = m.part('usb', 'connectors', [-10, 3, 0], 3);
  put(u, usb(-(W / 2 - 3.3), 4, { w: 8.9, h: 3.2, l: 7.4, rot: -Math.PI / 2 }), { shell: 'steel', mouth: 'plastic_black', tongue: 'plastic_black' });

  m.anchor('mcu', [0, 1.6, 0], 'Микроконтроллер', 'Microcontroller', 'mcu');
  m.anchor('headers', [12, 6, L / 2 - 3.6], 'Гребёнки выводов', 'Pin headers', 'header_front');
  m.anchor('usb', [-(W / 2 - 1), 3.2, 4], 'USB', 'USB', 'usb');
  m.anchor('reset', [16, 3.5, -2], 'Кнопка сброса', 'Reset button', 'reset_button');
  m.anchor('crystal', [0, 3.6, -11.2], 'Кварц', 'Crystal', 'crystal');
  return m;
}

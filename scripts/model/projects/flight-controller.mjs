// Временная модель: полётный контроллер (обобщённая квадратная плата, без маркировок и номиналов).
import * as THREE from 'three';
import { Model, board, putBoard, put, pad, bus, trace, rotY, silkRect, silkCorners, silkLine, silkDot, qfp, qfn, chip, sot, crystal, usb, jst, merge, place, at, lathe, roundedCylProfile, box } from '../pcb-kit.mjs';

export function flightController() {
  const m = new Model('flight-controller', { ru: 'Полётный контроллер', en: 'Flight controller' });
  m.view = { yaw: -32, elev: 32, exploded: { elev: 30 } };
  const S = 36;
  // разлёт по диагонали «снизу-слева → вверх-вправо» (С-3Д3): крепёж уходит влево-вниз, компоненты и винты — вправо-вверх,
  // подъём небольшой — разнесённый вид шире, чем выше
  const FX = { mount: -32, mountY: -12, comp: 42, compY: 12, screwY: 20 };
  const t = 1.6;
  const H = 15.25;
  const holes = [-1, 1].flatMap((sx) => [-1, 1].map((sz) => ({ x: sx * H, z: sz * H, d: 3.2, ring: 1.0 })));

  // ---------- основание: плата, площадки, шелкография
  const base = m.part('board', 'base', [0, 0, 0], 0);
  putBoard(base, board({ w: S, l: S, r: 3.2 }, t, holes));
  const pads = [];
  // площадки под выводы МК
  for (let side = 0; side < 4; side++) {
    const r = new THREE.Matrix4().makeRotationY((side * Math.PI) / 2);
    for (let i = 0; i < 16; i++) pads.push(place(pad(5.45, -3.75 + i * 0.5, 1.1, 0.28), r));
  }
  // торцевые площадки выходов (ряды у переднего края)
  for (const sx of [-1, 1]) for (let i = 0; i < 4; i++) pads.push(pad(sx * (8.2 + i * 2.2), 15.6, 1.4, 2.0));
  for (let i = 0; i < 6; i++) pads.push(pad(-5.5 + i * 2.2, -15.8, 1.2, 1.6));
  // переходные отверстия (крошечные золотые точки)
  const vias = [];
  const vg = new THREE.CylinderGeometry(0.22, 0.22, 0.04, 10);
  const rnd = mulberry(7);
  for (let i = 0; i < 46; i++) {
    const x = (rnd() - 0.5) * 26;
    const z = (rnd() - 0.5) * 26;
    if (Math.abs(x) < 7.5 && Math.abs(z) < 7.5) continue;
    if (Math.hypot(Math.abs(x) - H, Math.abs(z) - H) < 4) continue;
    vias.push(place(vg, at(x, 0.02, z)));
  }
  base.add('gold', merge([...pads, ...vias]));
  const tr = [
    // вперёд: к площадкам выходов и к USB
    bus([-3.75, -3.25, -2.75, -2.25, 2.25, 2.75, 3.25, 3.75], [-14.8, -12.6, -10.4, -8.2, 8.2, 10.4, 12.6, 14.8], 6.1, 14.6, 9.2, 0.55, 0.22),
    trace([[-0.25, 6.1], [-0.25, 10.8]], 0.22),
    trace([[0.25, 6.1], [0.25, 10.8]], 0.22),
    // вправо и влево: к разъёмам
    bus([3.75, 3.25, 2.75, 2.25, 1.75, 1.25], [8.625, 7.375, 6.125, 4.875, 3.625, 2.375], 6.1, 11.8, 9.4, 0.5, 0.22, rotY(Math.PI / 2)),
    bus([-1.25, -1.75, -2.25, -2.75], [-3.125, -4.375, -5.625, -6.875], 6.1, 11.8, 9.4, 0.5, 0.22, rotY(Math.PI / 2)),
    bus([-3.75, -3.25, -2.75, -2.25, -1.75, -1.25], [-8.625, -7.375, -6.125, -4.875, -3.625, -2.375], 6.1, 11.8, 9.4, 0.5, 0.22, rotY(-Math.PI / 2)),
    bus([1.25, 1.75, 2.25, 2.75], [3.125, 4.375, 5.625, 6.875], 6.1, 11.8, 9.4, 0.5, 0.22, rotY(-Math.PI / 2)),
    // назад: к заднему разъёму
    bus([-1.75, -1.25, -0.75, -0.25, 0.25, 0.75, 1.25, 1.75], [-4.375, -3.125, -1.875, -0.625, 0.625, 1.875, 3.125, 4.375], 6.1, 11.4, 7.4, 0.5, 0.22, rotY(Math.PI)),
  ];
  base.add('trace', merge(tr));
  base.add('silk', merge([
    silkCorners(0, 0, 13.2, 13.2, 1.6),
    silkDot(-5.6, 5.6, 0.4),
    silkRect(-8.4, 6.6, 4.4, 4.4),
    silkLine(-3, -12.2, 0, -14.4, 0.25),
    silkLine(3, -12.2, 0, -14.4, 0.25),
    silkLine(0, -9.6, 0, -14.2, 0.25),
    silkRect(0, 0, S - 3.2, S - 3.2, 0.12),
  ]));

  // ---------- компоненты
  const mcu = m.part('mcu', 'components', [FX.comp, FX.compY + 6, 0], 2);
  const q = qfp(10, 16, 0.5, 1.4, 1.0);
  put(mcu, q, { body: 'ic', leads: 'tin', mark: 'ic_mark' });

  const sensor = m.part('sensor', 'components', [FX.comp, FX.compY + 3, 0], 3);
  put(sensor, qfn(3, 3, 0.9, -8.4, 6.6, 4), { body: 'ic', pads: 'tin' });
  sensor.add('ic_mark', place(lathe([[0, 0], [0.18, 0], [0.18, 0.01], [0, 0.01]], 12), at(-9.4, 0.93, 7.6)));

  const xtal = m.part('crystal', 'components', [FX.comp, FX.compY + 3, 0], 3);
  put(xtal, crystal(7.8, -6.2, { w: 3.2, l: 2.5, h: 0.75 }), { can: 'steel', base: 'ceramic' });

  const pas = m.part('passives', 'components', [FX.comp, FX.compY, 0], 4);
  const bodies = [];
  const ends = [];
  const caps = [];
  const addChip = (x, z, rot = 0, cap = false, L = 1.0, W = 0.5) => {
    const c = chip(x, z, L, W, 0.4, rot);
    (cap ? caps : bodies).push(c.body);
    ends.push(c.ends);
  };
  for (let i = 0; i < 6; i++) {
    addChip(-4 + i * 1.6, 7.6, 0, i % 2 === 0);
    addChip(-4 + i * 1.6, -7.6, 0, i % 2 === 1);
    addChip(7.6, -3.2 + i * 1.3, Math.PI / 2, i % 3 === 0);
  }
  for (let i = 0; i < 4; i++) addChip(-7.6, -4 + i * 1.6, Math.PI / 2, true);
  for (let i = 0; i < 3; i++) addChip(-11.5 + i * 1.5, 11.2, 0, i === 1, 1.6, 0.8);
  for (let i = 0; i < 3; i++) addChip(11.5 - i * 1.5, -11.2, Math.PI / 2, i !== 1, 1.6, 0.8);
  const regs = [sot(11.5, 6.5, 2.9, 1.6, 1.0, 3, 2, false, 0), sot(-12, -6.5, 2.9, 1.6, 1.0, 3, 2, false, Math.PI)];
  pas.add('ceramic', merge(bodies));
  pas.add('cap_tan', merge(caps));
  pas.add('tin', merge([...ends, ...regs.map((r) => r.leads)]));
  pas.add('ic', merge(regs.map((r) => r.body)));
  // светодиоды состояния
  const leds = [chip(4.8, 12.4, 1.6, 0.8, 0.6), chip(7.2, 12.4, 1.6, 0.8, 0.6)];
  pas.add('led_lens', merge(leds.map((l) => l.body)));
  pas.add('tin', merge(leds.map((l) => l.ends)));

  // ---------- разъёмы
  const u = m.part('usb', 'connectors', [FX.comp, FX.compY, 6], 3);
  put(u, usb(0, S / 2 - 3.3, { w: 8.9, h: 3.2, l: 7.4 }), { shell: 'steel', mouth: 'plastic_black', tongue: 'plastic_black' });
  const conn = (name, x, z, rot, n, ex) => {
    const p = m.part(name, 'connectors', ex, 3);
    const j = jst(x, z, n, { p: 1.25, h: 4.0, l: 4.2, rot });
    put(p, j, { housing: 'plastic_white', hole: 'plastic_black', pins: 'tin' });
    return p;
  };
  conn('connector_left_a', -15.0, -5.5, -Math.PI / 2, 6, [FX.comp - 4, FX.compY, 0]);
  conn('connector_left_b', -15.0, 5.0, -Math.PI / 2, 4, [FX.comp - 4, FX.compY, 0]);
  conn('connector_right_a', 15.0, -5.5, Math.PI / 2, 6, [FX.comp + 5, FX.compY, 0]);
  conn('connector_right_b', 15.0, 5.0, Math.PI / 2, 4, [FX.comp + 5, FX.compY, 0]);
  conn('connector_back', 0, -14.6, Math.PI, 8, [FX.comp, FX.compY, -6]);

  // ---------- демпфирующие стойки (отдельный слой)
  const grom = lathe([
    [1.55, 0], [2.6, 0], [3.3, 0.35], [3.45, 1.2], [3.1, 2.1], [2.4, 2.4], [1.55, 2.4],
  ], 24);
  const gromBottom = lathe([[1.55, 0], [2.4, 0], [3.1, 0.3], [3.45, 1.2], [3.3, 2.05], [2.6, 2.4], [1.55, 2.4]], 24);
  const neck = lathe([[1.55, 0], [1.6, 0], [1.6, t], [1.55, t]], 24);
  const standoff = lathe(roundedCylProfile(2.75, 0, 5, 0.3, 0.3, 2), 6);
  const screw = merge([lathe(roundedCylProfile(2.7, 0, 1.9, 0.15, 0.6, 2), 20)]);
  const socket = lathe([[0, 0], [1.1, 0], [1.1, 0.02], [0, 0.02]], 6);
  const grommets = [];
  const stand = [];
  const screws = [];
  const sockets = [];
  for (const h of holes) {
    grommets.push(place(grom, at(h.x, 0, h.z)), place(neck, at(h.x, -t, h.z)), place(gromBottom, at(h.x, -t - 2.4, h.z)));
    stand.push(place(standoff, at(h.x, -t - 2.4 - 5, h.z)));
    screws.push(place(screw, at(h.x, 2.5, h.z)));
    sockets.push(place(socket, at(h.x, 4.41, h.z)));
  }
  m.part('dampers', 'extras', [FX.mount, FX.mountY + 4, 0], 2).add('rubber', merge(grommets), null, 50);
  m.part('standoffs', 'extras', [FX.mount, FX.mountY - 2, 0], 1).add('aluminium', merge(stand), null, 50);
  const sc = m.part('screws', 'extras', [FX.comp, FX.screwY, 0], 1);
  sc.add('steel_dark', merge(screws), null, 50);
  sc.add('ic', merge(sockets));

  // ---------- якоря подписей
  m.anchor('mcu', [0, 1.6, 0], 'Микроконтроллер', 'Microcontroller', 'mcu');
  m.anchor('sensor', [-8.4, 1.0, 6.6], 'Датчик', 'Sensor', 'sensor');
  m.anchor('connectors', [15.0, 4.0, -5.5], 'Разъёмы', 'Connectors', 'connector_right_a');
  m.anchor('usb', [0, 3.2, 16.0], 'USB', 'USB', 'usb');
  m.anchor('dampers', [15.25, 2.4, 15.25], 'Демпферы', 'Dampers', 'dampers');
  return m;
}

export function mulberry(a) {
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
void box;

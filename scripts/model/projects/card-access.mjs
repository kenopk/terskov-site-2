// Временная модель: модуль RFID-считывателя (катушка-антенна по контуру) + карта-пропуск + маленький сервопривод замка.
import * as THREE from 'three';
import { Model, board, putBoard, put, putPassives, silkRect, qfn, crystal, header, traceLoop, slab, merge, place, at, box, rbox, lathe, roundedCylProfile, tube, v3, deg } from '../pcb-kit.mjs';

export function cardAccess() {
  const m = new Model('card-access', { ru: 'Доступ по карте', en: 'Card access' });
  m.view = { yaw: -28, elev: 34 };
  const T = 1.6;

  // ================= считыватель
  const RX = -12;
  const RZ = 4;
  const W = 40;
  const L = 60;
  const holes = [-1, 1].flatMap((sx) => [-1, 1].map((sz) => ({ x: RX + sx * (W / 2 - 2.6), z: RZ + sz * (L / 2 - 2.6), d: 2.8, ring: 0.8 })));
  const base = m.part('reader_board', 'base', [0, 0, 0], 0);
  putBoard(base, board({ w: W, l: L, r: 1.8, cx: RX, cz: RZ }, T, holes));
  base.add('silk', merge([silkRect(RX, RZ + L / 2 - 4, 22, 3.2, 0.15), silkRect(RX, RZ + 13, 12, 10, 0.15)]));
  const coilZ = RZ - 10;
  const coil = m.part('antenna', 'components', [0, 4, 0], 4);
  const loops = [];
  for (let i = 0; i < 4; i++) loops.push(traceLoop(32 - i * 2.4, 34 - i * 2.4, 4 - i * 0.6, 0.8, 0.0, 0.05, RX, coilZ));
  // выводы катушки к схеме
  loops.push(place(box(0.8, 0.05, 9), at(RX - 3, 0.025, coilZ + 17 + 2.6)), place(box(0.8, 0.05, 9), at(RX + 3, 0.025, coilZ + 17 + 2.6)));
  coil.add('copper', merge(loops), null, 30);

  const chip = m.part('reader_chip', 'components', [0, 12, 0], 2);
  const q = qfn(5, 5, 0.9, RX, RZ + 13, 6);
  chip.add('ic', q.body);
  chip.add('tin', q.pads);
  chip.add('ic_mark', place(lathe([[0, 0], [0.25, 0], [0.25, 0.01], [0, 0.01]], 12), at(RX - 1.8, 0.93, RZ + 14.8)));
  const parts = m.part('reader_parts', 'components', [0, 7, 0], 3);
  const xt = crystal(RX + 7.5, RZ + 13, { w: 3.2, l: 2.5, h: 0.75 });
  parts.add('steel', xt.can);
  parts.add('ceramic', xt.base);
  const list = [];
  for (let i = 0; i < 4; i++) list.push([RX - 6.5, RZ + 9 + i * 2.2, 0, i % 2 ? 'c' : 'r'], [RX - 2.5 + i * 2.2, RZ + 8.4, Math.PI / 2, 'c']);
  list.push([RX + 7.5, RZ + 9.5, 0, 'c'], [RX + 7.5, RZ + 16.5, 0, 'c'], [RX + 12, RZ + 9.6, Math.PI / 2, 'r']);
  putPassives(parts, list);
  // светодиод считывателя 3 мм (материал led_glow, сцена зажигает, когда карта у антенны)
  const led = m.part('led', 'components', [0, 9, 0], 3);
  const LX = RX + 13;
  const LZ = RZ + 18.5;
  led.add('led_glow', lathe([
    [0, 1.0], [1.5, 1.0], [1.5, 3.6], [1.42, 4.0], [1.2, 4.4], [0.85, 4.7], [0.45, 4.86], [0, 4.9],
  ], 36).translate(LX, 0, LZ), null, 40);
  led.add('led_glow', lathe([[0, 0], [1.78, 0], [1.8, 0.1], [1.8, 0.95], [1.7, 1.05], [0, 1.05]], 36).translate(LX, 0, LZ), null, 40);
  const hdr = m.part('reader_header', 'connectors', [0, 8, 8], 3);
  put(hdr, header(RX, RZ + L / 2 - 4, 8, 1, { above: 6, below: 2.8 }), { base: 'plastic_black', pins: 'gold' });

  // ================= карта-пропуск (над считывателем, с наклоном): обложка + вкладыш с катушкой и чипом
  const CW = 85.6;
  const CL = 54;
  const cardM = new THREE.Matrix4().makeRotationY(deg(12)).multiply(new THREE.Matrix4().makeRotationZ(deg(-24))).multiply(new THREE.Matrix4().makeRotationX(deg(4)));
  cardM.premultiply(at(RX - 62, 21, RZ - 2));
  const normal = new THREE.Vector3(0, 1, 0).applyMatrix4(new THREE.Matrix4().extractRotation(cardM)).normalize();
  const ex = (d, side) => normal.clone().multiplyScalar(d).add(side).toArray().map((v) => Math.round(v * 100) / 100);
  const CC = new THREE.Vector3(0, 0, 0).applyMatrix4(cardM); // центр карты
  const inlay = m.part('card_inlay', 'extras', ex(3, new THREE.Vector3(-10, 4, 2)), 2, {}, { parent: 'card' });
  inlay.add('plastic_grey', place(slab({ w: CW, l: CL, r: 3.2 }, -0.4, 0), cardM), null, 30);
  const cl = [];
  for (let i = 0; i < 3; i++) cl.push(traceLoop(74 - i * 2.2, 43 - i * 2.2, 3 - i * 0.5, 0.6, 0.0, 0.04));
  inlay.add('copper', place(merge(cl), cardM), null, 30);
  inlay.add('gold', place(rbox(8, 0.06, 6, 0.8, 0.02, 1), new THREE.Matrix4().makeTranslation(-22, 0.03, 0).premultiply(cardM)), null, 30);
  inlay.add('ic', place(rbox(3.6, 0.3, 3.6, 0.3, 0.06, 1), new THREE.Matrix4().makeTranslation(-22, -0.2, 6).premultiply(cardM)), null, 30);
  // карта: начало узла — центр карты; действие — подлёт к антенне (вкладыш — ребёнок карты, едет вместе с ней)
  const cover = m.part('card', 'extras', ex(16, new THREE.Vector3(-30, 14, -10)), 1, {}, {
    pivot: CC.toArray(),
    action: { type: 'approach', target: [RX - 7, 20.5, coilZ - 7], note: 'карта над антенной считывателя (наклон тот же)' },
  });
  cover.add('plastic_white', place(slab({ w: CW, l: CL, r: 3.2 }, 0, 0.42, { b: 0.12 }), cardM), null, 30);
  cover.add('plastic_white', place(slab({ w: CW, l: CL, r: 3.2 }, -0.82, -0.4, { b: 0.12 }), cardM), null, 30);
  cover.add('accent', place(box(CW - 6.4, 0.03, 4.2), new THREE.Matrix4().makeTranslation(0, 0.43, CL / 2 - 7).premultiply(cardM)));
  cover.add('mask', place(box(18, 0.03, 4.2), new THREE.Matrix4().makeTranslation(-CW / 2 + 15, 0.43, CL / 2 - 7).premultiply(cardM)));

  // ================= сервопривод
  const SX = 44;
  const SZ = 6;
  const sw = 12.4;
  const sl = 23;
  const yB = -T - 1.2;
  const body = m.part('servo_body', 'base', [0, 0, 0], 0);
  body.add('plastic_dark', merge([
    place(rbox(sw, 4.0, sl, 1.0, 0.4, 2), at(SX, yB + 2.0, SZ)),
    place(rbox(sw, 12.0, sl, 1.0, 0.4, 2), at(SX, yB + 4.3 + 6.0, SZ)),
    place(rbox(sw, 3.4, sl, 1.0, 0.4, 2), at(SX, yB + 16.6 + 1.7, SZ)),
  ]), null, 30);
  const ears = slab({ w: sw, l: 32, r: 1.2 }, 0, 2.2, { holes: [{ x: 0, z: 13.8, d: 2.0 }, { x: 0, z: -13.8, d: 2.0 }], b: 0.25 });
  body.add('plastic_dark', place(ears, at(SX, yB + 14.0, SZ)), null, 30);
  const top = yB + 20.0;
  const sz0 = SZ - sl / 2 + 6;
  body.add('plastic_dark', lathe(roundedCylProfile(5.6, top - 0.5, top + 2.2, 0.1, 0.6, 2), 40).translate(SX, 0, sz0), null, 40);
  body.add('plastic_dark', lathe(roundedCylProfile(2.8, top - 0.5, top + 1.6, 0.1, 0.4, 2), 28).translate(SX, 0, sz0 + 6.2), null, 40);
  // кабель (три провода, изгиб вниз и вбок)
  const wires = m.part('servo_cable', 'extras', [6, 0, 0], 4);
  for (const [k, mat] of [[-1, 'plastic_black'], [0, 'accent'], [1, 'plastic_white']]) {
    const c = new THREE.CatmullRomCurve3([v3(SX + k * 1.05, yB + 2.2, SZ + sl / 2 - 0.2), v3(SX + k * 1.05, yB + 1.9, SZ + sl / 2 + 5), v3(SX + 4 + k * 1.05, yB + 0.6, SZ + sl / 2 + 12), v3(SX + 12 + k * 1.05, yB + 0.55, SZ + sl / 2 + 15)]);
    wires.add(mat, tube(c, 0.52, 40, 8), null, 50);
  }
  // качалка (рычаг): ступица + плечо, белый пластик; вал — металл
  // качалка: начало узла — на оси вала; действие — поворот на 90° вокруг +Y (замок открыт)
  const horn = m.part('servo_arm', 'components', [0, 12, 0], 1, {}, {
    pivot: [SX, top + 4.0, sz0],
    action: { type: 'rotate', axis: [0, 1, 0], angle: 90, note: 'ось — вертикаль через центр вала; положительный угол — против часовой, если смотреть сверху' },
  });
  const hs = new THREE.Shape();
  const hl = 15;
  hs.absarc(0, 0, 3.6, Math.PI * 0.15, Math.PI * 1.85, false);
  hs.lineTo(hl, -1.4);
  hs.absarc(hl, 0, 1.4, -Math.PI / 2, Math.PI / 2, false);
  hs.lineTo(3.6 * Math.cos(Math.PI * 0.15), 3.6 * Math.sin(Math.PI * 0.15));
  for (const d of [6, 9, 12]) {
    const h = new THREE.Path();
    h.absarc(d, 0, 0.45, 0, Math.PI * 2, true);
    hs.holes.push(h);
  }
  const hg = new THREE.ExtrudeGeometry(hs, { depth: 1.4, bevelEnabled: true, bevelThickness: 0.2, bevelSize: 0.2, bevelSegments: 2, curveSegments: 10 });
  hg.applyMatrix4(new THREE.Matrix4().makeRotationX(-Math.PI / 2));
  hg.applyMatrix4(new THREE.Matrix4().makeRotationY(deg(-120)));
  horn.add('plastic_white', place(hg, at(SX, top + 4.0, sz0)), null, 30);
  horn.add('plastic_white', lathe(roundedCylProfile(2.6, top + 2.2, top + 5.6, 0.1, 0.3, 2), 28).translate(SX, 0, sz0), null, 40);
  horn.add('steel', lathe(roundedCylProfile(1.0, top + 5.5, top + 6.2, 0.05, 0.3, 2), 16).translate(SX, 0, sz0), null, 40);

  m.anchor('antenna', [RX - 16, 0.2, coilZ], 'Антенна', 'Antenna', 'antenna');
  m.anchor('reader', [RX, 1.0, RZ + 13], 'Считыватель', 'Reader', 'reader_chip');
  m.anchor('card', new THREE.Vector3(CW / 2 - 8, 0.45, -CL / 2 + 8).applyMatrix4(cardM).toArray(), 'Карта', 'Card', 'card');
  m.anchor('servo', [SX, top + 6.2, sz0], 'Привод замка', 'Lock actuator', 'servo_arm');
  m.demo = {
    note: 'R36: сценарий действия, секунды от начала фазы turn',
    steps: [
      { at: 0, dur: 0.8, node: 'card', do: 'approach', ease: 'power2.out' },
      { at: 0.8, dur: 0.2, material: 'led_glow', intensity: 4 },
      { at: 1.0, dur: 0.6, node: 'servo_arm', do: 'rotate', ease: 'back.out(1.6)' },
      { at: 2.6, dur: 0.6, node: 'servo_arm', do: 'rotate-back' },
      { at: 2.6, dur: 0.7, node: 'card', do: 'retreat' },
      { at: 3.0, dur: 0.3, material: 'led_glow', intensity: 0 },
    ],
  };
  return m;
}

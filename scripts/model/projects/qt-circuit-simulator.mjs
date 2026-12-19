// Временная модель: «окно программы» в 3D — тонкий монитор, на экране окно симулятора со схемой
// из простых условных обозначений (источник, резисторы, конденсатор, провода, узлы, «земля»). Без текста.
import * as THREE from 'three';
import { Model, merge, place, at, rbox, strokeXY, discXY, ringXY } from '../pcb-kit.mjs';

const upright = (g) => g.applyMatrix4(new THREE.Matrix4().makeRotationX(Math.PI / 2));

export function qtCircuitSimulator() {
  const m = new Model('qt-circuit-simulator', { ru: 'Симулятор схем на Qt', en: 'Circuit simulator built with Qt' });
  m.view = { yaw: -24, elev: 10, exploded: { yaw: -26, elev: 12 } };
  const W = 100;
  const H = 64;
  const D = 3.2;
  // разлёт веером вбок (С-3Д3): слои экрана сдвигаются вправо и к зрителю, как карты; корпус и подставка — влево назад.
  // подъём небольшой — разнесённый вид шире, чем выше
  const FAN = { x: 15, y: 2, z: 7, back: -22 };

  // ================= корпус и экран
  const back = m.part('housing', 'base', [FAN.back, 0, -8], 4);
  back.add('aluminium', place(upright(rbox(W, D, H, 3.2, 1.0, 3)), at(0, 0, -D / 2)), null, 35);
  const glass = m.part('screen_glass', 'components', [0, 0, 4], 4);
  glass.add('glass_dark', place(upright(rbox(W - 0.4, 0.6, H - 0.4, 3.0, 0.2, 2)), at(0, 0, 0.3)), null, 35);
  const sx0 = -48;
  const sx1 = 48;
  const sy0 = -28.5;
  const sy1 = 30;
  const scr = new THREE.PlaneGeometry(sx1 - sx0, sy1 - sy0);
  glass.add('screen', place(scr, at((sx0 + sx1) / 2, (sy0 + sy1) / 2, 0.61)));

  const zP = 0.64; // панели окна
  const zL = 0.68; // линии
  const panel = (x0, y0, x1, y1) => place(new THREE.PlaneGeometry(x1 - x0, y1 - y0), at((x0 + x1) / 2, (y0 + y1) / 2, zP));

  // ================= окно программы: заголовок, панель инструментов, правая панель с графиком
  const ui = m.part('ui_panels', 'components', [FAN.x * 2, FAN.y * 2, FAN.z * 2], 2);
  ui.add('screen_panel', merge([panel(sx0, sy1 - 3.4, sx1, sy1), panel(sx0, sy0, sx0 + 7, sy1 - 3.6), panel(sx1 - 24, sy0, sx1, sy1 - 3.6)]));
  const dots = [discXY(sx0 + 2.4, sy1 - 1.7, 0.6, zL, 0.04), discXY(sx0 + 4.4, sy1 - 1.7, 0.6, zL, 0.04), discXY(sx0 + 6.4, sy1 - 1.7, 0.6, zL, 0.04)];
  ui.add('screen_accent', dots[0]);
  ui.add('screen_dim', merge([dots[1], dots[2]]));
  // значки инструментов (простые формы, без текста)
  const icons = [];
  const ix = sx0 + 3.5;
  let iy = sy1 - 7.5;
  for (let i = 0; i < 6; i++) {
    if (i % 3 === 0) icons.push(ringXY(ix, iy, 1.3, 0.35, zL, 0.04, 24));
    else if (i % 3 === 1) {
      icons.push(strokeXY(ix - 1.4, iy - 1.2, ix + 1.4, iy - 1.2, 0.35, zL, 0.04), strokeXY(ix - 1.4, iy + 1.2, ix + 1.4, iy + 1.2, 0.35, zL, 0.04), strokeXY(ix - 1.4, iy - 1.2, ix - 1.4, iy + 1.2, 0.35, zL, 0.04), strokeXY(ix + 1.4, iy - 1.2, ix + 1.4, iy + 1.2, 0.35, zL, 0.04));
    } else {
      icons.push(strokeXY(ix - 1.5, iy, ix - 0.6, iy, 0.35, zL, 0.04), strokeXY(ix - 0.6, iy, ix - 0.2, iy + 1.0, 0.35, zL, 0.04), strokeXY(ix - 0.2, iy + 1.0, ix + 0.3, iy - 1.0, 0.35, zL, 0.04), strokeXY(ix + 0.3, iy - 1.0, ix + 0.7, iy, 0.35, zL, 0.04), strokeXY(ix + 0.7, iy, ix + 1.5, iy, 0.35, zL, 0.04));
    }
    iy -= 6;
  }
  ui.add('screen_dim', merge(icons));
  // график в правой панели: оси, сетка, кривая
  const px0 = sx1 - 22;
  const px1 = sx1 - 2;
  const py0 = sy1 - 26;
  const py1 = sy1 - 6;
  const plot = [strokeXY(px0, py0, px1, py0, 0.3, zL, 0.04), strokeXY(px0, py0, px0, py1, 0.3, zL, 0.04)];
  for (let i = 1; i < 4; i++) plot.push(strokeXY(px0, py0 + i * 5, px1, py0 + i * 5, 0.08, zL, 0.03));
  ui.add('screen_dim', merge(plot));
  const curve = [];
  let prev = null;
  for (let i = 0; i <= 40; i++) {
    const x = px0 + 0.5 + (i / 40) * (px1 - px0 - 1);
    const y = (py0 + py1) / 2 + Math.sin((i / 40) * Math.PI * 3) * 7 * Math.exp(-i / 60);
    if (prev) curve.push(strokeXY(prev[0], prev[1], x, y, 0.4, zL + 0.01, 0.04));
    prev = [x, y];
  }
  ui.add('screen_line', merge(curve));
  // полосы «свойств» под графиком (без текста — только плашки)
  const props = [];
  for (let i = 0; i < 4; i++) props.push(place(new THREE.PlaneGeometry(i % 2 ? 12 : 16, 1.2), at(px0 + (i % 2 ? 6 : 8), sy0 + 20 - i * 4, zL)));
  ui.add('screen_ui', merge(props));

  // ================= холст: сетка точек
  const grid = m.part('ui_canvas', 'components', [FAN.x, FAN.y, FAN.z], 3);
  const g = [];
  const dot = new THREE.PlaneGeometry(0.28, 0.28);
  for (let x = sx0 + 10; x <= sx1 - 26; x += 3)
    for (let y = sy0 + 2; y <= sy1 - 5.6; y += 3) g.push(place(dot, at(x, y, zP + 0.01)));
  grid.add('screen_ui', merge(g));

  // ================= схема
  const sch = m.part('schematic', 'components', [FAN.x * 2.4, FAN.y * 3, FAN.z * 3], 1);
  const w = 0.55;
  const L = (x0, y0, x1, y1) => strokeXY(x0, y0, x1, y1, w, zL + 0.04, 0.05);
  const xs = -28; // источник
  const yt = 13;
  const yb = -15;
  const xj = 4; // узел
  const xr = 15; // правая ветвь
  const lines = [
    // источник: окружность, «+» и «−» (знаки полярности — символы, не текст)
    ringXY(xs, -1, 5, w, zL + 0.04, 0.05, 48),
    L(xs - 1.3, 1.6, xs + 1.3, 1.6), L(xs, 0.3, xs, 2.9), L(xs - 1.3, -3.6, xs + 1.3, -3.6),
    L(xs, 4, xs, yt), L(xs, yt, -21, yt), L(xs, -6, xs, yb), L(xs, yb, xr, yb),
    L(-7, yt, xr, yt),
    // конденсатор
    L(xj, yt, xj, 0.2), L(xj - 3.6, 0.2, xj + 3.6, 0.2), L(xj - 3.6, -2.2, xj + 3.6, -2.2), L(xj, -2.2, xj, yb),
    // правая ветвь: вертикальный резистор (зигзаг)
    L(xr, yt, xr, 6),
    L(xr, -6, xr, yb),
    // «земля»
    L(-11, yb, -11, yb - 3.2), L(-14, yb - 3.2, -8, yb - 3.2), L(-13, yb - 4.4, -9, yb - 4.4), L(-12, yb - 5.6, -10, yb - 5.6),
  ];
  const zig = (pts) => pts.slice(1).map((p, i) => L(pts[i][0], pts[i][1], p[0], p[1]));
  const vz = [[xr, 6]];
  for (let i = 0; i < 6; i++) vz.push([xr + (i % 2 ? -1.6 : 1.6), 5 - i * 2]);
  vz.push([xr, -6]);
  lines.push(...zig(vz));
  sch.add('screen_line', merge(lines));
  sch.add('screen_line', merge([discXY(xj, yt, 1.0, zL + 0.06, 0.05), discXY(xj, yb, 1.0, zL + 0.06, 0.05), discXY(-11, yb, 1.0, zL + 0.06, 0.05)]));
  // выбранный резистор (акцент) + пунктир выделения
  const hz = [[-21, yt]];
  for (let i = 0; i < 6; i++) hz.push([-20 + i * 2.2, yt + (i % 2 ? -1.6 : 1.6)]);
  hz.push([-7, yt]);
  const acc = zig(hz);
  for (let x = -22.5; x < -5.6; x += 2.4) acc.push(strokeXY(x, yt + 3.4, x + 1.2, yt + 3.4, 0.22, zL + 0.04, 0.04), strokeXY(x, yt - 3.4, x + 1.2, yt - 3.4, 0.22, zL + 0.04, 0.04));
  for (let y = yt - 3.4; y < yt + 3.4; y += 2.4) acc.push(strokeXY(-22.6, y, -22.6, y + 1.2, 0.22, zL + 0.04, 0.04), strokeXY(-5.4, y, -5.4, y + 1.2, 0.22, zL + 0.04, 0.04));
  sch.add('screen_accent', merge(acc));

  // ================= подставка
  const stand = m.part('stand', 'extras', [FAN.back, -6, -8], 4);
  const neck = upright(rbox(18, 3.2, 40, 1.6, 0.8, 2));
  neck.applyMatrix4(new THREE.Matrix4().makeRotationX(THREE.MathUtils.degToRad(-12)));
  stand.add('aluminium', place(neck, at(0, -24, -8.6)), null, 35);
  stand.add('aluminium', place(rbox(44, 2.4, 28, 8, 1.0, 3), at(0, -44.6, -6)), null, 35);
  stand.add('plastic_black', place(rbox(40, 0.4, 24, 7, 0.1, 1), at(0, -45.9, -6)), null, 35);

  m.anchor('schematic', [xj, yt, zL + 0.1], 'Схема', 'Circuit', 'schematic');
  m.anchor('toolbar', [sx0 + 3.5, sy1 - 7.5, zL], 'Инструменты', 'Tools', 'ui_panels');
  m.anchor('plot', [(px0 + px1) / 2, py1, zL], 'График', 'Plot', 'ui_panels');
  m.anchor('display', [-36, sy0 + 2, 0.6], 'Экран', 'Display', 'screen_glass');
  return m;
}

// Проверка GLB: читает файл загрузчиком Three.js (GLTFLoader, как на сайте) и печатает
// дерево узлов, треугольники, габариты, материалы, размер файла и обязательные узлы.
// Запуск: node scripts/model/inspect-glb.mjs [путь к .glb]   (по умолчанию assets/models/drone.glb)
// Код выхода 1, если файл не читается, тяжелее 3 МБ или нет корневого узла.

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { readFileSync, statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const file = resolve(process.argv[2] ?? resolve(here, '../../assets/models/drone.glb'));

export async function loadGlb(path) {
  const buf = readFileSync(path);
  const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder); // для файлов с EXT_meshopt_compression (как должна делать сцена)
  return new Promise((ok, fail) => loader.parse(ab, '', ok, fail));
}

// Обязательные узлы: самолётный VTOL (текущая модель). Для архивного квадрокоптера — QUAD.
const VTOL = {
  root: ['drone'],
  lift: ['lift_motor_FL', 'lift_motor_FR', 'lift_motor_RL', 'lift_motor_RR', 'lift_prop_FL', 'lift_prop_FR', 'lift_prop_RL', 'lift_prop_RR'],
  cruise: ['pusher_motor', 'pusher_prop'],
  airframe: ['fuselage', 'wing', 'boom_L', 'boom_R', 'aileron_L', 'aileron_R', 'tail_L', 'tail_R', 'elevator_L', 'elevator_R', 'rudder_L', 'rudder_R'],
  payload: ['gimbal', 'camera', 'gnss_antenna', 'wiring'],
  anchors: ['anchor_camera', 'anchor_wing', 'anchor_lift_motor', 'anchor_pusher', 'anchor_gnss', 'anchor_wiring'],
};
const QUAD = {
  root: ['drone'],
  props: ['prop_FL', 'prop_FR', 'prop_RL', 'prop_RR'],
  motors: ['motor_FL', 'motor_FR', 'motor_RL', 'motor_RR'],
  anchors: ['anchor_prop', 'anchor_motor', 'anchor_frame', 'anchor_battery', 'anchor_camera'],
};
let EXPECTED = VTOL;


function tris(mesh) {
  const g = mesh.geometry;
  return (g.index ? g.index.count : g.getAttribute('position').count) / 3;
}

async function main() {
  const size = statSync(file).size;
  const gltf = await loadGlb(file);
  const scene = gltf.scene;
  scene.updateMatrixWorld(true);
  if (scene.getObjectByName('prop_FL')) EXPECTED = QUAD;
  // временные модели проектов (build-projects.mjs): корень, слой основания, 3–5 якорей, бюджет 600 КБ
  const projectRoot = scene.children[0]?.userData?.kind === 'project-model' ? scene.children[0] : null;
  if (projectRoot) {
    const anchors = [];
    scene.traverse((o) => o.name.startsWith('anchor_') && anchors.push(o.name));
    EXPECTED = { root: [projectRoot.name], base: ['layer_base'], anchors };
    if (anchors.length < 3 || anchors.length > 5) EXPECTED.anchors_3_5 = ['(нужно 3–5 якорей)'];
  }
  let total = 0;
  const mats = new Map();
  const lines = [];
  const walk = (o, depth) => {
    let own = 0;
    const meshes = o.isMesh ? [o] : o.children.filter((c) => c.isMesh && c.name.startsWith(o.name));
    if (o.isMesh) own = tris(o);
    const p = new THREE.Vector3().setFromMatrixPosition(o.matrixWorld);
    const info = o.isMesh ? `  ${own} тр., материал ${o.material.name}` : '';
    if (o.isMesh) {
      total += own;
      const m = mats.get(o.material.name) ?? { tris: 0, mat: o.material };
      m.tris += own;
      mats.set(o.material.name, m);
    }
    const extras = Object.keys(o.userData ?? {}).length ? `  extras ${JSON.stringify(o.userData)}` : '';
    lines.push(`${'  '.repeat(depth)}${o.isMesh ? '▫' : '■'} ${o.name || '(без имени)'}  @[${p.toArray().map((v) => v.toFixed(3)).join(', ')}]${info}${extras}`);
    void meshes;
    for (const c of o.children) walk(c, depth + 1);
  };
  walk(scene, 0);
  console.log(`Файл: ${file}`);
  console.log(`Размер: ${size} байт (${(size / 1024).toFixed(1)} КиБ) — бюджет 3 МБ: ${size <= 3 * 1024 * 1024 ? 'OK' : 'ПРЕВЫШЕН'}`);
  console.log('\nДерево узлов (■ узел, ▫ сетка; GLTFLoader разбивает многоматериальную сетку на дочерние Mesh):');
  console.log(lines.join('\n'));

  const box = new THREE.Box3().setFromObject(scene);
  const sz = box.getSize(new THREE.Vector3());
  console.log(`\nТреугольников всего: ${total}`);
  console.log(`Габариты (X×Y×Z): ${sz.toArray().map((v) => v.toFixed(3)).join(' × ')}`);
  console.log(`Bbox min [${box.min.toArray().map((v) => v.toFixed(3)).join(', ')}], max [${box.max.toArray().map((v) => v.toFixed(3)).join(', ')}]`);
  const ids = ['FL', 'FR', 'RL', 'RR'];
  const pname = (id) => (EXPECTED === QUAD ? `prop_${id}` : `lift_prop_${id}`);
  const mname = (id) => (EXPECTED === QUAD ? `motor_${id}` : `lift_motor_${id}`);
  console.log('\nМатериалы:');
  for (const [name, { tris: tt, mat }] of mats) {
    const c = mat.color;
    console.log(
      `  ${name.padEnd(11)} цвет(лин.) [${[c.r, c.g, c.b].map((v) => v.toFixed(3)).join(', ')}] metal ${mat.metalness} rough ${mat.roughness}` +
        `${mat.transparent ? ` прозр. opacity ${mat.opacity}` : ''}  — ${tt} тр.`,
    );
  }
  console.log('\nОбязательные узлы:');
  let ok = true;
  for (const [group, names] of Object.entries(EXPECTED)) {
    const miss = names.filter((n) => !scene.getObjectByName(n));
    console.log(`  ${group}: ${miss.length ? `НЕТ ${miss.join(', ')}` : 'все есть'}`);
    if (miss.length) ok = false;
  }
  // ось винта совпадает с осью мотора (подъёмные: по XZ; толкающий: по XY)
  for (const id of ids) {
    const m = scene.getObjectByName(mname(id));
    const p = scene.getObjectByName(pname(id));
    if (!m || !p) continue;
    const a = new THREE.Vector3().setFromMatrixPosition(m.matrixWorld);
    const b = new THREE.Vector3().setFromMatrixPosition(p.matrixWorld);
    const d = Math.hypot(a.x - b.x, a.z - b.z);
    if (d > 1e-6) ok = false;
    console.log(`  ${pname(id)}: смещение от оси мотора по XZ = ${d.toExponential(1)}, spin=${p.userData.spin ?? '—'}`);
  }
  const pm = scene.getObjectByName('pusher_motor');
  const pp = scene.getObjectByName('pusher_prop');
  if (pm && pp) {
    const a = new THREE.Vector3().setFromMatrixPosition(pm.matrixWorld);
    const b = new THREE.Vector3().setFromMatrixPosition(pp.matrixWorld);
    const d = Math.hypot(a.x - b.x, a.y - b.y);
    if (d > 1e-6) ok = false;
    console.log(`  pusher_prop: смещение от оси мотора по XY = ${d.toExponential(1)}, spin=${pp.userData.spin ?? '—'}`);
  }
  for (const n of ['aileron_L', 'aileron_R', 'elevator_L', 'elevator_R', 'rudder_L', 'rudder_R']) {
    const o = scene.getObjectByName(n);
    if (o) console.log(`  ${n}: ось шарнира ${JSON.stringify(o.userData.hingeAxis)}`);
  }
  if (size > (projectRoot ? 600 * 1024 : 3 * 1024 * 1024)) ok = false;
  if (projectRoot) console.log(`  бюджет модели проекта 600 КБ: ${size <= 600 * 1024 ? 'OK' : 'ПРЕВЫШЕН'}`);
  process.exit(ok ? 0 : 1);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((e) => {
    console.error('Не удалось прочитать GLB:', e);
    process.exit(1);
  });
}

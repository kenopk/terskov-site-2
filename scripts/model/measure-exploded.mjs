// Экранные пропорции разнесённого вида в ракурсах витрины (как src/scene/webgl/showcase.ts → fitFor):
// вершины габаритов сеток, поворот R = Ry·Rx (YXZ) по FIT_SAMPLES + сдвиг extras.view, ортогональная проекция.
// Запуск: node scripts/model/measure-exploded.mjs [slug ...]  → ширина:высота собранной и разнесённой модели
import * as THREE from 'three';
import { existsSync, readdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadGlb } from './inspect-glb.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(here, '../../assets/models/projects');
const FIT_SAMPLES = [[24, -26], [28, -10], [32, 4], [31, 12], [30, 20], [27, 30], [24, 40]];
const SH_YAW = -26;
const SH_PITCH = 24;
const D = Math.PI / 180;

async function corners(file, k) {
  const { scene } = await loadGlb(file);
  scene.traverse((o) => {
    const e = o.userData?.explode;
    if (Array.isArray(e) && k) o.position.add(new THREE.Vector3(...e).multiplyScalar(k));
    if (o.userData?.action?.hidden) o.visible = false;
  });
  scene.updateMatrixWorld(true);
  const out = [];
  const vis = (o) => { for (let a = o; a; a = a.parent) if (!a.visible) return false; return true; };
  scene.traverse((o) => {
    if (!o.isMesh || !vis(o)) return;
    o.geometry.computeBoundingBox();
    const b = o.geometry.boundingBox;
    for (let i = 0; i < 8; i++) out.push(new THREE.Vector3(i & 1 ? b.max.x : b.min.x, i & 2 ? b.max.y : b.min.y, i & 4 ? b.max.z : b.min.z).applyMatrix4(o.matrixWorld));
  });
  return { pts: out, view: scene.children[0]?.userData?.view ?? {} };
}

function aspect(pts, pitch, yaw) {
  const m = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(pitch * D, yaw * D, 0, 'YXZ'));
  const b = new THREE.Box3();
  for (const p of pts) b.expandByPoint(p.clone().applyMatrix4(m));
  const s = b.getSize(new THREE.Vector3());
  return { w: s.x, h: s.y };
}

const slugs = process.argv.slice(2).length ? process.argv.slice(2) : readdirSync(ROOT).filter((d) => existsSync(resolve(ROOT, d, 'model.glb')));
for (const slug of slugs) {
  const file = resolve(ROOT, slug, 'model.glb');
  const A = await corners(file, 0);
  const E = await corners(file, 1);
  const yo = typeof A.view.yaw === 'number' ? A.view.yaw - SH_YAW : 0;
  const po = typeof A.view.elev === 'number' ? A.view.elev - SH_PITCH : 0;
  const rs = FIT_SAMPLES.map(([p, y]) => {
    const a = aspect(A.pts, p + po, y + yo);
    const e = aspect(E.pts, p + po, y + yo);
    return { a: a.w / a.h, e: e.w / e.h, ew: e.w, eh: e.h };
  });
  const f = (x) => x.toFixed(2);
  const mid = rs[2];
  console.log(`${slug.padEnd(22)} собр. ${f(mid.a)}:1  разн. ${f(mid.e)}:1 (центр. ракурс; по ракурсам ${rs.map((r) => f(r.e)).join(' ')}; мин ${f(Math.min(...rs.map((r) => r.e)))})  разн. Ш×В ${f(mid.ew)}×${f(mid.eh)}`);
}

// ВРЕМЕННЫЕ обобщённые 3D-модели семи главных проектов (R30). Оригинальные, процедурные, без логотипов,
// маркировок и надписей; без выдуманных характеристик. Настоящие модели владельца заменят эти файлы.
//
// Запуск:  node scripts/model/build-projects.mjs [slug ...]      (по умолчанию все 7)
// Выход:   assets/models/projects/<slug>/model.glb
//
// Структура каждой модели (подробно — docs/3d/projects.md):
//   <slug>                               корень; extras.temporary = true, оси, список слоёв
//   ├─ layer_base / layer_components / layer_connectors / layer_extras    группы слоёв (единичные трансформы)
//   │   └─ <деталь>                      узел детали, начало — центр её габаритов;
//   │       │                            extras: layer, explode [dx,dy,dz] (ед. модели), order (порядок разлёта; 0 — не двигается)
//   │       └─ anchor_<имя>              якорь подписи (пустой узел), extras.label {ru, en}; движется вместе с деталью
// Масштаб: наибольший габарит собранной модели = 1, центр габаритов — в начале координат, +Y вверх, +Z — к зрителю.

import * as THREE from 'three';
import { mkdirSync, writeFileSync, statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { writeGlb } from './glb-writer.mjs';
import { finalize } from './geom.mjs';
import { gltfMaterials } from './pcb-kit.mjs';
import { BUILDERS } from './projects/index.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const OUTDIR = resolve(here, '../../assets/models/projects');
const LAYERS = ['base', 'components', 'connectors', 'extras'];
const r6 = (x) => Math.round(x * 1e6) / 1e6;

function bboxOf(geoms) {
  const b = new THREE.Box3();
  for (const g of geoms) {
    g.computeBoundingBox();
    b.union(g.boundingBox);
  }
  return b;
}

export function assemble(model) {
  const all = model.parts.flatMap((p) => p.items.map((i) => i.geom));
  const gb = bboxOf(all);
  const C = gb.getCenter(new THREE.Vector3());
  const size = gb.getSize(new THREE.Vector3());
  const D = Math.max(size.x, size.y, size.z);
  const s = 1 / D;
  const groups = new Map();
  let tris = 0;
  for (const p of model.parts) {
    const pc = bboxOf(p.items.map((i) => i.geom)).getCenter(new THREE.Vector3());
    const byMat = new Map();
    for (const it of p.items) {
      const g = it.geom.clone();
      g.translate(-pc.x, -pc.y, -pc.z);
      g.scale(s, s, s);
      if (!byMat.has(it.mat)) byMat.set(it.mat, []);
      byMat.get(it.mat).push(g);
    }
    const mesh = [...byMat].map(([material, list]) => {
      const geometry = finalize(list);
      tris += geometry.index.count / 3;
      return { geometry, material };
    });
    const anchors = model.anchors
      .filter((a) => a.follows === p.name)
      .map((a) => ({
        name: a.name,
        translation: [(a.pos[0] - pc.x) * s, (a.pos[1] - pc.y) * s, (a.pos[2] - pc.z) * s].map(r6),
        extras: { label: a.label, follows: p.name },
      }));
    const node = {
      name: p.name,
      translation: [(pc.x - C.x) * s, (pc.y - C.y) * s, (pc.z - C.z) * s].map(r6),
      extras: { layer: p.layer, explode: p.explode.map((v) => r6(v * s)), order: p.order, ...p.extra },
      mesh,
      children: anchors,
    };
    if (!groups.has(p.layer)) groups.set(p.layer, []);
    groups.get(p.layer).push(node);
  }
  for (const a of model.anchors) if (!model.parts.some((p) => p.name === a.follows)) throw new Error(`${a.name}: нет детали ${a.follows}`);
  const layerNodes = LAYERS.filter((l) => groups.has(l)).map((l) => ({ name: `layer_${l}`, extras: { layer: l }, children: groups.get(l) }));
  const root = {
    name: model.slug,
    extras: {
      temporary: true,
      slug: model.slug,
      kind: 'project-model',
      title: model.title,
      units: 'наибольший габарит собранной модели = 1',
      up: '+Y',
      front: '+Z',
      layers: LAYERS.filter((l) => groups.has(l)),
      explodeNote: 'extras.explode у детали — смещение в координатах корня (ед. модели) в полностью разнесённом виде; order — очередь разлёта (0 — не двигается)',
      ...(model.view ? { view: model.view } : {}),
    },
    children: layerNodes,
  };
  return { root, materials: gltfMaterials(model.used), tris, dims: [size.x * s, size.y * s, size.z * s] };
}

async function main() {
  const names = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(BUILDERS);
  for (const slug of names) {
    const build = BUILDERS[slug];
    if (!build) throw new Error(`нет модели ${slug}`);
    const model = build();
    const { root, materials, tris, dims } = assemble(model);
    const glb = writeGlb(root, materials, { generator: 'site-rezume-v2 scripts/model/build-projects.mjs (temporary)', quantizeNormals: true, quantizePositions: true });
    const dir = resolve(OUTDIR, slug);
    mkdirSync(dir, { recursive: true });
    const file = resolve(dir, 'model.glb');
    writeFileSync(file, glb);
    const kb = statSync(file).size / 1024;
    console.log(`${slug.padEnd(22)} ${String(Math.round(kb)).padStart(4)} КБ  ${String(Math.round(tris)).padStart(6)} треуг.  деталей ${model.parts.length}, якорей ${model.anchors.length}  габарит ${dims.map((d) => d.toFixed(3)).join(' × ')}`);
    if (kb > 600) {
      console.error(`  ОШИБКА: ${slug} тяжелее 600 КБ`);
      process.exitCode = 1;
    }
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}

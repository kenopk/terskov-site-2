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
  // нормировка — по деталям «в кадре» (bounds !== false): палец действия её не меняет
  const all = model.parts.filter((p) => p.opt.bounds !== false).flatMap((p) => p.items.map((i) => i.geom));
  const gb = bboxOf(all);
  const C = gb.getCenter(new THREE.Vector3());
  const size = gb.getSize(new THREE.Vector3());
  const D = Math.max(size.x, size.y, size.z);
  const s = 1 / D;
  const byName = new Map(model.parts.map((p) => [p.name, p]));
  const pivotOf = (p) => (p.opt.pivot ? new THREE.Vector3(...p.opt.pivot) : bboxOf(p.items.map((i) => i.geom)).getCenter(new THREE.Vector3()));
  const sc = (v) => v.map((x) => r6(x * s));
  const groups = new Map();
  const nodes = new Map();
  const actions = [];
  let tris = 0;
  for (const p of model.parts) {
    const pc = pivotOf(p);
    const parent = p.opt.parent ? byName.get(p.opt.parent) : null;
    if (p.opt.parent && !parent) throw new Error(`${p.name}: нет детали-родителя ${p.opt.parent}`);
    const origin = parent ? pivotOf(parent) : C; // начало системы родителя (мм)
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
    const extras = { layer: p.layer, ...p.extra };
    if (p.explode) {
      // у вложенной детали разлёт задан относительно родителя (родитель едет сам), но в осях корня
      const e = parent && parent.explode ? p.explode.map((v, k) => v - parent.explode[k]) : p.explode;
      extras.explode = sc(e);
      extras.order = p.order;
    }
    const a = p.opt.action;
    if (a) {
      if (a.type === 'approach') {
        const t = [(a.target[0] - origin.x) * s, (a.target[1] - origin.y) * s, (a.target[2] - origin.z) * s].map(r6);
        const rest = [(pc.x - origin.x) * s, (pc.y - origin.y) * s, (pc.z - origin.z) * s].map(r6);
        extras.action = { type: 'approach', target: t, from: rest, ...(a.hidden ? { hidden: true, fitExclude: true } : {}), ...(a.note ? { note: a.note } : {}) };
      } else if (a.type === 'rotate') {
        extras.action = { type: 'rotate', axis: a.axis, angle: a.angle, ...(a.note ? { note: a.note } : {}) };
      } else if (a.type === 'press') {
        extras.action = { type: 'press', axis: a.axis ?? [0, -1, 0], depth: r6(a.depth * s), depthMm: a.depth, ...(a.note ? { note: a.note } : {}) };
      } else throw new Error(`${p.name}: неизвестное действие ${a.type}`);
      actions.push({ node: p.name, type: a.type });
    }
    const node = {
      name: p.name,
      translation: [(pc.x - origin.x) * s, (pc.y - origin.y) * s, (pc.z - origin.z) * s].map(r6),
      extras,
      mesh,
      children: anchors,
    };
    nodes.set(p.name, node);
    if (parent) continue;
    if (!groups.has(p.layer)) groups.set(p.layer, []);
    groups.get(p.layer).push(node);
  }
  for (const p of model.parts) if (p.opt.parent) nodes.get(p.opt.parent).children.push(nodes.get(p.name));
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
      ...(actions.length ? { actions, ...(model.demo ? { demo: model.demo } : {}) } : {}),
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

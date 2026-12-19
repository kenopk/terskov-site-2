// Сравнение двух GLB (например, до и после сжатия): мировые позиции именованных узлов и габариты частей.
// Запуск: node scripts/model/compare-glb.mjs a.glb b.glb   (код 1, если расхождение > 1e-3 ед.)
import * as THREE from 'three';
import { loadGlb } from './inspect-glb.mjs';
const [a, b] = await Promise.all(process.argv.slice(2).map(loadGlb));
for (const g of [a, b]) g.scene.updateMatrixWorld(true);
let maxPos = 0, maxBox = 0; const notes = [];
const cnt = new Map(); a.scene.traverse((o) => cnt.set(o.name, (cnt.get(o.name) ?? 0) + 1)); // одинаковые имена (общие сетки) пропускаем
a.scene.traverse((o) => {
  if (!o.name || cnt.get(o.name) > 1) return;
  const o2 = b.scene.getObjectByName(o.name);
  if (!o2) { notes.push('нет ' + o.name); return; }
  const p1 = new THREE.Vector3().setFromMatrixPosition(o.matrixWorld), p2 = new THREE.Vector3().setFromMatrixPosition(o2.matrixWorld);
  const d = p1.distanceTo(p2); if (d > maxPos) { maxPos = d; notes.push(`pos ${o.name} ${d.toExponential(2)} scale ${o2.scale.toArray().map(x=>x.toFixed(4))}`); }
  const b1 = new THREE.Box3().setFromObject(o), b2 = new THREE.Box3().setFromObject(o2);
  if (!b1.isEmpty()) { const e = Math.max(b1.min.distanceTo(b2.min), b1.max.distanceTo(b2.max)); if (e > maxBox) { maxBox = e; } }
});
console.log(`макс. сдвиг узла ${maxPos.toExponential(2)}, макс. сдвиг габаритов ${maxBox.toExponential(2)}`);
if (maxPos > 1e-3 || maxBox > 1e-3) process.exitCode = 1; console.log(notes.slice(-8).join('\n'));

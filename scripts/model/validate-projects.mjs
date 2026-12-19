// Проверка моделей проектов официальным валидатором glTF (Khronos glTF-Validator, npm-пакет gltf-validator)
// и структуры (корень с extras.temporary, детали с explode/order/layer, 3–5 якорей с label {ru,en}, вес ≤ 600 КБ).
// Валидатор не в зависимостях проекта: поставить отдельно, не трогая package.json —
//   npm i --prefix /tmp/gv gltf-validator   и запуск: GLTF_VALIDATOR=/tmp/gv/node_modules/gltf-validator node scripts/model/validate-projects.mjs
import { createRequire } from 'node:module';
import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(here, '../../assets/models/projects');
const require = createRequire(import.meta.url);
const validator = require(process.env.GLTF_VALIDATOR ?? 'gltf-validator');

const ACTIONS = {
  'fingerprint-login': { nodes: { finger: 'approach', lock_indicator: null }, materials: ['sensor_glow', 'lock_led'] },
  'card-access': { nodes: { card: 'approach', servo_arm: 'rotate', led: null }, materials: ['led_glow'] },
  'esp32-drivers': { nodes: { oled_screen: null, button_cap: 'press' }, materials: ['oled_screen_mat'], uv: 'oled_screen' },
};

let bad = 0;
const slugs = process.argv.slice(2).length ? process.argv.slice(2) : readdirSync(ROOT).filter((d) => existsSync(resolve(ROOT, d, 'model.glb')));
for (const slug of slugs) {
  const file = resolve(ROOT, slug, 'model.glb');
  const buf = new Uint8Array(readFileSync(file));
  const rep = await validator.validateBytes(buf, { maxIssues: 50 });
  const { numErrors, numWarnings, numInfos } = rep.issues;
  // структура
  const dv = new DataView(buf.buffer, buf.byteOffset);
  const jl = dv.getUint32(12, true);
  const json = JSON.parse(new TextDecoder().decode(buf.subarray(20, 20 + jl)));
  const root = json.nodes[json.scenes[0].nodes[0]];
  const probs = [];
  if (root.extras?.temporary !== true) probs.push('нет extras.temporary на корне');
  const parts = json.nodes.filter((n) => n.extras && Array.isArray(n.extras.explode));
  for (const p of parts) if (typeof p.extras.order !== 'number' || !p.extras.layer) probs.push(`${p.name}: нет order/layer`);
  const anchors = json.nodes.filter((n) => n.name?.startsWith('anchor_'));
  if (anchors.length < 3 || anchors.length > 5) probs.push(`якорей ${anchors.length} (нужно 3–5)`);
  for (const a of anchors) if (!a.extras?.label?.ru || !a.extras?.label?.en || a.mesh !== undefined) probs.push(`${a.name}: нет label {ru,en} или есть сетка`);
  // R36: узлы и материалы «действия устройства» (сцена ищет их по именам)
  const need = ACTIONS[slug];
  if (need) {
    for (const [name, type] of Object.entries(need.nodes)) {
      const n = json.nodes.find((x) => x.name === name);
      if (!n) probs.push(`нет узла ${name}`);
      else if (type && n.extras?.action?.type !== type) probs.push(`${name}: extras.action.type ≠ ${type}`);
    }
    for (const mat of need.materials) {
      const m = json.materials.find((x) => x.name === mat);
      if (!m) probs.push(`нет материала ${mat}`);
      else if (!m.emissiveFactor || m.extensions?.KHR_materials_emissive_strength?.emissiveStrength !== 0) probs.push(`${mat}: нужен emissiveFactor и emissiveStrength 0`);
    }
    if (need.uv) {
      const n = json.nodes.find((x) => x.name === need.uv);
      const geo = n && json.nodes[(n.children ?? [])[0]];
      const prim = geo?.mesh !== undefined ? json.meshes[geo.mesh].primitives[0] : null;
      if (prim?.attributes?.TEXCOORD_0 === undefined) probs.push(`${need.uv}: нет TEXCOORD_0`);
    }
  }
  const kb = statSync(file).size / 1024;
  if (kb > 600) probs.push(`вес ${kb.toFixed(0)} КБ > 600`);
  if (numErrors || probs.length) bad++;
  console.log(`${slug.padEnd(22)} ошибок ${numErrors}, предупреждений ${numWarnings}, инфо ${numInfos}; деталей ${parts.length}, якорей ${anchors.length}, ${kb.toFixed(0)} КБ ${probs.length ? '— ' + probs.join('; ') : 'OK'}`);
  for (const m of rep.issues.messages.filter((x) => x.severity <= 1).slice(0, 8)) console.log(`   [${m.severity === 0 ? 'E' : 'W'}] ${m.code} ${m.pointer ?? ''} ${m.message}`);
}
process.exit(bad ? 1 : 0);

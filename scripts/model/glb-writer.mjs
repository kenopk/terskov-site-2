// Минимальная запись glTF 2.0 Binary (GLB) без зависимостей.
// Вход: дерево узлов { name, translation?, rotation?, extras?, mesh?: [{ geometry, material }], children? }
// meshKey (необязательно) — узлы с одинаковым ключом ссылаются на одну сетку.
// где geometry — индексированная THREE.BufferGeometry с атрибутами position и normal,
// материалы — объекты { name, baseColor:[r,g,b,a] (линейные), metallic, roughness, alphaMode?, doubleSided? }.

const FLOAT = 5126;
const USHORT = 5123;
const UINT = 5125;
const ARRAY_BUFFER = 34962;
const ELEMENT_ARRAY_BUFFER = 34963;

// quantizeNormals: нормали пишутся как нормализованные int8 (KHR_mesh_quantization, Three.js читает без декодера);
// позиции остаются float32, трансформы узлов не меняются (оси вращения винтов и рулей сохраняются).
// quantizePositions: позиции — нормализованные int16 (KHR_mesh_quantization); сетка узла переносится в дочерний узел
// «<имя>_geo» с равномерным масштабом S (деквантование), сам узел остаётся с единичным масштабом.
export function writeGlb(root, materials, { generator = 'site-rezume-v2 scripts/model', quantizeNormals = false, quantizePositions = false } = {}) {
  const chunks = [];
  let byteLength = 0;
  const bufferViews = [];
  const accessors = [];
  const meshes = [];
  const nodes = [];
  const meshByKey = new Map();
  const matIndex = new Map(materials.map((m, i) => [m.name, i]));

  function pushView(typed, target, byteStride) {
    const pad = (4 - (byteLength % 4)) % 4;
    if (pad) {
      chunks.push(new Uint8Array(pad));
      byteLength += pad;
    }
    const bytes = new Uint8Array(typed.buffer, typed.byteOffset, typed.byteLength);
    chunks.push(bytes);
    const view = { buffer: 0, byteOffset: byteLength, byteLength: bytes.byteLength, target };
    if (byteStride) view.byteStride = byteStride;
    bufferViews.push(view);
    byteLength += bytes.byteLength;
    return bufferViews.length - 1;
  }

  function vecAccessor(arr, withBounds) {
    const view = pushView(new Float32Array(arr), ARRAY_BUFFER);
    const acc = { bufferView: view, componentType: FLOAT, count: arr.length / 3, type: 'VEC3' };
    if (withBounds) {
      const min = [Infinity, Infinity, Infinity];
      const max = [-Infinity, -Infinity, -Infinity];
      for (let i = 0; i < arr.length; i += 3) {
        for (let k = 0; k < 3; k++) {
          min[k] = Math.min(min[k], arr[i + k]);
          max[k] = Math.max(max[k], arr[i + k]);
        }
      }
      acc.min = min.map((v) => Math.fround(v));
      acc.max = max.map((v) => Math.fround(v));
    }
    accessors.push(acc);
    return accessors.length - 1;
  }

  function normalI8Accessor(arr) {
    const n = arr.length / 3;
    const out = new Int8Array(n * 4); // шаг 4 байта (требование glTF к атрибутам)
    for (let i = 0; i < n; i++) {
      let x = arr[i * 3];
      let y = arr[i * 3 + 1];
      let z = arr[i * 3 + 2];
      const l = Math.hypot(x, y, z) || 1;
      x /= l;
      y /= l;
      z /= l;
      out[i * 4] = Math.round(x * 127);
      out[i * 4 + 1] = Math.round(y * 127);
      out[i * 4 + 2] = Math.round(z * 127);
    }
    const view = pushView(out, ARRAY_BUFFER, 4);
    accessors.push({ bufferView: view, componentType: 5120, normalized: true, count: n, type: 'VEC3' });
    return accessors.length - 1;
  }

  function posI16Accessor(arr, S) {
    const n = arr.length / 3;
    const out = new Int16Array(n * 4); // шаг 8 байт
    const min = [Infinity, Infinity, Infinity];
    const max = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < n; i++)
      for (let k = 0; k < 3; k++) {
        const q = Math.max(-32767, Math.min(32767, Math.round((arr[i * 3 + k] / S) * 32767)));
        out[i * 4 + k] = q;
        const v = q;
        min[k] = Math.min(min[k], v);
        max[k] = Math.max(max[k], v);
      }
    const view = pushView(out, ARRAY_BUFFER, 8);
    accessors.push({ bufferView: view, componentType: 5122, normalized: true, count: n, type: 'VEC3', min, max });
    return accessors.length - 1;
  }

  // UV (float32): только у сеток, которым сцена кладёт текстуру (экран OLED)
  function uvAccessor(arr) {
    const view = pushView(new Float32Array(arr), ARRAY_BUFFER);
    accessors.push({ bufferView: view, componentType: FLOAT, count: arr.length / 2, type: 'VEC2' });
    return accessors.length - 1;
  }

  function indexAccessor(idx, vertexCount) {
    const typed = vertexCount < 65536 ? new Uint16Array(idx) : new Uint32Array(idx);
    const view = pushView(typed, ELEMENT_ARRAY_BUFFER);
    accessors.push({
      bufferView: view,
      componentType: typed instanceof Uint16Array ? USHORT : UINT,
      count: idx.length,
      type: 'SCALAR',
    });
    return accessors.length - 1;
  }

  function addNode(n) {
    const out = { name: n.name };
    if (n.translation && n.translation.some((v) => v !== 0)) out.translation = n.translation;
    if (n.rotation && !(n.rotation[0] === 0 && n.rotation[1] === 0 && n.rotation[2] === 0 && n.rotation[3] === 1)) {
      out.rotation = n.rotation;
    }
    if (n.extras) out.extras = n.extras;
    const index = nodes.length;
    nodes.push(out);
    let target = out; // узел, которому достаётся сетка
    let S = 1;
    if (quantizePositions && n.mesh && n.mesh.length) {
      let mx = 0;
      for (const { geometry } of n.mesh) for (const v of geometry.getAttribute('position').array) mx = Math.max(mx, Math.abs(v));
      S = Math.fround(mx > 0 ? mx * 1.0001 : 1);
      target = { name: `${n.name}_geo`, scale: [S, S, S] };
      nodes.push(target);
      out.children = [nodes.length - 1];
    }
    if (n.meshKey && meshByKey.has(n.meshKey)) {
      target.mesh = meshByKey.get(n.meshKey); // одинаковые части (моторы, винты) делят одну сетку
    } else if (n.mesh && n.mesh.length) {
      const primitives = n.mesh.map(({ geometry, material }) => {
        const pos = geometry.getAttribute('position');
        const nor = geometry.getAttribute('normal');
        if (!geometry.index) throw new Error(`${n.name}: geometry must be indexed`);
        const mi = matIndex.get(material);
        if (mi === undefined) throw new Error(`${n.name}: unknown material ${material}`);
        const uv = geometry.getAttribute('uv');
        return {
          attributes: {
            POSITION: quantizePositions ? posI16Accessor(Array.from(pos.array), S) : vecAccessor(Array.from(pos.array), true),
            NORMAL: quantizeNormals ? normalI8Accessor(Array.from(nor.array)) : vecAccessor(Array.from(nor.array), false),
            ...(uv ? { TEXCOORD_0: uvAccessor(Array.from(uv.array)) } : {}),
          },
          indices: indexAccessor(Array.from(geometry.index.array), pos.count),
          material: mi,
          mode: 4,
        };
      });
      meshes.push({ name: n.meshKey ?? n.name, primitives });
      target.mesh = meshes.length - 1;
      if (n.meshKey) meshByKey.set(n.meshKey, target.mesh);
    }
    if (n.children && n.children.length) out.children = [...(out.children ?? []), ...n.children.map(addNode)];
    return index;
  }

  const rootIndex = addNode(root);
  const extUsed = [];
  const extRequired = [];
  if (quantizeNormals || quantizePositions) {
    extUsed.push('KHR_mesh_quantization');
    extRequired.push('KHR_mesh_quantization');
  }
  // emissiveStrength (в т.ч. 0 — «погашено, сцена зажжёт»): KHR_materials_emissive_strength, не обязательное
  if (materials.some((m) => m.emissiveStrength !== undefined)) extUsed.push('KHR_materials_emissive_strength');

  const json = {
    asset: { version: '2.0', generator },
    ...(extUsed.length ? { extensionsUsed: extUsed } : {}),
    ...(extRequired.length ? { extensionsRequired: extRequired } : {}),
    scene: 0,
    scenes: [{ name: 'Scene', nodes: [rootIndex] }],
    nodes,
    meshes,
    materials: materials.map((m) => {
      const out = {
        name: m.name,
        pbrMetallicRoughness: {
          baseColorFactor: m.baseColor,
          metallicFactor: m.metallic,
          roughnessFactor: m.roughness,
        },
      };
      if (m.alphaMode && m.alphaMode !== 'OPAQUE') out.alphaMode = m.alphaMode;
      if (m.doubleSided) out.doubleSided = true;
      if (m.emissive) out.emissiveFactor = m.emissive;
      if (m.emissiveStrength !== undefined) out.extensions = { KHR_materials_emissive_strength: { emissiveStrength: m.emissiveStrength } };
      if (m.extras) out.extras = m.extras;
      return out;
    }),
    accessors,
    bufferViews,
    buffers: [{ byteLength }],
  };

  const bin = new Uint8Array(byteLength + ((4 - (byteLength % 4)) % 4));
  let off = 0;
  for (const c of chunks) {
    bin.set(c, off);
    off += c.byteLength;
  }
  let jsonBytes = new TextEncoder().encode(JSON.stringify(json));
  const jsonPad = (4 - (jsonBytes.length % 4)) % 4;
  if (jsonPad) {
    const padded = new Uint8Array(jsonBytes.length + jsonPad).fill(0x20);
    padded.set(jsonBytes);
    jsonBytes = padded;
  }
  const total = 12 + 8 + jsonBytes.length + 8 + bin.length;
  const out = new Uint8Array(total);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, 0x46546c67, true); // 'glTF'
  dv.setUint32(4, 2, true);
  dv.setUint32(8, total, true);
  dv.setUint32(12, jsonBytes.length, true);
  dv.setUint32(16, 0x4e4f534a, true); // 'JSON'
  out.set(jsonBytes, 20);
  const binStart = 20 + jsonBytes.length;
  dv.setUint32(binStart, bin.length, true);
  dv.setUint32(binStart + 4, 0x004e4942, true); // 'BIN\0'
  out.set(bin, binStart + 8);
  return out;
}

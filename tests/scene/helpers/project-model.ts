/**
 * Маленькая модель проекта для тестов витрины: glTF JSON со встроенным буфером (data:URI) —
 * как файл *.gltf.json в превью. Куб-«плата», «чип», «разъём»; extras.explode/order; якоря с подписями.
 */
function cube(): { pos: Float32Array; nrm: Float32Array; idx: Uint16Array } {
  const faces: Array<[number[], number[], number[], number[]]> = [
    [[1, 0, 0], [0, 1, 0], [0, 0, 1], [1, 0, 0]],
    [[-1, 0, 0], [0, 1, 0], [0, 0, -1], [-1, 0, 0]],
    [[0, 1, 0], [0, 0, 1], [1, 0, 0], [0, 1, 0]],
    [[0, -1, 0], [0, 0, -1], [1, 0, 0], [0, -1, 0]],
    [[0, 0, 1], [1, 0, 0], [0, 1, 0], [0, 0, 1]],
    [[0, 0, -1], [-1, 0, 0], [0, 1, 0], [0, 0, -1]],
  ];
  const pos: number[] = [];
  const nrm: number[] = [];
  const idx: number[] = [];
  faces.forEach(([n, u, v], f) => {
    for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
      pos.push(0.5 * (n[0]! + a * u[0]! + b * v[0]!), 0.5 * (n[1]! + a * u[1]! + b * v[1]!), 0.5 * (n[2]! + a * u[2]! + b * v[2]!));
      nrm.push(n[0]!, n[1]!, n[2]!);
    }
    const o = f * 4;
    idx.push(o, o + 1, o + 2, o, o + 2, o + 3);
  });
  return { pos: new Float32Array(pos), nrm: new Float32Array(nrm), idx: new Uint16Array(idx) };
}

export function projectModelJson(opts: { explode?: boolean; temporary?: boolean } = {}): Record<string, unknown> {
  const { pos, nrm, idx } = cube();
  const bin = new Uint8Array(pos.byteLength + nrm.byteLength + idx.byteLength);
  bin.set(new Uint8Array(pos.buffer), 0);
  bin.set(new Uint8Array(nrm.buffer), pos.byteLength);
  bin.set(new Uint8Array(idx.buffer), pos.byteLength + nrm.byteLength);
  const b64 = Buffer.from(bin).toString('base64');
  const ex = opts.explode !== false;
  const part = (name: string, t: number[], s: number[], explode: number[], order: number, children?: number[]) => ({
    name,
    mesh: 0,
    translation: t,
    scale: s,
    ...(children ? { children } : {}),
    ...(ex ? { extras: { explode, order } } : {}),
  });
  return {
    asset: { version: '2.0', generator: 'tests' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [
      { name: 'board', children: [1, 2, 3], extras: { temporary: opts.temporary ?? true } },
      part('pcb', [0, 0, 0], [1, 0.06, 0.7], [0, -0.3, 0], 0),
      part('chip', [0.1, 0.08, 0], [0.25, 0.08, 0.25], [0, 0.6, 0], 1, [4]),
      part('connector', [-0.4, 0.08, 0], [0.15, 0.12, 0.3], [-0.5, 0.3, 0], 2, [5]),
      { name: 'anchor_mcu', translation: [0, 1, 0], extras: { label: { ru: 'Микроконтроллер', en: 'Microcontroller' }, order: 0 } },
      { name: 'anchor_usb', translation: [0, 1, 0], extras: { label: { ru: 'Разъём', en: 'Connector' }, order: 1 } },
    ],
    meshes: [{ primitives: [{ attributes: { POSITION: 0, NORMAL: 1 }, indices: 2, material: 0 }] }],
    materials: [{ name: 'pcb', pbrMetallicRoughness: { baseColorFactor: [0.1, 0.4, 0.2, 1], metallicFactor: 0, roughnessFactor: 0.5 } }],
    accessors: [
      { bufferView: 0, componentType: 5126, count: 24, type: 'VEC3', min: [-0.5, -0.5, -0.5], max: [0.5, 0.5, 0.5] },
      { bufferView: 1, componentType: 5126, count: 24, type: 'VEC3' },
      { bufferView: 2, componentType: 5123, count: 36, type: 'SCALAR' },
    ],
    bufferViews: [
      { buffer: 0, byteOffset: 0, byteLength: pos.byteLength },
      { buffer: 0, byteOffset: pos.byteLength, byteLength: nrm.byteLength },
      { buffer: 0, byteOffset: pos.byteLength + nrm.byteLength, byteLength: idx.byteLength },
    ],
    buffers: [{ byteLength: bin.byteLength, uri: `data:application/octet-stream;base64,${b64}` }],
  };
}

/**
 * Загрузка моделей без сюрпризов песочницы: .glb и встроенный .gltf (JSON с data:URI) читаются одним
 * fetch, а встроенные буферы и картинки упаковываются в GLB в памяти. Так GLTFLoader не делает
 * fetch(data:…) — его режет CSP (connect-src) в песочницах вроде артефактов claude.ai.
 * Чистые функции — тесты в tests/scene/gltf-pack.test.ts.
 */

const GLB_MAGIC = 0x46546c67; // 'glTF'
const CHUNK_JSON = 0x4e4f534a;
const CHUNK_BIN = 0x004e4942;

export const isGlb = (buf: ArrayBuffer): boolean => buf.byteLength >= 12 && new DataView(buf).getUint32(0, true) === GLB_MAGIC;

export interface GltfJson {
  buffers?: Array<{ uri?: string; byteLength: number }>;
  bufferViews?: Array<{ buffer: number; byteOffset?: number; byteLength: number; byteStride?: number; target?: number }>;
  images?: Array<{ uri?: string; mimeType?: string; bufferView?: number; name?: string }>;
  extensionsUsed?: string[];
  [k: string]: unknown;
}

const DATA_RE = /^data:([^;,]*)(;base64)?,(.*)$/s;

export function decodeDataUri(uri: string): { mime: string; bytes: Uint8Array } | null {
  const m = DATA_RE.exec(uri);
  if (!m) return null;
  const mime = m[1] || 'application/octet-stream';
  const payload = m[3] ?? '';
  if (m[2]) {
    const bin = atob(payload);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return { mime, bytes: out };
  }
  return { mime, bytes: new TextEncoder().encode(decodeURIComponent(payload)) };
}

const pad4 = (n: number) => (n + 3) & ~3;

/**
 * glTF JSON → GLB. Все буферы с data:URI сливаются в один BIN-чанк (смещения bufferViews пересчитываются),
 * картинки с data:URI становятся bufferView. Внешние буферы (uri на файл) оставляются как есть —
 * их догрузит GLTFLoader по пути ресурса. Возвращает null, если упаковывать нечего.
 */
export function packGltf(json: GltfJson): ArrayBuffer | null {
  const j = structuredClone(json) as GltfJson;
  const buffers = j.buffers ?? [];
  const views = j.bufferViews ?? [];
  const images = j.images ?? [];
  const embedded = buffers.map((b) => (b.uri ? decodeDataUri(b.uri) : null));
  const hasImages = images.some((im) => im.uri?.startsWith('data:'));
  if (!embedded.some(Boolean) && !hasImages) return null;

  // новый порядок буферов: 0 — BIN (все встроенные), дальше внешние
  const chunks: Uint8Array[] = [];
  let binLen = 0;
  const binOffset = new Map<number, number>();
  embedded.forEach((e, i) => {
    if (!e) return;
    binLen = pad4(binLen);
    binOffset.set(i, binLen);
    chunks.push(e.bytes);
    binLen += e.bytes.length;
  });
  const remap = new Map<number, number>();
  const outBuffers: Array<{ uri?: string; byteLength: number }> = [{ byteLength: 0 }];
  buffers.forEach((b, i) => {
    if (binOffset.has(i)) remap.set(i, 0);
    else {
      remap.set(i, outBuffers.length);
      outBuffers.push(b);
    }
  });
  for (const v of views) {
    const off = binOffset.get(v.buffer);
    if (off != null) v.byteOffset = (v.byteOffset ?? 0) + off;
    v.buffer = remap.get(v.buffer) ?? v.buffer;
  }
  // картинки data:URI → bufferView в BIN
  for (const im of images) {
    if (!im.uri?.startsWith('data:')) continue;
    const d = decodeDataUri(im.uri);
    if (!d) continue;
    binLen = pad4(binLen);
    views.push({ buffer: 0, byteOffset: binLen, byteLength: d.bytes.length });
    chunks.push(d.bytes);
    binLen += d.bytes.length;
    delete im.uri;
    im.mimeType = im.mimeType ?? d.mime;
    im.bufferView = views.length - 1;
  }
  j.bufferViews = views;
  outBuffers[0]!.byteLength = binLen;
  j.buffers = outBuffers;

  // куски лежат в порядке добавления с тем же выравниванием, что и при расчёте смещений выше
  const bin = new Uint8Array(pad4(binLen));
  let o = 0;
  for (const c of chunks) {
    o = pad4(o);
    bin.set(c, o);
    o += c.length;
  }

  const jsonBytes = new TextEncoder().encode(JSON.stringify(j));
  const jsonLen = pad4(jsonBytes.length);
  const total = 12 + 8 + jsonLen + 8 + bin.length;
  const out = new ArrayBuffer(total);
  const dv = new DataView(out);
  const u8 = new Uint8Array(out);
  dv.setUint32(0, GLB_MAGIC, true);
  dv.setUint32(4, 2, true);
  dv.setUint32(8, total, true);
  dv.setUint32(12, jsonLen, true);
  dv.setUint32(16, CHUNK_JSON, true);
  u8.set(jsonBytes, 20);
  for (let i = 20 + jsonBytes.length; i < 20 + jsonLen; i++) u8[i] = 0x20;
  const b0 = 20 + jsonLen;
  dv.setUint32(b0, bin.length, true);
  dv.setUint32(b0 + 4, CHUNK_BIN, true);
  u8.set(bin, b0 + 8);
  return out;
}

/** Расширения, нужные декодерам (meshopt подключаем лениво — его WASM может запретить CSP). */
export function readExtensionsUsed(buf: ArrayBuffer): string[] {
  try {
    let text: string;
    if (isGlb(buf)) {
      const dv = new DataView(buf);
      const len = dv.getUint32(12, true);
      text = new TextDecoder().decode(new Uint8Array(buf, 20, len));
    } else text = new TextDecoder().decode(new Uint8Array(buf));
    const j = JSON.parse(text) as GltfJson;
    return j.extensionsUsed ?? [];
  } catch {
    return [];
  }
}

/** Адрес модели относительно document.baseURI (в песочнице без базы — как есть). */
export function resolveAssetUrl(src: string, base: string | undefined): string {
  try {
    return new URL(src, base).href;
  } catch {
    return src;
  }
}

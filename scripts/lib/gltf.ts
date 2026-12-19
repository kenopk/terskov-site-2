/**
 * Перевод моделей в «самодостаточный» glTF JSON для превью-артефакта claude.ai: песочница не отдаёт
 * файлы .glb, а .json отдаёт. GLB → JSON с буфером в data:URI; .gltf с внешними .bin/картинками —
 * то же, внешние файлы встраиваются. GLTFLoader определяет формат по содержимому, не по расширению.
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const GLB_MAGIC = 0x46546c67; // 'glTF'
const CHUNK_JSON = 0x4e4f534a;
const CHUNK_BIN = 0x004e4942;

interface GltfJson {
  buffers?: Array<{ uri?: string; byteLength: number }>;
  images?: Array<{ uri?: string; mimeType?: string; bufferView?: number }>;
  [k: string]: unknown;
}

const dataUri = (mime: string, buf: Uint8Array) => `data:${mime};base64,${Buffer.from(buf).toString('base64')}`;

const MIME: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', ktx2: 'image/ktx2' };

/** GLB (binary glTF 2.0) → glTF JSON-строка с единственным буфером в data:URI. */
export function glbToEmbeddedGltf(glb: Uint8Array): string {
  const view = new DataView(glb.buffer, glb.byteOffset, glb.byteLength);
  if (glb.byteLength < 20 || view.getUint32(0, true) !== GLB_MAGIC) throw new Error('не GLB: нет сигнатуры glTF');
  const version = view.getUint32(4, true);
  if (version !== 2) throw new Error(`GLB версии ${version} не поддерживается (нужна 2)`);
  const total = Math.min(view.getUint32(8, true), glb.byteLength);
  let offset = 12;
  let json: GltfJson | null = null;
  let bin: Uint8Array | null = null;
  while (offset + 8 <= total) {
    const len = view.getUint32(offset, true);
    const type = view.getUint32(offset + 4, true);
    const body = glb.subarray(offset + 8, offset + 8 + len);
    if (type === CHUNK_JSON) json = JSON.parse(new TextDecoder().decode(body)) as GltfJson;
    else if (type === CHUNK_BIN && !bin) bin = body;
    offset += 8 + len;
  }
  if (!json) throw new Error('в GLB нет JSON-чанка');
  const buffers = json.buffers ?? [];
  if (buffers.length) {
    if (!bin) throw new Error('в GLB объявлен буфер, но нет BIN-чанка');
    // buffers[0] без uri — это BIN-чанк; остальные буферы (если есть) — внешние, их здесь нет
    if (buffers[0]!.uri === undefined) buffers[0] = { ...buffers[0]!, uri: dataUri('application/octet-stream', bin.subarray(0, buffers[0]!.byteLength)) };
  }
  return JSON.stringify(json);
}

/** .gltf (JSON) с внешними файлами → JSON со всем встроенным. */
export function embedGltf(file: string): string {
  const json = JSON.parse(readFileSync(file, 'utf8')) as GltfJson;
  const dir = dirname(file);
  const load = (uri: string) => {
    const p = join(dir, decodeURIComponent(uri));
    if (!existsSync(p)) throw new Error(`${file}: нет файла ${uri}`);
    return readFileSync(p);
  };
  for (const b of json.buffers ?? []) if (b.uri && !b.uri.startsWith('data:')) b.uri = dataUri('application/octet-stream', load(b.uri));
  for (const im of json.images ?? []) {
    if (im.uri && !im.uri.startsWith('data:')) {
      const ext = im.uri.split('.').pop()!.toLowerCase();
      im.uri = dataUri(im.mimeType ?? MIME[ext] ?? 'application/octet-stream', load(im.uri));
    }
  }
  return JSON.stringify(json);
}

/** Модель (.glb или .gltf) → встроенный glTF JSON. */
export function toEmbeddedGltf(file: string): string {
  return /\.glb$/i.test(file) ? glbToEmbeddedGltf(readFileSync(file)) : embedGltf(file);
}

/** Путь модели в превью: x.glb / x.gltf → x.gltf.json */
export const previewModelPath = (path: string) => path.replace(/\.(glb|gltf)$/i, '.gltf.json');

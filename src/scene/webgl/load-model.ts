/**
 * Загрузка модели (.glb или встроенный .gltf/.gltf.json) одним fetch с прогрессом → GLTFLoader.parseAsync.
 * Путь — относительно document.baseURI. Ошибки типизированы: страница и window.__scene получают причину.
 */
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { isGlb, packGltf, readExtensionsUsed, resolveAssetUrl, type GltfJson } from '../core/gltf-pack.ts';

export type ModelErrorKind = 'missing' | 'http' | 'network' | 'parse';

export class ModelLoadError extends Error {
  readonly kind: ModelErrorKind;
  readonly url: string;
  constructor(kind: ModelErrorKind, url: string, message: string) {
    super(`${kind}: ${message} (${url})`);
    this.name = 'ModelLoadError';
    this.kind = kind;
    this.url = url;
  }
}

export interface LoadedModel {
  gltf: GLTF;
  url: string;
  bytes: number;
}

async function readWithProgress(res: Response, onProgress?: (f: number, kb: number) => void): Promise<ArrayBuffer> {
  const total = Number(res.headers.get('Content-Length')) || 0;
  if (!res.body || !onProgress || typeof res.body.getReader !== 'function') {
    const b = await res.arrayBuffer();
    onProgress?.(1, Math.round(b.byteLength / 1024));
    return b;
  }
  const reader = res.body.getReader();
  const parts: Uint8Array[] = [];
  let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value);
    got += value.length;
    onProgress(total > 0 ? Math.min(1, got / total) : 0, Math.round(got / 1024));
  }
  const out = new Uint8Array(got);
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out.buffer;
}

/**
 * Раунд 3 (R3-4): байты уже загруженных моделей — в памяти (все модели сайта вместе ≈ 2 МБ). Выгруженная
 * из сцены модель при возврате к проекту разбирается заново из этого буфера — без повторного запроса к сети.
 */
const bytesCache = new Map<string, ArrayBuffer>();

/** Сколько моделей и байт в кэше (для отладки и тестов). */
export function modelBytesCache(): { count: number; bytes: number; has(url: string): boolean; clear(): void } {
  let bytes = 0;
  for (const b of bytesCache.values()) bytes += b.byteLength;
  return { count: bytesCache.size, bytes, has: (u) => bytesCache.has(u), clear: () => bytesCache.clear() };
}

export async function loadModel(src: string, onProgress?: (f: number, kb: number) => void): Promise<LoadedModel> {
  const base = typeof document !== 'undefined' ? document.baseURI : undefined;
  const url = resolveAssetUrl(src, base);
  const cached = bytesCache.get(url);
  if (cached) {
    onProgress?.(1, Math.round(cached.byteLength / 1024));
    return parseModel(cached, url);
  }
  let res: Response;
  try {
    res = await fetch(url);
  } catch (e) {
    throw new ModelLoadError('network', url, `fetch не выполнен (${String(e)}); возможна CSP connect-src или офлайн`);
  }
  if (res.status === 404 || res.status === 410) throw new ModelLoadError('missing', url, `HTTP ${res.status}`);
  if (!res.ok) throw new ModelLoadError('http', url, `HTTP ${res.status}`);
  let buf: ArrayBuffer;
  try {
    buf = await readWithProgress(res, onProgress);
  } catch (e) {
    throw new ModelLoadError('network', url, `чтение ответа прервано (${String(e)})`);
  }
  // сервер без файла иногда отдаёт index.html с кодом 200 — это «нет модели», а не «сломана»
  const head = new TextDecoder().decode(new Uint8Array(buf, 0, Math.min(64, buf.byteLength))).trimStart().toLowerCase();
  if (head.startsWith('<!doctype') || head.startsWith('<html')) throw new ModelLoadError('missing', url, 'вместо модели пришёл HTML');
  const out = await parseModel(buf, url);
  // в кэш — только то, что разобралось
  bytesCache.set(url, buf);
  return out;
}

async function parseModel(buf: ArrayBuffer, url: string): Promise<LoadedModel> {
  let data: ArrayBuffer | string = buf;
  if (!isGlb(buf)) {
    let json: GltfJson;
    try {
      json = JSON.parse(new TextDecoder().decode(new Uint8Array(buf))) as GltfJson;
    } catch (e) {
      throw new ModelLoadError('parse', url, `не GLB и не JSON glTF (${String(e)})`);
    }
    data = packGltf(json) ?? JSON.stringify(json);
  }
  const loader = new GLTFLoader();
  const ext = typeof data === 'string' ? (JSON.parse(data) as GltfJson).extensionsUsed ?? [] : readExtensionsUsed(data);
  if (ext.includes('EXT_meshopt_compression')) {
    // декодер с WASM — только когда он нужен (WASM может быть запрещён CSP)
    const { MeshoptDecoder } = await import('three/examples/jsm/libs/meshopt_decoder.module.js');
    loader.setMeshoptDecoder(MeshoptDecoder);
  }
  const path = url.slice(0, url.lastIndexOf('/') + 1);
  try {
    const gltf = await loader.parseAsync(data, path);
    return { gltf, url, bytes: buf.byteLength };
  } catch (e) {
    throw new ModelLoadError('parse', url, String(e instanceof Error ? e.message : e));
  }
}

// @vitest-environment happy-dom
/**
 * Загрузка моделей: .glb и встроенный .gltf(.json) с data:URI → GLB в памяти (без fetch(data:…), который режет CSP
 * песочницы), путь относительно document.baseURI, понятные ошибки (нет файла / HTTP / сеть / не модель).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { decodeDataUri, isGlb, packGltf, readExtensionsUsed, resolveAssetUrl } from '../../src/scene/core/gltf-pack.ts';
import { loadModel, ModelLoadError } from '../../src/scene/webgl/load-model.ts';
import { projectModelJson } from './helpers/project-model.ts';

const droneGlb = readFileSync(join(import.meta.dirname, '../../assets/models/drone.glb'));

/** GLB → glTF JSON со встроенным буфером (как drone.gltf.json в превью). */
function glbToEmbeddedJson(buf: Buffer): Record<string, unknown> {
  const jsonLen = buf.readUInt32LE(12);
  const json = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8')) as { buffers: Array<{ byteLength: number; uri?: string }> };
  const b0 = 20 + jsonLen;
  const binLen = buf.readUInt32LE(b0);
  const bin = buf.subarray(b0 + 8, b0 + 8 + binLen);
  json.buffers[0]!.uri = `data:application/octet-stream;base64,${bin.toString('base64')}`;
  return json;
}

const names = (o: { traverse(f: (n: { name: string }) => void): void }) => {
  const out: string[] = [];
  o.traverse((n) => out.push(n.name));
  return out.sort();
};

afterEach(() => {
  vi.unstubAllGlobals();
  document.head.querySelectorAll('base').forEach((b) => b.remove());
});

describe('упаковка glTF JSON → GLB', () => {
  it('data:URI декодируется', () => {
    const d = decodeDataUri('data:application/octet-stream;base64,AAEC')!;
    expect([...d.bytes]).toEqual([0, 1, 2]);
    expect(decodeDataUri('assets/x.bin')).toBeNull();
  });

  it('модель проекта: GLB, extras сохраняются, three.js читает без fetch', async () => {
    const glb = packGltf(projectModelJson() as never)!;
    expect(isGlb(glb)).toBe(true);
    const fetchSpy = vi.fn(async () => { throw new Error('fetch запрещён CSP'); });
    vi.stubGlobal('fetch', fetchSpy);
    const gltf = await new GLTFLoader().parseAsync(glb, '');
    expect(fetchSpy).not.toHaveBeenCalled();
    const chip = gltf.scene.getObjectByName('chip')!;
    expect(chip.userData.explode).toEqual([0, 0.6, 0]);
    expect(gltf.scene.getObjectByName('anchor_mcu')!.userData.label).toEqual({ ru: 'Микроконтроллер', en: 'Microcontroller' });
  });

  it('дрон: встроенный JSON после упаковки = исходный GLB (те же узлы)', async () => {
    const json = glbToEmbeddedJson(droneGlb);
    const packed = packGltf(json as never)!;
    expect(readExtensionsUsed(packed)).toContain('KHR_mesh_quantization');
    const a = await new GLTFLoader().parseAsync(droneGlb.buffer.slice(droneGlb.byteOffset, droneGlb.byteOffset + droneGlb.byteLength), '');
    const b = await new GLTFLoader().parseAsync(packed, '');
    expect(names(b.scene)).toEqual(names(a.scene));
  });

  it('без встроенных буферов упаковывать нечего', () => {
    expect(packGltf({ buffers: [{ uri: 'model.bin', byteLength: 4 }] })).toBeNull();
  });

  it('адрес — относительно document.baseURI; без базы — как есть', () => {
    expect(resolveAssetUrl('assets/models/a.glb', 'https://kenopk.github.io/site/ru/')).toBe('https://kenopk.github.io/site/ru/assets/models/a.glb');
    expect(resolveAssetUrl('./assets/a.glb', 'https://x.test/p/index.html')).toBe('https://x.test/p/assets/a.glb');
    expect(resolveAssetUrl('assets/a.glb', 'about:srcdoc')).toBe('assets/a.glb');
  });
});

describe('loadModel: форматы и ошибки', () => {
  it('*.gltf.json со встроенным буфером грузится одним fetch, путь от <base>', async () => {
    const base = document.createElement('base');
    base.href = 'https://site.test/sub/';
    document.head.appendChild(base);
    const calls: string[] = [];
    const text = JSON.stringify(glbToEmbeddedJson(droneGlb));
    vi.stubGlobal('fetch', async (u: string) => {
      calls.push(String(u));
      if (String(u).startsWith('data:')) throw new Error('CSP');
      return new Response(text, { headers: { 'Content-Type': 'application/json' } });
    });
    const progress: number[] = [];
    const m = await loadModel('assets/models/drone.gltf.json', (f) => progress.push(f));
    expect(calls).toEqual(['https://site.test/sub/assets/models/drone.gltf.json']);
    expect(m.gltf.scene.getObjectByName('pusher_prop')).toBeTruthy();
    expect(progress.length).toBeGreaterThan(0);
  });

  it('.glb грузится как есть', async () => {
    vi.stubGlobal('fetch', async () => new Response(droneGlb, { headers: { 'Content-Length': String(droneGlb.length) } }));
    const m = await loadModel('https://site.test/assets/models/drone.glb');
    expect(m.gltf.scene.getObjectByName('gimbal')).toBeTruthy();
  });

  const fail = async (res: () => Promise<Response>) => {
    vi.stubGlobal('fetch', res);
    try {
      await loadModel('https://site.test/m.glb');
    } catch (e) {
      return e as ModelLoadError;
    }
    throw new Error('ожидалась ошибка');
  };
  it('404 → missing', async () => expect((await fail(async () => new Response('', { status: 404 }))).kind).toBe('missing'));
  it('HTML вместо модели (SPA-заглушка 200) → missing', async () => expect((await fail(async () => new Response('<!DOCTYPE html><html></html>'))).kind).toBe('missing'));
  it('500 → http', async () => expect((await fail(async () => new Response('', { status: 500 }))).kind).toBe('http'));
  it('сеть/CSP → network', async () => expect((await fail(async () => { throw new TypeError('Failed to fetch'); })).kind).toBe('network'));
  it('мусор → parse', async () => {
    const e = await fail(async () => new Response('not a model'));
    expect(e.kind).toBe('parse');
    expect(e.message).toContain('m.glb');
  });
});

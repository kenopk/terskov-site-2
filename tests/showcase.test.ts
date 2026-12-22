/**
 * Витрина проектов (R29–R31): поле model в project.json, пути моделей, строка-суть, короткие списки,
 * прогресс «пина», выбор движения, перевод GLB → встроенный glTF JSON для превью, предупреждения сборки.
 */
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { leadOf, loadProjects, resolveMedia } from '../src/content/projects.ts';
import { ContentError } from '../src/content/validate.ts';
import { assembleContent } from '../src/content/content.ts';
import { enterProgress, pinProgress, stillView } from '../src/client/showcase.ts';
import { closeupButtonBottom, CLOSEUP_BTN_BOTTOM } from '../src/client/drone-ui.ts';
import { resolveMotion } from '../src/client/motion-prefs.ts';
import { splitList, splitPair } from '../src/shared/text.ts';
import { glbToEmbeddedGltf, previewModelPath } from '../scripts/lib/gltf.ts';
import { projectMedia } from '../scripts/lib/project-media.ts';
import { copyModels } from '../scripts/lib/site-build.ts';
import { validDrone, validProject, validSite } from './fixtures.ts';

const file = (slug: string) => `content/projects/${slug}/project.json`;
const errorsOf = (data: unknown) => {
  try { loadProjects([{ file: file('p'), data }]); return []; } catch (e) { return (e as ContentError).messages; }
};

describe('project.json → model', () => {
  it('необязательное поле: без него проект валиден, media = null', () => {
    const [p] = loadProjects([{ file: file('p'), data: validProject() }]);
    expect(p!.media).toBeNull();
  });

  it('assets/… — путь от корня сайта, рендеры по умолчанию рядом с моделью', () => {
    const [p] = loadProjects([{ file: file('ter-1'), data: validProject({ model: { src: 'assets/models/projects/ter-1/model.glb', temporary: true } }) }]);
    expect(p!.media).toEqual({
      model: { file: 'assets/models/projects/ter-1/model.glb', path: 'assets/models/projects/ter-1/model.glb' },
      temporary: true,
      renders: {
        hero: { file: 'assets/models/projects/ter-1/render-hero.png', path: 'assets/models/projects/ter-1/render-hero.png' },
        exploded: { file: 'assets/models/projects/ter-1/render-exploded.png', path: 'assets/models/projects/ter-1/render-exploded.png' },
        action: { file: 'assets/models/projects/ter-1/render-action.png', path: 'assets/models/projects/ter-1/render-action.png' },
      },
    });
  });

  it('С-ФС11: «Вернуть» опускается, только если габарит дрона задевает кнопку', () => {
    const btn = { left: 1700, width: 140, height: 44 };
    // дрон выше полосы 112 px — кнопка на месте
    expect(closeupButtonBottom({ left: 100, top: 100, width: 1700, height: 700 }, btn, 953)).toBe(CLOSEUP_BTN_BOTTOM);
    // дрон левее кнопки — на месте
    expect(closeupButtonBottom({ left: 100, top: 300, width: 1400, height: 640 }, btn, 953)).toBe(CLOSEUP_BTN_BOTTOM);
    // дрон спускается к кнопке — она уходит ниже, но не ниже 8 px от края
    expect(closeupButtonBottom({ left: 100, top: 200, width: 1700, height: 690 }, btn, 953)).toBe(11);
    expect(closeupButtonBottom({ left: 100, top: 200, width: 1700, height: 740 }, btn, 953)).toBe(8);
  });

  it('файл в папке проекта → на сайте assets/projects/<slug>/; свои рендеры', () => {
    const m = resolveMedia('board', { src: 'model.glb', temporary: false, renders: { hero: 'shots/a.png', exploded: 'shots/b.webp' } })!;
    expect(m.model).toEqual({ file: 'content/projects/board/model.glb', path: 'assets/projects/board/model.glb' });
    expect(m.renders.exploded).toEqual({ file: 'content/projects/board/shots/b.webp', path: 'assets/projects/board/shots/b.webp' });
  });

  it('понятные ошибки: расширение, «..», лишние поля, нет temporary', () => {
    expect(errorsOf(validProject({ model: { src: 'model.stl', temporary: true } }))).toEqual([`${file('p')}: поле model.src — файл модели .glb или .gltf`]);
    expect(errorsOf(validProject({ model: { src: '../x.glb', temporary: true } }))[0]).toContain('поле model.src — путь без «..»');
    expect(errorsOf(validProject({ model: { src: 'm.glb', temporary: true, scale: 2 } }))[0]).toContain('неизвестное поле «scale»');
    expect(errorsOf(validProject({ model: { src: 'm.glb' } }))[0]).toBe(`${file('p')}: поле model.temporary — обязательно`);
  });

  it('строка-суть: lead или первое предложение summary; lead ≤ 90 символов', () => {
    expect(leadOf({ summary: { ru: 'Своя плата. За основу взят Pixhawk.', en: 'My board. Based on Pixhawk.' } }, 'ru')).toBe('Своя плата.');
    expect(leadOf({ summary: { ru: 'Без точки', en: 'x' } }, 'ru')).toBe('Без точки');
    expect(leadOf({ summary: { ru: 'a', en: 'b' }, lead: { ru: 'Коротко', en: 'Short' } }, 'en')).toBe('Short');
    expect(errorsOf(validProject({ lead: { ru: 'я'.repeat(91), en: 'x' } }))[0]).toContain('поле lead.ru — не длиннее 90 символов');
  });
});

describe('короткие списки', () => {
  it('делит по «,» и «;» вне скобок', () => {
    expect(splitList('выводной и SMD-монтаж, монтаж и демонтаж элементов; IPC-A-600, IPC-A-610')).toEqual(['выводной и SMD-монтаж', 'монтаж и демонтаж элементов', 'IPC-A-600', 'IPC-A-610']);
    expect(splitList('КОМПАС-3D (и другие, разные)')).toEqual(['КОМПАС-3D (и другие, разные)']);
  });
  it('пара языков — только при равном числе частей', () => {
    expect(splitPair('C, C++', 'C, C++')).toEqual({ ru: ['C', 'C++'], en: ['C', 'C++'] });
    expect(splitPair('a, b', 'a b')).toBeNull();
    expect(splitPair('один', 'one')).toBeNull();
  });
});

describe('прогресс секции-витрины', () => {
  it('пин 0…1: от «верх у верха окна» до «низ у низа окна»', () => {
    expect(pinProgress(100, 1800, 1000)).toBe(0);
    expect(pinProgress(0, 1800, 1000)).toBe(0);
    expect(pinProgress(-400, 1800, 1000)).toBe(0.5);
    expect(pinProgress(-800, 1800, 1000)).toBe(1);
    expect(pinProgress(-2000, 1800, 1000)).toBe(1);
  });
  it('С-ФС12 + ТЗ v3 п. 7: запасные кадры — действие с 0,6, иначе общий вид; разнесённого кадра нет', () => {
    const all = { action: true };
    expect([0, 0.19, 0.2, 0.4, 0.549, 0.55, 0.59, 0.6, 1].map((p) => stillView(p, all)))
      .toEqual(['hero', 'hero', 'hero', 'hero', 'hero', 'hero', 'hero', 'action', 'action']);
    // нет кадра действия — всё время общий вид
    expect(stillView(0.8, { action: false })).toBe('hero');
    expect(stillView(0.3, { action: false })).toBe('hero');
  });
  it('ТЗ v3 п. 7: рендер не показывается «пока модель грузится» и не подменяется 3D-моделью (нет таймера STILL_WAIT_MS)', () => {
    const src = readFileSync(join(import.meta.dirname, '../src/client/showcase.ts'), 'utf8');
    expect(src).not.toMatch(/STILL_WAIT_MS\s*=/);
    expect(src).not.toMatch(/setTimeout\([^)]*armStills|armStills[\s\S]{0,40}setTimeout/);
    expect(src).not.toMatch(/data-exhibit-still="exploded"/);
  });
  it('вход снизу 0…1', () => {
    expect(enterProgress(1000, 1000)).toBe(0);
    expect(enterProgress(500, 1000)).toBe(0.5);
    expect(enterProgress(-10, 1000)).toBe(1);
  });
});

describe('выбор движения (R31)', () => {
  it('reduced = система просит И пользователь не включил', () => {
    expect(resolveMotion(true, false, false).reduced).toBe(true);
    expect(resolveMotion(true, true, false).reduced).toBe(false);
    expect(resolveMotion(false, false, true)).toEqual({ systemReduced: false, enabled: false, reduced: false, paused: true });
  });
});

/** Минимальный GLB: JSON-чанк + BIN-чанк (4 байта). */
function tinyGlb(): Buffer {
  const json = Buffer.from(JSON.stringify({ asset: { version: '2.0' }, buffers: [{ byteLength: 4 }], bufferViews: [{ buffer: 0, byteLength: 4 }] }));
  const jsonPad = Buffer.concat([json, Buffer.alloc((4 - (json.length % 4)) % 4, 0x20)]);
  const bin = Buffer.from([1, 2, 3, 4]);
  const head = Buffer.alloc(12);
  head.writeUInt32LE(0x46546c67, 0); head.writeUInt32LE(2, 4); head.writeUInt32LE(12 + 8 + jsonPad.length + 8 + bin.length, 8);
  const ch = (len: number, type: number) => { const b = Buffer.alloc(8); b.writeUInt32LE(len, 0); b.writeUInt32LE(type, 4); return b; };
  return Buffer.concat([head, ch(jsonPad.length, 0x4e4f534a), jsonPad, ch(bin.length, 0x004e4942), bin]);
}

describe('превью: GLB → встроенный glTF JSON', () => {
  it('буфер становится data:URI, остальное без изменений', () => {
    const out = JSON.parse(glbToEmbeddedGltf(tinyGlb()));
    expect(out.asset.version).toBe('2.0');
    expect(out.buffers[0].uri).toBe(`data:application/octet-stream;base64,${Buffer.from([1, 2, 3, 4]).toString('base64')}`);
    expect(out.bufferViews).toEqual([{ buffer: 0, byteLength: 4 }]);
  });
  it('не GLB — понятная ошибка; путь в превью — .gltf.json', () => {
    expect(() => glbToEmbeddedGltf(Buffer.from('not a glb at all, really'))).toThrow('не GLB');
    expect(previewModelPath('assets/models/drone.glb')).toBe('assets/models/drone.gltf.json');
  });
});

describe('сборка витрины', () => {
  const setup = async () => {
    const root = mkdtempSync(join(tmpdir(), 'showcase-'));
    const dir = join(root, 'assets/models/projects/one');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'model.glb'), tinyGlb());
    await sharp({ create: { width: 1600, height: 1000, channels: 4, background: '#fff0' } }).png().toFile(join(dir, 'render-hero.png'));
    const content = assembleContent({
      site: validSite(), drone: validDrone(),
      projects: [
        { file: file('one'), data: validProject({ featured: true, model: { src: 'assets/models/projects/one/model.glb', temporary: true } }) },
        { file: file('two'), data: validProject({ featured: true, order: 2, model: { src: 'assets/models/projects/two/model.glb', temporary: true } }) },
      ],
    });
    return { root, content };
  };

  it('нет файла модели — предупреждение «файл: поле — что делать», не ошибка; рендеры → WebP с размерами', async () => {
    const { root, content } = await setup();
    const warns: string[] = [];
    const out = join(root, 'dist');
    const media = await projectMedia(content, { root, outDir: out, base: '/r/', preview: false, warn: (s) => warns.push(s) });
    expect(media.one).toMatchObject({ model: 'assets/models/projects/one/model.glb', temporary: true, hero: { src: '/r/assets/models/projects/one/render-hero.webp', width: 1200, height: 750 } });
    expect(media.one!.exploded).toBeUndefined();
    expect(media.two!.model).toBeNull();
    expect(warns.some((w) => w.startsWith('! content/projects/two/project.json: поле model.src — нет файла assets/models/projects/two/model.glb'))).toBe(true);
  });

  it('превью: модель пишется как .gltf.json, .glb и PNG-рендеры не копируются', async () => {
    const { root, content } = await setup();
    const out = join(root, 'dist-preview');
    const media = await projectMedia(content, { root, outDir: out, base: './', preview: true, warn: () => {} });
    expect(media.one!.model).toBe('assets/models/projects/one/model.gltf.json');
    expect(JSON.parse(readFileSync(join(out, media.one!.model!), 'utf8')).buffers[0].uri).toMatch(/^data:/);
    copyModels(root, out, true);
    expect(() => readFileSync(join(out, 'assets/models/projects/one/model.glb'))).toThrow();
    expect(() => readFileSync(join(out, 'assets/models/projects/one/render-hero.png'))).toThrow();
  });
});

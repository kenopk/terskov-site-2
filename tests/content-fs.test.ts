import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { readContent } from '../scripts/lib/content-fs.ts';
import { validDrone, validProject, validSite } from './fixtures.ts';

function makeRoot(files: Record<string, string | object>) {
  const root = mkdtempSync(join(tmpdir(), 'content-'));
  for (const [rel, body] of Object.entries(files)) {
    const abs = join(root, rel);
    mkdirSync(join(abs, '..'), { recursive: true });
    writeFileSync(abs, typeof body === 'string' ? body : JSON.stringify(body));
  }
  return root;
}

const base = () => ({
  'content/site.json': validSite(),
  'content/drone.config.json': validDrone(),
  'content/projects/_template/project.json': '{ не json',
  'content/projects/b/project.json': validProject({ order: 2 }),
  'content/projects/a/project.json': validProject({ order: 1 }),
});

describe('readContent (fs)', () => {
  it('находит все папки проектов, игнорирует _template, сортирует', () => {
    const c = readContent(makeRoot(base()));
    expect(c.projects.map((p) => p.slug)).toEqual(['a', 'b']);
    expect(c.site.background.mode).toBe('procedural');
  });

  it('битый JSON → файл и причина', () => {
    const root = makeRoot({ ...base(), 'content/projects/a/project.json': '{ "title": ' });
    expect(() => readContent(root)).toThrow(/content\/projects\/a\/project\.json: некорректный JSON/);
  });

  it('папка без project.json → понятная ошибка', () => {
    const root = makeRoot({ ...base(), 'content/projects/empty/README.md': '#' });
    expect(() => readContent(root)).toThrow(/content\/projects\/empty\/project\.json: файл не найден/);
  });

  it('секция дрона должна существовать в site.json', () => {
    const drone = validDrone({
      sections: [{ id: 'nope', side: 'left', position: [0, 0, 0], rotation: [0, 0, 0], cameraOffset: [0, 0, 0] }],
    });
    const root = makeRoot({ ...base(), 'content/drone.config.json': drone });
    expect(() => readContent(root)).toThrow(/content\/drone\.config\.json: поле sections\[0\]\.id — секции «nope» нет в content\/site\.json/);
  });

  it('ошибки разных файлов выводятся вместе', () => {
    const root = makeRoot({
      ...base(),
      'content/site.json': validSite({ name: { ru: 'x' } }),
      'content/projects/a/project.json': validProject({ order: 'один' }),
    });
    let msg = '';
    try { readContent(root); } catch (e) { msg = (e as Error).message; }
    expect(msg).toContain('content/site.json: поле name.en — обязательно');
    expect(msg).toContain('content/projects/a/project.json: поле order — ожидается число');
  });
});

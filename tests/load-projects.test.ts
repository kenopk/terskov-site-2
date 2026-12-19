import { describe, expect, it } from 'vitest';
import { loadProjects } from '../src/content/projects.ts';
import { ContentError } from '../src/content/validate.ts';
import { validProject } from './fixtures.ts';

const entry = (slug: string, data: unknown) => ({ file: `content/projects/${slug}/project.json`, data });

describe('loadProjects', () => {
  it('сортирует по order, при равенстве — по slug', () => {
    const list = loadProjects([
      entry('c', validProject({ order: 2 })),
      entry('b', validProject({ order: 1 })),
      entry('a', validProject({ order: 2 })),
    ]);
    expect(list.map((p) => p.slug)).toEqual(['b', 'a', 'c']);
  });

  it('игнорирует папки, начинающиеся с «_»', () => {
    const list = loadProjects([entry('_template', { мусор: true }), entry('ok', validProject())]);
    expect(list.map((p) => p.slug)).toEqual(['ok']);
  });

  it('собирает ошибки всех файлов в одну понятную ошибку', () => {
    let err: unknown;
    try {
      loadProjects([entry('foo', validProject({ title: { ru: 'x' } })), entry('bar', validProject({ status: 'x' }))]);
    } catch (e) {
      err = e;
    }
    expect(err).toBeInstanceOf(ContentError);
    const msg = (err as Error).message;
    expect(msg).toContain('content/projects/foo/project.json: поле title.en — обязательно');
    expect(msg).toContain('content/projects/bar/project.json: поле status');
  });

  it('slug папки — только латиница, цифры и дефис', () => {
    expect(() => loadProjects([entry('Мой проект', validProject())])).toThrow(
      /content\/projects\/Мой проект\/project\.json: имя папки «Мой проект» — только a-z, 0-9 и дефис/,
    );
  });

  it('первая ссылка kind=repo вычисляется заранее', () => {
    const p = validProject({
      links: [
        { label: { ru: 'Док', en: 'Docs' }, url: 'https://example.com/d', kind: 'docs' },
        { label: { ru: 'Р', en: 'R' }, url: 'https://github.com/kenopk/r', kind: 'repo' },
      ],
    });
    expect(loadProjects([entry('x', p)])[0]?.primaryRepo?.url).toBe('https://github.com/kenopk/r');
    expect(loadProjects([entry('y', validProject({ links: [] }))])[0]?.primaryRepo).toBeNull();
  });
});

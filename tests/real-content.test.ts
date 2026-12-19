import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { readContent } from '../scripts/lib/content-fs.ts';

// Проверка настоящего content/ репозитория: если кто-то сломал файл, тест покажет где.
describe('content/ репозитория', () => {
  const c = readContent(resolve(import.meta.dirname, '..'));

  it('проходит схему', () => expect(c.projects.length).toBeGreaterThan(0));

  it('kenopk/kenopk не показывается как проект', () => {
    const urls = c.projects.flatMap((p) => p.links.map((l) => l.url));
    expect(urls.some((u) => /github\.com\/kenopk\/kenopk\/?$/.test(u))).toBe(false);
  });

  it('проекты без репозитория имеют статус in-progress (платы — «в разработке»)', () => {
    for (const p of c.projects.filter((x) => !x.primaryRepo)) expect(p.status, p.slug).toBe('in-progress');
  });

  it('витрина (R30): у всех 7 главных проектов модель в assets/models/projects/<slug>/', () => {
    const featured = c.projects.filter((p) => p.featured);
    expect(featured).toHaveLength(7);
    for (const p of featured) expect(p.media?.model.path, p.slug).toBe(`assets/models/projects/${p.slug}/model.glb`);
  });
});

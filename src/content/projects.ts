/**
 * Сборка списка проектов из набора файлов. Чистая функция: не знает, откуда
 * пришли данные (fs при сборке, тесты). Папки с «_» игнорируются.
 */
import { type Link, type ProjectData, projectSchema } from './schema.ts';
import { ContentError, parseWith } from './validate.ts';

export interface ProjectEntry {
  /** Путь вида content/projects/<slug>/project.json */
  file: string;
  /** Уже разобранный JSON */
  data: unknown;
}

export interface Project extends ProjectData {
  slug: string;
  /** Первая ссылка kind=repo или null */
  primaryRepo: Link | null;
}

export const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function slugFromFile(file: string): string {
  const parts = file.split('/');
  return parts[parts.length - 2] ?? '';
}

export const isIgnoredDir = (name: string) => name.startsWith('_') || name.startsWith('.');

export function loadProjects(entries: readonly ProjectEntry[]): Project[] {
  const errors: string[] = [];
  const projects: Project[] = [];

  for (const { file, data } of entries) {
    const slug = slugFromFile(file);
    if (isIgnoredDir(slug)) continue;
    if (!SLUG_RE.test(slug)) {
      errors.push(`${file}: имя папки «${slug}» — только a-z, 0-9 и дефис (например fingerprint-login)`);
      continue;
    }
    try {
      const p = parseWith(projectSchema, data, file);
      projects.push({ ...p, slug, primaryRepo: p.links.find((l) => l.kind === 'repo') ?? null });
    } catch (e) {
      if (e instanceof ContentError) errors.push(...e.messages);
      else throw e;
    }
  }

  if (errors.length) throw new ContentError(errors);
  return projects.sort((a, b) => a.order - b.order || a.slug.localeCompare(b.slug));
}

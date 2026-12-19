/**
 * Сборка списка проектов из набора файлов. Чистая функция: не знает, откуда
 * пришли данные (fs при сборке, тесты). Папки с «_» игнорируются.
 */
import { type Link, type ProjectData, type ProjectModelData, projectSchema } from './schema.ts';
import { ContentError, parseWith } from './validate.ts';

export interface ProjectEntry {
  /** Путь вида content/projects/<slug>/project.json */
  file: string;
  /** Уже разобранный JSON */
  data: unknown;
}

/** Файл проекта: где лежит в исходниках и по какому пути он будет на сайте. */
export interface ProjectFile {
  /** Путь от корня репозитория (для чтения при сборке) */
  file: string;
  /** Путь от корня сайта (в dist) */
  path: string;
}

/** Модель витрины с разрешёнными путями (R30). */
export interface ProjectMedia {
  model: ProjectFile;
  temporary: boolean;
  renders: { hero: ProjectFile; exploded: ProjectFile };
}

export interface Project extends ProjectData {
  slug: string;
  /** Первая ссылка kind=repo или null */
  primaryRepo: Link | null;
  /** Модель и запасные кадры витрины; null — модели нет */
  media: ProjectMedia | null;
}

/**
 * «assets/…» — от корня сайта (файл там же в dist); иначе — относительно папки проекта:
 * content/projects/<slug>/x → на сайте assets/projects/<slug>/x.
 */
export function resolveProjectFile(slug: string, src: string): ProjectFile {
  if (src.startsWith('assets/')) return { file: src, path: src };
  const rel = src.replace(/^\.\//, '');
  return { file: `content/projects/${slug}/${rel}`, path: `assets/projects/${slug}/${rel}` };
}

export function resolveMedia(slug: string, m: ProjectModelData | undefined): ProjectMedia | null {
  if (!m) return null;
  const model = resolveProjectFile(slug, m.src);
  const dir = m.src.includes('/') ? m.src.slice(0, m.src.lastIndexOf('/') + 1) : '';
  return {
    model,
    temporary: m.temporary,
    renders: {
      hero: resolveProjectFile(slug, m.renders?.hero ?? `${dir}render-hero.png`),
      exploded: resolveProjectFile(slug, m.renders?.exploded ?? `${dir}render-exploded.png`),
    },
  };
}

/** Строка-суть для витрины: lead или первое предложение summary. */
export function leadOf(p: Pick<ProjectData, 'lead' | 'summary'>, lang: 'ru' | 'en'): string {
  if (p.lead) return p.lead[lang];
  const s = p.summary[lang];
  const m = /^(.+?[.!?])(\s|$)/.exec(s);
  return (m ? m[1]! : s).trim();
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
      projects.push({ ...p, slug, primaryRepo: p.links.find((l) => l.kind === 'repo') ?? null, media: resolveMedia(slug, p.model) });
    } catch (e) {
      if (e instanceof ContentError) errors.push(...e.messages);
      else throw e;
    }
  }

  if (errors.length) throw new ContentError(errors);
  return projects.sort((a, b) => a.order - b.order || a.slug.localeCompare(b.slug));
}

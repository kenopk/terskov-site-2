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
  /** action — кадр «действия устройства» (С-ФС12); файла может не быть — сборка тогда его пропускает молча */
  renders: { hero: ProjectFile; exploded: ProjectFile; action: ProjectFile };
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
      action: resolveProjectFile(slug, m.renders?.action ?? `${dir}render-action.png`),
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

/** Слова строки без регистра и знаков препинания (дефис и точка внутри слова остаются: ter-1, К1921ВГ015). */
const words = (s: string) => s.toLowerCase().replace(/ё/g, 'е').split(/[\s,;:«»"()—–]+/).map((w) => w.replace(/^[.-]+|[.-]+$/g, '')).filter(Boolean);

/**
 * R35: короткое название — только части существующего названия, без новых слов.
 * Возвращает слова shortTitle, которых нет в title того же языка (пусто — всё в порядке).
 */
export function foreignShortWords(title: string, short: string): string[] {
  const have = new Set(words(title));
  return words(short).filter((w) => !have.has(w));
}

/** Короткое название для витрины (или полное, если короткого нет). */
export const shortTitleOf = (p: Pick<ProjectData, 'title' | 'shortTitle'>, lang: 'ru' | 'en') => (p.shortTitle ?? p.title)[lang];

/**
 * Подзаголовок витрины (раунд 2, N8: «Вход по отпечатку / Вход по отпечатку пальца» — дубль). Не повторяет заголовок:
 *  - есть project.json → subtitle — он;
 *  - короткое = полное — пусто;
 *  - полное начинается с короткого — только продолжение («ter-1 — отладочная плата…» → «Отладочная плата…»),
 *    если в нём хотя бы 2 слова и это не хвост перечисления («…пальца», «…and examples» — пусто);
 *  - иначе пусто: полное название из тех же слов, что и крупное, — повтор; суть проекта и так в строке lead.
 */
export function titleSubOf(p: Pick<ProjectData, 'title' | 'shortTitle'> & { subtitle?: ProjectData['subtitle'] }, lang: 'ru' | 'en'): string {
  if (p.subtitle) return p.subtitle[lang].trim();
  const norm = (x: string) => x.toLowerCase().replace(/ё/g, 'е');
  const short = shortTitleOf(p, lang).trim();
  const full = p.title[lang].trim();
  if (norm(short) === norm(full) || !norm(full).startsWith(norm(short))) return '';
  const rest = full.slice(short.length).replace(/^[\s,;:—–-]+/, '').trim();
  const w = words(rest);
  // «…пальца» (одно слово) и «…and examples» (хвост перечисления) — не смысловая строка
  if (w.length < 2 || ['и', 'а', 'или', 'and', 'or', '&'].includes(w[0]!)) return '';
  return rest.charAt(0).toLocaleUpperCase(lang) + rest.slice(1);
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
      if (p.shortTitle) {
        for (const lang of ['ru', 'en'] as const) {
          const extra = foreignShortWords(p.title[lang], p.shortTitle[lang]);
          if (extra.length) errors.push(`${file}: shortTitle.${lang} — только слова из title.${lang}, лишние: «${extra.join('», «')}»`);
        }
      }
      projects.push({ ...p, slug, primaryRepo: p.links.find((l) => l.kind === 'repo') ?? null, media: resolveMedia(slug, p.model) });
    } catch (e) {
      if (e instanceof ContentError) errors.push(...e.messages);
      else throw e;
    }
  }

  if (errors.length) throw new ContentError(errors);
  return projects.sort((a, b) => a.order - b.order || a.slug.localeCompare(b.slug));
}

/**
 * Порядок ленты «Все проекты» (R41): сначала главные (как в витрине), затем остальные; внутри — по order
 * (список уже отсортирован loadProjects, сортировка устойчивая).
 */
export function ribbonOrder<T extends Pick<ProjectData, 'featured'>>(list: readonly T[]): T[] {
  return [...list].sort((a, b) => Number(b.featured) - Number(a.featured));
}

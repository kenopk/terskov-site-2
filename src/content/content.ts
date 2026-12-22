/**
 * Сборка всего контента из уже прочитанных файлов + перекрёстные проверки.
 * Чистая функция; чтение с диска — scripts/lib/content-fs.ts.
 */
import { type Project, type ProjectEntry, loadProjects } from './projects.ts';
import { type Certificate, type DroneConfig, type Site, certificatesSchema, droneConfigSchema, siteSchema } from './schema.ts';
import { ContentError, parseWith } from './validate.ts';

export const SITE_FILE = 'content/site.json';
export const DRONE_FILE = 'content/drone.config.json';
export const CERTIFICATES_FILE = 'content/certificates.json';

export interface Content {
  site: Site;
  drone: DroneConfig;
  projects: Project[];
  /** Документы об образовании (R51), порядок — поле order; нет файла — пусто */
  certificates: Certificate[];
}

export interface RawContent {
  site: unknown;
  drone: unknown;
  projects: ProjectEntry[];
  certificates?: unknown;
  /** Ошибки, найденные при чтении (битый JSON, нет файла) */
  readErrors?: string[];
}

function collect<T>(errors: string[], fn: () => T): T | undefined {
  try {
    return fn();
  } catch (e) {
    if (e instanceof ContentError) errors.push(...e.messages);
    else throw e;
    return undefined;
  }
}

export function assembleContent(raw: RawContent): Content {
  const errors = [...(raw.readErrors ?? [])];
  const site = raw.site === undefined ? undefined : collect(errors, () => parseWith(siteSchema, raw.site, SITE_FILE));
  const drone = raw.drone === undefined ? undefined : collect(errors, () => parseWith(droneConfigSchema, raw.drone, DRONE_FILE));
  const projects = collect(errors, () => loadProjects(raw.projects));
  const certificates = raw.certificates === undefined
    ? []
    : collect(errors, () => parseWith(certificatesSchema, raw.certificates, CERTIFICATES_FILE)) ?? [];

  if (site && drone) {
    const ids = new Set(site.sections.map((s) => s.id));
    drone.sections.forEach((s, i) => {
      if (!ids.has(s.id as never)) {
        errors.push(`${DRONE_FILE}: поле sections[${i}].id — секции «${s.id}» нет в ${SITE_FILE}`);
      }
    });
  }

  if (site && projects) {
    const featured = new Set(projects.filter((p) => p.featured).map((p) => p.slug));
    site.sections.forEach((s, si) => s.anchors.forEach((a, ai) => {
      if (!featured.has(a.project)) {
        errors.push(`${SITE_FILE}: поле sections[${si}].anchors[${ai}].project — проекта «${a.project}» нет среди featured (главная)`);
      }
    }));
  }

  if (errors.length || !site || !drone || !projects) throw new ContentError(errors);
  return { site, drone, projects, certificates: [...certificates].sort((a, b) => a.order - b.order) };
}

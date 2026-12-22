/**
 * Чтение контента с диска (Node). Используется сборкой, пререндером,
 * dev-сервером и генератором PDF — один путь чтения для всего.
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { CERTIFICATES_FILE, type Content, DRONE_FILE, SITE_FILE, assembleContent } from '../../src/content/content.ts';
import type { ProjectEntry } from '../../src/content/projects.ts';
import { isIgnoredDir } from '../../src/content/projects.ts';

export const PROJECTS_DIR = 'content/projects';

function readJson(root: string, rel: string, errors: string[]): unknown {
  const abs = join(root, rel);
  if (!existsSync(abs)) {
    errors.push(`${rel}: файл не найден`);
    return undefined;
  }
  try {
    return JSON.parse(readFileSync(abs, 'utf8'));
  } catch (e) {
    errors.push(`${rel}: некорректный JSON — ${(e as Error).message}`);
    return undefined;
  }
}

export function readContent(root: string): Content {
  const errors: string[] = [];
  const site = readJson(root, SITE_FILE, errors);
  const drone = readJson(root, DRONE_FILE, errors);

  const projects: ProjectEntry[] = [];
  const dir = join(root, PROJECTS_DIR);
  const dirs = existsSync(dir)
    ? readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory() && !isIgnoredDir(d.name))
    : [];
  for (const d of dirs.sort((a, b) => a.name.localeCompare(b.name))) {
    const rel = `${PROJECTS_DIR}/${d.name}/project.json`;
    const data = readJson(root, rel, errors);
    if (data !== undefined) projects.push({ file: rel, data });
  }

  const certificates = existsSync(join(root, CERTIFICATES_FILE)) ? readJson(root, CERTIFICATES_FILE, errors) : undefined;
  return assembleContent({ site, drone, projects, certificates, readErrors: errors });
}

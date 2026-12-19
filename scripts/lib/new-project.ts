/** Создание проекта копированием content/projects/_template. */
import { cpSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { SLUG_RE } from '../../src/content/projects.ts';
import { PROJECTS_DIR } from './content-fs.ts';

export function createProject(root: string, slug: string): string {
  if (!SLUG_RE.test(slug)) {
    throw new Error(`Неверный slug «${slug}»: только a-z, 0-9 и одиночные дефисы, например fingerprint-login`);
  }
  const template = join(root, PROJECTS_DIR, '_template');
  const target = join(root, PROJECTS_DIR, slug);
  if (!existsSync(template)) throw new Error(`Нет шаблона ${PROJECTS_DIR}/_template`);
  if (existsSync(target)) throw new Error(`Проект ${PROJECTS_DIR}/${slug} уже существует`);
  cpSync(template, target, { recursive: true });
  return target;
}

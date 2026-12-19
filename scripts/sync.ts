/**
 * npm run sync — копирует исходники из рабочей копии в общую папку проекта
 * (rsync в среде нет). Пропускает node_modules, dist, dist-preview, dist-resume, .generated, кэши, а также
 * docs/ и assets/ — это зоны других ролей. Файлы в цели не удаляет.
 *   SYNC_TARGET=/path npm run sync   (по умолчанию /mnt/project-files/site-rezume-v2)
 */
import { cpSync } from 'node:fs';
import { relative, resolve } from 'node:path';

const src = resolve(import.meta.dirname, '..');
const target = process.env.SYNC_TARGET ?? '/mnt/project-files/site-rezume-v2';
const SKIP = new Set(['node_modules', 'dist', 'dist-preview', 'dist-resume', '.generated', '.vite', 'docs', 'assets', '.git']);

let files = 0;
cpSync(src, target, {
  recursive: true,
  filter: (p) => {
    const rel = relative(src, p);
    if (!rel) return true;
    const top = rel.split('/')[0]!;
    if (SKIP.has(top) || rel.endsWith('.log')) return false;
    files++;
    return true;
  },
});
console.log(`✔ синхронизировано → ${target} (${files} путей; docs/ и assets/ не трогаются)`);

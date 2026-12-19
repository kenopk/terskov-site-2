/**
 * Отдельный запуск генератора PDF-резюме: node scripts/resume/build-resume.ts [outDir] [siteUrl]
 * По умолчанию: dist-resume/, https://kenopk.github.io/terskov-site-2/
 */
import { mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { renderStyledResume } from './resume.ts';

const root = resolve(import.meta.dirname, '../..');
const outDir = resolve(process.argv[2] ?? join(root, 'dist-resume'));
const siteUrl = process.argv[3] ?? 'https://kenopk.github.io/terskov-site-2/';
mkdirSync(outDir, { recursive: true });
for (const lang of ['ru', 'en'] as const) {
  await renderStyledResume({ root, lang, outFile: join(outDir, `resume-${lang}.pdf`), siteUrl });
  console.log(`✔ ${join(outDir, `resume-${lang}.pdf`)}`);
}

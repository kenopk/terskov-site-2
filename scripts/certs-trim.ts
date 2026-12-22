/**
 * npm run certs:trim [папка] — подготовка сканов документов (В3): обрезает белые поля у <slug>-p1.webp и
 * <slug>-thumb.webp в assets/certificates (или в указанной папке) на месте, с небольшим отступом.
 * PDF не трогает. Повторный запуск ничего не меняет (уже обрезанные файлы пропускаются).
 */
import { readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { runCli } from './lib/cli.ts';
import { trimScan } from './lib/scan-trim.ts';

await runCli(async () => {
  const dir = resolve(process.argv[2] ?? 'assets/certificates');
  const files = readdirSync(dir).filter((f) => /-(p\d+|thumb)\.webp$/.test(f)).sort();
  let changed = 0;
  for (const f of files) {
    const r = await trimScan(join(dir, f));
    if (!r.trimmed) { console.log(`  ${f.padEnd(62)} без полей`); continue; }
    writeFileSync(join(dir, f), r.data);
    changed++;
    console.log(`  ${f.padEnd(62)} ${r.source.width}×${r.source.height} → ${r.width}×${r.height}`);
  }
  console.log(`✔ сканы документов: обрезано ${changed} из ${files.length} (${dir})`);
});

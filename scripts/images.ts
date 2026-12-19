/**
 * npm run images — производные фото фона в .generated/field/ (+ manifest.json),
 * только если в content/site.json → background.mode = "image" (R25: сейчас фон процедурный).
 */
import { join } from 'node:path';
import { runCli } from './lib/cli.ts';
import { readContent } from './lib/content-fs.ts';
import { generateImages } from './lib/images.ts';

await runCli(async () => {
  const root = process.cwd();
  const bg = readContent(root).site.background;
  if (bg.mode !== 'image') {
    console.log('✔ фон процедурный (background.mode = "procedural") — производные фото не нужны');
    return;
  }
  const m = await generateImages(join(root, bg.src), join(root, '.generated/field'));
  console.log(`${m.cached ? '✔ без изменений' : '✔ пересобрано'}: исходник ${m.source.width}×${m.source.height}, ширины ${m.widths.join(', ')}`);
  for (const f of Object.values(m.files).flat()) console.log(`  ${f.file.padEnd(18)} ${(f.bytes / 1024).toFixed(0).padStart(5)} КБ`);
});

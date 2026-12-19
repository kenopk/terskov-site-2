/** npm run check:preview — проверить уже собранный dist-preview/ (см. scripts/lib/check-static.ts). */
import { join } from 'node:path';
import { runCli } from './lib/cli.ts';
import { checkStatic } from './lib/check-static.ts';

await runCli(() => {
  const dir = join(process.cwd(), process.argv[2] ?? 'dist-preview');
  const rep = checkStatic(dir);
  for (const u of rep.externalLinks) console.log(`  переход: ${u}`);
  if (rep.problems.length) throw new Error(`найдено проблем: ${rep.problems.length}\n  ${rep.problems.join('\n  ')}`);
  console.log(`✔ ${rep.checked} ссылок на файлы — относительные и на месте`);
});

/** npm run new-project <slug> — копия content/projects/_template. */
import { relative } from 'node:path';
import { runCli } from './lib/cli.ts';
import { createProject } from './lib/new-project.ts';

await runCli(() => {
  const slug = process.argv[2];
  if (!slug) throw new Error('Использование: npm run new-project <slug>   (например: npm run new-project my-board)');
  const dir = createProject(process.cwd(), slug);
  console.log(`✔ создан ${relative(process.cwd(), dir)}/project.json — заполните поля и запустите npm run check:content`);
});

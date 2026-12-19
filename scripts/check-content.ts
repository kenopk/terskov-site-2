/** npm run check:content — только проверка content/ схемой. */
import { readContent } from './lib/content-fs.ts';
import { runCli } from './lib/cli.ts';

await runCli(() => {
  const c = readContent(process.cwd());
  console.log(`✔ content/ в порядке: ${c.projects.length} проектов, ${c.site.sections.length} секций, ${c.drone.callouts.length} выносок`);
});

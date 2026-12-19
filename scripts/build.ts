/**
 * npm run build          — полная сборка в dist/ (ru/en, PDF, sitemap; GitHub Pages).
 * npm run build:preview  — одна страница в dist-preview/ для артефакта claude.ai (относительные пути)
 *                          + проверка: все ссылки на файлы относительные и существуют, внешних адресов нет.
 * Настройки полной сборки: SITE_URL, BASE_PATH (см. scripts/lib/config.ts).
 */
import { runCli } from './lib/cli.ts';
import { checkStatic } from './lib/check-static.ts';
import { buildSite } from './lib/site-build.ts';

await runCli(async () => {
  const t0 = Date.now();
  const preview = process.argv.includes('--preview');
  const res = await buildSite({ mode: preview ? 'preview' : 'full' });
  if (preview) {
    const rep = checkStatic(res.outDir);
    if (rep.problems.length) throw new Error(`dist-preview не самодостаточен:\n  ${rep.problems.join('\n  ')}`);
    console.log(`✔ проверка: ${rep.checked} ссылок на файлы — относительные и на месте; внешние только переходы: ${rep.externalLinks.length} (${[...new Set(rep.externalLinks.map((u) => new URL(u).hostname))].join(', ')})`);
    if (res.beforeModel > 1.5 * 1024 * 1024) console.warn(`! вес до модели ${(res.beforeModel / 1024).toFixed(0)} КБ > 1,5 МБ`);
  }
  console.log(`✔ готово за ${((Date.now() - t0) / 1000).toFixed(1)} с`);
});

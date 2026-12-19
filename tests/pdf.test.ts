import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { renderStyledResume } from '../scripts/resume/resume.ts';

// PDF-резюме в стиле сайта (R39) — генератор дизайнера scripts/resume/resume.ts, подключён в npm run build.
describe('PDF-резюме (стиль сайта)', () => {
  it('генерирует PDF на обоих языках: 2 страницы, Commissioner встроен с ToUnicode, ссылки на сайт', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'pdf-'));
    const siteUrl = 'https://kenopk.github.io/terskov-site-2/';
    for (const lang of ['ru', 'en'] as const) {
      const file = join(dir, `resume-${lang}.pdf`);
      await renderStyledResume({ root: process.cwd(), lang, outFile: file, siteUrl });
      const raw = readFileSync(file).toString('latin1');
      expect(raw.startsWith('%PDF-')).toBe(true);
      expect(raw).toMatch(/\/FontFile2/); // TrueType встроен
      expect(raw).toMatch(/Commissioner/);
      expect(raw).toMatch(/\/ToUnicode/); // текст селектируется и копируется
      expect(raw.match(/\/Type \/Page\b/g)?.length).toBe(2);
      expect(raw).toContain(`(${siteUrl}${lang}/`);
    }
  }, 60_000);
});

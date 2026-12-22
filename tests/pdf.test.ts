import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { renderStyledResume } from '../scripts/resume/resume.ts';

// PDF-резюме в стиле листа v3.1 (scripts/resume/resume.ts, подключён в npm run build).
describe('PDF-резюме (лист v3.1)', () => {
  it('RU и EN: 2 листа А4, OpenGost B/A + Commissioner встроены с ToUnicode, фото, ссылки на сайт', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'pdf-'));
    const siteUrl = 'https://kenopk.github.io/terskov-site-2/';
    for (const lang of ['ru', 'en'] as const) {
      const file = join(dir, `resume-${lang}.pdf`);
      await renderStyledResume({ root: process.cwd(), lang, outFile: file, siteUrl });
      const raw = readFileSync(file).toString('latin1');
      expect(raw.startsWith('%PDF-')).toBe(true);
      expect(raw).toMatch(/\/FontFile2/); // TrueType встроен
      expect(raw).toMatch(/OpenGostTypeB/);
      expect(raw).toMatch(/OpenGostTypeA/);
      expect(raw).toMatch(/Commissioner/);
      expect(raw).toMatch(/\/ToUnicode/); // текст селектируется и копируется
      expect(raw.match(/\/Type \/Page\b/g)?.length).toBe(2);
      expect(raw).toMatch(/\/MediaBox \[0 0 595\.28 841\.89\]/); // А4
      expect(raw).toMatch(/\/Subtype \/Image/); // фото владельца
      expect(raw).toContain(`(${siteUrl}${lang}/`);
      expect(raw).toContain(`(${siteUrl}${lang}/projects/`);
      expect(raw).toContain('(mailto:');
    }
  }, 60_000);
});

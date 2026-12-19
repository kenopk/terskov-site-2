import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { findPdfFonts, renderResumePdf } from '../scripts/lib/pdf.ts';
import { sampleContent } from './fixtures.ts';

describe('PDF-резюме', () => {
  it('находит шрифт с кириллицей', () => {
    const f = findPdfFonts(process.cwd());
    expect(f.regular).toMatch(/\.(ttf|otf)$/);
    expect(f.bold).toMatch(/\.(ttf|otf)$/);
  });

  it('генерирует PDF на обоих языках со встроенным шрифтом', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'pdf-'));
    for (const lang of ['ru', 'en'] as const) {
      const file = join(dir, `resume-${lang}.pdf`);
      await renderResumePdf(sampleContent(), lang, file, findPdfFonts(process.cwd()));
      const buf = readFileSync(file);
      expect(buf.subarray(0, 5).toString()).toBe('%PDF-');
      expect(buf.toString('latin1')).toMatch(/\/FontFile2/); // TrueType встроен
      expect(buf.length).toBeGreaterThan(3000);
    }
  });

  it('понятная ошибка, если шрифта нет', () => {
    expect(() => findPdfFonts('/nonexistent', [])).toThrow(/шрифт/);
  });
});

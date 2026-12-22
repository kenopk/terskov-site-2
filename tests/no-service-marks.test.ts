import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { readContent } from '../scripts/lib/content-fs.ts';
import { buildDictionaries } from '../src/render/dictionary.ts';
import { renderPage } from '../src/render/pages.ts';
import { ROUTES } from '../src/shared/routes.ts';

// Служебные пометки редактора («[УТОЧНИТЬ]», «[TBC]») посетитель не видит нигде: они живут в поле todo.
const MARKS = /\[УТОЧНИТЬ\]|УТОЧНИТЬ|\[TBC\]|TO CONFIRM/;
const root = resolve(import.meta.dirname, '..');

function htmlFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? htmlFiles(p) : p.endsWith('.html') ? [p] : [];
  });
}

describe('служебные пометки не выводятся', () => {
  const content = readContent(root);

  it('certificates.json: в видимых полях (вид, название, организация, квалификация, примечание) пометок нет', () => {
    for (const c of content.certificates ?? []) {
      const visible = [c.kind.ru, c.kind.en, c.title.ru, c.title.en, c.org.ru, c.org.en, c.qualification?.ru, c.qualification?.en, c.note];
      for (const v of visible) expect(v ?? '', c.slug).not.toMatch(MARKS);
    }
  });

  it('поз. 13: только то, что есть на документе — «Комитет по образованию», пометка в todo', () => {
    const c = content.certificates!.find((x) => x.slug === 'expert-hitech-aircraft-avionics')!;
    expect(c.org).toEqual({ ru: 'Комитет по образованию', en: 'Committee on Education' });
    expect(c.date).toBeNull();
    expect(c.todo).toMatch(/УТОЧНИТЬ/);
  });

  it('словари RU/EN и все страницы, отрисованные из настоящего content/', () => {
    const dict = buildDictionaries(content);
    for (const lang of ['ru', 'en'] as const) {
      for (const [k, v] of Object.entries(dict[lang])) expect(v, `${lang}:${k}`).not.toMatch(MARKS);
      for (const route of ROUTES) {
        const html = renderPage({ content, lang, route, config: { base: '/', siteUrl: 'https://example.org/' }, assets: { scripts: [], styles: [] } });
        expect(html.match(MARKS)?.[0] ?? null, `${lang}/${route}`).toBeNull();
      }
    }
  });

  for (const lang of ['ru', 'en']) {
    const dir = join(root, 'dist', lang);
    it.skipIf(!existsSync(dir))(`dist/${lang}: в собранных страницах нет «[УТОЧНИТЬ]», «УТОЧНИТЬ», «[TBC]»`, () => {
      const files = htmlFiles(dir);
      expect(files.length).toBeGreaterThan(0);
      for (const f of files) expect(readFileSync(f, 'utf8').match(MARKS)?.[0] ?? null, f).toBeNull();
    });
  }
});

describe('английская версия: видимый текст без русских строк', () => {
  const content = readContent(root);
  for (const route of ROUTES) {
    it(`/en/ ${route}: кириллица только в переключателе языка («Русский»)`, () => {
      const html = renderPage({ content, lang: 'en', route, config: { base: '/', siteUrl: 'https://example.org/' }, assets: { scripts: [], styles: [] } });
      const visible = html.replace(/<script[\s\S]*?<\/script>/g, '').replace(/<style[\s\S]*?<\/style>/g, '');
      const hits = [...visible.matchAll(/[^<>"]*[А-Яа-яЁё][^<>"]*/g)].map((m) => m[0].trim()).filter((s) => s !== 'RU, Русский' && s !== 'Русский');
      expect(hits).toEqual([]);
    });
  }
});

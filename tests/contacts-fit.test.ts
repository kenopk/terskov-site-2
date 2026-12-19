// @vitest-environment happy-dom
/**
 * Ф3 (final-live): адреса в «Контактах» не рвутся посреди слова на 320–2560 px,
 * и класс is-lowfx на <html> снимает backdrop-filter со всех стеклянных панелей.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import * as fontkit from 'fontkit';
import { breakAfterSeparators, renderPage, type RenderContext } from '../src/render/pages.ts';
import { readContent } from '../scripts/lib/content-fs.ts';

const parse = (html: string) => new DOMParser().parseFromString(html, 'text/html');
const real = readContent(process.cwd());
const ctx = (): RenderContext => ({
  content: real, lang: 'ru', route: 'home', config: { base: '/', siteUrl: 'https://example.org/' },
  assets: { scripts: [], styles: [], stills: { hero: { src: '/h.webp', width: 1000, height: 625 }, close: { src: '/c.webp' } } },
});
const css = readFileSync(join(process.cwd(), 'src/styles/main.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
/** Самые внутренние правила «селектор { тело }» (внутри @media/@supports тоже). */
const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({ sel: m[1]!.trim(), body: m[2]! }));
const bodyOf = (sel: string) => rules.filter((r) => r.sel.split(',').map((s) => s.trim()).includes(sel)).map((r) => r.body).join(';');

describe('Ф3: адреса в контактах', () => {
  const doc = parse(renderPage(ctx()));
  const values = [...doc.querySelectorAll<HTMLElement>('#contacts .channel__value')];

  it('<wbr> только после «@» и «/», текст адреса не меняется', () => {
    expect(values).toHaveLength(4);
    for (const v of values) {
      const parts = v.innerHTML.split('<wbr>');
      expect(parts.slice(0, -1).every((p) => /[@/]$/.test(p) && p.length > 1)).toBe(true);
      expect(v.textContent).toBe(parts.join(''));
    }
    expect(values.map((v) => v.innerHTML)).toEqual([
      'terskovsasha06@<wbr>gmail.com', '@kenopk', 'github.com/<wbr>kenopk', 'gitflic.ru/<wbr>user/<wbr>kenopk',
    ]);
    expect(breakAfterSeparators('a/b@c/')).toBe('a/<wbr>b@<wbr>c/');
    expect(breakAfterSeparators('<x>/y')).toBe('&lt;x&gt;/<wbr>y');
  });

  it('CSS: перенос посреди слова запрещён, кегль считается от ширины списка (cqi)', () => {
    const value = bodyOf('.channel__value');
    expect(value).toMatch(/overflow-wrap:\s*normal/);
    expect(value).toMatch(/word-break:\s*normal/);
    expect(value).not.toMatch(/anywhere|break-all|break-word/);
    expect(bodyOf('.channels')).toMatch(/container-type:\s*inline-size/);
    expect(bodyOf('.channel')).toMatch(/--fit:\s*calc\(\(100cqi - var\(--shift\) - 4px\) \/ \(var\(--chars, 16\) \* 0\.6 \+ 0\.8\)\)/);
    expect(bodyOf('.channel__value')).toMatch(/font-size:\s*min\(var\(--fs-channel\), var\(--fit\)\)/);
    expect(css).toMatch(/@supports \(width: 1cqi\)/);
  });

  it('модель кегля с запасом: реальная ширина адреса + стрелка ≤ (символов·0,6 + 0,8) em', () => {
    const font = (fontkit as unknown as { openSync(p: string): any }).openSync(join(process.cwd(), 'assets/fonts/commissioner-latin-standard.woff2'));
    const face = font.getVariation({ wght: 250, slnt: -12 });
    for (const v of values) {
      const text = v.textContent!;
      const external = v.closest('a')!.getAttribute('target') === '_blank';
      // ширина в em с letter-spacing −0,01 em; стрелка 0,5 em + зазор 0,28 em
      const width = face.layout(text).advanceWidth / font.unitsPerEm - 0.01 * text.length + (external ? 0.78 : 0);
      expect(width, text).toBeLessThanOrEqual(text.length * 0.6 + 0.8);
      expect(Number((v.closest('a') as HTMLElement).style.getPropertyValue('--chars'))).toBe(text.length);
    }
  });
});

describe('is-lowfx: без backdrop-filter', () => {
  /** «.plate__bg::before» из «.plate--center .plate__bg::before» и т. п.: класс последнего звена + псевдоэлемент. */
  const keyOf = (sel: string) => {
    const last = sel.trim().split(/\s+/).pop()!;
    return `${last.match(/\.[\w-]+/)?.[0] ?? last}${last.match(/::[\w-]+/)?.[0] ?? ''}`;
  };
  const expand = (sel: string): string[] => {
    const m = sel.trim().match(/^(.*?):is\(([^)]*)\)(.*)$/);
    return m ? m[2]!.split(',').flatMap((x) => expand(`${m[1]}${x.trim()}${m[3]}`)) : [sel];
  };
  const glass = new Set(rules.filter((r) => /backdrop-filter:\s*blur/.test(r.body))
    .flatMap((r) => r.sel.split(',')).filter((s) => !s.includes('.is-lowfx')).map(keyOf));
  const off = new Set(rules.filter((r) => r.sel.includes('.is-lowfx') && /(^|;)\s*backdrop-filter:\s*none/.test(r.body))
    .flatMap((r) => r.sel.split(/,(?![^(]*\))/)).flatMap(expand).map(keyOf));

  it('каждая стеклянная панель имеет правило .is-lowfx … { backdrop-filter: none }', () => {
    expect(glass.size).toBeGreaterThan(10);
    expect([...glass].filter((k) => !off.has(k))).toEqual([]);
  });

  it('плотнее тот же цвет плашки: α 0,78', () => {
    expect(bodyOf(':root.is-lowfx')).toMatch(/--plate-a:\s*0\.78/);
    expect(css).toMatch(/\.is-lowfx \.drone__closeup \{ background-color: rgb\(var\(--plate\) \/ max\(0\.78, var\(--plate-a\)\)\)/);
  });
});

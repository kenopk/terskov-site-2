import { describe, expect, it } from 'vitest';
import { normalizeBase, resolveConfig } from '../scripts/lib/config.ts';
import { detectLang } from '../src/shared/lang.ts';
import { parsePath, routePath } from '../src/shared/routes.ts';

describe('normalizeBase', () => {
  it.each([
    ['', '/'], ['/', '/'], ['repo', '/repo/'], ['/repo', '/repo/'], ['/repo/', '/repo/'], ['a/b', '/a/b/'],
  ])('%s → %s', (input, out) => expect(normalizeBase(input)).toBe(out));
});

describe('resolveConfig', () => {
  it('по умолчанию — корень и локальный адрес', () => {
    expect(resolveConfig({})).toEqual({ base: '/', siteUrl: 'http://localhost:4173/' });
  });
  it('BASE_PATH берётся из пути SITE_URL, если не задан явно', () => {
    expect(resolveConfig({ SITE_URL: 'https://kenopk.github.io/site-rezume' })).toEqual({
      base: '/site-rezume/', siteUrl: 'https://kenopk.github.io/site-rezume/',
    });
  });
  it('явный BASE_PATH главнее и дописывается к origin SITE_URL', () => {
    expect(resolveConfig({ SITE_URL: 'https://x.dev/', BASE_PATH: 'cv' })).toEqual({
      base: '/cv/', siteUrl: 'https://x.dev/cv/',
    });
  });
});

describe('routes', () => {
  it('строит пути с базой', () => {
    expect(routePath('ru', 'home', '/')).toBe('/ru/');
    expect(routePath('en', 'projects', '/repo/')).toBe('/repo/en/projects/');
    expect(routePath('en', 'credits', '/')).toBe('/en/credits/');
  });
  it('разбирает путь обратно', () => {
    expect(parsePath('/repo/en/projects/', '/repo/')).toEqual({ lang: 'en', route: 'projects' });
    expect(parsePath('/ru/', '/')).toEqual({ lang: 'ru', route: 'home' });
    expect(parsePath('/ru/credits/index.html', '/')).toEqual({ lang: 'ru', route: 'credits' });
    expect(parsePath('/de/', '/')).toBeNull();
    expect(parsePath('/', '/')).toBeNull();
  });
});

describe('detectLang', () => {
  it('сохранённый выбор главнее браузера', () => expect(detectLang('en', ['ru-RU'])).toBe('en'));
  it('мусор в хранилище игнорируется', () => expect(detectLang('de', ['ru-RU'])).toBe('ru'));
  it('первый подходящий язык браузера', () => expect(detectLang(null, ['de-DE', 'en-US', 'ru'])).toBe('en'));
  it('украинский/белорусский/казахский → ru', () => expect(detectLang(null, ['uk-UA'])).toBe('ru'));
  it('ничего не подошло → en', () => expect(detectLang(null, ['fr-FR'])).toBe('en'));
});

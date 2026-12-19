import { Window } from 'happy-dom';
import { describe, expect, it } from 'vitest';
import { render404, renderPage, renderRobots, renderRootIndex, renderSitemap } from '../src/render/pages.ts';
import type { RenderContext } from '../src/render/pages.ts';
import { sampleContent } from './fixtures.ts';

const ctx = (over: Partial<RenderContext> = {}): RenderContext => ({
  content: sampleContent(),
  lang: 'ru',
  route: 'home',
  config: { base: '/repo/', siteUrl: 'https://kenopk.github.io/repo/' },
  assets: { scripts: ['/repo/static/main.js'], styles: ['/repo/static/main.css'] },
  ...over,
});

const parse = (html: string) => new new Window().DOMParser().parseFromString(html, 'text/html');

describe('renderPage: главная', () => {
  const doc = parse(renderPage(ctx()));

  it('lang, один h1, skip-link ведёт на main', () => {
    expect(doc.documentElement.getAttribute('lang')).toBe('ru');
    expect(doc.querySelectorAll('h1')).toHaveLength(1);
    const skip = doc.querySelector('a.skip-link');
    expect(skip?.getAttribute('href')).toBe('#main');
    expect(doc.querySelector('main#main')).not.toBeNull();
    expect(doc.querySelector('header nav')).not.toBeNull();
    expect(doc.querySelector('footer')).not.toBeNull();
  });

  it('все секции на месте и подписаны своими заголовками', () => {
    const ids = [...doc.querySelectorAll('main section')].map((s) => s.id);
    expect(ids).toEqual(['hero', 'fact70', 'projects', 'skills', 'experience', 'education', 'contacts']);
    for (const s of doc.querySelectorAll('main section')) {
      const ref = s.getAttribute('aria-labelledby');
      expect(ref, s.id).toBeTruthy();
      expect(doc.getElementById(ref!), s.id).not.toBeNull();
    }
  });

  it('hreflang ru/en/x-default и canonical — абсолютные', () => {
    const alt = (h: string) => doc.querySelector(`link[rel=alternate][hreflang="${h}"]`)?.getAttribute('href');
    expect(alt('ru')).toBe('https://kenopk.github.io/repo/ru/');
    expect(alt('en')).toBe('https://kenopk.github.io/repo/en/');
    expect(alt('x-default')).toBe('https://kenopk.github.io/repo/');
    expect(doc.querySelector('link[rel=canonical]')?.getAttribute('href')).toBe('https://kenopk.github.io/repo/ru/');
  });

  it('Open Graph и favicon', () => {
    const og = (p: string) => doc.querySelector(`meta[property="${p}"]`)?.getAttribute('content');
    expect(og('og:url')).toBe('https://kenopk.github.io/repo/ru/');
    expect(og('og:locale')).toBe('ru_RU');
    expect(og('og:locale:alternate')).toBe('en_US');
    expect(og('og:type')).toBe('website');
    expect(doc.querySelector('link[rel=icon]')?.getAttribute('href')).toBe('/repo/favicon.svg');
  });

  it('скрипты и стили подключены с базовым путём', () => {
    expect(doc.querySelector('script[type=module]')?.getAttribute('src')).toBe('/repo/static/main.js');
    expect(doc.querySelector('link[rel=stylesheet]')?.getAttribute('href')).toBe('/repo/static/main.css');
  });

  it('встроенный JSON содержит оба языка и конфиг дрона', () => {
    const data = JSON.parse(doc.getElementById('site-data')!.textContent!);
    expect(data.dict.ru['site.name']).toBe('Александр');
    expect(data.dict.en['site.name']).toBe('Alexander');
    expect(data.base).toBe('/repo/');
    expect(data.drone.model.src).toBe('assets/models/drone.glb');
  });

  it('на главной только featured-проекты и ссылка на все проекты', () => {
    const slugs = [...doc.querySelectorAll('#projects [data-project]')].map((li) => li.getAttribute('data-project'));
    expect(slugs).toEqual(['one-repo', 'many']);
    expect(doc.querySelector('#projects a[data-route="projects"]')?.getAttribute('href')).toBe('/repo/ru/projects/');
  });

  it('пользовательский текст экранируется', () => {
    const html = renderPage(ctx({ route: 'projects' }));
    expect(html).not.toContain('<img src=x');
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;&lt;/script&gt;');
    // в встроенном JSON «</script>» не должен закрыть тег
    expect(html.match(/<\/script>/g)?.length).toBe(html.match(/<script/g)?.length);
  });
});

describe('главная v3: первый экран, выноски, плашки', () => {
  it('выноски — один dl в figure героя; значение-заглушка по языку (Ф5)', () => {
    for (const lang of ['ru', 'en'] as const) {
      const content = sampleContent();
      const doc = parse(renderPage(ctx({ content, lang })));
      const dl = doc.querySelector('#hero figure dl[data-scene-callouts]')!;
      expect(dl).not.toBeNull();
      const value = dl.querySelector('.callout__value')!;
      expect(value.textContent).toBe(content.site.ui.calloutPending[lang]);
      expect(value.getAttribute('aria-hidden')).toBe('true');
      expect(dl.querySelector('.visually-hidden[data-i18n="ui.calloutPendingSr"]')).not.toBeNull();
      if (lang === 'en') expect(doc.querySelector('main')!.textContent).not.toContain('[УТОЧНИТЬ]');
    }
  });

  it('стрелки — inline-SVG с aria-hidden (в Commissioner нет глифов)', () => {
    const doc = parse(renderPage(ctx()));
    const svgs = [...doc.querySelectorAll('svg.arrow')];
    expect(svgs.length).toBeGreaterThan(3);
    for (const s of svgs) expect(s.getAttribute('aria-hidden')).toBe('true');
    expect(doc.body.textContent).not.toMatch(/[↗↓↑]/);
  });

  it('секции на плашках, стороны чередуются (R9)', () => {
    const doc = parse(renderPage(ctx()));
    const side = (id: string) => doc.querySelector(`#${id}`)?.getAttribute('data-text');
    expect([side('fact70'), side('skills'), side('experience'), side('education'), side('contacts')]).toEqual(['left', 'right', 'left', 'right', 'center']);
    expect(doc.querySelectorAll('main .plate .plate__bg[aria-hidden="true"]').length).toBeGreaterThanOrEqual(7);
  });

  it('встроенные данные: фон, строки лога, порядок секций', () => {
    const doc = parse(renderPage(ctx()));
    const data = JSON.parse(doc.getElementById('site-data')!.textContent!);
    expect(data.background.mode).toBe('procedural');
    expect(data.preloader.start).toBe('boot: reset');
    expect(data.sections[0]).toBe('hero');
    expect(data.preview).toBe(false);
  });
});

describe('превью-сборка (артефакт)', () => {
  const html = renderPage(ctx({
    preview: true,
    config: { base: './', siteUrl: './' },
    assets: { scripts: ['./static/main.js'], styles: ['./static/main.css'], poster: { src: './assets/images/sky/sky-1920.webp' } },
  }));
  const doc = parse(html);

  it('нет canonical/hreflang и PDF, есть claude:search', () => {
    expect(doc.querySelector('link[rel=canonical]')).toBeNull();
    expect(doc.querySelector('a[download]')).toBeNull();
    expect(doc.querySelector('meta[name="claude:search"]')).not.toBeNull();
  });

  it('язык — кнопки внутри страницы, без ссылок на /ru/ /en/', () => {
    const sw = [...doc.querySelectorAll('[data-lang-switch]')];
    expect(sw.map((b) => b.tagName)).toEqual(['BUTTON', 'BUTTON']);
    expect(sw[0]!.getAttribute('aria-pressed')).toBe('true');
    expect(doc.querySelector('a[data-route]')).toBeNull();
  });

  it('все пути к своим файлам относительные', () => {
    const refs = [...html.matchAll(/(?:src|href)="([^"]+)"/g)].map((m) => m[1]!).filter((u) => !/^(https:|mailto:|#)/.test(u));
    expect(refs.length).toBeGreaterThan(0);
    for (const u of refs) expect(u, u).toMatch(/^\.\//);
  });

  it('остальные проекты — скрытые строки и кнопка «Все проекты»; «Авторы» — панель в подвале', () => {
    expect(doc.querySelectorAll('.project[data-extra][hidden]').length).toBe(2);
    expect(doc.querySelector('button[data-reveal-projects]')).not.toBeNull();
    expect(doc.querySelector('#credits-panel')).not.toBeNull();
    expect(doc.querySelector('button[aria-controls="credits-panel"]')).not.toBeNull();
  });
});

describe('строки проектов', () => {
  const doc = parse(renderPage(ctx({ route: 'projects' })));
  const row = (slug: string) => doc.querySelector(`[data-project="${slug}"]`)!;

  it('все проекты по order на странице проектов', () => {
    const slugs = [...doc.querySelectorAll('[data-project]')].map((li) => li.getAttribute('data-project'));
    expect(slugs).toEqual(['one-repo', 'many', 'no-repo', 'xss']);
    expect(doc.querySelector('ul.projects')).not.toBeNull();
  });

  it('год не выводится, если его нет (R14, Ф4)', () => {
    expect(row('many').querySelector('.project__year')).toBeNull();
    expect(row('many').textContent).not.toContain('—');
  });

  it('один repo: ссылка в новой вкладке, с доступной подписью и стрелкой', () => {
    const a = row('one-repo').querySelector('a.project__link')!;
    expect(a.getAttribute('href')).toBe('https://github.com/kenopk/x');
    expect(a.getAttribute('target')).toBe('_blank');
    expect(a.getAttribute('rel')).toBe('noopener');
    expect(a.querySelector('.visually-hidden[data-i18n="ui.openRepoHint"]')).not.toBeNull();
    expect(row('one-repo').querySelector('.project__arrow')?.getAttribute('aria-hidden')).toBe('true');
    expect(row('one-repo').querySelector('.project__year')?.textContent).toBe('2025');
  });

  it('несколько ссылок: кнопка-раскрытие управляет списком', () => {
    const btn = row('many').querySelector('button[data-disclosure]')!;
    const list = doc.getElementById(btn.getAttribute('aria-controls')!)!;
    expect(btn.getAttribute('aria-expanded')).toBe('true'); // без JS список открыт
    expect(list.querySelectorAll('a[target=_blank][rel=noopener]')).toHaveLength(3);
    expect(btn.textContent).toContain('3');
  });

  it('без repo: строка не кликабельна, метка «репозиторий скоро», без стрелки', () => {
    const r = row('no-repo');
    expect(r.querySelector('a, button')).toBeNull();
    expect(r.querySelector('[data-i18n="ui.repoSoon"]')).not.toBeNull();
    expect(r.querySelector('.project__arrow')).toBeNull();
  });
});

describe('другие страницы', () => {
  it('страница авторов: процедурный фон без фото, H1 — короткий (Ф7)', () => {
    const doc = parse(renderPage(ctx({ route: 'credits', lang: 'en' })));
    expect(doc.documentElement.getAttribute('lang')).toBe('en');
    expect(doc.querySelectorAll('h1')).toHaveLength(1);
    expect(doc.querySelector('h1')?.getAttribute('data-i18n')).toBe('ui.credits');
    expect(doc.body.textContent).toContain('Procedural sky');
    expect(doc.body.textContent).not.toContain('Bliss');
    expect(doc.querySelector('link[rel=canonical]')?.getAttribute('href')).toBe('https://kenopk.github.io/repo/en/credits/');
  });

  it('страница авторов: фото-фон (mode image) — автор, владелец, лицензия', () => {
    const content = sampleContent();
    content.site.background = { mode: 'image', src: 'assets/images/x.jpg', author: 'Автор', owner: 'Владелец', title: 'Снимок', license: { ru: 'Лицензия', en: 'License' } };
    const doc = parse(renderPage(ctx({ content, route: 'credits' })));
    expect(doc.body.textContent).toContain('Владелец');
    expect(doc.body.textContent).toContain('Лицензия');
  });

  it('страница всех проектов: H1 из ui.allProjects, а не title вкладки (Ф7)', () => {
    const doc = parse(renderPage(ctx({ route: 'projects' })));
    expect(doc.querySelector('h1')?.getAttribute('data-i18n')).toBe('ui.allProjects');
    expect(doc.title).toBe('Проекты');
  });

  it('корень: ссылки RU/EN без JS и скрипт выбора языка', () => {
    const html = renderRootIndex(ctx());
    const doc = parse(html);
    const hrefs = [...doc.querySelectorAll('a[hreflang]')].map((a) => a.getAttribute('href'));
    expect(hrefs).toEqual(['/repo/ru/', '/repo/en/']);
    const code = doc.querySelector('script:not([type])')!.textContent!;
    const run = (stored: string | null, langs: string[]) => {
      let target = '';
      new Function('localStorage', 'navigator', 'location', code)(
        { getItem: () => stored }, { languages: langs }, { replace: (u: string) => { target = u; } },
      );
      return target;
    };
    expect(run(null, ['ru-RU'])).toBe('/repo/ru/');
    expect(run('en', ['ru-RU'])).toBe('/repo/en/');
    expect(run(null, ['fr'])).toBe('/repo/en/');
  });

  it('404: noindex, оба языка, ссылки с базой', () => {
    const doc = parse(render404(ctx()));
    expect(doc.querySelector('meta[name=robots]')?.getAttribute('content')).toBe('noindex');
    expect(doc.querySelector('[lang=en]')).not.toBeNull();
    expect(doc.querySelector('a[href="/repo/ru/"]')).not.toBeNull();
    expect(doc.querySelector('a[href="/repo/en/"]')).not.toBeNull();
  });

  it('sitemap: 6 адресов с альтернативами, robots ссылается на sitemap', () => {
    const xml = renderSitemap(ctx().config);
    expect(xml.match(/<url>/g)).toHaveLength(6);
    expect(xml).toContain('<loc>https://kenopk.github.io/repo/en/projects/</loc>');
    expect(xml).toContain('hreflang="x-default"');
    expect(renderRobots(ctx().config)).toContain('Sitemap: https://kenopk.github.io/repo/sitemap.xml');
  });
});

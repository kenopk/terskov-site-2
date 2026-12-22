import { Window } from 'happy-dom';
import { describe, expect, it } from 'vitest';
import { render404, renderPage, renderRobots, renderRootIndex, renderSitemap } from '../src/render/pages.ts';
import type { RenderContext } from '../src/render/pages.ts';
import { sampleContent, sheetContent } from './fixtures.ts';

const ctx = (over: Partial<RenderContext> = {}): RenderContext => ({
  content: sampleContent(),
  lang: 'ru',
  route: 'home',
  config: { base: '/repo/', siteUrl: 'https://kenopk.github.io/repo/' },
  assets: { scripts: ['/repo/static/main.js'], styles: ['/repo/static/main.css'] },
  ...over,
});

const parse = (html: string) => new new Window().DOMParser().parseFromString(html, 'text/html');

describe('renderPage: главная (лист v3.1)', () => {
  const doc = parse(renderPage(ctx({ content: sheetContent() })));

  it('lang, один h1 — ФИО в основной надписи, skip-link ведёт на main', () => {
    expect(doc.documentElement.getAttribute('lang')).toBe('ru');
    expect(doc.querySelectorAll('h1')).toHaveLength(1);
    expect(doc.querySelector('h1')!.textContent).toBe('Терсков Александр Ильич');
    expect(doc.querySelector('a.skip-link')?.getAttribute('href')).toBe('#main');
    expect(doc.querySelector('main#main')).not.toBeNull();
    expect(doc.querySelector('header.stamp-header')).not.toBeNull();
    expect(doc.querySelector('footer#contacts')).not.toBeNull();
  });

  it('блоки по п. 9 ТЗ: шапка → Кто → Образование → Опыт → Пет-проекты → подвал, каждый подписан заголовком', () => {
    const ids = [...doc.querySelectorAll('[data-sheet-block], footer#contacts')].map((s) => s.id);
    expect(ids).toEqual(['hero', 'education', 'experience', 'projects', 'contacts']);
    for (const id of ids) {
      const ref = doc.getElementById(id)!.getAttribute('aria-labelledby');
      expect(ref, id).toBeTruthy();
      expect(doc.getElementById(ref!), id).not.toBeNull();
    }
    // поле подшивки: номера листов 1–5 ведут на блоки
    expect([...doc.querySelectorAll('.binding a')].map((a) => a.getAttribute('href'))).toEqual(['#hero', '#education', '#experience', '#projects', '#contacts']);
  });

  it('шапка-визитка: ФИО, каналы связи, без телефона; на 390 — кнопка «Визитка» и лист-диалог', () => {
    const h = doc.querySelector('header.stamp-header')!;
    expect(h.textContent).toContain('Терсков');
    expect(h.querySelector('[data-card-open]')?.getAttribute('aria-controls')).toBe('card-sheet');
    expect(doc.querySelector('dialog#card-sheet[aria-labelledby]')).not.toBeNull();
    expect(doc.querySelector('dialog#card-sheet .card-sheet__sheets a[href="#projects"]')).not.toBeNull();
    expect(doc.body.innerHTML).not.toMatch(/tel:|\+7\s?\d{3}/);
  });

  it('Блок 1: основная надпись — ФИО, дата рождения 04.09.2006, СПО; технические требования — нумерованный перечень', () => {
    const stamp = doc.querySelector('#hero .stamp')!;
    expect(stamp.querySelector('time')?.getAttribute('datetime')).toBe('2006-09-04');
    expect(stamp.querySelector('time')?.textContent).toBe('04.09.2006');
    expect(stamp.textContent).toContain('среднее профессиональное');
    expect(stamp.textContent).toContain('1 / 5');
    const items = [...doc.querySelectorAll('#hero ol.techreq__list li')];
    expect(items.map((li) => li.querySelector('.techreq__v')?.textContent)).toEqual(['C, C++', 'EasyEDA']);
    // орбит, чипов и «висящих» подписей больше нет (О6)
    expect(doc.querySelector('.skills-orbit, .orbit-tag, .chip')).toBeNull();
  });

  it('Блоки 2–3: одна линия маршрута на оба блока, «сейчас» — последний узел, второй линии нет (О7–О9)', () => {
    const routes = doc.querySelectorAll('[data-route-line]');
    expect(routes).toHaveLength(1);
    const r = routes[0]!;
    expect(r.querySelector('#education')).not.toBeNull();
    expect(r.querySelector('#experience')).not.toBeNull();
    const nodes = [...r.querySelectorAll('[data-node]')];
    expect(nodes.at(-1)!.hasAttribute('data-now')).toBe(true);
    expect(r.querySelectorAll('[data-now]')).toHaveLength(1);
    // образование раньше опыта, опыт — по хронологии (техник → заведующий)
    expect(nodes.map((n) => n.querySelector('.node__title')?.textContent)).toEqual(['Колледж', 'Документы об образовании', 'Техник', 'Заведующий']);
    expect(r.querySelectorAll('[data-route-plane]')).toHaveLength(1);
    expect(nodes.at(-1)!.querySelector('[data-route-plane]')).not.toBeNull();
    expect(doc.querySelector('.route__branch, [data-branch]')).toBeNull();
  });

  it('спецификация документов: разделы ГОСТ 2.106, позиции по порядку, период/дата, без «[УТОЧНИТЬ]»', () => {
    const d = parse(renderPage(ctx({
      content: sheetContent(),
      assets: {
        scripts: [], styles: [],
        certificates: Object.fromEntries(['diploma-x', 'dpo-y', 'expert-z'].map((s) => [s, {
          thumb: { src: `/repo/assets/certificates/${s}-t64.webp`, src2x: `/repo/assets/certificates/${s}-t128.webp`, width: 64, height: 45 },
          page: { src: `/repo/assets/certificates/${s}-p1.webp`, width: 1400, height: 990 },
          pdf: `/repo/assets/certificates/${s}.pdf`,
        }])),
      },
    })));
    const spec = d.querySelector('#education table.spec')!;
    expect(spec).not.toBeNull();
    expect([...spec.querySelectorAll('.spec__sec th')].map((th) => th.textContent)).toEqual(['Основное образование', 'Повышение квалификации', 'Экспертная работа и участие']);
    const rows = [...spec.querySelectorAll('tr[data-cert]')];
    expect(rows.map((r) => r.querySelector('.spec__pos')?.textContent)).toEqual(['1', '2', '3']);
    expect(rows.map((r) => r.querySelector('.spec__d')?.textContent)).toEqual(['03.07.2026', '09.2023–12.2023', '—']);
    expect(rows[1]!.querySelector('.spec__h')?.textContent).toBe('110 ч');
    expect(rows[0]!.textContent).toContain('Квалификация: техник');
    expect(rows[0]!.textContent).toContain('Решение ГЭК от 19.06.2026');
    expect(spec.textContent).not.toContain('УТОЧНИТЬ');
    // миниатюра: ссылка на страницу (без JS — картинка в новой вкладке), lazy, 1x/2x; PDF — только в данных для лайтбокса
    const a = rows[0]!.querySelector('a[data-lightbox]')!;
    expect(a.getAttribute('href')).toBe('/repo/assets/certificates/diploma-x-p1.webp');
    expect(a.getAttribute('target')).toBe('_blank');
    expect(a.getAttribute('data-pdf')).toBe('/repo/assets/certificates/diploma-x.pdf');
    expect(a.hasAttribute('download')).toBe(false);
    const img = a.querySelector('img')!;
    expect(img.getAttribute('loading')).toBe('lazy');
    expect(img.getAttribute('srcset')).toContain('2x');
    expect(rows[2]!.querySelector('img')?.classList.contains('is-portrait')).toBe(true);
    // номера бланков и рег. номера в текст не выводятся (их нет в данных)
    expect(spec.textContent).not.toMatch(/№|бланк|рег\./i);
    // лайтбокс — <dialog> с заголовком, «Открыть PDF» в новой вкладке, без скачивания
    const lb = d.querySelector('dialog[data-lightbox-dialog]')!;
    expect(lb.getAttribute('aria-labelledby')).toBe('lb-title');
    expect(lb.querySelector('a[data-lb-pdf]')?.getAttribute('target')).toBe('_blank');
    expect(lb.querySelector('[download]')).toBeNull();
    expect(lb.querySelector('button[data-lb-close]')).not.toBeNull();
  });

  it('Блок 4: перечень проектов — заголовок и описание в одной таблице (О4), без кнопки «Собрать/разобрать» и разнесённого вида', () => {
    const t = doc.querySelector('#projects table.plist')!;
    expect(t.querySelector('thead h2#projects-title')?.textContent).toBe('Пет-проекты');
    expect(t.querySelector('#fact70')).not.toBeNull();
    const items = [...t.querySelectorAll('tbody[data-project]')];
    expect(items.map((x) => x.getAttribute('data-project'))).toEqual(['one-repo', 'many', 'no-repo', 'xss']);
    expect(items.filter((x) => x.classList.contains('is-sel'))).toHaveLength(1);
    const btn = items[0]!.querySelector('button[data-project-select]')!;
    expect(btn.getAttribute('aria-pressed')).toBe('true');
    const html = doc.body.innerHTML;
    expect(html).not.toMatch(/Собрать|разобрать|Assemble|Explode|exploded|data-closeup|exhibit__still/i);
    expect(t.querySelector('tfoot a[data-route="projects"]')?.textContent).toContain('Все проекты (4)');
  });

  it('окно «Вид А»: [data-scene-view] с холстом сцены, слоем выносок и статичным кадром; текст в окне — только выноски', () => {
    const win = doc.querySelector('aside.view [data-scene-view]')!;
    expect(win).not.toBeNull();
    expect(win.querySelector('[data-scene-mount]')).not.toBeNull();
    expect(win.querySelector('[data-scene-layer]')).not.toBeNull();
    expect(win.querySelector('[data-drone-slot]')).not.toBeNull();
    expect(win.querySelector('dl[data-scene-callouts]')).not.toBeNull();
    expect(win.querySelector('.view__ground')).not.toBeNull();
    // окно не внутри main: колонка текста и окно — разные элементы сетки
    expect(doc.querySelector('main [data-scene-view]')).toBeNull();
    // у каждого проекта в окне — статичный рендер или обложка (без WebGL)
    expect(win.querySelectorAll('[data-project-still]')).toHaveLength(4);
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

  it('встроенный JSON: оба языка, конфиг дрона, фон, строки лога, порядок секций', () => {
    const data = JSON.parse(doc.getElementById('site-data')!.textContent!);
    expect(data.dict.ru['site.name']).toBe('Александр');
    expect(data.dict.en['site.name']).toBe('Alexander');
    expect(data.dict.en['person.birth']).toBe('04.09.2006');
    expect(data.base).toBe('/repo/');
    expect(data.drone.model.src).toBe('assets/models/drone.glb');
    expect(data.background.mode).toBe('procedural');
    expect(data.preloader.start).toBe('boot: reset');
    expect(data.preview).toBe(false);
  });

  it('управление движением (R31): «Включить анимацию» и «Пауза анимации» под окном, скрыты без JS', () => {
    const box = doc.querySelector('.view [data-motion-ctl]')!;
    expect(box.hasAttribute('hidden')).toBe(true);
    expect(box.querySelector('button[data-motion-enable] [data-i18n="ui.motionEnable"]')).not.toBeNull();
    expect(box.querySelector('button[data-motion-pause]')?.getAttribute('aria-pressed')).toBe('false');
  });

  it('В5: кнопки движения вне кадра «Вида А» (не внутри окна сцены); у обеих кнопок подпись — доступное имя', () => {
    const box = doc.querySelector('.view [data-motion-ctl]')!;
    expect(box.closest('[data-scene-view]')).toBeNull();
    expect(box.parentElement?.matches('[data-view-box]')).toBe(true);
    for (const b of box.querySelectorAll('button')) expect(b.querySelector('.motion-ctl__label')?.textContent?.trim()).toBeTruthy();
  });

  it('В5, CSS 390–1023: кнопки движения в строке обозначения вида над окном, не position: absolute поверх кадра', async () => {
    const { readFileSync } = await import('node:fs');
    const css = readFileSync('src/styles/main.css', 'utf8');
    const media = (q: string) => {
      const i = css.indexOf(`@media (${q}) {\n  .view {`) >= 0 ? css.indexOf(`@media (${q}) {\n  .view {`) : css.indexOf(`@media (${q}) {\n  /* В5`);
      expect(i).toBeGreaterThanOrEqual(0);
      let depth = 0;
      for (let j = css.indexOf('{', i); j < css.length; j++) {
        if (css[j] === '{') depth++;
        else if (css[j] === '}' && --depth === 0) return css.slice(i, j + 1);
      }
      return '';
    };
    const tablet = media('max-width: 1023.98px');
    const rule = (sel: string) => tablet.match(new RegExp(`\\n\\s*${sel.replace('.', '\\.')}\\s*\\{([^}]*)\\}`))?.[1] ?? '';
    expect(rule('.motion-ctl')).not.toMatch(/position:\s*absolute/);
    expect(rule('.motion-ctl')).toMatch(/grid-row:\s*1/);
    expect(rule('.view__cap')).toMatch(/grid-row:\s*1/);
    expect(rule('.view__win')).toMatch(/grid-row:\s*2/);
    expect(rule('.view__box')).toMatch(/display:\s*grid/);
    // кнопка не ниже 24 px (цель касания)
    expect(rule('.motion-ctl__btn')).toMatch(/min-height:\s*24px/);
    // < 560: только значок, подпись скрыта визуально (не display: none — остаётся именем кнопки)
    const narrow = media('max-width: 559.98px');
    expect(narrow).toMatch(/\.motion-ctl__label\s*\{[^}]*clip-path:\s*inset\(50%\)/);
    expect(narrow).not.toMatch(/\.motion-ctl__label\s*\{[^}]*display:\s*none/);
  });

  it('стрелки — inline-SVG с aria-hidden', () => {
    const svgs = [...doc.querySelectorAll('svg.arrow')];
    expect(svgs.length).toBeGreaterThan(3);
    for (const s of svgs) expect(s.getAttribute('aria-hidden')).toBe('true');
    expect(doc.body.textContent).not.toMatch(/[↗↓↑]/);
  });

  it('палитра по времени суток: ранний скрипт в <head> до стилей ставит класс theme-*, без prefers-color-scheme', () => {
    const scripts = [...doc.head.querySelectorAll('script:not([type])')];
    const boot = scripts[0]!.textContent!;
    expect(boot).toContain('theme-');
    expect(boot).toContain('getHours');
    expect(boot).not.toContain('prefers-color-scheme');
    const html = renderPage(ctx({ content: sheetContent() }));
    expect(html.indexOf('theme-')).toBeLessThan(html.indexOf('rel="stylesheet"'));
  });

  it('EN: подписи листа и основной надписи по-английски, без «[УТОЧНИТЬ]»', () => {
    const d = parse(renderPage(ctx({ content: sheetContent(), lang: 'en' })));
    expect(d.querySelector('h1')!.textContent).toBe('Terskov Aleksandr Ilyich');
    expect(d.querySelector('#projects-title')!.textContent).toBe('Pet projects');
    expect(d.querySelector('main')!.textContent).not.toMatch(/УТОЧНИТЬ|[а-яё]{4,}/i);
  });

  it('пользовательский текст экранируется', () => {
    const html = renderPage(ctx({ route: 'projects' }));
    expect(html).not.toContain('<img src=x');
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;&lt;/script&gt;');
    // в встроенном JSON «</script>» не должен закрыть тег
    expect(html.match(/<\/script>/g)?.length).toBe(html.match(/<script/g)?.length);
  });
});

describe('превью-сборка (артефакт)', () => {
  const html = renderPage(ctx({
    content: sheetContent(),
    preview: true,
    config: { base: './', siteUrl: './' },
    assets: { scripts: ['./static/main.js'], styles: ['./static/main.css'], poster: { src: './assets/images/sky/sky-1920.webp' } },
  }));
  const doc = parse(html);

  it('нет canonical/hreflang и PDF, есть claude:search', () => {
    expect(doc.querySelector('link[rel=canonical]')).toBeNull();
    expect(doc.querySelector('a[download]')).toBeNull();
    expect(doc.querySelector('a[data-lb-pdf]')).toBeNull();
    expect(doc.querySelector('meta[name="claude:search"]')).not.toBeNull();
  });

  it('язык — кнопки внутри страницы, без ссылок на /ru/ /en/', () => {
    const sw = [...doc.querySelectorAll('header [data-lang-switch]')];
    expect(sw.map((b) => b.tagName)).toEqual(['BUTTON', 'BUTTON']);
    expect(sw[0]!.getAttribute('aria-pressed')).toBe('true');
    expect(doc.querySelector('a[data-route]')).toBeNull();
  });

  it('все пути к своим файлам относительные', () => {
    const refs = [...html.matchAll(/(?:src|href)="([^"]+)"/g)].map((m) => m[1]!).filter((u) => !/^(https:|mailto:|#)/.test(u));
    expect(refs.length).toBeGreaterThan(0);
    for (const u of refs) expect(u, u).toMatch(/^\.\//);
  });

  it('все проекты — в перечне на главной (без ссылки на страницу); «Авторы» — панель в подвале', () => {
    expect(doc.querySelectorAll('tbody[data-project]').length).toBe(4);
    expect(doc.querySelector('.plist tfoot')).toBeNull();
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

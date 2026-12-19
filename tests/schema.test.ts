import { describe, expect, it } from 'vitest';
import { droneConfigSchema, projectSchema, siteSchema } from '../src/content/schema.ts';
import { ContentError, parseWith } from '../src/content/validate.ts';
import { L, validDrone, validProject, validSite } from './fixtures.ts';

const FILE = 'content/projects/foo/project.json';

function errorOf(fn: () => unknown): ContentError {
  try {
    fn();
  } catch (e) {
    if (e instanceof ContentError) return e;
    throw e;
  }
  throw new Error('ожидалась ContentError');
}

describe('project.json', () => {
  it('принимает валидный проект', () => {
    expect(parseWith(projectSchema, validProject(), FILE).status).toBe('in-progress');
  });

  it('year может быть null или числом', () => {
    expect(parseWith(projectSchema, validProject({ year: 2025 }), FILE).year).toBe(2025);
    expect(parseWith(projectSchema, validProject({ year: null }), FILE).year).toBeNull();
  });

  it('отсутствующий title.en → «файл: поле title.en — обязательно»', () => {
    const e = errorOf(() => parseWith(projectSchema, validProject({ title: { ru: 'x' } }), FILE));
    expect(e.messages).toContain('content/projects/foo/project.json: поле title.en — обязательно');
  });

  it('summary длиннее 160 символов отклоняется с понятной причиной', () => {
    const e = errorOf(() => parseWith(projectSchema, validProject({ summary: L('ы'.repeat(161), 'ok') }), FILE));
    expect(e.messages[0]).toMatch(/поле summary\.ru — не длиннее 160 символов \(сейчас 161\)/);
  });

  it('пустая строка в языке отклоняется', () => {
    const e = errorOf(() => parseWith(projectSchema, validProject({ title: L('', 'x') }), FILE));
    expect(e.messages[0]).toMatch(/поле title\.ru — не может быть пустым/);
  });

  it('недопустимый status перечисляет допустимые значения', () => {
    const e = errorOf(() => parseWith(projectSchema, validProject({ status: 'ready' }), FILE));
    expect(e.messages[0]).toMatch(/поле status — допустимые значения: idea \| in-progress \| done/);
  });

  it('kind ссылки ∈ repo|demo|docs, url валиден и https', () => {
    const bad = validProject({ links: [{ label: L(), url: 'not a url', kind: 'video' }] });
    const e = errorOf(() => parseWith(projectSchema, bad, FILE));
    expect(e.messages).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/поле links\[0\]\.url — некорректный URL/),
        expect.stringMatching(/поле links\[0\]\.kind — допустимые значения: repo \| demo \| docs/),
      ]),
    );
    const http = validProject({ links: [{ label: L(), url: 'http://github.com/kenopk/x', kind: 'repo' }] });
    expect(errorOf(() => parseWith(projectSchema, http, FILE)).messages[0]).toMatch(/links\[0\]\.url — некорректный URL/);
  });

  it('неизвестное поле (опечатка) — ошибка', () => {
    const e = errorOf(() => parseWith(projectSchema, { ...validProject(), summery: L() }, FILE));
    expect(e.messages[0]).toMatch(/неизвестное поле «summery»/);
  });

  it('cover необязателен', () => {
    expect(parseWith(projectSchema, validProject({ cover: null }), FILE).cover).toBeNull();
  });
});

describe('site.json', () => {
  it('принимает валидный site.json (фон процедурный)', () => {
    expect(parseWith(siteSchema, validSite(), 'content/site.json').background.mode).toBe('procedural');
  });

  it('фон: image требует путь, автора и лицензию; неизвестный mode — понятная ошибка', () => {
    const img = { mode: 'image', src: 'assets/images/x.jpg', author: 'A', owner: 'B', title: 'C', license: L() };
    expect(parseWith(siteSchema, validSite({ background: img }), 'content/site.json').background.mode).toBe('image');
    const noAuthor = validSite({ background: { ...img, author: undefined } });
    expect(errorOf(() => parseWith(siteSchema, noAuthor, 'content/site.json')).messages[0]).toMatch(/background\.author — обязательно/);
    const bad = validSite({ background: { mode: 'video', src: 'a.mp4' } });
    expect(errorOf(() => parseWith(siteSchema, bad, 'content/site.json')).messages[0]).toMatch(/background/);
  });

  it('секция принимает org, groups, entries (Ф8) и anchors', () => {
    const site = validSite();
    const exp = site.sections.find((s) => s.id === 'experience')!;
    Object.assign(exp, {
      org: L('Колледж', 'College'),
      entries: [{ title: L('Техник', 'Technician'), period: L('2024', '2024'), items: [L('п', 'i')] }],
    });
    Object.assign(site.sections.find((s) => s.id === 'skills')!, { groups: [{ label: L('Языки', 'Languages'), value: L('C', 'C') }] });
    const parsed = parseWith(siteSchema, site, 'content/site.json');
    const e = parsed.sections.find((s) => s.id === 'experience')!;
    expect(e.entries[0]?.period?.en).toBe('2024');
    expect(parsed.sections.find((s) => s.id === 'education')!.entries).toEqual([]);
  });

  it('требует все секции страницы', () => {
    const site = validSite();
    site.sections = site.sections.filter((s) => s.id !== 'fact70');
    const e = errorOf(() => parseWith(siteSchema, site, 'content/site.json'));
    expect(e.messages[0]).toMatch(/content\/site\.json: поле sections — нет секции «fact70»/);
  });

  it('контакт может быть null, но если задан — проверяется', () => {
    const site = validSite({
      contacts: { email: { value: 'не почта', todo: '' }, telegram: { value: null, todo: '' } },
    });
    const e = errorOf(() => parseWith(siteSchema, site, 'content/site.json'));
    expect(e.messages[0]).toMatch(/поле contacts\.email\.value — некорректный e-mail/);
  });
});

describe('drone.config.json', () => {
  it('принимает заглушку', () => {
    expect(parseWith(droneConfigSchema, validDrone(), 'content/drone.config.json').temporary).toBe(true);
  });

  it('side ∈ left|right|center', () => {
    const d = validDrone({ sections: [{ id: 'hero', side: 'top', position: [0, 0, 0], rotation: [0, 0, 0], cameraOffset: [0, 0, 0] }] });
    expect(errorOf(() => parseWith(droneConfigSchema, d, 'd')).messages[0]).toMatch(/sections\[0\]\.side — допустимые значения: left \| right \| center/);
  });

  it('вектор — ровно три числа', () => {
    const d = validDrone({ model: { src: 'a.glb', scale: 1, rotation: [0, 0], position: [0, 0, 0] } });
    expect(errorOf(() => parseWith(droneConfigSchema, d, 'd')).messages[0]).toMatch(/model\.rotation/);
  });

  it('anchor — имя узла или координаты', () => {
    const d = validDrone({ callouts: [{ label: L(), value: null, anchor: [1, 2, 3], source: null }] });
    expect(parseWith(droneConfigSchema, d, 'd').callouts[0]?.anchor).toEqual([1, 2, 3]);
  });

  it('характеристика со значением обязана иметь источник', () => {
    const d = validDrone({ callouts: [{ label: L(), value: L('1 кг', '1 kg'), anchor: 'Body', source: null }] });
    expect(errorOf(() => parseWith(droneConfigSchema, d, 'd')).messages[0]).toMatch(/callouts\[0\]\.source — обязателен, если указано value/);
  });

  it('не больше 6 выносок', () => {
    const c = { label: L(), value: null, anchor: 'Body', source: null };
    const d = validDrone({ callouts: Array(7).fill(c) });
    expect(errorOf(() => parseWith(droneConfigSchema, d, 'd')).messages[0]).toMatch(/callouts — не больше 6/);
  });
});

describe('служебные пометки', () => {
  it('project.json допускает todo: string[] (на сайт не выводится)', () => {
    expect(parseWith(projectSchema, validProject({ todo: ['year — [УТОЧНИТЬ]'] }), FILE).todo).toEqual(['year — [УТОЧНИТЬ]']);
  });
});

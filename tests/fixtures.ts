import { assembleContent } from '../src/content/content.ts';
import { SECTION_IDS, UI_KEYS } from '../src/content/schema.ts';

// Фабрики валидного контента для тестов. Каждый тест портит одну деталь.
export const L = (ru = 'ру', en = 'en') => ({ ru, en });

export function validProject(over: Record<string, unknown> = {}) {
  return {
    title: L('Заголовок', 'Title'),
    summary: L('Кратко', 'Short'),
    year: null,
    status: 'in-progress',
    tags: ['C'],
    links: [{ label: L('Репозиторий', 'Repository'), url: 'https://github.com/kenopk/x', kind: 'repo' }],
    order: 10,
    featured: false,
    ...over,
  };
}


export function validSite(over: Record<string, unknown> = {}) {
  return {
    name: L('Имя', 'Name'),
    role: L('Роль', 'Role'),
    born: { date: '2006-09-04', label: L('04.09.2006', '4 September 2006') },
    meta: {
      home: { title: L('Главная', 'Home'), description: L('о', 'a') },
      projects: { title: L('Проекты', 'Projects'), description: L('о', 'a') },
      credits: { title: L('Авторы', 'Credits'), description: L('о', 'a') },
    },
    contacts: {
      email: { value: null, todo: '[ЗАПОЛНИТЬ]' },
      telegram: { value: null, todo: '[ЗАПОЛНИТЬ]' },
    },
    links: { github: 'https://github.com/kenopk', gitflic: 'https://gitflic.ru/user/kenopk' },
    background: { mode: 'procedural', poster: 'assets/images/sky/sky-1920.webp', note: L('Процедурное небо', 'Procedural sky') },
    sections: SECTION_IDS.map((id) => ({ id, title: L(), body: [], items: [] })),
    ui: { ...Object.fromEntries(UI_KEYS.map((k) => [k, L()])), reposCount: L('Репозитории: {n}', 'Repositories: {n}'), calloutPending: L('[УТОЧНИТЬ]', '[TBC]') },
    credits: [],
    ogImage: null,
    preloader: { lines: { start: 'boot: reset', lang: 'cfg: lang={lang}', ready: 'ready' } },
    ...over,
  };
}

export function validDrone(over: Record<string, unknown> = {}) {
  return {
    temporary: true,
    model: { src: 'assets/models/drone.glb', scale: 1, rotation: [0, 0, 0], position: [0, 0, 0], credit: null },
    sections: [{ id: 'hero', side: 'center', position: [0, 0, 0], rotation: [0, 0, 0], cameraOffset: [0, 0, 5] }],
    callouts: [{ label: L('Масса', 'Mass'), value: null, anchor: 'Body', source: null }],
    ...over,
  };
}

const entry = (slug: string, data: unknown) => ({ file: `content/projects/${slug}/project.json`, data });

/** Готовый контент для тестов рендера и клиента (ru/en различаются). */
export function sampleContent() {
  return assembleContent({
    site: validSite({ name: L('Александр', 'Alexander'), role: L('Инженер', 'Engineer') }),
    drone: validDrone(),
    projects: [
      entry('one-repo', validProject({ order: 1, featured: true, title: L('Один', 'One'), year: 2025 })),
      entry('many', validProject({
        order: 2, featured: true, title: L('Много', 'Many'),
        links: [1, 2, 3].map((i) => ({ label: L(`р${i}`, `r${i}`), url: `https://github.com/kenopk/r${i}`, kind: 'repo' })),
      })),
      entry('no-repo', validProject({ order: 3, featured: false, title: L('Без', 'None'), links: [] })),
      entry('xss', validProject({ order: 4, title: L('<img src=x onerror=alert(1)></script>', 'x') })),
    ],
  });
}


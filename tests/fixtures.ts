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


/** Контент листа v3.1: основная надпись, навыки, маршрут и документы об образовании (факты условные). */
export function sheetContent() {
  const base = sampleContent();
  const site = validSite({
    name: L('Александр', 'Alexander'),
    role: L('Инженер', 'Engineer'),
    person: { surname: L('Терсков', 'Terskov'), givenNames: L('Александр Ильич', 'Aleksandr Ilyich'), birthDate: '2006-09-04', education: L('среднее профессиональное', 'secondary vocational') },
    sections: SECTION_IDS.map((id) => ({
      id, title: L(`Т-${id}`, `T-${id}`), body: id === 'hero' || id === 'fact70' ? [L('Абзац', 'Para')] : [], items: [],
      ...(id === 'skills' ? { groups: [{ label: L('Языки', 'Languages'), value: L('C, C++', 'C, C++') }, { label: L('Платы', 'PCB'), value: L('EasyEDA', 'EasyEDA') }] } : {}),
      ...(id === 'education' ? { entries: [
        { title: L('Колледж', 'College'), period: L('выпуск 2026', 'class of 2026'), items: [L('Специальность', 'Specialty')], marker: null },
        { title: L('Допобразование', 'Further'), period: null, items: [L('Курсы', 'Courses')], marker: null },
      ] } : {}),
      ...(id === 'experience' ? { org: L('Колледж', 'College'), entries: [
        { title: L('Заведующий', 'Manager'), period: L('2026 – н. в.', '2026 – now'), items: [L('Преподаю', 'Teach')], marker: null, current: true, tags: [{ label: L('Преподаю', 'Teaching'), items: [L('C/C++', 'C/C++')] }] },
        { title: L('Техник', 'Technician'), period: L('2024 – 2026', '2024 – 2026'), items: [L('Поддержка', 'Support')], marker: null },
      ] } : {}),
    })),
  });
  const cert = (slug: string, order: number, over: Record<string, unknown> = {}) => ({
    slug, order, kind: L(`Вид ${order}`, `Kind ${order}`), title: L(`Документ ${order}`, `Document ${order}`), org: L('Колледж', 'College'),
    date: '2026-07-03', hours: null, pages: 1, group: 'courses', period: null, orientation: 'landscape', ...over,
  });
  return assembleContent({
    site,
    drone: validDrone(),
    projects: base.projects.map((p) => ({ file: `content/projects/${p.slug}/project.json`, data: { title: p.title, summary: p.summary, year: p.year, status: p.status, tags: p.tags, links: p.links, order: p.order, featured: p.featured } })),
    certificates: [
      cert('diploma-x', 1, { qualification: L('техник', 'technician'), note: 'Решение ГЭК от 19.06.2026' }),
      cert('dpo-y', 2, { hours: 110, period: { from: '2023-09-01', to: '2023-12-29' } }),
      cert('expert-z', 3, { date: null, note: '[УТОЧНИТЬ] дата на документе отсутствует', orientation: 'portrait' }),
    ],
  });
}

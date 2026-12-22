/**
 * Плоский словарь «ключ → строка» для каждого языка. Пререндер берёт тексты
 * отсюда, клиент получает тот же словарь (встроенный JSON) и подменяет тексты
 * по атрибутам data-i18n без перезагрузки.
 */
import type { Content } from '../content/content.ts';
import { leadOf, ribbonOrder, shortTitleOf, titleSubOf } from '../content/projects.ts';
import { LANGS, type Lang, type Localized, STATUSES, UI_KEYS } from '../content/schema.ts';
import { splitPair } from '../shared/text.ts';
import { LABELS, SCENE_LABELS } from './labels.ts';

export type Dict = Record<string, string>;
export type Dictionaries = Record<Lang, Dict>;

const STATUS_UI = { idea: 'statusIdea', 'in-progress': 'statusInProgress', done: 'statusDone' } as const;

export function buildDictionaries({ site, drone, projects, certificates = [] }: Content): Dictionaries {
  const out = {} as Dictionaries;
  for (const lang of LANGS) {
    const d: Dict = {};
    const put = (key: string, v: Localized) => { d[key] = v[lang]; };

    put('site.name', site.name);
    put('site.role', site.role);
    // v3.1: подписи листа (src/render/labels.ts) и основная надпись (site.json → person)
    for (const [k, v] of Object.entries(LABELS)) put(`v31.${k}`, v);
    for (const [k, v] of Object.entries(SCENE_LABELS)) put(k, v);
    if (site.person) {
      const p = site.person;
      put('person.surname', p.surname);
      put('person.givenNames', p.givenNames);
      put('person.education', p.education);
      d['person.short'] = `${p.surname[lang]} ${p.givenNames[lang].split(/\s+/).map((w) => `${w[0]}.`).join(' ')}`;
      const [y, m, dd] = p.birthDate.split('-');
      d['person.birth'] = `${dd}.${m}.${y}`;
    }
    // документы об образовании (R51): факты — только из certificates.json; примечание — только на русском
    // (в файле нет перевода), служебные пометки — в поле todo, на сайт не выводятся; «На документе…» тоже не выводится
    certificates.forEach((c, i) => {
      put(`cert.${i}.kind`, c.kind);
      put(`cert.${i}.title`, c.title);
      put(`cert.${i}.org`, c.org);
      if (c.qualification) put(`cert.${i}.qual`, c.qualification);
      const note = c.note && lang === 'ru' && !/УТОЧНИТЬ|На документе|^\[/.test(c.note) ? c.note : '';
      d[`cert.${i}.note`] = note;
      d[`cert.${i}.open`] = `${LABELS['spec.open'][lang]}: ${c.title[lang]}`;
      d[`cert.${i}.alt`] = `${c.kind[lang]}: ${c.title[lang]}, ${c.org[lang]}`;
    });
    d['v31.projects.allCount'] = LABELS['projects.allCount'][lang].replace('{n}', String(projects.length));
    for (const [route, m] of Object.entries(site.meta)) {
      put(`meta.${route}.title`, m.title);
      put(`meta.${route}.description`, m.description);
    }
    for (const k of UI_KEYS) put(`ui.${k}`, site.ui[k]);
    for (const s of STATUSES) put(`status.${s}`, site.ui[STATUS_UI[s]]);
    for (const s of site.sections) {
      const k = `section.${s.id}`;
      put(`${k}.title`, s.title);
      s.body.forEach((b, i) => put(`${k}.body.${i}`, b));
      s.items.forEach((b, i) => put(`${k}.items.${i}`, b));
      if (s.org) put(`${k}.org`, s.org);
      s.groups.forEach((g, i) => {
        put(`${k}.groups.${i}.label`, g.label);
        put(`${k}.groups.${i}.value`, g.value);
        // короткие части значения (теги навыков) — только если на обоих языках их поровну
        splitPair(g.value.ru, g.value.en)?.[lang].forEach((part, j) => { d[`${k}.groups.${i}.part.${j}`] = part; });
        // R41: чипы-орбиты — короткие формы от копирайтера
        g.chips?.forEach((ch, j) => put(`${k}.groups.${i}.chip.${j}`, ch));
      });
      if (s.orbitLabel) {
        put(`${k}.orbit.inner`, s.orbitLabel.inner);
        put(`${k}.orbit.outer`, s.orbitLabel.outer);
      }
      s.entries.forEach((e, i) => {
        put(`${k}.entries.${i}.title`, e.title);
        if (e.period) put(`${k}.entries.${i}.period`, e.period);
        e.items.forEach((it, j) => put(`${k}.entries.${i}.items.${j}`, it));
        if (e.marker) put(`${k}.entries.${i}.marker`, e.marker);
        e.tags.forEach((tg, j) => {
          put(`${k}.entries.${i}.tags.${j}.label`, tg.label);
          tg.items.forEach((it, m) => put(`${k}.entries.${i}.tags.${j}.item.${m}`, it));
        });
      });
      s.anchors.forEach((a, i) => {
        put(`${k}.anchors.${i}.label`, a.label);
        d[`${k}.anchors.${i}.aria`] = site.ui.factAnchorAria[lang].replace('{name}', a.label[lang]);
      });
    }
    const bg = site.background;
    put('bg.license', bg.mode === 'procedural' ? bg.note : bg.license);
    site.credits.forEach((c, i) => {
      put(`credits.${i}.item`, c.item);
      put(`credits.${i}.license`, c.license);
    });
    drone.callouts.forEach((c, i) => {
      put(`callout.${i}.label`, c.label);
      if (c.value) put(`callout.${i}.value`, c.value);
    });
    // лента «Все проекты» (R41): порядковый номер карточки и подпись ссылки на репозиторий
    const ribbon = ribbonOrder(projects);
    for (const p of projects) {
      d[`project.${p.slug}.ribbonPos`] = site.ui.ribbonCardPos[lang]
        .replace('{n}', String(ribbon.indexOf(p) + 1)).replace('{total}', String(ribbon.length));
      d[`project.${p.slug}.repoAria`] = site.ui.repoAria[lang].replace('{title}', p.title[lang]);
      put(`project.${p.slug}.title`, p.title);
      put(`project.${p.slug}.summary`, p.summary);
      d[`project.${p.slug}.lead`] = leadOf(p, lang);
      // витрина (R35): крупно — короткое название, мелко — полное (пусто, если совпадают)
      d[`project.${p.slug}.shortTitle`] = shortTitleOf(p, lang);
      d[`project.${p.slug}.titleSub`] = titleSubOf(p, lang);
      p.links.forEach((l, i) => put(`project.${p.slug}.link.${i}`, l.label));
      d[`project.${p.slug}.reposCount`] = site.ui.reposCount[lang].replace('{n}', String(p.links.length));
    }
    // Значение выноски: своё или ui.calloutPending по языку (Ф5)
    drone.callouts.forEach((c, i) => { if (!c.value) d[`callout.${i}.value`] = site.ui.calloutPending[lang]; });
    d['ui.copyright'] = site.ui.copyright[lang].replace('{year}', String(new Date().getFullYear()));
    out[lang] = d;
  }
  return out;
}

/** Достаёт строку; отсутствие ключа — ошибка разработчика, падаем сразу. */
export function translator(dict: Dict) {
  return (key: string): string => {
    const v = dict[key];
    if (v === undefined) throw new Error(`i18n: нет ключа «${key}»`);
    return v;
  };
}

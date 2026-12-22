// @vitest-environment happy-dom
/**
 * Нижние секции v4 (R41, R45): разметка пререндера и геометрия (src/shared/lower-layout.ts).
 * Навыки — орбиты, опыт и образование — маршрут, «Все проекты» — лента, контакты — каналы.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { renderPage, type RenderContext } from '../src/render/pages.ts';
import { readContent } from '../scripts/lib/content-fs.ts';
import { SKILL_NODES, SKILLS_CENTER, SKILLS_ORBITS, beamAngle, catmullRom, layoutSkillNodes, nodePoint, ribbonArc } from '../src/shared/lower-layout.ts';
import { ribbonOrder } from '../src/content/projects.ts';
import { sampleContent } from './fixtures.ts';

const parse = (html: string) => new DOMParser().parseFromString(html, 'text/html');
const real = readContent(process.cwd());
const ctx = (over: Partial<RenderContext> = {}): RenderContext => ({
  content: real, lang: 'ru', route: 'home', config: { base: '/', siteUrl: 'https://example.org/' },
  assets: { scripts: [], styles: [], stills: { hero: { src: '/h.webp', width: 1000, height: 625 }, close: { src: '/c.webp' } } },
  ...over,
});

describe('навыки: орбиты (R45)', () => {
  const doc = parse(renderPage(ctx()));
  const sec = doc.getElementById('skills')!;

  it('7 бирок: сначала внутренняя орбита (код), затем внешняя (железо); чипы — короткие формы', () => {
    const tags = [...sec.querySelectorAll('.orbit-tag')];
    expect(tags.map((t) => t.querySelector('dt')!.textContent)).toEqual(['Языки', 'Платформы', 'Инструменты', 'Печатные платы', 'Корпуса и 3D', 'Монтаж и пайка', 'Робоплатформы']);
    expect(tags.map((t) => t.getAttribute('data-orbit'))).toEqual(['inner', 'inner', 'inner', 'outer', 'outer', 'outer', 'outer']);
    const chips = [...tags[4]!.querySelectorAll('.chip')].map((c) => c.textContent);
    expect(chips).toEqual(['КОМПАС-3D', 'другие 3D-среды', '3D-печать корпусов и деталей']);
    expect(tags[4]!.querySelector('.chip')!.getAttribute('data-i18n')).toBe('section.skills.groups.3.chip.0');
  });

  it('SVG прибора aria-hidden, узел и отвес на каждую бирку; слот станции дрона (С-ФС27)', () => {
    const svg = sec.querySelector('svg.skills-orbit__rings')!;
    expect(svg.getAttribute('aria-hidden')).toBe('true');
    expect(svg.querySelectorAll('.orbit-node').length).toBe(7);
    expect(svg.querySelectorAll('.orbit-lead').length).toBe(7);
    expect(svg.querySelectorAll('.orbit-ring__mask').length).toBe(2);
    const slot = sec.querySelector('[data-drone-station="skills"]')!;
    expect(slot.closest('.skills-orbit__stage')).not.toBeNull();
    expect(sec.querySelector('.skills-orbit__still')?.getAttribute('src')).toBe('/h.webp');
  });

  it('подписи орбит «Код»/«Железо» мелко, для диктора скрыты', () => {
    const labels = [...sec.querySelectorAll('.orbit-col__label')];
    expect(labels.map((l) => l.textContent)).toEqual(['Код', 'Железо']);
    expect(labels.every((l) => l.getAttribute('aria-hidden') === 'true')).toBe(true);
  });

  it('без названий конкретных плат в навыках', () => {
    expect(sec.textContent).not.toMatch(/C6|Nucleo|F446|ATmega|BSync|К1921/i);
  });
});

describe('геометрия орбит', () => {
  it('узлы лежат на эллипсах, отвес попадает в бирку', () => {
    const nodes = layoutSkillNodes(real.site.sections.find((s) => s.id === 'skills')!.groups);
    expect(nodes.length).toBe(7);
    for (const n of nodes) {
      const o = SKILLS_ORBITS[n.orbit];
      const v = ((n.x - SKILLS_CENTER.x) / o.rx) ** 2 + ((n.y - SKILLS_CENTER.y) / o.ry) ** 2;
      expect(v).toBeCloseTo(1, 5);
      expect(n.x).toBeGreaterThan(n.tagX);
      expect(n.x).toBeLessThan(n.tagX + n.tagW);
      expect(n.tag === 'up' ? n.tagEdgeY < n.y : n.tagEdgeY > n.y).toBe(true);
    }
  });

  it('новая группа без id получает свободный угол внизу своей орбиты', () => {
    const nodes = layoutSkillNodes([{ id: 'languages' }, { orbit: 'outer' }]);
    expect(nodes[1]!.orbit).toBe('outer');
    expect(nodes[1]!.angleDeg).toBeGreaterThan(180);
    expect(nodePoint('inner', 0).x).toBe(SKILLS_CENTER.x + SKILLS_ORBITS.inner.rx);
  });

  it('луч от 12 часов по часовой: углы на шкале −90…270', () => {
    expect(beamAngle(-142)).toBe(218);
    expect(beamAngle(-38)).toBe(-38);
    expect(beamAngle(270)).toBe(-90);
    expect(Object.keys(SKILL_NODES)).toHaveLength(7);
  });
});

describe('маршрут опыта и образования', () => {
  const doc = parse(renderPage(ctx()));
  const band = doc.querySelector('[data-route-band]')!;

  it('одна обёртка с #experience и #education; вехи по хронологии', () => {
    expect(band.querySelector('#experience')).not.toBeNull();
    expect(band.querySelector('#education')).not.toBeNull();
    const titles = [...band.querySelectorAll('.waypoint__title')].map((h) => h.textContent);
    expect(titles).toEqual(['Техник', 'Заведующий учебной мастерской и преподаватель', 'Петровский колледж', 'Дополнительное образование']);
    expect([...band.querySelectorAll('.waypoint__date')].map((d) => d.textContent)).toEqual(['январь 2024', 'март 2026', 'лето 2026']);
    expect([...band.querySelectorAll('.waypoint__date')].every((d) => d.getAttribute('aria-hidden') === 'true')).toBe(true);
  });

  it('«сейчас» — на карточке заведующего (текущая роль), ДПО — полая веха-ответвление', () => {
    const now = band.querySelector('[data-now]')!;
    expect(now.querySelector('.waypoint__title')!.textContent).toMatch(/Заведующий/);
    expect(now.querySelector('.waypoint__now')!.textContent).toBe('сейчас');
    const last = [...band.querySelectorAll('.waypoint')].at(-1)!;
    expect(last.hasAttribute('data-branch')).toBe(true);
    expect(last.hasAttribute('data-hollow')).toBe(true);
  });

  it('теги заведующего: «Преподаю», «Допкурсы», «Мастерская»; пункты — под «Подробнее»', () => {
    const now = band.querySelector('[data-now]')!;
    expect([...now.querySelectorAll('.route__tag-row dt')].map((d) => d.textContent)).toEqual(['Преподаю', 'Допкурсы', 'Мастерская']);
    const btn = now.querySelector('button[data-disclosure]')!;
    expect(btn.hasAttribute('hidden')).toBe(true);
    expect(now.querySelector(`#${btn.getAttribute('aria-controls')}`)!.querySelectorAll('li').length).toBe(6);
  });

  it('карточки — плашки для обхода дроном (С-ФС31)', () => {
    expect([...band.querySelectorAll('.waypoint__card')].every((c) => c.hasAttribute('data-plate'))).toBe(true);
  });

  it('без «госзакупок» и номеров законов', () => {
    expect(doc.body.textContent).not.toMatch(/госзакуп|44-ФЗ|223-ФЗ/i);
  });

  it('Catmull-Rom: путь проходит через точки, сегмент на каждый промежуток', () => {
    const r = catmullRom([{ x: 0, y: 0 }, { x: 10, y: 10 }, { x: 20, y: 0 }]);
    expect(r.segments).toHaveLength(2);
    expect(r.d.startsWith('M0 0C')).toBe(true);
    expect(r.d.endsWith('20 0')).toBe(true);
  });
});

describe('«Все проекты»: лента', () => {
  const doc = parse(renderPage(ctx({ assets: { scripts: [], styles: [], exhibits: { 'ter-1': { model: 'm.glb', temporary: true, ribbon: { src: '/r-640.webp', srcset: '/r-640.webp 640w, /r-960.webp 960w', width: 640, height: 400 } } } } })));
  const cards = [...doc.querySelectorAll('.ribbon__card')];

  it('все проекты, сначала главные; трек с клавиатурой и подписью', () => {
    expect(cards.length).toBe(real.projects.length);
    expect(cards.map((c) => c.getAttribute('data-slug'))).toEqual(ribbonOrder(real.projects).map((p) => p.slug));
    const track = doc.querySelector('[data-ribbon-track]')!;
    expect(track.getAttribute('tabindex')).toBe('0');
    expect(track.getAttribute('aria-label')).toMatch(/Все проекты/);
    expect(track.hasAttribute('data-lenis-prevent-horizontal')).toBe(true);
    expect(doc.querySelector('[data-ribbon-controls]')!.hasAttribute('hidden')).toBe(true);
  });

  it('с моделью — обложка WebP 640/960 с размерами и ссылка к 3D-секции; без модели — типографская обложка', () => {
    const ter = doc.querySelector('.ribbon__card[data-slug="ter-1"]')!;
    const img = ter.querySelector('img')!;
    expect(img.getAttribute('srcset')).toContain('960w');
    expect(img.getAttribute('width')).toBe('640');
    expect(img.getAttribute('loading')).toBe('lazy');
    expect(ter.querySelector('h4 a')!.getAttribute('href')).toBe('#project-ter-1');
    expect(ter.querySelector('.ribbon__tab')!.textContent).toBe('Модель временная');
    const cover = cards.find((c) => c.getAttribute('data-model') === '0')!;
    expect(cover.querySelector('.ribbon__figure--cover h4')).not.toBeNull();
    expect(cover.querySelector('img')).toBeNull();
  });

  it('id без повторов на главной', () => {
    const ids = [...doc.querySelectorAll('[id]')].map((e) => e.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe('контакты: каналы', () => {
  const doc = parse(renderPage(ctx()));
  const rows = [...doc.querySelectorAll('#contacts .channel')];

  it('4 канала крупными ссылками, внешние — в новой вкладке, почта с подсказкой', () => {
    expect(rows.map((r) => r.querySelector('.channel__label')!.textContent)).toEqual(['E-mail', 'Telegram', 'GitHub', 'GitFlic']);
    expect(rows[0]!.getAttribute('href')).toMatch(/^mailto:/);
    expect(rows[0]!.querySelector('[data-i18n="ui.mailtoHint"]')).not.toBeNull();
    expect(rows.slice(1).every((r) => r.getAttribute('target') === '_blank' && r.getAttribute('rel') === 'me noopener')).toBe(true);
    expect(rows.map((r) => (r as HTMLElement).style.getPropertyValue('--i'))).toEqual(['3', '2', '1', '0']);
    expect(doc.querySelector('#contacts a.channel-pdf[download]')).not.toBeNull();
  });

  it('нет телефона и места жительства', () => {
    expect(doc.querySelector('#contacts')!.textContent).not.toMatch(/\+7|963|тел\./i);
    expect(doc.querySelector('a[href^="tel:"]')).toBeNull();
  });
});

describe('дуга ленты', () => {
  it('центр — без сдвига; дальше — ниже, меньше, поворот фигуры ≤ 7,5°', () => {
    expect(ribbonArc(0)).toEqual({ y: 0, scale: 1, rotate: 0 });
    expect(ribbonArc(1).y).toBe(14);
    expect(ribbonArc(-2).y).toBe(56);
    expect(ribbonArc(5).y).toBe(126);
    expect(ribbonArc(5).rotate).toBe(7.5);
    expect(ribbonArc(-1).rotate).toBe(-2.5);
    expect(ribbonArc(2, true).y).toBe(28);
    expect(ribbonArc(3).scale).toBeCloseTo(0.73, 5);
  });
});

describe('лицензии (Л1–Л6)', () => {
  it('credits: CustomEase, ссылка на лицензию GSAP, декодер meshoptimizer; без «фотографии»', () => {
    const gsap = real.site.credits.find((c) => /GSAP/.test(c.item.en))!;
    expect(gsap.item.ru).toMatch(/CustomEase/);
    expect(gsap.url).toBe('https://gsap.com/standard-license');
    expect(real.site.credits.some((c) => /meshoptimizer/.test(c.item.en) && c.license.en === 'MIT')).toBe(true);
    expect(JSON.stringify(real.site.meta.credits) + JSON.stringify(real.site.ui.creditsIntro)).not.toMatch(/фотограф|photo/i);
    expect(real.site.ui.creditsModelText.ru).toMatch(/7 моделей проектов/);
  });

  it('страница авторов ссылается на тексты лицензий в составе сайта', () => {
    const doc = parse(renderPage(ctx({ route: 'credits' })));
    const hrefs = [...doc.querySelectorAll('.credits__files a')].map((a) => a.getAttribute('href'));
    expect(hrefs).toEqual(['/licenses/OFL-Commissioner.txt', '/licenses/OFL-PT-Mono.txt', '/licenses/third-party.md']);
  });

  it('vite: build.license и баннер уведомлений', () => {
    const cfg = readFileSync(join(process.cwd(), 'vite.config.ts'), 'utf8');
    expect(cfg).toMatch(/license: \{ fileName: 'licenses\/third-party\.md' \}/);
    expect(cfg).toMatch(/postBanner/);
  });
});

describe('фикстура: секции без новых полей', () => {
  it('рендерится без орбит-id, маркеров и тегов', () => {
    const doc = parse(renderPage(ctx({ content: sampleContent() })));
    expect(doc.getElementById('skills')).not.toBeNull();
    expect(doc.querySelector('[data-route-band] #education')).not.toBeNull();
  });
});

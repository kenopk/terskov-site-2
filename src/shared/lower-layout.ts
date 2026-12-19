/**
 * Геометрия нижних секций v4 (R41, R45): docs/design/lower-sections.md, design-tokens.json → lowerSectionsV4.
 * Общий модуль пререндера (SVG орбит, позиции бирок) и клиента (луч радара, захват узлов, лента).
 * Координаты навыков — в «коробке проектирования» 1440×900; на странице коробка масштабируется (CSS cqw),
 * шрифт бирок не масштабируется.
 */
import type { Orbit } from '../content/schema.ts';

export const SKILLS_BOX = { w: 1440, h: 900 } as const;
/** Центр орбит: 50 % / 57,8 % коробки */
export const SKILLS_CENTER = { x: 720, y: 520.2 } as const;
export const SKILLS_ORBITS: Record<Orbit, { rx: number; ry: number; lead: number }> = {
  inner: { rx: 330, ry: 124, lead: 40 },
  outer: { rx: 600, ry: 238, lead: 30 },
};
/** Дрон на станции навыков: размах 470 px на 1440 (масштаб 1,3 от покоя) */
export const SKILLS_DRONE_SPAN = 470;

export interface SkillNodeSpec {
  orbit: Orbit;
  /** 0° — вправо, по часовой (ось y вниз) */
  angleDeg: number;
  /** Бирка над узлом (up) или под ним (down) */
  tag: 'up' | 'down';
  tagX: number;
  tagW: number;
}

/** Узлы по id группы (site.json → sections.skills.groups[].id); порядок = порядок DOM (сначала внутренняя орбита). */
export const SKILL_NODES: Record<string, SkillNodeSpec> = {
  languages: { orbit: 'inner', angleDeg: -142, tag: 'up', tagX: 396, tagW: 240 },
  platforms: { orbit: 'inner', angleDeg: -38, tag: 'up', tagX: 806, tagW: 200 },
  tools: { orbit: 'inner', angleDeg: 90, tag: 'down', tagX: 556, tagW: 330 },
  pcb: { orbit: 'outer', angleDeg: -150, tag: 'up', tagX: 40, tagW: 310 },
  enclosures: { orbit: 'outer', angleDeg: -28, tag: 'up', tagX: 1056, tagW: 330 },
  assembly: { orbit: 'outer', angleDeg: 152, tag: 'down', tagX: 40, tagW: 330 },
  robots: { orbit: 'outer', angleDeg: 28, tag: 'down', tagX: 1036, tagW: 340 },
};

export interface SkillNode extends SkillNodeSpec {
  /** Индекс группы в site.json */
  group: number;
  /** Точка узла в коробке */
  x: number;
  y: number;
  /** Край бирки, к которому идёт отвес (низ у up, верх у down) */
  tagEdgeY: number;
}

export const nodePoint = (orbit: Orbit, angleDeg: number) => {
  const a = (angleDeg * Math.PI) / 180;
  const o = SKILLS_ORBITS[orbit];
  return { x: SKILLS_CENTER.x + o.rx * Math.cos(a), y: SKILLS_CENTER.y + o.ry * Math.sin(a) };
};

/**
 * Раскладка узлов для списка групп: известные id — по SKILL_NODES (в его порядке), остальные — равномерно
 * по свободным углам своей орбиты (на случай новой группы в site.json; бирка под узлом шириной 280).
 * orbit группы: явное поле, иначе — из SKILL_NODES, иначе первые три по порядку — внутренняя.
 */
export function layoutSkillNodes(groups: ReadonlyArray<{ id?: string; orbit?: Orbit }>): SkillNode[] {
  const known = Object.keys(SKILL_NODES);
  const idx = groups.map((_, i) => i);
  const rank = (i: number) => {
    const k = known.indexOf(groups[i]!.id ?? '');
    return k < 0 ? known.length + i : k;
  };
  idx.sort((a, b) => rank(a) - rank(b));
  const extras = idx.filter((i) => !SKILL_NODES[groups[i]!.id ?? '']);
  return idx.map((i) => {
    const g = groups[i]!;
    const spec = SKILL_NODES[g.id ?? ''];
    let s: SkillNodeSpec;
    if (spec) s = { ...spec, orbit: g.orbit ?? spec.orbit };
    else {
      const orbit: Orbit = g.orbit ?? (i < 3 ? 'inner' : 'outer');
      const k = extras.indexOf(i);
      const angleDeg = 180 + (k + 1) * (180 / (extras.length + 1)); // нижняя половина свободна от заголовка
      const p = nodePoint(orbit, angleDeg);
      s = { orbit, angleDeg, tag: 'down', tagX: Math.max(20, Math.min(SKILLS_BOX.w - 300, p.x - 60)), tagW: 280 };
    }
    const p = nodePoint(s.orbit, s.angleDeg);
    const lead = SKILLS_ORBITS[s.orbit].lead;
    return { ...s, group: i, x: p.x, y: p.y, tagEdgeY: s.tag === 'up' ? p.y - lead : p.y + lead };
  });
}

/** Угол узла на шкале луча радара: луч идёт от −90° (12 часов) по часовой до 270°. */
export const beamAngle = (angleDeg: number) => {
  let a = angleDeg;
  while (a < -90) a += 360;
  while (a >= 270) a -= 360;
  return a;
};

/** Эллипс как путь SVG (для прорисовки stroke-dashoffset). */
export const ellipsePath = (cx: number, cy: number, rx: number, ry: number) =>
  `M${cx - rx} ${cy}a${rx} ${ry} 0 1 0 ${2 * rx} 0a${rx} ${ry} 0 1 0 ${-2 * rx} 0`;

/** Длина эллипса (Рамануджан) — для stroke-dasharray без getTotalLength. */
export const ellipseLength = (rx: number, ry: number) => {
  const h = ((rx - ry) / (rx + ry)) ** 2;
  return Math.PI * (rx + ry) * (1 + (3 * h) / (10 + Math.sqrt(4 - 3 * h)));
};

// ---------- лента «Все проекты» ----------

export const RIBBON = {
  /** ширина карточки на десктопе, зазор */
  card: 300,
  gap: 36,
  /** дуга: сдвиг вниз min(|d|,3)²·14 px, масштаб 1 − 0,09·min(|d|,3), поворот фигуры d·2,5° (≤ 7,5°) */
  dropPx: 14,
  scaleStep: 0.09,
  rotateDeg: 2.5,
  rotateMax: 7.5,
} as const;

/** Трансформы карточки ленты по расстоянию d до центра (в шагах карточки); soft — телефон (сдвиг ×0,5). */
export function ribbonArc(d: number, soft = false) {
  const a = Math.min(Math.abs(d), 3);
  return {
    y: a * a * RIBBON.dropPx * (soft ? 0.5 : 1),
    scale: 1 - RIBBON.scaleStep * a,
    rotate: Math.max(-RIBBON.rotateMax, Math.min(RIBBON.rotateMax, d * RIBBON.rotateDeg)),
  };
}

// ---------- маршрут опыта и образования ----------

/** Точка пути в px обёртки маршрута */
export interface Pt { x: number; y: number }

/**
 * Сглаженная кривая через точки (Catmull-Rom → кубические Безье, натяжение 0,5).
 * Возвращает d пути и d каждого сегмента (для длин до вех без getTotalLength целого пути).
 */
export function catmullRom(points: readonly Pt[], tension = 0.5): { d: string; segments: string[] } {
  if (points.length < 2) return { d: '', segments: [] };
  const f = (n: number) => Math.round(n * 10) / 10;
  const segs: string[] = [];
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[Math.max(0, i - 1)]!;
    const p1 = points[i]!;
    const p2 = points[i + 1]!;
    const p3 = points[Math.min(points.length - 1, i + 2)]!;
    const k = tension / 3 * 2;
    const c1 = { x: p1.x + (p2.x - p0.x) * k / 2, y: p1.y + (p2.y - p0.y) * k / 2 };
    const c2 = { x: p2.x - (p3.x - p1.x) * k / 2, y: p2.y - (p3.y - p1.y) * k / 2 };
    segs.push(`M${f(p1.x)} ${f(p1.y)}C${f(c1.x)} ${f(c1.y)} ${f(c2.x)} ${f(c2.y)} ${f(p2.x)} ${f(p2.y)}`);
  }
  const d = segs.map((s, i) => (i === 0 ? s : s.replace(/^M[^C]+/, ''))).join('');
  return { d, segments: segs };
}

/**
 * Раскладка секций главной (R9, UX scroll-scenario-v2 разд. 4): сторона текста
 * и сторона дрона. Общий модуль для пререндера и клиента (направление «потока»
 * текста = направление перелёта дрона, motion text.flowIn).
 */
import type { SectionId } from '../content/schema.ts';

export type TextSide = 'left' | 'right' | 'center' | 'wide';

export interface SectionLayout {
  /** Где плашка с текстом */
  text: TextSide;
  /** Где дрон по горизонтали: −1 слева, 0 центр, +1 справа */
  droneX: -1 | 0 | 1;
}

export const SECTION_LAYOUT: Record<SectionId, SectionLayout> = {
  // v3.2: спавн — дрон на площадке по центру, имя и дата рождения слева
  hero: { text: 'left', droneX: 0 },
  fact70: { text: 'left', droneX: 1 },
  projects: { text: 'wide', droneX: 1 },
  // R45: навыки — дрон в центре орбит (исключение из чередования R9, как у героя и контактов); заголовок слева сверху
  skills: { text: 'left', droneX: 0 },
  experience: { text: 'left', droneX: 1 },
  education: { text: 'right', droneX: -1 },
  contacts: { text: 'center', droneX: 0 },
};

/** Секции, которые попадают в навигацию шапки (по их заголовкам). */
/** v3.2: сверху вниз, как на экране — контакты наверху, к спавну внизу ведёт прокрутка. */
export const NAV_SECTIONS = ['contacts', 'projects', 'experience', 'education'] as const satisfies readonly SectionId[];

/**
 * Направление «потока» при входе в секцию: куда летел дрон из предыдущей секции.
 * +1 — вправо, −1 — влево; без перелёта по горизонтали — +1 (по направлению чтения).
 */
export function flowDir(order: readonly SectionId[], id: SectionId): 1 | -1 {
  const i = order.indexOf(id);
  if (i <= 0) return 1;
  const d = SECTION_LAYOUT[id].droneX - SECTION_LAYOUT[order[i - 1]!].droneX;
  return d < 0 ? -1 : 1;
}

/**
 * Витрина проектов (R33/R35, раунд 1; раунд 2 — N2): токены высоты секции-«пина» и перекрытия соседних секций.
 * Единственный источник: пререндер кладёт их CSS-переменными на .showcase__list, CSS выбирает набор
 * по SHOWCASE_WIDE_QUERY (тот же текст стоит в src/styles/main.css — сверяет tests/showcase-layout.test.ts).
 *  - wide (широкое окно в альбомной ориентации): модель сбоку 45–55 % ширины, плашка ≤ 30 %;
 *    следующая секция наезжает на предыдущую на overlapSvh ≈ 300 px (раунд 2, АД п. 1: было 63 svh ≈ 565 px —
 *    на стыке в кадре были две модели и две плашки). Пин (height − 100) остаётся 80 svh — хореография сцены та же;
 *    плашка следующего проекта въезжает только после ухода предыдущей (src/client/showcase.ts → plateFocus);
 *  - stacked (телефон, планшет в портрете): модель сверху на всю ширину, плашка снизу, без перекрытия.
 */
export const SHOWCASE_WIDE_QUERY = '(min-width: 768px) and (orientation: landscape)';
export const SHOWCASE_LAYOUT = {
  wide: { heightSvh: 180, overlapSvh: 33 },
  stacked: { heightSvh: 117, overlapSvh: 0 },
} as const;
/**
 * Наезд блока «Все проекты» на последнюю секцию витрины (wide), svh.
 * С-ФС19 (раунд 2, кадр s8700): 24 → 0 — блок въезжает после пина последнего проекта, пока модель
 * последнего гаснет (сцена гасит её за 0,3 экрана после пина), а не поверх ещё стоящей модели.
 */
export const SHOWCASE_INDEX_OVERLAP_SVH = 0;

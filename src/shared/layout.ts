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
  hero: { text: 'left', droneX: 0 },
  fact70: { text: 'left', droneX: 1 },
  projects: { text: 'wide', droneX: 1 },
  skills: { text: 'right', droneX: -1 },
  experience: { text: 'left', droneX: 1 },
  education: { text: 'right', droneX: -1 },
  contacts: { text: 'center', droneX: 0 },
};

/** Секции, которые попадают в навигацию шапки (по их заголовкам). */
export const NAV_SECTIONS = ['projects', 'skills', 'experience', 'education', 'contacts'] as const satisfies readonly SectionId[];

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
 * Витрина проектов (R33/R35, раунд 1): токены высоты секции-«пина» и перекрытия соседних секций.
 * Единственный источник: пререндер кладёт их CSS-переменными на .showcase__list, CSS выбирает набор
 * по SHOWCASE_WIDE_QUERY (тот же текст стоит в src/styles/main.css — сверяет tests/showcase-layout.test.ts).
 *  - wide (широкое окно в альбомной ориентации): модель сбоку 45–55 % ширины, плашка ≤ 30 %;
 *    следующая секция наезжает на предыдущую на overlapSvh — плашка следующего проекта въезжает снизу,
 *    пока предыдущий ещё закреплён (на экране всегда смысловой элемент, нет «проплешин» R23);
 *  - stacked (телефон, планшет в портрете): модель сверху на всю ширину, плашка снизу, без перекрытия.
 * Шаг между проектами (height − overlap) = 117 svh — на 35 % короче прежних 180 (R33 «пин ≈ −35 %»).
 */
export const SHOWCASE_WIDE_QUERY = '(min-width: 768px) and (orientation: landscape)';
export const SHOWCASE_LAYOUT = {
  wide: { heightSvh: 180, overlapSvh: 63 },
  stacked: { heightSvh: 117, overlapSvh: 0 },
} as const;
/** Наезд блока «Все проекты» на последнюю секцию витрины (wide), svh */
export const SHOWCASE_INDEX_OVERLAP_SVH = 24;

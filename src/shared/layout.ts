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
  // R45: навыки — дрон в центре орбит (исключение из чередования R9, как у героя и контактов); заголовок слева сверху
  skills: { text: 'left', droneX: 0 },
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

/**
 * Стрелки ↗ ↓ ↑ — inline-SVG: в Commissioner этих глифов нет (концепт v3, V3-2).
 * Штрих 1,5 px currentColor, квадрат ≈ 0,62em, концы square, aria-hidden.
 */
const PATHS = {
  ne: 'M2.2 7.8 7.8 2.2M3.4 2.2h4.4v4.4',
  down: 'M5 1.2v7.6M1.9 5.7 5 8.8l3.1-3.1',
  up: 'M5 8.8V1.2M1.9 4.3 5 1.2l3.1 3.1',
} as const;

export type ArrowName = keyof typeof PATHS;

export const arrow = (name: ArrowName, cls = '') =>
  `<svg class="arrow arrow--${name}${cls ? ` ${cls}` : ''}" viewBox="0 0 10 10" aria-hidden="true" focusable="false"><path d="${PATHS[name]}"/></svg>`;

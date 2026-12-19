/**
 * Кривые движения из motion-tokens.json → curves.*.gsapPath (motion-дизайнер).
 * Регистрируются в GSAP по имени: в твинах пишем ease: 'gust'. Сверку с токенами
 * делает тест tests/motion-tokens.test.ts (копия здесь, чтобы не тащить в бандл весь JSON 78 КБ).
 */
export const CURVES = {
  enter: 'M0,0 C0.16,0.84 0.24,1 1,1',
  exit: 'M0,0 C0.46,0 0.78,0.46 1,1',
  traverse: 'M0,0 C0.58,0.04 0.3,1 1,1',
  settle: 'M0,0 C0.1,0.42 0.38,1.02 0.64,1.02 C0.76,1.02 0.86,1 1,1',
  daylight: 'M0,0 C0.3,0.1 0.35,1 1,1',
  snap: 'M0,0 C0.1,0.9 0.2,1 1,1',
  release: 'M0,0 C0.32,0 0.12,1 1,1',
  approach: 'M0,0 C0.1333,0.2667 0.2667,0.5488 0.4,0.7088 C0.5000,0.8288 0.6000,0.8649 0.7,0.9099 C0.8000,0.9549 0.9000,1.0000 1,1.0000',
  retreat: 'M0,0 C0.3,0 0.36,0.9 0.62,1.008 C0.76,1.014 0.86,1 1,1',
  gust: 'M0,0 C0.05,0.7 0.1,1 1,1',
} as const;

export type CurveName = keyof typeof CURVES;

/** Числа из motion-tokens (секунды), которые нужны странице. */
export const M = {
  flow: 0.6,
  micro: 0.24,
  short: 0.36,
  hoverOut: 0.48,
  long: 1.08,
  xlong: 1.44,
  words: { each: 0.03, max: 0.3, x: 0.6, skew: 10 },
  lines: { each: 0.05, max: 0.3, x: 24 },
  items: { each: 0.06, max: 0.36, x: 32 },
  rows: { each: 0.05, max: 0.4, x: 24 },
  lang: { outEach: 0.012, outMax: 0.1, inEach: 0.018, inMax: 0.18, swapAt: 0.36, in: 0.48 },
  preloader: {
    firstLineDelay: 0.12, charInterval: 0.008, burstLineInterval: 0.04, minVisible: 1.2, maxUntilHandover: 3.2,
    repeatMax: 0.5, reducedMax: 1.2, hold: 0.24, foldEach: 0.03, foldMax: 0.33, skipFlush: 0.12,
  },
  lenis: { lerp: 0.09, anchorDuration: 1.2 },
} as const;

/** Шаг очереди с пределом общей задержки (stagger.*.maxTotal). */
export const stagger = (each: number, max: number, n: number) => (n > 1 ? Math.min(each, max / (n - 1)) : 0);

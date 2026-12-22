/**
 * «Взлёт» по прокрутке (концепт v3.1 §7, design-tokens-v3.json → motion.altitudeKeys): прокрутка вниз — камера в окне
 * «Вид А» поднимается. Страница считает прогресс полёта 0…1 так, чтобы каждый лист попадал ровно в свой отрезок ключей,
 * какой бы высоты он ни был: лист i начинается, когда его верх доходит до низа шапки.
 * Общий модуль для клиента (прогресс для сцены, подпись высоты) и тестов.
 */
export const SHEET_IDS = ['hero', 'education', 'experience', 'projects', 'contacts'] as const;
export type SheetId = (typeof SHEET_IDS)[number];

export interface FlightKey { sheet: SheetId; from: number; to: number; altFrom: number; altTo: number }

/** Ключи высоты: hero = «Кто», contacts = подвал */
export const FLIGHT_KEYS: readonly FlightKey[] = [
  { sheet: 'hero', from: 0, to: 0.18, altFrom: 2, altTo: 40 },
  { sheet: 'education', from: 0.18, to: 0.48, altFrom: 40, altTo: 280 },
  { sheet: 'experience', from: 0.48, to: 0.64, altFrom: 280, altTo: 750 },
  { sheet: 'projects', from: 0.64, to: 0.9, altFrom: 750, altTo: 1500 },
  { sheet: 'contacts', from: 0.9, to: 1, altFrom: 1500, altTo: 2000 },
];

/** Высота камеры до взлёта (лоадер), м */
export const ALT_ON_PAD = 1.6;

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
export const easeInOutCubic = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

export interface FlightState {
  /** Прогресс полёта 0…1 (отрезки FLIGHT_KEYS) */
  progress: number;
  /** Индекс текущего листа в SHEET_IDS */
  index: number;
  /** Доля пройденного текущего листа 0…1 */
  p: number;
}

/**
 * starts — прокрутка (px), при которой начинается каждый лист (по порядку SHEET_IDS), limit — максимальная прокрутка.
 * Начала зажимаются в [0; limit] и делаются неубывающими; лист нулевой длины проходится мгновенно.
 */
export function flightAt(y: number, starts: readonly number[], limit: number): FlightState {
  const n = FLIGHT_KEYS.length;
  const s: number[] = [];
  for (let i = 0; i < n; i++) s.push(Math.min(limit, Math.max(i ? s[i - 1]! : 0, i === 0 ? 0 : starts[i] ?? limit)));
  const yy = Math.min(limit, Math.max(0, y));
  let index = 0;
  for (let i = n - 1; i >= 0; i--) {
    if (yy >= s[i]! && (i === n - 1 || s[i + 1]! > s[i]!)) { index = i; break; }
  }
  const end = index === n - 1 ? limit : s[index + 1]!;
  const len = end - s[index]!;
  const p = len > 0 ? clamp01((yy - s[index]!) / len) : 1;
  const k = FLIGHT_KEYS[index]!;
  return { progress: limit > 0 ? k.from + (k.to - k.from) * p : 0, index, p: limit > 0 ? p : 0 };
}

/** Высота камеры, м, по прогрессу полёта (easeInOutCubic внутри отрезка). */
export function altitudeAt(progress: number): number {
  const t = clamp01(progress);
  for (const k of FLIGHT_KEYS) {
    if (t <= k.to) return k.altFrom + (k.altTo - k.altFrom) * easeInOutCubic((t - k.from) / (k.to - k.from));
  }
  return FLIGHT_KEYS[FLIGHT_KEYS.length - 1]!.altTo;
}

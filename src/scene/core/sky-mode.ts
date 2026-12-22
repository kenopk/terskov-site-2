/**
 * Палитра окна «Вид А» по времени суток (концепт v3 §5.1/§5.3, v3.1 §4.4). Режим выбирает страница до первого кадра:
 * атрибут `data-sky` на <html> = day | twilight-am | twilight-pm | night (v3 §5.1); запасные имена — классы
 * `theme-day | theme-twilight | theme-night` (вёрстка v3.1, src/shared/theme.ts), `sky-<режим>` или `is-<режим>`
 * (day, dawn, twilight, dusk, night). «twilight» без уточнения — утро до полудня, вечер после.
 * Нет ни того, ни другого — режим по местным часам устройства (таблица сезонов v3 §5.1). Чистая логика.
 */

export const SKY_MODES = ['day', 'twilight-am', 'twilight-pm', 'night'] as const;
export type SkyMode = (typeof SKY_MODES)[number];

type RGB = [number, number, number];

export interface ViewPalette {
  /** небо: зенит и горизонт (sRGB 0…1) */
  zenith: RGB;
  horizon: RGB;
  /** дымка у земли (воздушная перспектива) */
  haze: RGB;
  /** трава, вторая трава (скошенная), поля (4 оттенка), бетон, асфальт, разметка */
  grass: RGB;
  grass2: RGB;
  fields: [RGB, RGB, RGB, RGB];
  concrete: RGB;
  asphalt: RGB;
  marking: RGB;
  /** облака: освещённый верх, тень, низ */
  cloudLit: RGB;
  cloudShade: RGB;
  cloudBase: RGB;
  /** светило: направление (азимут от взгляда при загрузке, градусы; влево —) и высота, цвет диска, сила света на дрон */
  sunAzDeg: number;
  sunElDeg: number;
  sunColor: RGB;
  sunIntensity: number;
  /** 1 — диск солнца, 0 — луна (ночью) */
  sunDisc: number;
  /** окружение (заполняющий свет дрона и моделей) */
  ambient: number;
  /** контровой холодный свет (ночью — дрон читаем на тёмном небе) */
  rim: number;
  rimColor: RGB;
  /** звёзды 0…1 */
  stars: number;
  /** навигационные огни дрона 0…1 и огни площадки/дороги */
  navLights: number;
  /** плотность дымки у земли, 1/м */
  hazeDensity: number;
  /** экспозиция тонмаппинга */
  exposure: number;
  /** цвет выносок сцены (CSS) — ink листа (v3.1 §4.4) */
  ink: string;
}

const hex = (h: string): RGB => {
  const n = parseInt(h.replace('#', ''), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
};

const DAY: ViewPalette = {
  zenith: hex('#2A7DEE'),
  horizon: hex('#DBF0FF'),
  haze: hex('#C9DCEB'),
  grass: hex('#5E7F3A'),
  grass2: hex('#77954A'),
  fields: [hex('#6F8B3E'), hex('#A79A55'), hex('#4F6E34'), hex('#8C9A4C')],
  concrete: hex('#A9A9A2'),
  asphalt: hex('#4A4D50'),
  marking: hex('#F2F1EA'),
  cloudLit: hex('#FFFFFF'),
  cloudShade: hex('#AFC6EC'),
  cloudBase: hex('#8CAAE4'),
  sunAzDeg: -18,
  sunElDeg: 24,
  sunColor: hex('#FFF4DF'),
  sunIntensity: 2.8,
  sunDisc: 1,
  ambient: 1,
  rim: 0,
  rimColor: hex('#BFD3FF'),
  stars: 0,
  navLights: 0.35,
  hazeDensity: 0.00011,
  exposure: 1.05,
  ink: '#1D2428',
};

const TWILIGHT_PM: ViewPalette = {
  zenith: hex('#1B2A6B'),
  horizon: hex('#FFAE68'),
  haze: hex('#C99A8A'),
  grass: hex('#3E5233'),
  grass2: hex('#4A5E3A'),
  fields: [hex('#4C5B34'), hex('#73654A'), hex('#3A4A2E'), hex('#5E6240')],
  concrete: hex('#8C8682'),
  asphalt: hex('#3A3B40'),
  marking: hex('#E8DED2'),
  cloudLit: hex('#FFD6B6'),
  cloudShade: hex('#9E92CC'),
  cloudBase: hex('#6F73BE'),
  sunAzDeg: -24,
  sunElDeg: 3,
  sunColor: hex('#FFB27A'),
  sunIntensity: 2.3,
  sunDisc: 1,
  ambient: 0.85,
  rim: 0.35,
  rimColor: hex('#FFC79A'),
  stars: 0.3,
  navLights: 0.8,
  hazeDensity: 0.00014,
  exposure: 1.1,
  ink: '#172127',
};

const TWILIGHT_AM: ViewPalette = {
  ...TWILIGHT_PM,
  horizon: hex('#F5C9BE'),
  haze: hex('#C9A9B2'),
  sunColor: hex('#FFC9A8'),
  rimColor: hex('#FFD3C0'),
};

const NIGHT: ViewPalette = {
  zenith: hex('#050A1C'),
  horizon: hex('#22335E'),
  haze: hex('#1A2747'),
  grass: hex('#16211B'),
  grass2: hex('#1B271F'),
  fields: [hex('#18241C'), hex('#222620'), hex('#141F18'), hex('#1D241C')],
  concrete: hex('#3A4048'),
  asphalt: hex('#1C2026'),
  marking: hex('#9FB0C8'),
  cloudLit: hex('#8FA3C8'),
  cloudShade: hex('#1A2546'),
  cloudBase: hex('#0A1230'),
  sunAzDeg: -15,
  sunElDeg: 22,
  sunColor: hex('#E8EEFF'),
  sunIntensity: 0.9,
  sunDisc: 0,
  ambient: 0.5,
  rim: 1,
  rimColor: hex('#9FB8FF'),
  stars: 0.9,
  navLights: 1,
  hazeDensity: 0.00016,
  exposure: 1.25,
  ink: '#E4EDF5',
};

export const PALETTES: Record<SkyMode, ViewPalette> = { day: DAY, 'twilight-am': TWILIGHT_AM, 'twilight-pm': TWILIGHT_PM, night: NIGHT };

const ALIASES: Record<string, SkyMode> = {
  day: 'day',
  dawn: 'twilight-am',
  morning: 'twilight-am',
  'twilight-am': 'twilight-am',
  twilight: 'twilight-pm', // уточняется по часам в readSkyMode
  dusk: 'twilight-pm',
  evening: 'twilight-pm',
  'twilight-pm': 'twilight-pm',
  night: 'night',
};

/** Режим по местному времени (таблица сезонов v3 §5.1, широты 50–60° с. ш.). */
export function skyModeByClock(d: Date): SkyMode {
  const m = d.getMonth();
  const h = d.getHours() + d.getMinutes() / 60;
  // [утро, день, вечер, ночь]
  const w: [number, number, number, number] = m >= 10 || m <= 1 ? [8, 9, 16, 17.5] : m >= 4 && m <= 7 ? [4.5, 5.5, 20.5, 22] : [6, 7, 18, 19.5];
  if (h >= w[0] && h < w[1]) return 'twilight-am';
  if (h >= w[1] && h < w[2]) return 'day';
  if (h >= w[2] && h < w[3]) return 'twilight-pm';
  return 'night';
}

/** Режим со страницы: data-sky, затем классы, затем часы. */
export function readSkyMode(el: { getAttribute(n: string): string | null; classList: { contains(c: string): boolean } } | null, now: Date = new Date()): SkyMode {
  const pick = (name: string): SkyMode => (name === 'twilight' ? (now.getHours() < 12 ? 'twilight-am' : 'twilight-pm') : ALIASES[name]!);
  if (el) {
    const a = el.getAttribute('data-sky')?.trim().toLowerCase();
    if (a && ALIASES[a]) return pick(a);
    for (const name of Object.keys(ALIASES)) {
      if (el.classList.contains(`theme-${name}`) || el.classList.contains(`sky-${name}`) || el.classList.contains(`is-${name}`)) return pick(name);
    }
  }
  return skyModeByClock(now);
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const lerp3 = (a: RGB, b: RGB, t: number): RGB => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];

/** Плавный переход палитр (цвета — по sRGB, достаточно для 1–20 с перехода). */
export function mixPalette(a: ViewPalette, b: ViewPalette, t: number): ViewPalette {
  if (t <= 0) return a;
  if (t >= 1) return b;
  const out = { ...a } as ViewPalette;
  for (const k of Object.keys(a) as Array<keyof ViewPalette>) {
    const va = a[k];
    const vb = b[k];
    if (typeof va === 'number' && typeof vb === 'number') (out as unknown as Record<string, unknown>)[k] = lerp(va, vb, t);
    else if (Array.isArray(va) && Array.isArray(vb) && typeof va[0] === 'number') (out as unknown as Record<string, unknown>)[k] = lerp3(va as RGB, vb as RGB, t);
    else if (Array.isArray(va) && Array.isArray(vb)) (out as unknown as Record<string, unknown>)[k] = (va as RGB[]).map((c, i) => lerp3(c, (vb as RGB[])[i]!, t));
    else (out as unknown as Record<string, unknown>)[k] = t < 0.5 ? va : vb;
  }
  return out;
}

/** Длительность перехода, с: атрибут data-sky-transition на <html> (страница ставит 20 для смены по часам), иначе 1,2. */
export function transitionSeconds(el: { getAttribute(n: string): string | null } | null): number {
  const raw = el?.getAttribute('data-sky-transition');
  const v = raw == null || raw.trim() === '' ? NaN : Number(raw);
  return Number.isFinite(v) && v >= 0 && v <= 60 ? v : 1.2;
}

/**
 * Время суток по секциям — «один день лётных испытаний»: рассвет у имени → утро → полдень → после
 * полудня → золотой час → закат у контактов. Палитра интерфейса не меняется (R21), меняется только небо
 * и свет на дрон. Солнце всегда слева (направление света на дрон постоянное по стороне).
 *
 * Цвета — sRGB hex (как в design-tokens). Чтобы сменить время суток или цвета — правьте этот файл:
 * его же читает CPU-рендер запасного кадра (scripts/scene/render-fallback.mjs), картинки совпадут.
 * Файл только с «стираемым» TypeScript — Node запускает его без сборки.
 */

export interface SkyPreset {
  /** азимут солнца, ° от направления взгляда (−Z); минус — влево */
  sunAzDeg: number;
  /** высота солнца над горизонтом, ° */
  sunElDeg: number;
  zenith: string;
  sky: string;
  horizon: string;
  /** горизонт в стороне солнца */
  horizonSun: string;
  sunGlow: string;
  sunDisc: string;
  cloudLit: string;
  cloudShade: string;
  /** просветы между облаками, низ моря облаков */
  cloudDeep: string;
  /** яркость ореола солнца */
  sunIntensity: number;
  /** покрытие облаками 0…1 */
  cover: number;
  /** перистые 0…1 */
  cirrus: number;
  /** звёзды 0…1 */
  stars: number;
  /** свет на дрон: множитель солнца и окружения */
  droneSun: number;
  droneAmbient: number;
}

export const SKY_PRESETS: Record<string, SkyPreset> = {
  // рассвет: тёплый ореол слева у горизонта, высокое небо ещё насыщенно-синее, едва видны звёзды вверху
  hero: {
    sunAzDeg: -31, sunElDeg: 2.5,
    zenith: '#3574E0', sky: '#74ADF3', horizon: '#CDE0F9', horizonSun: '#FFBC8E',
    sunGlow: '#FF9558', sunDisc: '#FFF3E6',
    cloudLit: '#FFF1E3', cloudShade: '#8EA3DE', cloudDeep: '#6D86D3',
    sunIntensity: 1.0, cover: 0.64, cirrus: 0.75, stars: 0.45, droneSun: 2.6, droneAmbient: 0.9,
  },
  fact70: {
    sunAzDeg: -30, sunElDeg: 5,
    zenith: '#3479E6', sky: '#74B3F6', horizon: '#D2E7FB', horizonSun: '#FFDDB2',
    sunGlow: '#FFBB78', sunDisc: '#FFF8EA',
    cloudLit: '#FFF4E6', cloudShade: '#A3B7E6', cloudDeep: '#8099DC',
    sunIntensity: 0.95, cover: 0.52, cirrus: 0.65, stars: 0.2, droneSun: 2.8, droneAmbient: 0.95,
  },
  // утро: больше неба и голубизны — плотная секция проектов
  projects: {
    sunAzDeg: -34, sunElDeg: 10,
    zenith: '#2F7AEA', sky: '#6CB4F8', horizon: '#D7EDFD', horizonSun: '#FFE7C6',
    sunGlow: '#FFD29A', sunDisc: '#FFFBF2',
    cloudLit: '#FFFAF2', cloudShade: '#A9C0EA', cloudDeep: '#86A3E0',
    sunIntensity: 0.85, cover: 0.55, cirrus: 0.5, stars: 0, droneSun: 3.0, droneAmbient: 1.0,
  },
  // полдень: чистый циан-синий, белые облака
  skills: {
    sunAzDeg: -40, sunElDeg: 18,
    zenith: '#2A7DEE', sky: '#65B7FA', horizon: '#DBF0FF', horizonSun: '#F7F1E4',
    sunGlow: '#FFE7BF', sunDisc: '#FFFFFF',
    cloudLit: '#FFFFFF', cloudShade: '#AFC6EC', cloudDeep: '#8CAAE4',
    sunIntensity: 0.75, cover: 0.58, cirrus: 0.4, stars: 0, droneSun: 3.2, droneAmbient: 1.05,
  },
  experience: {
    sunAzDeg: -38, sunElDeg: 13,
    zenith: '#2C79E8', sky: '#6AB2F6', horizon: '#DDEDFC', horizonSun: '#FBE6C8',
    sunGlow: '#FFD49C', sunDisc: '#FFFBF0',
    cloudLit: '#FFF8EC', cloudShade: '#ACC0E8', cloudDeep: '#879FDE',
    sunIntensity: 0.85, cover: 0.55, cirrus: 0.55, stars: 0, droneSun: 3.0, droneAmbient: 1.0,
  },
  // золотой час
  education: {
    sunAzDeg: -33, sunElDeg: 6,
    zenith: '#3470DC', sky: '#7EA9EE', horizon: '#F0DCD2', horizonSun: '#FFC787',
    sunGlow: '#FFA75A', sunDisc: '#FFF0D8',
    cloudLit: '#FFE6C8', cloudShade: '#A5A9DC', cloudDeep: '#8188CF',
    sunIntensity: 1.05, cover: 0.52, cirrus: 0.7, stars: 0.05, droneSun: 2.7, droneAmbient: 0.9,
  },
  // закат у контактов: розово-оранжевый горизонт, вверху проступают звёзды
  contacts: {
    sunAzDeg: -29, sunElDeg: 1.5,
    zenith: '#3460CC', sky: '#8A9DE8', horizon: '#F5C9BE', horizonSun: '#FFAE68',
    sunGlow: '#FF8C45', sunDisc: '#FFE7C6',
    cloudLit: '#FFD6B6', cloudShade: '#9E92CC', cloudDeep: '#6F73BE',
    sunIntensity: 1.15, cover: 0.48, cirrus: 0.8, stars: 0.4, droneSun: 2.3, droneAmbient: 0.85,
  },
};

export const DEFAULT_PRESET = 'hero';

/** Геометрия неба, общая для GPU и CPU. */
export const SKY_GEOMETRY = {
  /** наклон «камеры неба» вверх относительно камеры сцены, ° — ставит горизонт на ≈60 % высоты кадра */
  pitchUpDeg: 3.6,
  /** плита облаков под камерой: верх и низ (ед. неба вниз от камеры) */
  slabTop: 0.9,
  slabBottom: 1.6,
  /** нижняя подстилка */
  deck: 2.3,
  /** масштаб узора облаков */
  cloudScale: 0.5,
  /** мягкость края облака (ед. высоты) */
  soft: 0.2,
  /** плотность облака (закон Бугера: непрозрачность шага = 1 − e^(−плотность·σ·шаг)) */
  sigma: 5,
  /** шагов марша */
  steps: 32,
  /** туман по дальности */
  fogK: 0.045,
  /** дальность, дальше которой облака сливаются с дымкой */
  tMax: 70,
  /** высота плоскости перистых */
  cirrusHeight: 9,
  /** вертикальный угол обзора камеры сцены */
  vfovDeg: 35,
};

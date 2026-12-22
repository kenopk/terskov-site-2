/**
 * Небо по секциям (v3.2 «взлёт»): страница читается снизу вверх — светлое утро у спавна, выше — глубже
 * синий, у контактов наверху почти стратосфера со звёздами. Палитра интерфейса не меняется (R21), меняется только небо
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
  // v3.2 «взлёт»: чем выше по странице, тем выше дрон и темнее небо. Спавн — светлое утро у кромки облаков
  hero: {
    sunAzDeg: -36, sunElDeg: 12,
    zenith: '#2A7DEE', sky: '#65B7FA', horizon: '#DBF0FF', horizonSun: '#FBE6C8',
    sunGlow: '#FFDDA8', sunDisc: '#FFFFFF',
    cloudLit: '#FFFFFF', cloudShade: '#AFC6EC', cloudDeep: '#8CAAE4',
    sunIntensity: 0.8, cover: 0.62, cirrus: 0.4, stars: 0, droneSun: 3.2, droneAmbient: 1.05,
  },
  education: {
    sunAzDeg: -38, sunElDeg: 13,
    zenith: '#2C79E8', sky: '#6AB2F6', horizon: '#DDEDFC', horizonSun: '#FBE6C8',
    sunGlow: '#FFD49C', sunDisc: '#FFFBF0',
    cloudLit: '#FFF8EC', cloudShade: '#ACC0E8', cloudDeep: '#879FDE',
    sunIntensity: 0.85, cover: 0.55, cirrus: 0.55, stars: 0, droneSun: 3.0, droneAmbient: 1.0,
  },
  skills: {
    sunAzDeg: -34, sunElDeg: 10,
    zenith: '#2970E0', sky: '#62A8F2', horizon: '#D7EAFB', horizonSun: '#FFE7C6',
    sunGlow: '#FFD29A', sunDisc: '#FFFBF2',
    cloudLit: '#FFFAF2', cloudShade: '#A9C0EA', cloudDeep: '#86A3E0',
    sunIntensity: 0.85, cover: 0.55, cirrus: 0.5, stars: 0, droneSun: 3.0, droneAmbient: 1.0,
  },
  experience: {
    sunAzDeg: -34, sunElDeg: 10,
    zenith: '#2970E0', sky: '#62A8F2', horizon: '#D7EAFB', horizonSun: '#FFE7C6',
    sunGlow: '#FFD29A', sunDisc: '#FFFBF2',
    cloudLit: '#FFFAF2', cloudShade: '#A9C0EA', cloudDeep: '#86A3E0',
    sunIntensity: 0.85, cover: 0.55, cirrus: 0.5, stars: 0.05, droneSun: 3.0, droneAmbient: 1.0,
  },
  fact70: {
    sunAzDeg: -31, sunElDeg: 7,
    zenith: '#2457C8', sky: '#5C93E6', horizon: '#CFE2F8', horizonSun: '#FFD9AE',
    sunGlow: '#FFBB78', sunDisc: '#FFF8EA',
    cloudLit: '#FFF4E6', cloudShade: '#A3B2E2', cloudDeep: '#7F94D8',
    sunIntensity: 0.95, cover: 0.5, cirrus: 0.65, stars: 0.2, droneSun: 2.8, droneAmbient: 0.95,
  },
  // проекты: высоко, небо глубже, проступают первые звёзды
  projects: {
    sunAzDeg: -31, sunElDeg: 7,
    zenith: '#2457C8', sky: '#5C93E6', horizon: '#CFE2F8', horizonSun: '#FFD9AE',
    sunGlow: '#FFBB78', sunDisc: '#FFF8EA',
    cloudLit: '#FFF4E6', cloudShade: '#A3B2E2', cloudDeep: '#7F94D8',
    sunIntensity: 0.95, cover: 0.5, cirrus: 0.65, stars: 0.2, droneSun: 2.8, droneAmbient: 0.95,
  },
  // самый верх — контакты: почти стратосфера, тёмный зенит и звёзды, тёплая полоса у горизонта
  contacts: {
    sunAzDeg: -29, sunElDeg: 2,
    zenith: '#16286E', sky: '#3C5DBE', horizon: '#C9C4E6', horizonSun: '#FFB476',
    sunGlow: '#FF9450', sunDisc: '#FFE7C6',
    cloudLit: '#FFE2C8', cloudShade: '#8D8CC4', cloudDeep: '#5E64AE',
    sunIntensity: 1.0, cover: 0.46, cirrus: 0.8, stars: 0.85, droneSun: 2.4, droneAmbient: 0.8,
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

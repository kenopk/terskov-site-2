/**
 * Палитра листа по местному времени устройства (концепт v3 §5.1, v3.1 §4.4): день — «бумага», сумерки — «калька»,
 * ночь — «синька». Без геолокации; prefers-color-scheme не учитывается (ТЗ v3 п. 4: «зависит от времени суток»).
 * themeAt встраивается в ранний скрипт <head> через toString(): тело — простой ES5 без внешних ссылок.
 */
export type Theme = 'day' | 'twilight' | 'night';
export type ThemeMode = 'auto' | Theme;

export const THEMES: readonly Theme[] = ['day', 'twilight', 'night'];
export const THEME_MODES: readonly ThemeMode[] = ['auto', 'day', 'twilight', 'night'];
export const THEME_STORAGE_KEY = 'theme.mode';
/** Как часто перепроверять время суток во время визита, мс (раз в 10 минут) */
export const THEME_RECHECK_MS = 10 * 60 * 1000;

/**
 * Окна сумерек по сезонам для 50–60° с. ш. (минуты от полуночи): [утро от, день от, вечер от, ночь от].
 * ноя–фев 08:00 / 09:00 / 16:00 / 17:30; мар–апр и сен–окт 06:00 / 07:00 / 18:00 / 19:30; май–авг 04:30 / 05:30 / 20:30 / 22:00.
 */
export function themeAt(month: number, minutes: number): 'day' | 'twilight' | 'night' {
  var summer = month >= 4 && month <= 7;
  var winter = month === 10 || month === 11 || month <= 1;
  var dawn = summer ? 270 : winter ? 480 : 360;
  var day = summer ? 330 : winter ? 540 : 420;
  var dusk = summer ? 1230 : winter ? 960 : 1080;
  var night = summer ? 1320 : winter ? 1050 : 1170;
  if (minutes < dawn || minutes >= night) return 'night';
  if (minutes < day || minutes >= dusk) return 'twilight';
  return 'day';
}

export const themeOf = (d: Date): Theme => themeAt(d.getMonth(), d.getHours() * 60 + d.getMinutes());

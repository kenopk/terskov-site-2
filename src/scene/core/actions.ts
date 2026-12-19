/**
 * «Действие устройства» в витрине (R36): после разнесённого вида и сборки устройство «оживает» —
 * палец касается датчика → световод загорается голубым → светодиод замка зелёный → палец уходит;
 * карта подлетает к антенне → светодиод зелёный → качалка сервопривода поворачивается на 90° → всё возвращается;
 * кнопка нажимается → на OLED бежит синусоида.
 * Запуск — по прокрутке (порог в пине), проигрывание — по времени (как в сценарии 3D, extras.demo), назад —
 * быстрее (0,8 с): действие видно целиком при любой скорости прокрутки.
 *
 * Договор с 3D (docs/3d/projects.md, «Действие»): у узла extras.action —
 *   approach { target [x,y,z] (корень = родитель, ед. модели), from (= translation), hidden, fitExclude };
 *   rotate { axis (оси узла), angle° }; press { axis, depth (ед. модели) }.
 * Свечение — материалы по имени: emissiveFactor — цвет, extras.glow = { color, intensity } — интенсивность в действии.
 * Нет узла или материала — дорожка пропускается без ошибок. Чистая логика (tests/scene/actions.test.ts).
 */
import { clamp } from './vec.ts';

export type EaseName = 'linear' | 'out' | 'inOut' | 'backOut';

/** Ключ дорожки: время (с), значение (0…1), кривая сегмента, который заканчивается этим ключом. */
export type Key = [number, number, EaseName?];

export type ActionTrack =
  /** узел идёт из покоя к extras.action.target (значение — доля пути 0…1) */
  | { kind: 'approach'; nodes: string[]; keys: Key[] }
  /** поворот вокруг оси узла на extras.action.angle (значение — доля угла) */
  | { kind: 'rotate'; nodes: string[]; keys: Key[] }
  /** нажатие вдоль extras.action.axis на depth (значение — доля хода) */
  | { kind: 'press'; nodes: string[]; keys: Key[] }
  /** свечение материалов (значение — доля extras.glow.intensity); nodes — запасной путь: материалы узла */
  | { kind: 'glow'; materials: string[]; nodes?: string[]; keys: Key[]; fallback: { color: string; intensity: number } }
  /** экран: emissiveMap с бегущей синусоидой (значение — яркость) */
  | { kind: 'screen'; materials: string[]; nodes?: string[]; keys: Key[]; fallback: { color: string; intensity: number } };

export interface ActionSpec {
  /** длительность сценария, с */
  duration: number;
  tracks: ActionTrack[];
}

/** Сценарии по slug проекта — по extras.demo моделей 3D-дизайнера (секунды от начала действия). */
export const ACTIONS: Record<string, ActionSpec> = {
  'fingerprint-login': {
    duration: 3.2,
    tracks: [
      { kind: 'approach', nodes: ['finger'], keys: [[0, 0], [0.7, 1, 'out'], [2.4, 1], [3.0, 0, 'inOut']] },
      { kind: 'glow', materials: ['sensor_glow'], keys: [[0.7, 0], [1.05, 1, 'out'], [2.6, 1], [3.1, 0, 'inOut']], fallback: { color: '#3fb8ff', intensity: 3 } },
      // замок остаётся открытым (зелёный) — итог действия
      { kind: 'glow', materials: ['lock_led'], nodes: ['lock_indicator'], keys: [[1.25, 0], [1.4, 1, 'out']], fallback: { color: '#2bff6a', intensity: 4 } },
    ],
  },
  'card-access': {
    duration: 3.4,
    tracks: [
      { kind: 'approach', nodes: ['card'], keys: [[0, 0], [0.8, 1, 'out'], [2.6, 1], [3.3, 0, 'inOut']] },
      { kind: 'glow', materials: ['led_glow'], nodes: ['led'], keys: [[0.8, 0], [1.0, 1, 'out'], [3.0, 1], [3.3, 0, 'inOut']], fallback: { color: '#2bff6a', intensity: 4 } },
      { kind: 'rotate', nodes: ['servo_arm'], keys: [[1.0, 0], [1.6, 1, 'backOut'], [2.6, 1], [3.2, 0, 'inOut']] },
    ],
  },
  'esp32-drivers': {
    duration: 3.2,
    tracks: [
      { kind: 'press', nodes: ['button_cap'], keys: [[0, 0], [0.12, 1, 'out'], [0.3, 0, 'out']] },
      { kind: 'screen', materials: ['oled_screen_mat'], nodes: ['oled_screen'], keys: [[0.15, 0], [0.45, 1, 'out']], fallback: { color: '#bfeeff', intensity: 2.2 } },
    ],
  },
};

/** Назад (прокрутили выше порога) — быстро, с. */
export const ACTION_BACK_S = 0.8;

const EASE: Record<EaseName, (x: number) => number> = {
  linear: (x) => x,
  out: (x) => 1 - (1 - x) ** 2,
  inOut: (x) => (x < 0.5 ? 2 * x * x : 1 - (-2 * x + 2) ** 2 / 2),
  // back.out(1.6) — лёгкий перелёт качалки
  backOut: (x) => {
    const c1 = 1.6;
    const c3 = c1 + 1;
    return 1 + c3 * (x - 1) ** 3 + c1 * (x - 1) ** 2;
  },
};

/** Значение дорожки во время ts (с от начала действия): кусочно по ключам, до первого — значение первого. */
export function keysAt(keys: readonly Key[], ts: number): number {
  if (!keys.length) return 0;
  if (ts <= keys[0]![0]) return keys[0]![1];
  for (let i = 1; i < keys.length; i++) {
    const [t1, v1, e] = keys[i]!;
    const [t0, v0] = keys[i - 1]!;
    if (ts <= t1) {
      const x = t1 > t0 ? clamp((ts - t0) / (t1 - t0), 0, 1) : 1;
      return v0 + (v1 - v0) * EASE[e ?? 'linear'](x);
    }
  }
  return keys[keys.length - 1]![1];
}

/** Часы действия 0…1: вперёд, пока стоит триггер, за duration с; назад — за ACTION_BACK_S. */
export function actionClock(cur: number, trigger: boolean, dt: number, duration = 3): number {
  const c = Number.isFinite(cur) ? cur : 0;
  return trigger ? Math.min(1, c + dt / Math.max(0.1, duration)) : Math.max(0, c - dt / ACTION_BACK_S);
}

/** Узел approach с hidden виден только во время действия (пока значение > 0). */
export const approachVisible = (value: number, hidden: boolean): boolean => !hidden || value > 0.002;

/** Синусоида на экране: y(x) в долях высоты (0…1) при фазе phase — бегущая волна с мягкой огибающей. */
export function sineSample(x: number, phase: number): number {
  return 0.5 + 0.36 * Math.sin(x * Math.PI * 4 - phase) * (0.75 + 0.25 * Math.sin(x * Math.PI * 1.3 + phase * 0.4));
}

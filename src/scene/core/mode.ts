/**
 * Выбор режима сцены (R31, отказ должен быть прозрачным) и условия автоматического крупного плана
 * (motion-tokens: drone.v2.eligibility). Чистая логика — тесты в tests/scene/mode.test.ts.
 *
 * Правила (порядок важен):
 *  1. нет WebGL2 — статичный режим всегда (даже с ?scene=full);
 *  2. ?scene=full|static — принудительно;
 *  3. выбор посетителя (кнопка «Включить анимацию» / «Выключить», localStorage) сильнее системной настройки;
 *  4. prefers-reduced-motion — статичный, но страница показывает кнопку «Включить анимацию» (canEnableMotion);
 *  5. телефон / узкое сенсорное окно — статичный (сцена рассчитана на широкий кадр, mobile-v2 — свой вступительный кадр);
 *  6. «слабое устройство» больше НЕ выключает сцену на десктопе: полная сцена с качеством low
 *     (pixelRatio 1, небо в пониженном разрешении), дальше качество снижает QualityGovernor по fps.
 *     На широком сенсорном экране (планшет) с ≤ 2 ГБ памяти или ≤ 2 ядрами — статичный.
 */
export type SceneMode = 'full' | 'static';
export type Quality = 'high' | 'low';
export type MotionOverride = 'on' | 'off' | null;

export type ModeReason =
  /** всё в порядке */
  | 'ok'
  /** ?scene=full */
  | 'forced-full'
  /** ?scene=static */
  | 'forced-static'
  /** нет WebGL2 (API нет, контекст не создаётся, исключение) */
  | 'no-webgl2'
  /** prefers-reduced-motion: reduce, посетитель анимацию не включал */
  | 'reduced-motion'
  /** посетитель выключил анимацию кнопкой */
  | 'user-off'
  /** посетитель включил анимацию кнопкой при reduced motion */
  | 'user-on'
  /** телефон / узкое сенсорное окно */
  | 'mobile'
  /** планшет с очень слабым железом */
  | 'low-end-touch';

export interface WebGLProbe {
  ok: boolean;
  /** контекст создался только без failIfMajorPerformanceCaveat (программная отрисовка, GPU в чёрном списке) */
  caveat?: boolean;
  /** почему нет: 'no-api' | 'context-null' | 'exception: …' */
  details?: string;
}

export interface ModeEnv {
  webgl: WebGLProbe;
  /** prefers-reduced-motion: reduce (как сообщила страница) */
  reducedMotion: boolean;
  width: number;
  pointerFine: boolean;
  /** navigator.deviceMemory (ГБ), если браузер его даёт */
  deviceMemory: number | null;
  /** navigator.hardwareConcurrency */
  cores: number | null;
  /** ?scene=full | ?scene=static */
  force: SceneMode | null;
  /** выбор посетителя из localStorage */
  override?: MotionOverride;
}

export interface ModeDecision {
  mode: SceneMode;
  reason: ModeReason;
  quality: Quality;
  /** статичный режим из-за reduced motion — страница показывает кнопку «Включить анимацию» */
  canEnableMotion: boolean;
  /** человекочитаемая причина для консоли и плашки */
  details: string;
}

const wide = (width: number, pointerFine: boolean) => width >= 1024 || (width >= 900 && pointerFine);

/** Слабое железо (по тем данным, что даёт браузер). */
export const lowEnd = (deviceMemory: number | null, cores: number | null): boolean =>
  (deviceMemory != null && deviceMemory <= 4) || (cores != null && cores < 4);

export function decideMode(e: ModeEnv): ModeDecision {
  const weak = lowEnd(e.deviceMemory, e.cores);
  const quality: Quality = weak || e.webgl.caveat ? 'low' : 'high';
  const full = (reason: ModeReason, details: string): ModeDecision => ({ mode: 'full', reason, quality, canEnableMotion: false, details });
  const stat = (reason: ModeReason, details: string, canEnableMotion = false): ModeDecision => ({ mode: 'static', reason, quality, canEnableMotion, details });

  if (!e.webgl.ok) return stat('no-webgl2', `WebGL2 недоступен (${e.webgl.details ?? 'контекст не создан'})`);
  if (e.force === 'full') return full('forced-full', '?scene=full');
  if (e.force === 'static') return stat('forced-static', '?scene=static');
  if (e.override === 'off') return stat('user-off', 'анимация выключена кнопкой (localStorage)');
  if (e.reducedMotion && e.override !== 'on') {
    return stat('reduced-motion', 'в системе включено «уменьшить движение» (prefers-reduced-motion: reduce); кнопка «Включить анимацию» запустит сцену', true);
  }
  const touchTablet = !e.pointerFine;
  if (!wide(e.width, e.pointerFine)) return stat('mobile', `узкий экран ${e.width} px без точного указателя`);
  if (touchTablet && ((e.deviceMemory != null && e.deviceMemory <= 2) || (e.cores != null && e.cores <= 2))) {
    return stat('low-end-touch', `сенсорный экран, память ${e.deviceMemory ?? '?'} ГБ, ядер ${e.cores ?? '?'}`);
  }
  if (e.reducedMotion && e.override === 'on') return full('user-on', 'reduced motion, но посетитель включил анимацию');
  const notes = [weak ? `слабое железо (память ${e.deviceMemory ?? '?'} ГБ, ядер ${e.cores ?? '?'})` : '', e.webgl.caveat ? 'WebGL с предупреждением о производительности' : '']
    .filter(Boolean)
    .join('; ');
  return full('ok', notes ? `полная сцена, качество low: ${notes}` : 'полная сцена');
}

/** Совместимость с прежним API (только режим). */
export function chooseMode(e: Omit<ModeEnv, 'webgl'> & { webgl2: boolean }): SceneMode {
  return decideMode({ ...e, webgl: { ok: e.webgl2 } }).mode;
}

export interface CloseUpEnv {
  mode: SceneMode;
  seen: boolean;
  scrollY: number;
  innerHeight: number;
  hash: string;
  width: number;
  pointerFine: boolean;
}

export const autoCloseUpEligible = (e: CloseUpEnv): boolean =>
  e.mode === 'full' && !e.seen && e.scrollY < 0.25 * e.innerHeight && !e.hash && wide(e.width, e.pointerFine);

/**
 * Выбор режима сцены (R31, отказ должен быть прозрачным) и условия автоматического крупного плана
 * (motion-tokens: drone.v2.eligibility). Чистая логика — тесты в tests/scene/mode.test.ts.
 *
 * Правила (порядок важен):
 *  1. нет WebGL2 — статичный режим всегда (даже с ?scene=full);
 *  2. ?scene=full|static — принудительно;
 *  3. выбор посетителя (кнопка «Включить анимацию» / «Выключить», localStorage) сильнее системной настройки;
 *  4. prefers-reduced-motion — статичный, но страница показывает кнопку «Включить анимацию» (canEnableMotion);
 *  5. R40 (раунд 3): телефон и планшет — ПОЛНАЯ сцена в облегчённом профиле `lite` (узкий экран или нет мыши):
 *     pixelRatio ≤ 1,5, небо в пониженном разрешении и меньше шагов марша облаков, без концевых следов,
 *     до 3 моделей витрины в памяти; дальше качество регулирует QualityGovernor (вниз и вверх);
 *  6. «слабое устройство» сцену не выключает: качество low (pixelRatio 1, небо ниже).
 *  Статичный режим — только reduced motion (кнопка «Включить анимацию»), выбор посетителя, нет WebGL2,
 *  отказ (шейдер, контекст, исключение) или устойчиво низкий fps (< 24 кадров/с ≈ 4 с на переднем плане
 *  на нижней ступени качества — core/quality.ts → LowFpsWatch, причина 'low-fps').
 */
export type SceneMode = 'full' | 'static';
export type Quality = 'high' | 'low';
/** Профиль сцены: desktop — полный; lite — телефон/планшет (облегчённый, R40). */
export type SceneProfile = 'desktop' | 'lite';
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
  /** телефон / узкое сенсорное окно (до раунда 3 — статичный; теперь не возвращается, профиль lite) */
  | 'mobile'
  /** планшет с очень слабым железом (до раунда 3; теперь не возвращается) */
  | 'low-end-touch'
  /** R40: сцена работала, но fps устойчиво ниже 24 на нижней ступени качества — статичный режим */
  | 'low-fps';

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
  /** R40: профиль полной сцены (lite — телефон/планшет) */
  profile: SceneProfile;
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
  // R40: узкий экран или нет мыши (телефон, планшет) — облегчённый профиль полной сцены
  const profile: SceneProfile = wide(e.width, e.pointerFine) && e.pointerFine ? 'desktop' : 'lite';
  const full = (reason: ModeReason, details: string): ModeDecision => ({ mode: 'full', reason, quality, profile, canEnableMotion: false, details });
  const stat = (reason: ModeReason, details: string, canEnableMotion = false): ModeDecision => ({ mode: 'static', reason, quality, profile, canEnableMotion, details });

  if (!e.webgl.ok) return stat('no-webgl2', `WebGL2 недоступен (${e.webgl.details ?? 'контекст не создан'})`);
  if (e.force === 'full') return full('forced-full', '?scene=full');
  if (e.force === 'static') return stat('forced-static', '?scene=static');
  if (e.override === 'off') return stat('user-off', 'анимация выключена кнопкой (localStorage)');
  if (e.reducedMotion && e.override !== 'on') {
    return stat('reduced-motion', 'в системе включено «уменьшить движение» (prefers-reduced-motion: reduce); кнопка «Включить анимацию» запустит сцену', true);
  }
  if (e.reducedMotion && e.override === 'on') return full('user-on', 'reduced motion, но посетитель включил анимацию');
  const notes = [
    profile === 'lite' ? `облегчённый профиль (${e.width} px${e.pointerFine ? '' : ', без мыши'})` : '',
    weak ? `слабое железо (память ${e.deviceMemory ?? '?'} ГБ, ядер ${e.cores ?? '?'})` : '',
    e.webgl.caveat ? 'WebGL с предупреждением о производительности' : '',
  ]
    .filter(Boolean)
    .join('; ');
  return full('ok', notes ? `полная сцена${quality === 'low' ? ', качество low' : ''}: ${notes}` : 'полная сцена');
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

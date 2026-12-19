/** Выбор режима сцены и условия автоматического крупного плана (motion-tokens: drone.v2.eligibility). */
export type SceneMode = 'full' | 'static';

export interface ModeEnv {
  webgl2: boolean;
  reducedMotion: boolean;
  width: number;
  pointerFine: boolean;
  /** navigator.deviceMemory (ГБ), если браузер его даёт */
  deviceMemory: number | null;
  /** navigator.hardwareConcurrency */
  cores: number | null;
  /** ?scene=full | ?scene=static */
  force: SceneMode | null;
}

const wide = (width: number, pointerFine: boolean) => width >= 1024 || (width >= 900 && pointerFine);

export function chooseMode(e: ModeEnv): SceneMode {
  if (!e.webgl2) return 'static';
  if (e.force) return e.force;
  if (e.reducedMotion) return 'static';
  if (!wide(e.width, e.pointerFine)) return 'static';
  if (e.deviceMemory != null && e.deviceMemory <= 4) return 'static';
  if (e.cores != null && e.cores < 4) return 'static';
  return 'full';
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

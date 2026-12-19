/**
 * Сцена сайта (R25, R19): процедурное небо над морем облаков + VTOL-дрон с хореографией.
 * Контракт — src/client/scene-contract.ts (v2). Документация — docs/scene/README.md.
 *
 * Режимы: full — WebGL2-сцена (controller.ts, грузится отдельным чанком вместе с three.js);
 * static — сцена не запускается, страница показывает постер неба и статичные рендеры дрона
 * (reduced motion, нет WebGL2, телефон, слабое устройство). ?scene=full|static — принудительно, ?debug — оверлей.
 */
import type { SceneApi, SceneContext } from '../client/scene-contract.ts';
import { chooseMode, type SceneMode } from './core/mode.ts';

function hasWebGL2(): boolean {
  try {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl2', { failIfMajorPerformanceCaveat: true });
    const ok = Boolean(gl);
    (gl as WebGL2RenderingContext | null)?.getExtension('WEBGL_lose_context')?.loseContext();
    return ok;
  } catch {
    return false;
  }
}

export async function mount(ctx: SceneContext): Promise<SceneApi | void> {
  const q = new URLSearchParams(location.search).get('scene');
  const nav = navigator as Navigator & { deviceMemory?: number };
  const mode = chooseMode({
    webgl2: hasWebGL2(),
    reducedMotion: ctx.motion.reduced,
    width: innerWidth,
    pointerFine: ctx.motion.finePointer,
    deviceMemory: typeof nav.deviceMemory === 'number' ? nav.deviceMemory : null,
    cores: typeof nav.hardwareConcurrency === 'number' ? nav.hardwareConcurrency : null,
    force: q === 'full' || q === 'static' ? (q as SceneMode) : null,
  });
  if (mode === 'static') {
    ctx.report.event(ctx.motion.reduced ? 'reduced_motion' : 'webgl_fail');
    ctx.report.state('failed');
    return;
  }
  const { mountFull } = await import('./controller.ts');
  return mountFull(ctx);
}

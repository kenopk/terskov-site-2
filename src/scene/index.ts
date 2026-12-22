/**
 * Сцена сайта (R25, R19, R29–R31): процедурное небо над морем облаков, VTOL-дрон с хореографией
 * и витрина проектов (модели, разнесённый вид, подписи частей) — один рендерер, один цикл кадров.
 * Контракт — src/client/scene-contract.ts (v3). Документация — docs/scene/README.md, docs/scene/showcase.md.
 *
 * Режимы (core/mode.ts → decideMode): full — WebGL2-сцена (controller.ts, отдельный чанк с three.js);
 * static — сцена не запускается, страница показывает постер неба, статичный рендер дрона и запасные кадры витрины.
 * Любой отказ прозрачен: window.__scene = { status, reason, details, … }, console.warn с причиной,
 * плашка — ?debug или три нажатия D. ?scene=full|static — принудительно.
 */
import type { SceneApi, SceneContext } from '../client/scene-contract.ts';
import { decideMode, type MotionOverride, type SceneMode } from './core/mode.ts';
import { findViewElement } from './view-controller-find.ts';
import { probeWebGL2, resolveKeepAlive, StatusBoard } from './status.ts';
import { startFrames, type ViewFrames } from './view-frames.ts';

let board: StatusBoard | null = null;
/** Запасные кадры окна «Вид А» (В1): подложка под холстом, пока сцена грузится, и фолбэк после отказа. */
let frames: ViewFrames | null = null;

function framesOn(ctx: SceneContext, view: HTMLElement, fallback: boolean): void {
  frames?.destroy();
  frames = startFrames(ctx, view, { fallback, reduced: Boolean(ctx.motion.reduced) });
}

export async function mount(ctx: SceneContext): Promise<SceneApi | void> {
  // повторный mount (страница перезапускает сцену после «Включить анимацию») — та же доска состояния
  const prev = board ? { status: board.s.status, reason: board.s.reason } : null;
  board ??= new StatusBoard();
  const status = board;
  frames?.destroy();
  frames = null;
  try {
    // Ф1: повторный запуск после авто-статики по низкому fps — до конца сеанса без авто-статики
    let store: Storage | null = null;
    try {
      store = sessionStorage;
    } catch {
      store = null;
    }
    const keepAlive = resolveKeepAlive(prev, store);
    if (keepAlive) status.patch({ keepAlive });
    const q = new URLSearchParams(location.search).get('scene');
    const nav = navigator as Navigator & { deviceMemory?: number };
    const sys = ctx.motion.systemReduced ?? ctx.motion.reduced;
    // страница уже свела системную настройку и выбор посетителя в motion.reduced; восстанавливаем, кто решил
    const override: MotionOverride = sys && !ctx.motion.reduced ? 'on' : !sys && ctx.motion.reduced ? 'off' : null;
    const decision = decideMode({
      webgl: probeWebGL2(),
      reducedMotion: sys,
      width: innerWidth,
      pointerFine: ctx.motion.finePointer,
      deviceMemory: typeof nav.deviceMemory === 'number' ? nav.deviceMemory : null,
      cores: typeof nav.hardwareConcurrency === 'number' ? nav.hardwareConcurrency : null,
      force: q === 'full' || q === 'static' ? (q as SceneMode) : null,
      override,
    });
    status.patch({ mode: decision.mode, quality: decision.quality, profile: decision.profile });
    // v7 (R47, концепт v3.1): на странице есть окно «Вид А» — сцена рисует только в нём (view-controller.ts);
    // reduced motion / «анимация выключена» — те же 5 статичных кадров по блокам, без взлёта и покачивания
    const view = findViewElement(ctx);
    const framesOnly = decision.mode === 'static' && (decision.reason === 'reduced-motion' || decision.reason === 'user-off');
    if (view && (decision.mode === 'full' || framesOnly)) {
      status.set('starting', decision.reason, `окно «Вид А»: ${decision.details}`);
      framesOn(ctx, view, false);
      let vmod: typeof import('./view-controller.ts');
      try {
        vmod = await import('./view-controller.ts');
      } catch (e) {
        status.set('failed', 'chunk-load', `не загрузился модуль окна «Вид А»: ${String(e)}`);
        ctx.report.event('webgl_fail');
        ctx.report.state('failed');
        for (const it of ctx.showcase?.items ?? []) ctx.report.exhibit?.(it.slug, 'failed');
        framesOn(ctx, view, true);
        return;
      }
      const api = await vmod.mountView(ctx, view, {
        status, quality: decision.quality, profile: decision.profile, keepAlive, frames: framesOnly,
        onFirstFrame: () => frames?.retire(),
        onFail: () => framesOn(ctx, view, true),
      });
      if (!api) framesOn(ctx, view, true);
      return api;
    }
    if (decision.mode === 'static') {
      // без WebGL / ?scene=static: в окне «Вид А» — запасные кадры по ступеням высоты и палитре листа
      if (view) framesOn(ctx, view, true);
      status.set('static', decision.reason, decision.details);
      ctx.report.event(decision.reason === 'reduced-motion' || decision.reason === 'user-off' ? 'reduced_motion' : 'webgl_fail');
      ctx.report.state('failed');
      for (const it of ctx.showcase?.items ?? []) ctx.report.exhibit?.(it.slug, 'failed');
      return;
    }
    status.set('starting', decision.reason, decision.details);
    let mod: typeof import('./controller.ts');
    try {
      mod = await import('./controller.ts');
    } catch (e) {
      status.set('failed', 'chunk-load', `не загрузился модуль сцены: ${String(e)}`);
      ctx.report.event('webgl_fail');
      ctx.report.state('failed');
      return;
    }
    return await mod.mountFull(ctx, { status, quality: decision.quality, profile: decision.profile, keepAlive });
  } catch (e) {
    status.set('failed', 'exception', e instanceof Error ? `${e.message}\n${e.stack ?? ''}` : String(e));
    ctx.report.event('webgl_fail');
    ctx.report.state('failed');
    document.documentElement.classList.remove('scene-ready');
  }
}

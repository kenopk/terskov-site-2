/**
 * Поиск окна «Вид А» без загрузки чанка сцены (index.ts решает, какой контроллер грузить).
 * Контракт v7: ctx.layout.view, иначе разметка [data-scene-view].
 */
import type { SceneContext } from '../client/scene-contract.ts';

export function findViewElement(ctx: SceneContext): HTMLElement | null {
  const own = ctx.layout?.view;
  if (own) return own;
  if (typeof document === 'undefined') return null;
  return document.querySelector<HTMLElement>('[data-scene-view]');
}

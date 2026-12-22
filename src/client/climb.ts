/**
 * v3.2 «взлёт снизу вверх» (решение владельца 20.12: «листаешь вниз — камера поднимается»).
 * Главная собрана снизу вверх: спавн внизу, контакты наверху. Страница открывается у спавна,
 * а «вниз» на колесе, ↓, PageDown и Space двигают ВВЕРХ по странице. Home — к спавну (начало пути),
 * End — к контактам. Сенсорный экран — родной жест (тянешь содержимое вниз — поднимаешься), не трогаем.
 *
 * С Lenis колесо переворачивает сам Lenis (wheelMultiplier: −1, src/client/scroll.ts), здесь — только клавиши;
 * при reduced motion (Lenis нет) переворачиваем и колесо: шаг без плавности.
 * Якорь в адресе (#contacts и т. п.) уважаем — тогда не на дно.
 */

export interface ClimbScroller {
  /** текущая прокрутка и предел, px */
  y(): number;
  limit(): number;
  /** прокрутить к y; smooth — с плавностью (если есть Lenis) */
  to(y: number, immediate?: boolean): void;
}

const EDITABLE = 'input, textarea, select, [contenteditable=""], [contenteditable="true"]';
/** Пробел на кнопке/ссылке/сводке нажимает их — не перехватываем. */
const ACTIVATES = 'button, a[href], summary, [role="button"], [role="tab"], label';

export const clampY = (y: number, limit: number) => Math.max(0, Math.min(limit, y));

/** Шаг клавиши, px: «вниз» по смыслу (↓, PageDown, Space) — отрицательный (к верху страницы). null — не наша клавиша. */
export function keyStep(e: Pick<KeyboardEvent, 'key' | 'shiftKey'>, vh: number, limit: number): number | null {
  const page = Math.round(vh * 0.85);
  switch (e.key) {
    case 'ArrowDown': return -120;
    case 'ArrowUp': return 120;
    case 'PageDown': return -page;
    case 'PageUp': return page;
    case ' ': case 'Spacebar': return e.shiftKey ? page : -page;
    case 'Home': return limit;
    case 'End': return -limit;
    default: return null;
  }
}

/** Шаг колеса без Lenis: «вниз» — к верху страницы. */
export function wheelStep(e: Pick<WheelEvent, 'deltaY' | 'deltaMode'>, vh: number): number {
  const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? vh : 1;
  return -e.deltaY * unit;
}

export interface ClimbOptions {
  scroller: ClimbScroller;
  /** true — Lenis нет, колесо переворачиваем здесь */
  invertWheel: boolean;
}

export function initClimb({ scroller, invertWheel }: ClimbOptions) {
  const root = document.documentElement;
  root.classList.add('is-climb');

  window.addEventListener('keydown', (e) => {
    if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
    const target = e.target as Element | null;
    if (target?.closest?.(EDITABLE)) return;
    if ((e.key === ' ' || e.key === 'Spacebar') && target?.closest?.(ACTIVATES)) return;
    if (target?.closest?.('dialog[open]')) return;
    const step = keyStep(e, innerHeight, scroller.limit());
    if (step == null) return;
    e.preventDefault();
    scroller.to(clampY(scroller.y() + step, scroller.limit()));
  });

  if (invertWheel) {
    window.addEventListener('wheel', (e) => {
      if (e.ctrlKey || e.defaultPrevented) return;
      if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) return; // горизонталь (лента проектов) — родная
      const t = e.target as Element | null;
      if (t?.closest?.('[data-lenis-prevent], dialog[open]')) return;
      e.preventDefault();
      scroller.to(clampY(scroller.y() + wheelStep(e, innerHeight), scroller.limit()), true);
    }, { passive: false });
  }
}

/**
 * Держим страницу у дна (у спавна), пока идёт загрузка и раскладка меняется (шрифты, картинки, сцена),
 * и пока пользователь сам не тронул прокрутку. Возвращает функцию «отпустить».
 */
export function pinToBottom(scroller: ClimbScroller): () => void {
  if (location.hash) return () => {};
  let pinned = true;
  // предел берём с запасом: to() сам ограничит его текущей высотой документа (у Lenis limit мог ещё не обновиться)
  const stick = () => { if (pinned) scroller.to(Number.MAX_SAFE_INTEGER, true); };
  const release = () => {
    if (!pinned) return;
    pinned = false;
    ro?.disconnect();
    for (const t of ['wheel', 'touchstart', 'keydown', 'pointerdown'] as const) window.removeEventListener(t, release);
  };
  for (const t of ['wheel', 'touchstart', 'keydown', 'pointerdown'] as const) window.addEventListener(t, release, { passive: true });
  const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(stick) : null;
  ro?.observe(document.body);
  stick();
  window.addEventListener('load', stick, { once: true });
  return release;
}

/**
 * В4 (приёмка v3.1): смена палитры не должна сдвигать страницу. Перед сменой классов запоминаем якорь —
 * элемент потока страницы у верха окна (не липкий и не фиксированный) и его положение, после пересчёта стилей
 * возвращаем якорь на место. Поправка повторяется несколько кадров (до SETTLE_MS): после смены палитры
 * могут отработать ResizeObserver, пересчёт листов и ScrollTrigger.refresh (задержка 120 мс), смена кадра «Вида А».
 * Пользователь сам крутит страницу — поправка прекращается, чтобы не спорить с ним.
 * overflow-anchor не отключаем: родная привязка прокрутки браузера работает вместе с этой страховкой.
 */

/** Сколько держать позицию после смены палитры, мс */
export const SETTLE_MS = 700;

export interface KeepScrollOptions {
  /** Сдвиг прокрутки на dy (Lenis — immediate, без анимации; без Lenis — window.scrollBy) */
  scrollBy?(dy: number): void;
  /** Верхняя граница видимой области (высота шапки), px */
  top?(): number;
}

const ANCHOR_SEL = 'main h1, main h2, main h3, main p, main li, main tr, main dt, main dd, main figure, main section, main article';

/** Элемент внутри липкого/фиксированного предка — не якорь: он едет вместе с окном */
const pinned = (el: Element) => {
  for (let n: Element | null = el; n && n !== document.body; n = n.parentElement) {
    const p = getComputedStyle(n).position;
    if (p === 'sticky' || p === 'fixed') return true;
  }
  return false;
};

/** Якорь: первый элемент потока, верх которого виден ниже шапки (или блок, пересекающий верх окна) */
export function pickAnchor(top = 0): { el: Element; y: number } | null {
  let crossing: { el: Element; y: number } | null = null;
  for (const el of document.querySelectorAll(ANCHOR_SEL)) {
    const r = el.getBoundingClientRect();
    if (r.height === 0 || r.bottom <= top) continue;
    if (r.top >= innerHeight) continue;
    if (pinned(el)) continue;
    if (r.top >= top) return { el, y: r.top };
    crossing ??= { el, y: r.top };
  }
  return crossing;
}

const SCROLL_KEYS = new Set(['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' ']);
const defaultScrollBy = (dy: number) => window.scrollBy(0, dy);

/**
 * Выполнить change() (смену классов палитры) без сдвига страницы.
 * Возвращает функцию отмены поправки (для тестов и повторного вызова).
 */
export function keepScroll(change: () => void, o: KeepScrollOptions = {}): () => void {
  const html = document.documentElement;
  const before = html.className;
  const anchor = pickAnchor(o.top?.() ?? 0);
  const y0 = window.scrollY;
  change();
  if (html.className === before) return () => {};
  const scrollBy = o.scrollBy ?? defaultScrollBy;
  let stopped = false;
  let raf = 0;
  const stop = () => {
    stopped = true;
    cancelAnimationFrame(raf);
    window.removeEventListener('wheel', stop, opts);
    window.removeEventListener('touchstart', stop, opts);
    window.removeEventListener('keydown', onKey, opts);
  };
  const onKey = (e: KeyboardEvent) => { if (SCROLL_KEYS.has(e.key)) stop(); };
  const opts = { capture: true, passive: true } as const;
  window.addEventListener('wheel', stop, opts);
  window.addEventListener('touchstart', stop, opts);
  window.addEventListener('keydown', onKey, opts);

  const fix = () => {
    if (stopped) return;
    let dy: number;
    if (anchor && anchor.el.isConnected) dy = anchor.el.getBoundingClientRect().top - anchor.y;
    else dy = y0 - window.scrollY;
    if (Math.abs(dy) >= 1) scrollBy(Math.round(dy));
  };
  fix(); // сразу после смены классов (синхронный пересчёт раскладки)
  const t0 = performance.now();
  const loop = () => {
    fix();
    if (performance.now() - t0 < SETTLE_MS) raf = requestAnimationFrame(loop);
    else stop();
  };
  raf = requestAnimationFrame(loop);
  return stop;
}

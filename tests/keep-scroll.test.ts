// @vitest-environment happy-dom
/**
 * В4 (приёмка v3.1): смена палитры не сдвигает страницу — якорный элемент остаётся на месте.
 * В happy-dom раскладки нет: положения элементов задаём заглушкой getBoundingClientRect.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SETTLE_MS, keepScroll, pickAnchor } from '../src/client/sheet/keep-scroll.ts';
import { initThemeButton } from '../src/client/sheet/sheet-ui.ts';

/** Положения элементов (top, height) по id; shift — сдвиг всей страницы (как после «прыжка») */
let tops: Record<string, number> = {};
let shift = 0;
function place(el: Element, id: string, height = 40) {
  el.getBoundingClientRect = () => {
    const top = (tops[id] ?? 0) + shift;
    return { top, bottom: top + height, height, left: 0, right: 100, width: 100, x: 0, y: top, toJSON: () => ({}) } as DOMRect;
  };
}

function mount() {
  document.body.innerHTML = `<header class="stamp-header"><button data-theme-btn hidden>t</button></header>
  <main><aside style="position: sticky"><p id="view">Вид А</p></aside>
  <section id="s1"><h2 id="h-a">Образование</h2><p id="p-a">текст</p></section>
  <section id="s2"><h2 id="h-b">Опыт</h2><p id="p-b">текст</p></section></main>`;
  tops = { view: 100, s1: -900, 'h-a': -900, 'p-a': -40, s2: 300, 'h-b': 300, 'p-b': 360 };
  shift = 0;
  for (const id of Object.keys(tops)) place(document.getElementById(id)!, id, id.startsWith('s') ? 800 : 40);
}

beforeEach(() => {
  document.documentElement.className = 'js theme-night';
  vi.stubGlobal('innerHeight', 900);
  mount();
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); delete window.__applyTheme; });

describe('В4: якорь прокрутки', () => {
  it('якорь — первый элемент потока ниже шапки; липкая колонка «Вида А» — не якорь', () => {
    const a = pickAnchor(48);
    expect(a?.el.id).toBe('s2');
    expect(a?.y).toBe(300);
  });

  it('смена классов палитры с «прыжком» страницы — сдвиг возвращается тем же кадром и держится до SETTLE_MS', async () => {
    const scrollBy = vi.fn((dy: number) => { shift += dy * -1; });
    keepScroll(() => {
      document.documentElement.classList.replace('theme-night', 'theme-day');
      shift = -900; // страница уехала на экран вверх
    }, { scrollBy, top: () => 48 });
    expect(scrollBy).toHaveBeenCalledWith(-900);
    expect(document.getElementById('s2')!.getBoundingClientRect().top).toBe(300);
    // поздний сдвиг (ResizeObserver, ScrollTrigger.refresh) — тоже поправляется
    shift = 120;
    await new Promise((r) => setTimeout(r, 60));
    expect(scrollBy).toHaveBeenLastCalledWith(120);
    expect(document.getElementById('s2')!.getBoundingClientRect().top).toBe(300);
    await new Promise((r) => setTimeout(r, SETTLE_MS + 50));
    const n = scrollBy.mock.calls.length;
    shift = 500; // после SETTLE_MS — уже не трогаем
    await new Promise((r) => setTimeout(r, 50));
    expect(scrollBy.mock.calls.length).toBe(n);
  });

  it('палитра не сменилась (перепроверка времени) — прокрутку не трогаем', async () => {
    const scrollBy = vi.fn();
    keepScroll(() => { shift = -300; }, { scrollBy });
    await new Promise((r) => setTimeout(r, 40));
    expect(scrollBy).not.toHaveBeenCalled();
  });

  it('пользователь крутит колесо — поправка прекращается', async () => {
    const scrollBy = vi.fn((dy: number) => { shift -= dy; });
    keepScroll(() => { document.documentElement.classList.replace('theme-night', 'theme-day'); }, { scrollBy });
    window.dispatchEvent(new WheelEvent('wheel', { deltaY: 100 }));
    shift = 400;
    await new Promise((r) => setTimeout(r, 60));
    expect(scrollBy).not.toHaveBeenCalled();
  });

  it('кнопка палитры и перепроверка раннего скрипта идут через сохранение позиции', () => {
    let mode = 'night';
    window.__applyTheme = () => {
      document.documentElement.classList.remove('theme-day', 'theme-twilight', 'theme-night');
      document.documentElement.classList.add(`theme-${mode === 'auto' ? 'day' : mode}`);
      document.documentElement.dataset.themeMode = mode;
      shift = -700;
    };
    const scrollBy = vi.fn((dy: number) => { shift -= dy; });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation((_k, v) => { mode = String(v); });
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => { mode = 'auto'; });
    document.documentElement.dataset.themeMode = 'night';
    initThemeButton((k) => k, () => {}, { scrollBy, top: () => 48 });
    document.querySelector<HTMLButtonElement>('[data-theme-btn]')!.click(); // night → auto
    expect(scrollBy).toHaveBeenCalledWith(-700);
    expect(document.getElementById('s2')!.getBoundingClientRect().top).toBe(300);
    // тот же путь — для window.__applyTheme (его зовёт перепроверка раннего скрипта)
    scrollBy.mockClear();
    mode = 'twilight';
    window.__applyTheme!();
    expect(scrollBy).toHaveBeenCalledWith(-700);
  });
});

describe('В4: CSS не отключает родную привязку прокрутки', () => {
  it('нет overflow-anchor: none', async () => {
    const { readFileSync } = await import('node:fs');
    expect(readFileSync('src/styles/main.css', 'utf8')).not.toMatch(/overflow-anchor:\s*none/);
  });
});

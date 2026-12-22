/**
 * Лист v3.1: палитра по времени суток (кнопка в шапке), лист «Визитка» на телефоне, текущий лист в поле подшивки,
 * выбор проекта в перечне (управляет окном «Вид А»), подпись высоты вида по прогрессу полёта.
 */
import { SHEET_IDS, type SheetId, altitudeAt, flightAt } from '../../shared/flight.ts';
import { THEMES, THEME_MODES, THEME_RECHECK_MS, THEME_STORAGE_KEY, type ThemeMode, themeOf } from '../../shared/theme.ts';
import { type KeepScrollOptions, keepScroll } from './keep-scroll.ts';
import { PROJECT_SELECT_EVENT, SHEET_CHANGE_EVENT, type FlightApi, type ProjectsApi } from './view-contract.ts';

/** Линия чтения: доля высоты окна */
export const READ_LINE = 0.5;

declare global {
  interface Window { __applyTheme?: () => void }
}

const readMode = (): ThemeMode => {
  let m: string | null = null;
  try { m = localStorage.getItem(THEME_STORAGE_KEY); } catch { /* песочница */ }
  return (THEME_MODES as readonly string[]).includes(m ?? '') ? (m as ThemeMode) : 'auto';
};

/** То же, что ранний скрипт <head>: класс theme-* по выбору или по местному времени (страховка, если скрипт не выполнился). */
export function applyTheme(mode: ThemeMode = readMode(), now = new Date()) {
  const html = document.documentElement;
  const theme = mode === 'auto' ? themeOf(now) : mode;
  THEMES.forEach((x) => html.classList.toggle(`theme-${x}`, x === theme));
  html.dataset.themeMode = mode;
}

/**
 * Кнопка палитры: авто → день → сумерки → ночь → авто. Выбор — localStorage theme.mode, применяет ранний скрипт.
 * В4: любая смена палитры (кнопка и перепроверка времени раннего скрипта через window.__applyTheme) — без сдвига
 * страницы: keepScroll держит якорный элемент на месте.
 */
export function initThemeButton(t: (k: string) => string, announce: (s: string) => void, keep: KeepScrollOptions = {}) {
  if (!window.__applyTheme) {
    window.__applyTheme = () => applyTheme();
    applyTheme();
    window.setInterval(() => window.__applyTheme?.(), THEME_RECHECK_MS);
  }
  const base = window.__applyTheme;
  window.__applyTheme = () => { keepScroll(base, keep); };
  const btn = document.querySelector<HTMLButtonElement>('[data-theme-btn]');
  if (!btn) return;
  const current = (): ThemeMode => (document.documentElement.dataset.themeMode as ThemeMode | undefined) ?? readMode();
  const label = () => `${t('v31.theme.label')}: ${t(`v31.theme.${current()}`)}`;
  btn.hidden = false;
  btn.setAttribute('aria-label', label());
  btn.addEventListener('click', () => {
    const next = THEME_MODES[(THEME_MODES.indexOf(current()) + 1) % THEME_MODES.length]!;
    try {
      if (next === 'auto') localStorage.removeItem(THEME_STORAGE_KEY);
      else localStorage.setItem(THEME_STORAGE_KEY, next);
      window.__applyTheme?.();
    } catch { /* песочница: выбор действует до перезагрузки */ keepScroll(() => applyTheme(next), keep); }
    btn.setAttribute('aria-label', label());
    announce(label());
  });
  document.addEventListener('langchange', () => btn.setAttribute('aria-label', label()));
}

/** Лист «Визитка» (390): <dialog>, Esc и кнопка закрывают, фокус — обратно на «Визитка». */
export function initCardSheet() {
  const dlg = document.querySelector<HTMLDialogElement>('[data-card]');
  const btn = document.querySelector<HTMLButtonElement>('[data-card-open]');
  if (!dlg || !btn || typeof dlg.showModal !== 'function') return;
  btn.addEventListener('click', () => { dlg.showModal(); btn.setAttribute('aria-expanded', 'true'); });
  dlg.addEventListener('close', () => { btn.setAttribute('aria-expanded', 'false'); btn.focus({ preventScroll: true }); });
  dlg.addEventListener('click', (e) => {
    const el = e.target as Element;
    if (e.target === dlg || el.closest('[data-card-close]')) dlg.close();
  });
}

export interface SheetState extends FlightApi, ProjectsApi {
  /** Пересчитать начала листов (resize, смена языка) */
  measure(): void;
  /** Вызвать в тике: прогресс, текущий лист, подпись высоты */
  tick(): void;
  select(slug: string, focus?: boolean): void;
}

/**
 * Состояние листа: начала листов для прогресса полёта, текущий лист (поле подшивки, класс окна), выбранный проект.
 * hasScene — сцена рисует (статичные рендеры проектов не нужны).
 */
export function initSheetState(o: { t(k: string): string; getScroll(): { y: number; limit: number } }): SheetState {
  const view = document.querySelector<HTMLElement>('[data-view-col]');
  const win = document.querySelector<HTMLElement>('[data-scene-view]');
  const alt = document.querySelector<HTMLElement>('[data-view-alt]');
  const blocks = SHEET_IDS.map((id) => document.getElementById(id));
  const binding = new Map<string, HTMLAnchorElement>();
  document.querySelectorAll<HTMLAnchorElement>('[data-binding]').forEach((a) => binding.set(a.dataset.binding!, a));
  let starts: number[] = [];
  let state = { progress: 0, index: 0, p: 0 };
  let sheet: SheetId | null = null;
  let altShown = -1;

  // лист начинается, когда его верх доходит до линии чтения — середины окна (как в сцене: READ_LINE 0,5)
  const measure = () => {
    starts = blocks.map((el) => (el ? el.getBoundingClientRect().top + window.scrollY - innerHeight * READ_LINE : Infinity));
  };

  // ---- проекты ----
  const items = [...document.querySelectorAll<HTMLElement>('[data-project]')];
  const stills = new Map<string, HTMLElement>();
  document.querySelectorAll<HTMLElement>('[data-project-still]').forEach((el) => stills.set(el.dataset.projectStill!, el));
  let selected: string | null = items.find((el) => el.classList.contains('is-sel'))?.dataset.project ?? null;
  const applySelection = () => {
    items.forEach((el) => {
      const on = el.dataset.project === selected;
      el.classList.toggle('is-sel', on);
      el.querySelector('[data-project-select]')?.setAttribute('aria-pressed', String(on));
    });
    stills.forEach((el, slug) => {
      const on = slug === selected;
      el.classList.toggle('is-on', on);
      // статичный рендер грузится только когда нужен (выбран и лист «Пет-проекты» без живой сцены)
      if (on && el instanceof HTMLImageElement && !el.src && el.dataset.src && view?.classList.contains('is-projects') && !view.classList.contains('has-scene')) {
        if (el.dataset.srcset) el.srcset = el.dataset.srcset;
        el.src = el.dataset.src;
      }
    });
    if (win) { if (selected) win.dataset.project = selected; else delete win.dataset.project; }
  };
  const select = (slug: string, focus = false) => {
    if (slug === selected) return;
    selected = slug;
    applySelection();
    document.dispatchEvent(new CustomEvent(PROJECT_SELECT_EVENT, { detail: { slug } }));
    if (focus) document.getElementById(`project-${slug}`)?.querySelector<HTMLElement>('[data-project-select]')?.focus({ preventScroll: true });
  };
  document.addEventListener('click', (e) => {
    const b = (e.target as Element).closest<HTMLElement>('[data-project-select]');
    if (b) { select(b.dataset.projectSelect!); return; }
    const a = (e.target as Element).closest<HTMLElement>('[data-project-link]');
    if (a) select(a.dataset.projectLink!);
  });
  applySelection();

  const setSheet = (i: number) => {
    const id = SHEET_IDS[i]!;
    if (id === sheet) return;
    sheet = id;
    binding.forEach((a, k) => { if (k === id) a.setAttribute('aria-current', 'location'); else a.removeAttribute('aria-current'); });
    view?.classList.toggle('is-projects', id === 'projects');
    if (win) win.dataset.sheetNow = id;
    applySelection();
    document.dispatchEvent(new CustomEvent(SHEET_CHANGE_EVENT, { detail: { id, index: i } }));
  };

  measure();
  return {
    measure,
    tick() {
      const s = o.getScroll();
      state = flightAt(s.y, starts, s.limit);
      setSheet(state.index);
      if (alt) {
        const m = Math.round(altitudeAt(state.progress));
        if (m !== altShown) { altShown = m; alt.textContent = o.t('v31.view.alt').replace('{m}', String(m)); }
      }
    },
    progress: () => state.progress,
    sheet: () => ({ id: SHEET_IDS[state.index]!, index: state.index, p: state.p }),
    selected: () => selected,
    active: () => sheet === 'projects',
    select,
  };
}

/**
 * Выбор движения пользователем (R31):
 *  - «Включить анимацию» — когда система просит меньше движения (prefers-reduced-motion, на Windows —
 *    «Эффекты анимации» выкл.), сайт статичен, но кнопка заметна; выбор запоминается (localStorage motion.enabled);
 *  - «Пауза анимации» — как у Indx: останавливает самодвижущееся (сцена, CSS-анимации), выбор запоминается
 *    (motion.paused). WCAG 2.2.2 «Пауза, стоп, скрыть».
 *  - «Продолжить анимацию» после авто-статики (С-ФС33): сцена ушла в статику по низкому fps и бросила
 *    `document` событие `scene:lowfps` → кнопка паузы в состоянии «Продолжить» (как на паузе, но motion.paused
 *    не пишется: это не выбор пользователя); нажатие → onResume (страница перезапускает сцену, remount).
 * В песочнице без localStorage выбор живёт до перезагрузки.
 */
export const SCENE_LOWFPS_EVENT = 'scene:lowfps';
export const MOTION_ENABLED_KEY = 'motion.enabled';
export const MOTION_PAUSED_KEY = 'motion.paused';

export interface MotionPrefs {
  /** prefers-reduced-motion: reduce */
  systemReduced: boolean;
  /** Пользователь нажал «Включить анимацию» */
  enabled: boolean;
  /** Итог: меньше движения */
  reduced: boolean;
  paused: boolean;
}

const memory = new Map<string, string>();
export const store = {
  get(k: string): string | null {
    try { return localStorage.getItem(k); } catch { return memory.get(k) ?? null; }
  },
  set(k: string, v: string | null) {
    try {
      if (v === null) localStorage.removeItem(k);
      else localStorage.setItem(k, v);
    } catch {
      if (v === null) memory.delete(k);
      else memory.set(k, v);
    }
  },
};

export function resolveMotion(systemReduced: boolean, enabled: boolean, paused: boolean): MotionPrefs {
  return { systemReduced, enabled, reduced: systemReduced && !enabled, paused };
}

export function readMotionPrefs(win: Window = window): MotionPrefs {
  const systemReduced = win.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  return resolveMotion(systemReduced, store.get(MOTION_ENABLED_KEY) === '1', store.get(MOTION_PAUSED_KEY) === '1');
}

export interface MotionControls {
  prefs: MotionPrefs;
  /** Сцена погасла сама (low-fps): кнопка показывает «Продолжить анимацию» */
  readonly stalled: boolean;
  /** Снять слушатель scene:lowfps (тесты) */
  dispose(): void;
}

/**
 * Кнопки в [data-motion-ctl] (разметка — src/render/pages.ts → motionControls).
 * onEnable — после нажатия «Включить анимацию» (страница переводит сцену в полный режим);
 * onPause — переключение паузы;
 * onResume — «Продолжить анимацию» после авто-статики (scene:lowfps): перезапуск сцены.
 */
export function initMotionControls(o: {
  prefs: MotionPrefs;
  t(key: string): string;
  onEnable(): void;
  onPause(paused: boolean): void;
  onResume?(): void;
  root?: ParentNode;
}): MotionControls | null {
  const root = o.root ?? document;
  const box = root.querySelector<HTMLElement>('[data-motion-ctl]');
  const enable = box?.querySelector<HTMLButtonElement>('[data-motion-enable]');
  const pause = box?.querySelector<HTMLButtonElement>('[data-motion-pause]');
  if (!box || !enable || !pause) return null;
  const prefs = { ...o.prefs };
  const html = document.documentElement;
  // С-ФС33: сцена ушла в статику по низкому fps — движения нет, но пользователь паузу не выбирал
  let stalled = false;

  html.classList.toggle('motion-enabled', prefs.enabled);
  html.classList.toggle('motion-reduced', prefs.reduced);
  const label = pause.querySelector<HTMLElement>('.motion-ctl__label');
  const render = () => {
    enable.hidden = !prefs.reduced;
    pause.hidden = prefs.reduced;
    const stopped = prefs.paused || stalled;
    pause.setAttribute('aria-pressed', String(stopped));
    // QA B10: подпись говорит, что сделает нажатие; ключ словаря меняется вместе с ней (смена языка подхватит)
    if (label) {
      const key = stopped ? 'ui.motionResume' : 'ui.motionPause';
      if (label.dataset.i18n !== key) {
        label.dataset.i18n = key;
        label.textContent = o.t(key);
      }
    }
    html.classList.toggle('motion-paused', prefs.paused && !prefs.reduced);
    box.hidden = false;
  };

  enable.addEventListener('click', () => {
    prefs.enabled = true;
    prefs.reduced = false;
    store.set(MOTION_ENABLED_KEY, '1');
    html.classList.add('motion-enabled');
    html.classList.remove('motion-reduced');
    if (prefs.paused) { prefs.paused = false; store.set(MOTION_PAUSED_KEY, null); }
    stalled = false;
    render();
    pause.focus({ preventScroll: true }); // кнопка, на которой был фокус, исчезла
    o.onEnable();
  });
  pause.addEventListener('click', () => {
    if (stalled) {
      // «Продолжить анимацию» после авто-статики: тот же путь, что «Включить анимацию» (remount);
      // если поверх стояла и пауза пользователя — нажатие снимает и её
      stalled = false;
      if (prefs.paused) { prefs.paused = false; store.set(MOTION_PAUSED_KEY, null); }
      render();
      (o.onResume ?? o.onEnable)();
      return;
    }
    prefs.paused = !prefs.paused;
    store.set(MOTION_PAUSED_KEY, prefs.paused ? '1' : null);
    render();
    o.onPause(prefs.paused);
  });
  const onLowFps = () => {
    // в режиме «меньше движения» видна «Включить анимацию» — она и так перезапускает сцену
    if (prefs.reduced) return;
    stalled = true;
    render();
  };
  document.addEventListener(SCENE_LOWFPS_EVENT, onLowFps);

  render();
  return {
    prefs,
    get stalled() { return stalled; },
    dispose: () => document.removeEventListener(SCENE_LOWFPS_EVENT, onLowFps),
  };
}

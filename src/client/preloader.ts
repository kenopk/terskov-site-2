/**
 * Прелоадер «лог загрузки по UART» (motion timelines 1a, storyboard A1, UX states 4).
 * Раунд 2 (АД п. 5): прелоадер прозрачный — под ним сразу мир (небо, имя), лог — HUD-панель в углу.
 * Строки — site.json → preloader.lines (тексты копирайтера), каждая выводится в момент своего
 * реального события: шрифты, постер неба, проекты, прокрутка, события сцены (WebGL, модель, свет).
 *  - одна готовая строка печатается посимвольно (8 мс/символ), две и больше — пачкой по 40 мс;
 *  - префикс [мс] — реальное время от начала навигации;
 *  - минимум показа 1,2 с от первого символа, передача не позже 3,2 с от навигации;
 *  - повторный заход в сессии — две строки, ≤ 0,5 с; reduced motion — строки целиком, ≤ 1,2 с;
 *  - пропуск: кнопка, клик, клавиша (кроме Tab и модификаторов) — готовые строки за 0,12 с, короткое сворачивание.
 */
import { gsap } from 'gsap';
import type { PreloaderEvent } from '../content/schema.ts';
import { M } from './motion/eases.ts';

export interface PreloaderOptions {
  root: HTMLElement;
  lines: Partial<Record<PreloaderEvent, string>>;
  /** Какие события нужны до «ready» (кроме start/lang/ready) */
  required: PreloaderEvent[];
  /** Ждём ли модель от сцены (сцена есть) */
  expectModel: boolean;
  reduced: boolean;
  repeat: boolean;
  vars: Record<string, string | number>;
  announce?: (text: string) => void;
  label?: string;
}

export interface Preloader {
  event(name: PreloaderEvent, vars?: Record<string, string | number>): void;
  progress(fraction: number, kb?: number): void;
  /** Разрешается в начале сворачивания (момент H — передача в сцену) */
  handover: Promise<{ skipped: boolean }>;
  /** Разрешается, когда прелоадер убран из DOM */
  gone: Promise<void>;
}

const MODEL_DONE: PreloaderEvent[] = ['model', 'model_fail', 'webgl_fail'];
const SCENE_LATE: PreloaderEvent[] = ['fly_in', 'close_up', 'return', 'parked'];

const now = () => performance.now() / 1000;
/**
 * Подстановка {name}. Значения нет — убираем и пустой «хвост» вокруг него (QA B12: было «ok,  KB»):
 * «, {kb} KB» / « {kb} KB» исчезают целиком, остальные — пустой строкой.
 */
export const fill = (s: string, vars: Record<string, string | number>) => s
  .replace(/,?\s*\{(\w+)\}\s*(KB|КБ|%)/g, (m, k: string) => (vars[k] === undefined || vars[k] === '' ? '' : m))
  .replace(/\{(\w+)\}/g, (_, k: string) => String(vars[k] ?? ''));
/** Метка [мс]: внутри — неразрывные пробелы, чтобы перенос строки (В2) не разрывал её */
const stamp = () => `[${String(Math.round(performance.now())).padStart(4, '\u00a0')}\u00a0ms] `;
const wait = (s: number) => new Promise<void>((r) => window.setTimeout(r, s * 1000));

export function startPreloader(o: PreloaderOptions): Preloader {
  const log = o.root.querySelector<HTMLElement>('[data-preloader-log]')!;
  const bar = o.root.querySelector<HTMLElement>('[data-preloader-bar]');
  const pct = o.root.querySelector<HTMLElement>('[data-preloader-pct]');
  const skipBtn = o.root.querySelector<HTMLButtonElement>('[data-preloader-skip]');
  const cursor = document.createElement('span');
  cursor.className = 'preloader__cursor';
  // В2: неразрывный пробел — курсор переносится вместе с последним словом, а не один на новую строку
  cursor.textContent = '\u00a0';

  const queue: string[] = [];
  const seen = new Set<PreloaderEvent>();
  let printing = false;
  let firstCharAt = 0;
  let modelFraction = 0;
  let readyQueued = false;
  let folding = false;
  let skipped = false;
  let resolveHandover!: (v: { skipped: boolean }) => void;
  let resolveGone!: () => void;
  const handover = new Promise<{ skipped: boolean }>((r) => (resolveHandover = r));
  const gone = new Promise<void>((r) => (resolveGone = r));

  o.root.hidden = false;
  document.documentElement.classList.add('is-loading');
  o.announce?.(o.label ?? '');

  const updateBar = () => {
    const req = o.required.length + (o.expectModel ? 1 : 0);
    const done = o.required.filter((e) => seen.has(e)).length + (o.expectModel ? (MODEL_DONE.some((e) => seen.has(e)) ? 1 : modelFraction) : 0);
    const f = req ? Math.min(1, done / req) : 1;
    if (bar) bar.style.clipPath = `inset(0 ${((1 - f) * 100).toFixed(2)}% 0 0)`;
    if (pct) pct.textContent = `${Math.round(f * 100)}\u00a0%`;
  };

  // О1/В2 (v3.1): строка лога не обрезается — длинная переносится по словам внутри панели (white-space: pre-wrap);
  // курсор — внутри текущей строки, сразу после текста (в конце последней строки переноса); старые строки уходят вверх
  const follow = () => { log.scrollTop = log.scrollHeight; };
  /** Строка: <span.preloader__line><span.preloader__text>текст</span><курсор></span> */
  const newLine = () => {
    const line = document.createElement('span');
    line.className = 'preloader__line';
    const text = document.createElement('span');
    text.className = 'preloader__text';
    line.append(text, cursor);
    log.append(line);
    follow();
    return text;
  };

  const typeLine = async (text: string) => {
    const line = newLine();
    if (o.reduced || skipped) { line.textContent = text; return; }
    cursor.classList.add('is-solid');
    for (let i = 1; i <= text.length; i++) {
      line.textContent = text.slice(0, i);
      if (i % 2 === 0) { follow(); await wait(M.preloader.charInterval * 2); }
    }
    follow();
    cursor.classList.remove('is-solid');
  };

  const pump = async () => {
    if (printing) return;
    printing = true;
    while (queue.length) {
      if (!firstCharAt) firstCharAt = now();
      const first = log.childElementCount === 0;
      const text = queue.shift()!;
      const isReady = text.endsWith(o.lines.ready ?? '\u0000');
      if ((queue.length === 0 || first || isReady) && !o.reduced && !skipped) await typeLine(text);
      else {
        newLine().textContent = text;
        if (!o.reduced && !skipped) await wait(M.preloader.burstLineInterval);
      }
    }
    printing = false;
    if (readyQueued && !folding) void fold();
  };

  let started = false;
  const early: Array<[PreloaderEvent, Record<string, string | number>]> = [];
  let lastKb: number | undefined;
  const push = (name: PreloaderEvent, vars: Record<string, string | number> = {}) => {
    const tpl = o.lines[name];
    if (!tpl || folding) return;
    if (!started && name !== 'start') { early.push([name, vars]); return; }
    queue.push(stamp() + fill(tpl, { ...o.vars, ...vars }));
    void pump();
  };

  const canHandover = () =>
    o.required.every((e) => seen.has(e)) && (!o.expectModel || MODEL_DONE.some((e) => seen.has(e)));

  const tryReady = async () => {
    if (readyQueued || !started) return;
    const limit = o.repeat ? M.preloader.repeatMax : o.reduced ? M.preloader.reducedMax : M.preloader.maxUntilHandover;
    if (!canHandover() && now() < limit && !skipped) return;
    readyQueued = true;
    // минимум показа (кроме повторного захода, reduced motion и пропуска)
    if (!o.repeat && !o.reduced && !skipped) {
      const left = M.preloader.minVisible - (now() - (firstCharAt || now()));
      if (left > 0) await wait(left);
    }
    queue.push(stamp() + (o.lines.ready ?? 'ready'));
    void pump();
  };

  const fold = async () => {
    folding = true;
    detach();
    const lines = [...log.querySelectorAll('.preloader__line')];
    resolveHandover({ skipped });
    try { sessionStorage.setItem('preloader.seen', '1'); } catch { /* песочница */ }
    document.documentElement.classList.remove('is-loading');
    // С-ФС22: страховка — при редких кадрах (фон, iframe, слабый телефон) lagSmoothing растягивает таймлайн на секунды;
    // через длительность сворачивания + 0,6 с прелоадер снимается в любом случае
    let gone = false;
    const finish = () => { if (gone) return; gone = true; tl.kill(); o.root.remove(); resolveGone(); };
    const tl = gsap.timeline({ onComplete: finish });
    window.setTimeout(finish, ((o.reduced ? M.micro : (skipped || o.repeat ? 0.5 : M.preloader.hold + 0.8)) + 0.6) * 1000);
    if (o.reduced) {
      tl.to(o.root, { opacity: 0, duration: M.micro, ease: 'enter' });
      return;
    }
    cursor.remove();
    const each = Math.min(M.preloader.foldEach, M.preloader.foldMax / Math.max(1, lines.length - 1));
    const short = skipped || o.repeat;
    // v3.1: строки гаснут снизу вверх, затем лист лоадера уходит (прозрачность — фон непрозрачный, размытия нет)
    tl.to(lines.slice(-7), { opacity: 0, duration: M.short, ease: 'exit', stagger: each }, short ? 0 : M.preloader.hold)
      .to(o.root, { opacity: 0, duration: short ? 0.3 : 0.45, ease: 'exit' }, short ? 0.1 : M.preloader.hold + 0.2);
  };

  // ---- пропуск ----
  const skip = (e: Event) => {
    if (e instanceof KeyboardEvent && (e.key === 'Tab' || e.key === 'Shift' || e.key === 'Control' || e.key === 'Alt' || e.key === 'Meta')) return;
    if (skipped || folding) return;
    skipped = true;
    void tryReady();
  };
  const opts = { capture: true } as const;
  const detach = () => {
    window.removeEventListener('pointerdown', skip, opts);
    window.removeEventListener('keydown', skip, opts);
    window.removeEventListener('wheel', skip, opts);
  };
  window.addEventListener('pointerdown', skip, opts);
  window.addEventListener('keydown', skip, opts);
  window.addEventListener('wheel', skip, opts);
  skipBtn?.addEventListener('click', skip);

  // ---- первые строки ----
  window.setTimeout(() => {
    push('start');
    started = true;
    if (o.repeat) { void tryReady(); return; }
    push('lang');
    if (o.reduced) push('reduced_motion');
    early.splice(0).forEach(([n, v]) => push(n, v));
    void tryReady();
  }, (o.repeat || o.reduced ? 0 : M.preloader.firstLineDelay) * 1000);

  // жёсткий предел
  const limit = o.repeat ? M.preloader.repeatMax : o.reduced ? M.preloader.reducedMax : M.preloader.maxUntilHandover;
  window.setTimeout(() => void tryReady(), Math.max(0, limit - now()) * 1000 + 20);
  updateBar();

  return {
    event(name, vars) {
      if (seen.has(name) && name !== 'model_progress') return;
      seen.add(name);
      if (name === 'model') modelFraction = 1;
      updateBar();
      if (SCENE_LATE.includes(name) && (folding || readyQueued)) return;
      // размер модели: от сцены или последний из progress() (QA B12)
      if (name === 'model' && vars?.kb === undefined && lastKb !== undefined) vars = { ...vars, kb: lastKb };
      if (!o.repeat && !readyQueued) push(name, vars);
      void tryReady();
    },
    progress(fraction, kb) {
      if (kb !== undefined && kb > 0) lastKb = Math.round(kb);
      modelFraction = Math.max(modelFraction, Math.min(1, fraction));
      updateBar();
      // строка с процентом — не чаще, чем раз в четверть
      const step = Math.floor(modelFraction * 4);
      if (!o.repeat && !readyQueued && step > 0 && step < 4 && !seen.has(`model_progress_${step}` as PreloaderEvent)) {
        seen.add(`model_progress_${step}` as PreloaderEvent);
        push('model_progress', { pct: Math.round(modelFraction * 100), kb: kb ?? '' });
      }
    },
    handover,
    gone,
  };
}

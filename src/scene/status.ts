/**
 * Прозрачный отказ (R31): window.__scene = { status, reason, details, … } + console.warn с причиной;
 * видимая плашка — при ?debug или по трём нажатиям D подряд (за 1,5 с).
 */
import type { ModeReason, Quality, SceneMode, SceneProfile } from './core/mode.ts';

export type SceneStatusName = 'starting' | 'running' | 'static' | 'failed';

export type FailReason =
  | ModeReason
  /** не загрузился чанк сцены (controller + three.js) */
  | 'chunk-load'
  /** рендерер не создался */
  | 'renderer'
  /** ошибка компиляции шейдера */
  | 'shader'
  /** потерян WebGL-контекст */
  | 'context-lost'
  /** исключение в коде сцены */
  | 'exception'
  /** модель дрона не загрузилась (небо и витрина продолжают работать) */
  | 'model';

export interface SceneStatusEvent {
  t: number;
  status: SceneStatusName;
  reason: FailReason;
  details: string;
}

export interface SceneStatus {
  status: SceneStatusName;
  reason: FailReason;
  details: string;
  mode: SceneMode | null;
  quality: Quality | null;
  /** R40: профиль полной сцены (lite — телефон/планшет) */
  profile?: SceneProfile;
  /** уровень снижения качества по fps (0 — без снижения) */
  qualityLevel: number;
  /** R38: текущее качество — pixelRatio, доля разрешения неба, небо раз в N кадров, fps окна замера (передний план) */
  q?: { dpr: number; sky: number; skyEvery: number; fps: number; fx?: number };
  /** Ф1: сцена не уйдёт в статичный режим сама (посетитель вернул анимацию после авто-статики в этом сеансе) */
  keepAlive?: boolean;
  /** состояние моделей витрины по slug */
  showcase: Record<string, string>;
  /** модель дрона: loading | ready | failed */
  drone: string;
  events: SceneStatusEvent[];
}

/** Ф1: ключ sessionStorage — посетитель вернул анимацию после авто-статики (низкий fps) */
export const KEEP_ALIVE_KEY = 'scene.keepAlive';
/** Ф1: ключ sessionStorage — сцена в этом сеансе сама уходила в статичный режим по низкому fps */
export const LOW_FPS_KEY = 'scene.lowFps';

/**
 * Ф1: повторный mount после авто-статики по низкому fps («Продолжить анимацию» / «Включить анимацию») —
 * значит, посетитель хочет 3D: до конца сеанса сцена сама не выключается. Запоминается в sessionStorage.
 */
export function resolveKeepAlive(prev: { status: SceneStatusName; reason: FailReason } | null, store: Pick<Storage, 'getItem' | 'setItem'> | null): boolean {
  let keep = false;
  try {
    keep = store?.getItem(KEEP_ALIVE_KEY) === '1';
  } catch {
    keep = false;
  }
  if (!keep && prev && prev.status === 'static' && prev.reason === 'low-fps') {
    keep = true;
    try {
      store?.setItem(KEEP_ALIVE_KEY, '1');
    } catch {
      /* песочница */
    }
  }
  return keep;
}

type Win = typeof globalThis & { __scene?: SceneStatus };

export class StatusBoard {
  readonly s: SceneStatus;
  private plate: HTMLElement | null = null;
  private presses: number[] = [];
  private readonly onKey = (e: KeyboardEvent) => this.key(e);

  constructor() {
    this.s = {
      status: 'starting', reason: 'ok', details: '', mode: null, quality: null, qualityLevel: 0,
      showcase: {}, drone: 'idle', events: [],
    };
    (globalThis as Win).__scene = this.s;
    if (typeof window !== 'undefined') {
      window.addEventListener('keydown', this.onKey);
      try {
        if (new URLSearchParams(location.search).has('debug')) this.showPlate();
      } catch {
        /* нет location */
      }
    }
  }

  set(status: SceneStatusName, reason: FailReason, details = ''): void {
    const s = this.s;
    s.status = status;
    s.reason = reason;
    s.details = details;
    s.events.push({ t: Math.round(performance.now()), status, reason, details });
    if (s.events.length > 40) s.events.shift();
    if (status === 'failed') console.warn(`scene: отказ — ${reason}${details ? `: ${details}` : ''}. Подробно: window.__scene`);
    else if (status === 'static') console.warn(`scene: статичный режим — ${reason}${details ? `: ${details}` : ''}`);
    else if (status === 'running') console.info(`scene: работает (${s.quality ?? '?'})${details ? ` — ${details}` : ''}`);
    this.render();
  }

  /** Замечание без смены статуса (например, модель проекта не найдена). */
  note(reason: FailReason, details: string): void {
    this.s.events.push({ t: Math.round(performance.now()), status: this.s.status, reason, details });
    if (this.s.events.length > 40) this.s.events.shift();
    console.warn(`scene: ${reason} — ${details}`);
    this.render();
  }

  patch(p: Partial<Pick<SceneStatus, 'mode' | 'profile' | 'quality' | 'qualityLevel' | 'drone' | 'q' | 'keepAlive'>>): void {
    Object.assign(this.s, p);
    this.render();
  }

  showcase(slug: string, state: string): void {
    if (this.s.showcase[slug] === state) return;
    this.s.showcase[slug] = state;
    this.render();
  }

  private key(e: KeyboardEvent): void {
    if (e.key !== 'd' && e.key !== 'D' && e.key !== 'в' && e.key !== 'В') return;
    const t = e.target as HTMLElement | null;
    if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
    const now = performance.now();
    this.presses = this.presses.filter((p) => now - p < 1500);
    this.presses.push(now);
    if (this.presses.length >= 3) {
      this.presses = [];
      if (this.plate) this.hidePlate();
      else this.showPlate();
    }
  }

  get plateVisible(): boolean {
    return this.plate != null;
  }

  private showPlate(): void {
    if (this.plate || typeof document === 'undefined' || !document.body) return;
    const el = document.createElement('div');
    el.setAttribute('aria-hidden', 'true');
    el.dataset.sceneStatus = '';
    Object.assign(el.style, {
      position: 'fixed', right: '8px', bottom: '8px', zIndex: '1001', maxWidth: 'min(520px, 92vw)', margin: '0', padding: '10px 12px',
      font: '12px/1.45 ui-monospace, monospace', color: '#e9f0ff', background: 'rgba(8, 16, 48, 0.82)',
      borderRadius: '6px', pointerEvents: 'none', whiteSpace: 'pre-wrap',
    });
    document.body.appendChild(el);
    this.plate = el;
    this.render();
  }

  private hidePlate(): void {
    this.plate?.remove();
    this.plate = null;
  }

  private render(): void {
    if (!this.plate) return;
    const s = this.s;
    const sc = Object.entries(s.showcase).map(([k, v]) => `  ${k}: ${v}`).join('\n');
    this.plate.textContent = [
      `сцена: ${s.status} · причина: ${s.reason}`,
      s.details ? `  ${s.details}` : '',
      `режим ${s.mode ?? '—'}${s.profile ? ` (${s.profile})` : ''} · качество ${s.quality ?? '—'} (уровень ${s.qualityLevel}) · дрон ${s.drone}`,
      s.q ? `  dpr ${s.q.dpr} · небо ${s.q.sky}${s.q.skyEvery > 1 ? ' через кадр' : ''} · fps ${Number.isFinite(s.q.fps) ? s.q.fps : '—'} (передний план)` : '',
      sc ? `витрина:\n${sc}` : '',
      `последние события:\n${s.events.slice(-5).map((e) => `  ${(e.t / 1000).toFixed(1)} с ${e.status}/${e.reason} ${e.details}`).join('\n')}`,
      'D×3 — скрыть',
    ].filter(Boolean).join('\n');
  }

  destroy(): void {
    if (typeof window !== 'undefined') window.removeEventListener('keydown', this.onKey);
    this.hidePlate();
  }
}

/** Проба WebGL2 с понятной причиной отказа. */
export function probeWebGL2(): { ok: boolean; caveat?: boolean; details?: string } {
  try {
    if (typeof WebGL2RenderingContext === 'undefined') return { ok: false, details: 'no-api: в браузере нет WebGL2RenderingContext' };
    const tryCtx = (caveat: boolean) => {
      const c = document.createElement('canvas');
      const gl = c.getContext('webgl2', { failIfMajorPerformanceCaveat: caveat }) as WebGL2RenderingContext | null;
      const ok = Boolean(gl);
      gl?.getExtension('WEBGL_lose_context')?.loseContext();
      return ok;
    };
    if (tryCtx(true)) return { ok: true };
    if (tryCtx(false)) return { ok: true, caveat: true, details: 'major performance caveat (программная отрисовка или GPU в чёрном списке)' };
    return { ok: false, details: 'context-null: getContext("webgl2") вернул null (выключено аппаратное ускорение, песочница, драйвер)' };
  } catch (e) {
    return { ok: false, details: `exception: ${String(e)}` };
  }
}

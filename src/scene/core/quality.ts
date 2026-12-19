/**
 * Адаптивное качество (R31, R38): сцену не выключаем, а упрощаем — и возвращаем качество, когда запас есть.
 * Лестница: pixelRatio −0,25 до 1 → разрешение неба 0,35 → 0,25 (на десктопе небо не ниже 0,5) → небо через кадр.
 *
 * Замер — скользящее окно кадров переднего плана: не учитываются кадры скрытой вкладки и паузы > 100 мс
 * (троттлинг rAF фонового окна, сборка мусора, просыпание вкладки). Снижение — среднее И медиана окна
 * дольше порога; после шага окно очищается и действует пауза. Возврат (раунд 2, живая проверка: качество
 * застревало на уровне 1 — на 60 Гц одиночные «рывки» обнуляли счётчик «5 с подряд») — запас копится, пока
 * окно здорово (медиана ≤ 0,85 порога и среднее ≤ порога), рывок не обнуляет, а списывает вдвое; 5 с запаса →
 * шаг вверх. Плюс «проба»: если 15 с на сниженном уровне снижать нечего (среднее ≤ порога), шаг вверх всё равно —
 * просадка вернёт обратно. Не выше стартового уровня; если после возврата снова медленно — следующий возврат
 * и проба ждут вдвое дольше (5 → 10 → 20 с…, проба 15 → 30 → 60 с).
 *
 * Ф1 (финальная приёмка, Intel UHD 610, 1920×1056, dpr 1, 17 fps): под основной лестницей — «глубокий ярус»
 * (deepLadder): профиль lite на десктопе (небо 0,25, меньше шагов облаков, без следов; панели без размытия —
 * класс is-lowfx), небо через кадр, затем render scale 0,8 → 0,7 → 0,6 (pixelRatio < 1: холст меньше, CSS
 * растягивает его на окно), небо 0,2 CSS-пикселя раз в 3 кадра, без тени дрона и с редкой пересборкой
 * окружения. В глубокий ярус регулятор сам не спускается (его порог — 50 кадров/с, это не повод мылить
 * картинку на нормальном ПК): туда переводит LowFpsWatch при fps < 24 дольше 4 с. Внутри яруса шаги вниз —
 * при fps < 24, вверх — при запасе (≥ 28 кадров/с), выход из яруса — по обычному порогу.
 * Чистая логика (tests/scene/quality.test.ts, tests/scene/quality-deep.test.ts).
 */
export interface QualityState {
  /** pixelRatio рендерера; < 1 — render scale (холст меньше окна, растяжка CSS) */
  dpr: number;
  /** доля разрешения холста для неба */
  skyScale: number;
  /** небо пересчитывается раз в N кадров (между ними — растяжка прошлого кадра) */
  skyEvery: number;
  level: number;
  /**
   * Ф1: эффекты. 0 — полные; 1 — облегчённые (как профиль lite: цель неба ≤ 640 px, 18 шагов облаков, без
   * концевых следов); 2 — минимальные (ещё меньше шагов облаков, без тени дрона, окружение пересобирается реже).
   */
  fx?: number;
  /** Ф1: панели страницы без backdrop-filter (класс is-lowfx на <html>) */
  lowfx?: boolean;
}

/** Ф1: шаги марша облаков по уровню эффектов (fx 0 — шагов по умолчанию, без изменения). */
export const FX_STEPS = { 1: 18, 2: 14 } as const;
/** Ф1: окружение (PMREM) пересобирается не чаще, с: fx 0–1 — 0,4; fx 2 — 2. */
export const FX_ENV_GAP = { 0: 0.4, 1: 0.4, 2: 2 } as const;

export interface GovernorOpts {
  dprStart: number;
  minDpr: number;
  step: number;
  frameMsThreshold: number;
  /** длина окна, кадров */
  framesWindow: number;
  /** стартовое качество low: сразу pixelRatio 1 и небо пониже */
  low?: boolean;
  /** десктоп: небо не ниже 0,5 разрешения CSS-пикселя */
  desktop?: boolean;
  /** R40: облегчённый профиль (телефон/планшет) — своя короткая лестница liteLadder */
  lite?: boolean;
  /** кадры длиннее — паузы, не считаются, мс */
  gapMs?: number;
  /** сколько мс запаса до возврата */
  recoverMs?: number;
  /** Ф1: порог кадра в глубоком ярусе, мс (по умолчанию 1000/24) */
  deepFrameMs?: number;
  /** Ф1: без глубокого яруса (старое поведение) */
  noDeep?: boolean;
  /** проба вверх после стольких мс на сниженном уровне без просадки */
  probeMs?: number;
}

export interface GovernorStats {
  /** средняя длительность кадра в окне, мс (NaN — окно пустое) */
  meanMs: number;
  fps: number;
  /** сколько мс подряд кадры с запасом */
  headroomMs: number;
}

const SKY_STEPS = [0.5, 0.35, 0.25];

/** Лестница уровней от лучшего к худшему. */
export function qualityLadder(dprStart: number, minDpr: number, step: number, desktop: boolean): QualityState[] {
  const out: QualityState[] = [];
  const sky0 = dprStart > 1.25 ? 0.4 : 0.5;
  let dpr = dprStart;
  out.push({ dpr, skyScale: sky0, skyEvery: 1, level: 0 });
  while (dpr - step >= minDpr - 1e-6) {
    dpr = Math.round((dpr - step) * 100) / 100;
    out.push({ dpr, skyScale: dpr > 1.25 ? sky0 : Math.max(sky0, 0.5), skyEvery: 1, level: 0 });
  }
  if (dpr > minDpr + 1e-6) {
    dpr = minDpr;
    out.push({ dpr, skyScale: 0.5, skyEvery: 1, level: 0 });
  }
  // небо: на десктопе — не ниже 0,5 CSS-пикселя (skyScale·dpr ≥ 0,5)
  const floor = desktop ? 0.5 / Math.max(dpr, 1e-3) : 0;
  for (const s of SKY_STEPS.slice(1)) if (s >= floor - 1e-6) out.push({ dpr, skyScale: s, skyEvery: 1, level: 0 });
  const last = out[out.length - 1]!;
  out.push({ dpr, skyScale: last.skyScale, skyEvery: 2, level: 0 });
  // убрать повторы, проставить уровни
  const uniq: QualityState[] = [];
  for (const s of out) {
    const p = uniq[uniq.length - 1];
    if (p && p.dpr === s.dpr && p.skyScale === s.skyScale && p.skyEvery === s.skyEvery) continue;
    uniq.push({ ...s, level: uniq.length });
  }
  return uniq;
}

/**
 * R40: лестница облегчённого профиля (телефон/планшет): pixelRatio не выше 1,5, небо 0,3 разрешения холста
 * (и не шире 960 px — SkyPass), затем dpr 1,25 → 1, небо 0,25, небо через кадр.
 */
export const LITE = { dprMax: 1.5, sky: 0.3, skyLow: 0.25, cloudSteps: 18 } as const;

/**
 * Ф1: глубокий ярус под основной лестницей. На десктопе — сначала профиль lite (dpr не выше 1, небо 0,25,
 * эффекты облегчённые), на телефоне (уже lite) — сразу render scale. Дальше render scale 0,8 → 0,7 → 0,6,
 * небо не мельче 0,2 CSS-пикселя (skyScale — доля холста, поэтому при dpr < 1 доля больше), раз в 2–3 кадра.
 * Уровни не проставлены (их ставит QualityGovernor).
 */
export function deepLadder(fromLite: boolean, baseDpr = 1): QualityState[] {
  const d = Math.min(1, baseDpr);
  const css = (dpr: number, c: number) => Math.round(Math.max(0.25, c / dpr) * 100) / 100;
  const out: QualityState[] = [];
  if (!fromLite) {
    out.push({ dpr: d, skyScale: LITE.skyLow, skyEvery: 1, level: 0, fx: 1, lowfx: true });
    out.push({ dpr: d, skyScale: LITE.skyLow, skyEvery: 2, level: 0, fx: 1, lowfx: true });
  }
  out.push({ dpr: 0.8, skyScale: css(0.8, 0.2), skyEvery: 2, level: 0, fx: 2, lowfx: true });
  out.push({ dpr: 0.7, skyScale: css(0.7, 0.2), skyEvery: 3, level: 0, fx: 2, lowfx: true });
  out.push({ dpr: DEEP_MIN_DPR, skyScale: css(DEEP_MIN_DPR, 0.2), skyEvery: 3, level: 0, fx: 2, lowfx: true });
  return out;
}

/** Ф1: нижний render scale (pixelRatio) глубокого яруса. */
export const DEEP_MIN_DPR = 0.6;

export function liteLadder(dprStart: number, minDpr = 1): QualityState[] {
  const out: QualityState[] = [];
  let dpr = Math.min(LITE.dprMax, Math.max(minDpr, dprStart));
  out.push({ dpr, skyScale: LITE.sky, skyEvery: 1, level: 0 });
  while (dpr - 0.25 >= minDpr - 1e-6) {
    dpr = Math.round((dpr - 0.25) * 100) / 100;
    out.push({ dpr, skyScale: LITE.sky, skyEvery: 1, level: 0 });
  }
  out.push({ dpr, skyScale: LITE.skyLow, skyEvery: 1, level: 0 });
  out.push({ dpr, skyScale: LITE.skyLow, skyEvery: 2, level: 0 });
  return out.map((s, i) => ({ ...s, level: i }));
}

export class QualityGovernor {
  private readonly o: Required<Omit<GovernorOpts, 'low' | 'desktop' | 'lite'>> & { low: boolean; desktop: boolean; lite: boolean };
  readonly ladder: QualityState[];
  /** Ф1: индекс первой ступени глубокого яруса (= длина основной лестницы) */
  readonly deepIdx: number;
  private idx: number;
  private readonly minIdx: number;
  private win: number[] = [];
  private cooldownMs = 0;
  private headroomMs = 0;
  private recoverNeedMs: number;
  private probeNeedMs: number;
  private levelMs = 0;
  private lastUpAt = -Infinity;
  private clockMs = 0;

  constructor(o: GovernorOpts) {
    this.o = {
      gapMs: 100,
      recoverMs: 5000,
      probeMs: 15000,
      deepFrameMs: 1000 / 24,
      noDeep: false,
      low: false,
      desktop: false,
      lite: false,
      ...o,
    } as QualityGovernor['o'];
    const base = o.lite ? liteLadder(o.dprStart, Math.max(1, o.minDpr)) : qualityLadder(o.dprStart, o.minDpr, o.step, Boolean(o.desktop));
    const deep = this.o.noDeep ? [] : deepLadder(Boolean(o.lite), base[base.length - 1]!.dpr);
    this.deepIdx = base.length;
    this.ladder = [...base, ...deep].map((s, i) => ({ ...s, fx: s.fx ?? 0, lowfx: s.lowfx ?? false, level: i }));
    if (o.lite) {
      // слабый телефон — сразу dpr 1
      const i = o.low ? this.ladder.findIndex((s) => s.dpr <= 1 + 1e-6) : 0;
      this.idx = i >= 0 ? i : 0;
    } else if (o.low) {
      // dpr 1 (или минимум) и небо на ступень ниже (на десктопе — не ниже 0,5)
      const d1 = Math.max(o.minDpr, Math.min(1, o.dprStart));
      const i = this.ladder.findIndex((s) => s.dpr <= d1 + 1e-6 && s.skyEvery === 1 && (o.desktop ? true : s.skyScale <= 0.35 + 1e-6));
      this.idx = i >= 0 ? i : this.ladder.length - 1;
    } else this.idx = 0;
    this.minIdx = this.idx;
    this.recoverNeedMs = this.o.recoverMs;
    this.probeNeedMs = this.o.probeMs;
  }

  get state(): QualityState {
    return { ...this.ladder[this.idx]! };
  }

  /** На самой нижней ступени (глубокого яруса). */
  get exhausted(): boolean {
    return this.idx >= this.ladder.length - 1;
  }

  /** Ф1: на нижней ступени основной лестницы (дальше — только в глубокий ярус, по LowFpsWatch). */
  get atBaseBottom(): boolean {
    return this.idx === this.deepIdx - 1;
  }

  /** Ф1: в глубоком ярусе. */
  get deep(): boolean {
    return this.idx >= this.deepIdx;
  }

  private thrAt(i: number): number {
    return i >= this.deepIdx ? this.o.deepFrameMs : this.o.frameMsThreshold;
  }

  get stats(): GovernorStats {
    const n = this.win.length;
    const mean = n ? this.win.reduce((s, x) => s + x, 0) / n : NaN;
    return { meanMs: mean, fps: n ? 1000 / mean : NaN, headroomMs: this.headroomMs };
  }

  /**
   * Кадр: deltaMs между кадрами; hidden — вкладка скрыта (кадр не считается).
   * Возвращает новое состояние, если качество изменилось (вниз или вверх), иначе null.
   */
  frame(deltaMs: number, hidden = false): QualityState | null {
    if (hidden || !(deltaMs > 0) || deltaMs > this.o.gapMs) return null;
    this.clockMs += deltaMs;
    this.levelMs += deltaMs;
    // Ф1: в глубоком ярусе порог — 24 кадра/с; вверх — по порогу ступени выше (выход из яруса — обычный)
    const thr = this.thrAt(this.idx);
    const thrUp = this.thrAt(this.idx - 1);
    this.win.push(deltaMs);
    if (this.win.length > this.o.framesWindow) this.win.shift();
    if (this.cooldownMs > 0) {
      this.cooldownMs -= deltaMs;
      return null;
    }
    if (this.win.length < this.o.framesWindow) return null;
    const sorted = [...this.win].sort((a, b) => a - b);
    const mean = this.win.reduce((s, x) => s + x, 0) / this.win.length;
    const median = sorted[Math.floor(sorted.length / 2)]!;

    // снижение
    if (mean > thr && median > thr) {
      this.headroomMs = 0;
      // нижняя ступень, или основная лестница кончилась — в глубокий ярус переводит только LowFpsWatch
      if (this.exhausted || this.atBaseBottom) return null;
      // откат сразу после возврата — следующий возврат вдвое позже
      if (this.clockMs - this.lastUpAt < this.o.recoverMs * 1.5) {
        this.recoverNeedMs = Math.min(this.recoverNeedMs * 2, 60000);
        this.probeNeedMs = Math.min(this.probeNeedMs * 2, 120000);
      }
      this.idx++;
      this.afterChange();
      return this.state;
    }
    // запас: здоровое окно копит, рывки списывают вдвое (не обнуляют — иначе на 60 Гц возврата не бывает)
    if (median <= thrUp * 0.85 && mean <= thrUp) this.headroomMs += deltaMs;
    else this.headroomMs = Math.max(0, this.headroomMs - 2 * deltaMs);
    const probe = mean <= thrUp && this.levelMs >= this.probeNeedMs;
    if (this.idx > this.minIdx && (this.headroomMs >= this.recoverNeedMs || probe)) {
      this.idx--;
      this.lastUpAt = this.clockMs;
      this.afterChange();
      return this.state;
    }
    return null;
  }

  /**
   * Ф1 (LowFpsWatch, fps < 24): глубже — с основной лестницы сразу на первую ступень глубокого яруса
   * (профиль lite), внутри яруса — на ступень ниже. null — ниже некуда.
   */
  deeper(): QualityState | null {
    if (this.exhausted) return null;
    this.idx = this.idx < this.deepIdx ? this.deepIdx : this.idx + 1;
    this.afterChange();
    return this.state;
  }

  /** R40: сразу на нижнюю ступень. Возвращает новое состояние или null, если уже там. */
  toBottom(): QualityState | null {
    if (this.exhausted) return null;
    this.idx = this.ladder.length - 1;
    this.afterChange();
    return this.state;
  }

  private afterChange(): void {
    this.win = [];
    this.headroomMs = 0;
    this.levelMs = 0;
    this.cooldownMs = 1000;
  }
}

export interface LowFpsOpts {
  /** порог «медленно», кадров/с: ниже — глубже по лестнице */
  fps?: number;
  /** сколько мс подряд медленно, чтобы опустить качество */
  holdMs?: number;
  /** Ф1: порог статичного режима, кадров/с (только на самой нижней ступени) */
  staticFps?: number;
  /** Ф1: сколько мс подряд ниже staticFps, чтобы уйти в статичный режим */
  staticHoldMs?: number;
  /** Ф1: никогда не уходить в статичный режим (посетитель вернул анимацию после авто-статики) */
  noStatic?: boolean;
  /** первые мс работы не считаются (компиляция шейдеров, PMREM, загрузка моделей) */
  graceMs?: number;
  /** кадры длиннее — паузы (троттлинг фонового окна), не считаются, мс */
  gapMs?: number;
  /** окно усреднения, кадров */
  window?: number;
}

export type LowFpsVerdict = 'ok' | 'deeper' | 'static';

/**
 * R40 → Ф1: устойчиво низкий fps.
 *  - fps < 24 дольше 4 с, а ниже ступени есть → 'deeper' (QualityGovernor.deeper(): профиль lite, render scale…);
 *  - на самой нижней ступени fps < 12 дольше 6 с → 'static' (один раз; с noStatic — никогда).
 * Счёт только кадров переднего плана (скрытая вкладка и паузы > gapMs не считаются), первые graceMs — не считаются.
 * «Медленно» — среднее окна дольше 1000/fps мс; «быстро» (≥ fps + 2) обнуляет счёт, между — счёт тает вдвое быстрее.
 */
export class LowFpsWatch {
  private readonly o: Required<LowFpsOpts>;
  private win: number[] = [];
  private clockMs = 0;
  private slowMs = 0;
  private crawlMs = 0;
  private fired = false;

  constructor(o: LowFpsOpts = {}) {
    this.o = { fps: 24, holdMs: 4000, staticFps: 12, staticHoldMs: 6000, noStatic: false, graceMs: 3000, gapMs: 300, window: 20, ...o };
  }

  /** сколько мс подряд медленно (< fps) */
  get slow(): number {
    return this.slowMs;
  }

  /** Ф1: сколько мс подряд на нижней ступени ниже staticFps */
  get crawl(): number {
    return this.crawlMs;
  }

  private static count(acc: number, mean: number, fps: number, d: number): number {
    if (mean > 1000 / fps) return acc + d;
    if (mean < 1000 / (fps + 2)) return 0;
    return Math.max(0, acc - 2 * d);
  }

  frame(deltaMs: number, hidden: boolean, atBottom: boolean): LowFpsVerdict {
    if (this.fired || hidden || !(deltaMs > 0) || deltaMs > this.o.gapMs) return 'ok';
    this.clockMs += deltaMs;
    this.win.push(deltaMs);
    if (this.win.length > this.o.window) this.win.shift();
    if (this.clockMs < this.o.graceMs || this.win.length < this.o.window) return 'ok';
    const mean = this.win.reduce((a, b) => a + b, 0) / this.win.length;
    this.slowMs = LowFpsWatch.count(this.slowMs, mean, this.o.fps, deltaMs);
    this.crawlMs = atBottom ? LowFpsWatch.count(this.crawlMs, mean, this.o.staticFps, deltaMs) : 0;
    if (!atBottom) {
      if (this.slowMs < this.o.holdMs) return 'ok';
      this.slowMs = 0;
      this.win = [];
      return 'deeper';
    }
    this.slowMs = Math.min(this.slowMs, this.o.holdMs);
    if (this.o.noStatic || this.crawlMs < this.o.staticHoldMs) return 'ok';
    this.fired = true;
    this.crawlMs = 0;
    this.win = [];
    return 'static';
  }
}

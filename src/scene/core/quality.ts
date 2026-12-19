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
 * Чистая логика (tests/scene/quality.test.ts).
 */
export interface QualityState {
  dpr: number;
  /** доля разрешения холста для неба */
  skyScale: number;
  /** небо пересчитывается раз в N кадров (между ними — растяжка прошлого кадра) */
  skyEvery: number;
  level: number;
}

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
      low: false,
      desktop: false,
      lite: false,
      ...o,
    } as QualityGovernor['o'];
    this.ladder = o.lite ? liteLadder(o.dprStart, Math.max(1, o.minDpr)) : qualityLadder(o.dprStart, o.minDpr, o.step, Boolean(o.desktop));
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

  get exhausted(): boolean {
    return this.idx >= this.ladder.length - 1;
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
    const thr = this.o.frameMsThreshold;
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
      if (this.exhausted) return null;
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
    if (median <= thr * 0.85 && mean <= thr) this.headroomMs += deltaMs;
    else this.headroomMs = Math.max(0, this.headroomMs - 2 * deltaMs);
    const probe = mean <= thr && this.levelMs >= this.probeNeedMs;
    if (this.idx > this.minIdx && (this.headroomMs >= this.recoverNeedMs || probe)) {
      this.idx--;
      this.lastUpAt = this.clockMs;
      this.afterChange();
      return this.state;
    }
    return null;
  }

  /** R40 (LowFpsWatch): сразу на нижнюю ступень. Возвращает новое состояние или null, если уже там. */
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
  /** порог, кадров/с (ниже — «медленно») */
  fps?: number;
  /** сколько мс подряд медленно, чтобы сработать */
  holdMs?: number;
  /** первые мс работы не считаются (компиляция шейдеров, PMREM, загрузка моделей) */
  graceMs?: number;
  /** кадры длиннее — паузы (троттлинг фонового окна), не считаются, мс */
  gapMs?: number;
  /** окно усреднения, кадров */
  window?: number;
}

export type LowFpsVerdict = 'ok' | 'to-bottom' | 'static';

/**
 * R40: устойчиво низкий fps → сначала сразу нижняя ступень качества, а если и там ≥ holdMs медленно — статичный режим.
 * Счёт только кадров переднего плана (скрытая вкладка и паузы > gapMs не считаются), первые graceMs — не считаются.
 * «Медленно» — среднее окна дольше 1000/fps мс; «быстро» (≥ fps + 2) обнуляет счёт, между — счёт тает вдвое быстрее.
 */
export class LowFpsWatch {
  private readonly o: Required<LowFpsOpts>;
  private win: number[] = [];
  private clockMs = 0;
  private slowMs = 0;
  private fired = false;

  constructor(o: LowFpsOpts = {}) {
    this.o = { fps: 24, holdMs: 4000, graceMs: 3000, gapMs: 250, window: 20, ...o };
  }

  /** сколько мс подряд медленно (для отладки и тестов) */
  get slow(): number {
    return this.slowMs;
  }

  frame(deltaMs: number, hidden: boolean, atBottom: boolean): LowFpsVerdict {
    if (this.fired || hidden || !(deltaMs > 0) || deltaMs > this.o.gapMs) return 'ok';
    this.clockMs += deltaMs;
    this.win.push(deltaMs);
    if (this.win.length > this.o.window) this.win.shift();
    if (this.clockMs < this.o.graceMs || this.win.length < this.o.window) return 'ok';
    const mean = this.win.reduce((a, b) => a + b, 0) / this.win.length;
    if (mean > 1000 / this.o.fps) this.slowMs += deltaMs;
    else if (mean < 1000 / (this.o.fps + 2)) this.slowMs = 0;
    else this.slowMs = Math.max(0, this.slowMs - 2 * deltaMs);
    if (this.slowMs < this.o.holdMs) return 'ok';
    this.slowMs = 0;
    this.win = [];
    if (!atBottom) return 'to-bottom';
    this.fired = true;
    return 'static';
  }
}

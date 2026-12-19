/**
 * Адаптивное качество (R31, R38): сцену не выключаем, а упрощаем — и возвращаем качество, когда запас есть.
 * Лестница: pixelRatio −0,25 до 1 → разрешение неба 0,35 → 0,25 (на десктопе небо не ниже 0,5) → небо через кадр.
 *
 * Замер — скользящее окно кадров переднего плана: не учитываются кадры скрытой вкладки и паузы > 100 мс
 * (троттлинг rAF фонового окна, сборка мусора, просыпание вкладки). Снижение — среднее И медиана окна
 * дольше порога; после шага окно очищается и действует пауза. Возврат — 5 с подряд с запасом
 * (среднее ≤ 0,9 порога, 90-й перцентиль ≤ порога) → шаг вверх, не выше стартового уровня; если после
 * возврата снова медленно — следующий возврат ждёт вдвое дольше (5 → 10 → 20 с…).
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
  /** кадры длиннее — паузы, не считаются, мс */
  gapMs?: number;
  /** сколько мс подряд с запасом до возврата */
  recoverMs?: number;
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

export class QualityGovernor {
  private readonly o: Required<Omit<GovernorOpts, 'low' | 'desktop'>> & { low: boolean; desktop: boolean };
  readonly ladder: QualityState[];
  private idx: number;
  private readonly minIdx: number;
  private win: number[] = [];
  private cooldownMs = 0;
  private headroomMs = 0;
  private recoverNeedMs: number;
  private lastUpAt = -Infinity;
  private clockMs = 0;

  constructor(o: GovernorOpts) {
    this.o = {
      gapMs: 100,
      recoverMs: 5000,
      low: false,
      desktop: false,
      ...o,
    } as QualityGovernor['o'];
    this.ladder = qualityLadder(o.dprStart, o.minDpr, o.step, Boolean(o.desktop));
    if (o.low) {
      // dpr 1 (или минимум) и небо на ступень ниже (на десктопе — не ниже 0,5)
      const d1 = Math.max(o.minDpr, Math.min(1, o.dprStart));
      const i = this.ladder.findIndex((s) => s.dpr <= d1 + 1e-6 && s.skyEvery === 1 && (o.desktop ? true : s.skyScale <= 0.35 + 1e-6));
      this.idx = i >= 0 ? i : this.ladder.length - 1;
    } else this.idx = 0;
    this.minIdx = this.idx;
    this.recoverNeedMs = this.o.recoverMs;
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
    const p90 = sorted[Math.floor(sorted.length * 0.9)]!;

    // снижение
    if (mean > thr && median > thr) {
      this.headroomMs = 0;
      if (this.exhausted) return null;
      // откат сразу после возврата — следующий возврат вдвое позже
      if (this.clockMs - this.lastUpAt < this.o.recoverMs * 1.5) this.recoverNeedMs = Math.min(this.recoverNeedMs * 2, 60000);
      this.idx++;
      this.afterChange();
      return this.state;
    }
    // запас
    if (mean <= thr * 0.9 && p90 <= thr) this.headroomMs += deltaMs;
    else this.headroomMs = 0;
    if (this.idx > this.minIdx && this.headroomMs >= this.recoverNeedMs) {
      this.idx--;
      this.lastUpAt = this.clockMs;
      this.afterChange();
      return this.state;
    }
    return null;
  }

  private afterChange(): void {
    this.win = [];
    this.headroomMs = 0;
    this.cooldownMs = 1000;
  }
}

/**
 * Адаптивное качество (R31: сцену не выключаем, а упрощаем). Лестница снижения при просадке fps:
 * pixelRatio −0,25 до 1 → разрешение неба 0,5 → 0,35 → 0,25 → небо обновляется через кадр.
 * Правило из motion-tokens (performance.adaptiveDpr): N кадров подряд дольше порога — шаг вниз;
 * после шага — пауза, чтобы новый уровень успел сказаться. Чистая логика — tests/scene/quality.test.ts.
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
  framesWindow: number;
  /** стартовое качество low: сразу pixelRatio 1 и небо 0,35 */
  low?: boolean;
}

const SKY_LADDER = [0.5, 0.35, 0.25];

export class QualityGovernor {
  private slow = 0;
  private cooldown = 0;
  readonly state: QualityState;
  private readonly o: GovernorOpts;

  constructor(o: GovernorOpts) {
    this.o = o;
    this.state = o.low
      ? { dpr: Math.min(o.dprStart, Math.max(o.minDpr, 1)), skyScale: 0.35, skyEvery: 1, level: 1 }
      : { dpr: o.dprStart, skyScale: o.dprStart > 1.25 ? 0.4 : 0.5, skyEvery: 1, level: 0 };
  }

  get exhausted(): boolean {
    const s = this.state;
    return s.dpr <= this.o.minDpr && s.skyScale <= SKY_LADDER[SKY_LADDER.length - 1]! && s.skyEvery >= 2;
  }

  /** Кадр: deltaMs между кадрами. Возвращает новое состояние, если качество снизили. */
  frame(deltaMs: number): QualityState | null {
    if (this.cooldown > 0) {
      this.cooldown--;
      return null;
    }
    // > 200 мс — вкладка просыпалась или GC, не считаем
    if (deltaMs > this.o.frameMsThreshold && deltaMs < 200) this.slow++;
    else this.slow = 0;
    if (this.slow < this.o.framesWindow || this.exhausted) return null;
    this.slow = 0;
    this.cooldown = this.o.framesWindow * 2;
    const s = this.state;
    if (s.dpr > this.o.minDpr) s.dpr = Math.max(this.o.minDpr, s.dpr - this.o.step);
    else if (s.skyScale > SKY_LADDER[SKY_LADDER.length - 1]!) s.skyScale = SKY_LADDER.find((x) => x < s.skyScale - 1e-6) ?? s.skyScale;
    else s.skyEvery = 2;
    s.level++;
    return { ...s };
  }
}

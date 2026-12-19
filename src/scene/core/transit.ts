/**
 * Раунд 3, R3-2: переход по меню или резкая прокрутка через несколько проектов. Поза дрона идёт за прокруткой
 * без задержки, а модели витрины и обход плашек — со сглаживанием, поэтому на большом скачке дрон 2–3 с
 * пролетал сквозь модель и HUD-таб. Теперь большой скачок — «телепорт»: дрон гаснет (сжимается до нуля за
 * ≈ 0,12 с), пока прокрутка быстрая, и проявляется уже на месте назначения (≈ 0,35 с), когда она успокоилась.
 * Умеренно быстрая прокрутка дрон не прячет (только сбрасывает сглаживание обхода — без «хвоста»).
 * Чистая логика (tests/scene/transit.test.ts).
 */
import { clamp } from './vec.ts';

export const TRANSIT = {
  /** скорость прокрутки (высот окна в секунду), выше которой — телепорт */
  fastVh: 2.4,
  /** ниже — прокрутка спокойная */
  calmVh: 0.6,
  /** столько секунд быстро — начать телепорт (одиночный рывок колеса не прячет дрон) */
  armS: 0.05,
  /** скачок за один кадр больше стольких высот окна — телепорт сразу (якорь без анимации) */
  jumpVh: 0.9,
  /** столько секунд спокойно — показать дрон */
  settleS: 0.22,
  /** исчезновение и проявление, с */
  hideS: 0.1,
  showS: 0.35,
  /** сглаживание оценки скорости, λ */
  lambda: 18,
};

export interface TransitFrame {
  /** множитель видимости (масштаб дрона) 0…1 */
  scale: number;
  /** дрон скрыт полностью (root.visible = false) */
  hidden: boolean;
  /** в этом кадре дрон снова показан — сбросить следы, скорость и сглаживания (не «тянуть» хвост с прежнего места) */
  reappeared: boolean;
  /** прокрутка быстрая (сбросить сглаживание обхода плашек) */
  fast: boolean;
  /** сглаженная скорость, высот окна в секунду */
  speedVh: number;
}

export class TransitGate {
  private lastY: number | null = null;
  private speed = 0;
  private fastFor = 0;
  private calmFor = 0;
  private teleport = false;
  private vis = 1;

  /** Кадр: y — прокрутка (px), vh — высота окна, busy — идёт хореография крупного плана (не трогаем). */
  frame(y: number, vh: number, dt: number, busy = false): TransitFrame {
    const h = Math.max(1, vh);
    const dy = this.lastY == null ? 0 : Math.abs(y - this.lastY);
    this.lastY = y;
    let reappeared = false;
    if (dt > 0) {
      const raw = dy / h / dt;
      this.speed += (raw - this.speed) * (1 - Math.exp(-TRANSIT.lambda * dt));
    }
    const jump = dy / h > TRANSIT.jumpVh;
    if (busy) {
      this.teleport = false;
      this.fastFor = 0;
    } else {
      if (this.speed > TRANSIT.fastVh || jump) this.fastFor += dt;
      else this.fastFor = 0;
      if (this.speed < TRANSIT.calmVh && !jump) this.calmFor += dt;
      else this.calmFor = 0;
      if (!this.teleport && (jump || this.fastFor >= TRANSIT.armS)) this.teleport = true;
      if (this.teleport && this.calmFor >= TRANSIT.settleS) {
        this.teleport = false;
        reappeared = this.vis <= 0.001;
      }
    }
    const target = this.teleport ? 0 : 1;
    const rate = dt / (this.teleport ? TRANSIT.hideS : TRANSIT.showS);
    // скачок за кадр — исчезнуть сразу (иначе один кадр дрон «тянется» сквозь всё)
    this.vis = jump && this.teleport ? 0 : clamp(this.vis + Math.sign(target - this.vis) * rate, 0, 1);
    const e = this.vis * this.vis * (3 - 2 * this.vis);
    return { scale: e, hidden: this.vis <= 0.001, reappeared, fast: this.speed > TRANSIT.calmVh * 2 || this.teleport, speedVh: this.speed };
  }
}

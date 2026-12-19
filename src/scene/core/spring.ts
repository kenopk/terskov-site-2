/**
 * Пружина второго порядка (уголки HUD «доводятся» к модели с лёгким запаздыванием и едва заметным перелётом).
 * Полунеявный Эйлер с подшагами — устойчиво при любом dt. Чистая логика.
 */
export class Spring {
  x = NaN;
  v = 0;

  /** omega — собственная частота (рад/с), zeta — затухание (1 — без перелёта, 0,75 — лёгкий перелёт). */
  step(target: number, dt: number, omega = 14, zeta = 0.78): number {
    if (!Number.isFinite(this.x) || !Number.isFinite(target)) {
      this.x = target;
      this.v = 0;
      return this.x;
    }
    const n = Math.max(1, Math.ceil(dt / (1 / 120)));
    const h = dt / n;
    for (let i = 0; i < n; i++) {
      const a = omega * omega * (target - this.x) - 2 * zeta * omega * this.v;
      this.v += a * h;
      this.x += this.v * h;
    }
    return this.x;
  }

  snap(target: number): void {
    this.x = target;
    this.v = 0;
  }
}

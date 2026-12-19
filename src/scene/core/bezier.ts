/** Цепочка кубических Безье с параметром по доле длины дуги; кривая Эрмита для прерывания. */
import { type V3 } from './vec.ts';

const SAMPLES = 256;

function cub(p: V3[], s: number): V3 {
  const u = 1 - s;
  const a = u * u * u, b = 3 * u * u * s, c = 3 * u * s * s, d = s * s * s;
  return [0, 1, 2].map((k) => a * p[0]![k]! + b * p[1]![k]! + c * p[2]![k]! + d * p[3]![k]!) as V3;
}
function dcub(p: V3[], s: number): V3 {
  const u = 1 - s;
  return [0, 1, 2].map(
    (k) => 3 * u * u * (p[1]![k]! - p[0]![k]!) + 6 * u * s * (p[2]![k]! - p[1]![k]!) + 3 * s * s * (p[3]![k]! - p[2]![k]!),
  ) as V3;
}

export class BezierChain {
  readonly length: number;
  private readonly segs: V3[][];
  /** таблица: накопленная длина в узлах (seg, s) */
  private readonly table: { seg: number; s: number; L: number }[] = [];

  constructor(segments: V3[][]) {
    if (!segments.length) throw new Error('BezierChain: пустой путь');
    this.segs = segments.map((s) => s.map((p) => [...p] as V3));
    let L = 0;
    this.table.push({ seg: 0, s: 0, L: 0 });
    this.segs.forEach((seg, i) => {
      let prev = cub(seg, 0);
      for (let j = 1; j <= SAMPLES; j++) {
        const s = j / SAMPLES;
        const p = cub(seg, s);
        L += Math.hypot(p[0] - prev[0], p[1] - prev[1], p[2] - prev[2]);
        this.table.push({ seg: i, s, L });
        prev = p;
      }
    });
    this.length = L;
  }

  private locate(u: number): { seg: number; s: number } {
    const target = Math.min(1, Math.max(0, u)) * this.length;
    let lo = 0;
    let hi = this.table.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (this.table[mid]!.L < target) lo = mid;
      else hi = mid;
    }
    const a = this.table[lo]!;
    const b = this.table[hi]!;
    const f = b.L > a.L ? (target - a.L) / (b.L - a.L) : 0;
    if (a.seg !== b.seg) return f < 0.5 ? { seg: a.seg, s: a.s } : { seg: b.seg, s: b.s };
    return { seg: b.seg, s: a.s + (b.s - a.s) * f };
  }

  pointAt(u: number): V3 {
    if (u <= 0) return [...this.segs[0]![0]!] as V3;
    const { seg, s } = this.locate(u);
    return cub(this.segs[seg]!, s);
  }

  /** dP/du, где u — доля длины дуги (модуль ≈ length). */
  derivAt(u: number): V3 {
    const { seg, s } = this.locate(u);
    const d = dcub(this.segs[seg]!, s);
    const m = Math.hypot(d[0], d[1], d[2]) || 1;
    return [(d[0] / m) * this.length, (d[1] / m) * this.length, (d[2] / m) * this.length];
  }
}

/**
 * Кубическая Эрмита от (p0, v0) к (p1, v1) за T секунд; s ∈ [0, 1].
 * Возвращает позицию и скорость (ед./с) — непрерывные на стыке с предыдущим движением.
 */
export function hermite(p0: V3, v0: V3, p1: V3, v1: V3, T: number, s: number): { p: V3; v: V3 } {
  const t = Math.min(1, Math.max(0, s));
  const t2 = t * t, t3 = t2 * t;
  const h00 = 2 * t3 - 3 * t2 + 1, h10 = t3 - 2 * t2 + t, h01 = -2 * t3 + 3 * t2, h11 = t3 - t2;
  const d00 = 6 * t2 - 6 * t, d10 = 3 * t2 - 4 * t + 1, d01 = -6 * t2 + 6 * t, d11 = 3 * t2 - 2 * t;
  const p = [0, 1, 2].map((k) => h00 * p0[k]! + h10 * T * v0[k]! + h01 * p1[k]! + h11 * T * v1[k]!) as V3;
  const v = [0, 1, 2].map((k) => (d00 * p0[k]! + d10 * T * v0[k]! + d01 * p1[k]! + d11 * T * v1[k]!) / T) as V3;
  return { p, v };
}

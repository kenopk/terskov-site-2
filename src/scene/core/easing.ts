/**
 * Кривые замедления из motion-tokens.json (curves.*): cubicBezier или многосегментный gsapPath.
 * Свои, без CustomEase: та же форма, чистая функция — тестируется в Node и считается в цикле кадров.
 */
export type Ease = (t: number) => number;

interface Seg { x0: number; y0: number; x1: number; y1: number; x2: number; y2: number; x3: number; y3: number }

const bez = (a: number, b: number, c: number, d: number, s: number) => {
  const u = 1 - s;
  return u * u * u * a + 3 * u * u * s * b + 3 * u * s * s * c + s * s * s * d;
};
const dbez = (a: number, b: number, c: number, d: number, s: number) => {
  const u = 1 - s;
  return 3 * u * u * (b - a) + 6 * u * s * (c - b) + 3 * s * s * (d - c);
};

/** y(x) для одного сегмента: Ньютон с запасным делением пополам. */
function solveSeg(g: Seg, x: number): number {
  let lo = 0;
  let hi = 1;
  let s = g.x3 === g.x0 ? 0 : (x - g.x0) / (g.x3 - g.x0);
  for (let i = 0; i < 8; i++) {
    const fx = bez(g.x0, g.x1, g.x2, g.x3, s) - x;
    if (Math.abs(fx) < 1e-7) return bez(g.y0, g.y1, g.y2, g.y3, s);
    if (fx > 0) hi = s;
    else lo = s;
    const d = dbez(g.x0, g.x1, g.x2, g.x3, s);
    const next = d !== 0 ? s - fx / d : NaN;
    s = next > lo && next < hi ? next : (lo + hi) / 2;
  }
  for (let i = 0; i < 40; i++) {
    const fx = bez(g.x0, g.x1, g.x2, g.x3, s) - x;
    if (Math.abs(fx) < 1e-9) break;
    if (fx > 0) hi = s;
    else lo = s;
    s = (lo + hi) / 2;
  }
  return bez(g.y0, g.y1, g.y2, g.y3, s);
}

function fromSegs(segs: Seg[]): Ease {
  return (t: number) => {
    if (t <= 0) return 0;
    if (t >= 1) return 1;
    for (const g of segs) if (t <= g.x3) return solveSeg(g, t);
    return 1;
  };
}

export function cubicBezier(x1: number, y1: number, x2: number, y2: number): Ease {
  return fromSegs([{ x0: 0, y0: 0, x1, y1, x2, y2, x3: 1, y3: 1 }]);
}

/** Путь вида «M0,0 C x1,y1 x2,y2 x3,y3 C …» (формат CustomEase). */
export function parseEasePath(path: string): Ease {
  const nums = (path.match(/-?\d*\.?\d+(?:e-?\d+)?/gi) ?? []).map(Number);
  if (nums.length < 8 || (nums.length - 2) % 6 !== 0) throw new Error(`easing: не разобрать путь «${path}»`);
  const segs: Seg[] = [];
  let x0 = nums[0]!;
  let y0 = nums[1]!;
  for (let i = 2; i < nums.length; i += 6) {
    const [x1, y1, x2, y2, x3, y3] = nums.slice(i, i + 6) as [number, number, number, number, number, number];
    segs.push({ x0, y0, x1, y1, x2, y2, x3, y3 });
    x0 = x3;
    y0 = y3;
  }
  return fromSegs(segs);
}

export interface CurveToken { cubicBezier?: number[] | null; gsapPath: string }

export function easeFromToken(tok: CurveToken): Ease {
  const cb = tok.cubicBezier;
  if (cb && cb.length === 4) return cubicBezier(cb[0]!, cb[1]!, cb[2]!, cb[3]!);
  return parseEasePath(tok.gsapPath);
}

export type EaseName = 'enter' | 'exit' | 'traverse' | 'daylight' | 'snap' | 'release' | 'approach' | 'retreat' | 'gust';
export type Eases = Record<EaseName, Ease>;

export function makeEases(curves: Record<string, unknown>): Eases {
  const names: EaseName[] = ['enter', 'exit', 'traverse', 'daylight', 'snap', 'release', 'approach', 'retreat', 'gust'];
  const out = {} as Eases;
  for (const n of names) out[n] = easeFromToken(curves[n] as CurveToken);
  return out;
}

/** Производная кривой (численно, центральная разность) — для скорости по прогрессу. */
export function easeDeriv(e: Ease, t: number, h = 1e-4): number {
  const a = Math.max(0, t - h);
  const b = Math.min(1, t + h);
  return b > a ? (e(b) - e(a)) / (b - a) : 0;
}

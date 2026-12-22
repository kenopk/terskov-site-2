/**
 * Рисунок запасных кадров «Вида А» — чертёж, а не фото: заливки только бумагой / столом / сеткой листа,
 * линии — ink (основные) и ink-2 (тонкие), штриховка 45° шаг 6 px, штрихпунктир осей 16 · 4 · 2 · 4
 * (концепт v3.1 §2.2, §4.3). Акцент — только низкое солнце в сумерках. Без текста (подписи — в DOM, два языка).
 * Работает при сборке (scripts/scene/render-frames.ts → WebP) и в тестах; в браузер не попадает.
 */
import { FRAME_COLORS, FRAME_SHAPES, type FrameColors, type FrameMode, type FrameShape, type FrameStep, frameHeight, GROUND_VIEW, type GroundView } from './frames.ts';

export interface ArtOpts {
  step: FrameStep;
  mode: FrameMode;
  shape: FrameShape;
  width: number;
  /** постер страницы (без JS): размер свой, площадки нет — её рисует SVG страницы поверх */
  poster?: { width: number; height: number };
}

type Pt = [number, number];

interface Ctx {
  W: number;
  H: number;
  /** css px окна → px кадра */
  u: number;
  main: number;
  thin: number;
  c: FrameColors;
  mode: FrameMode;
  shape: FrameShape;
  rnd: () => number;
  out: string[];
}

const f1 = (n: number) => (Math.round(n * 10) / 10).toString();
const pts = (p: Pt[]) => p.map(([x, y]) => `${f1(x)},${f1(y)}`).join(' ');

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const poly = (x: Ctx, p: Pt[], fill: string, stroke: string | null, sw = 0, part?: string) =>
  x.out.push(`<polygon${part ? ` data-part="${part}"` : ''} points="${pts(p)}" fill="${fill}"${stroke ? ` stroke="${stroke}" stroke-width="${f1(sw)}" stroke-linejoin="round"` : ''}/>`);
const pline = (x: Ctx, p: Pt[], stroke: string, sw: number, extra = '') =>
  x.out.push(`<polyline points="${pts(p)}" fill="none" stroke="${stroke}" stroke-width="${f1(sw)}" stroke-linejoin="round" stroke-linecap="round"${extra}/>`);
const path = (x: Ctx, d: string, fill: string, stroke: string | null, sw = 0, part?: string) =>
  x.out.push(`<path${part ? ` data-part="${part}"` : ''} d="${d}" fill="${fill}"${stroke ? ` stroke="${stroke}" stroke-width="${f1(sw)}" stroke-linejoin="round"` : ''}/>`);
const axisDash = (x: Ctx) => ` stroke-dasharray="${[16, 4, 2, 4].map((v) => f1(v * x.u)).join(' ')}"`;

/** Плоскость земли в перспективе: X вбок, Z вглубь (м), камера на высоте camH. */
function groundProj(x: Ctx, g: { yh: number; f: number; camH: number }) {
  const F = g.f * x.H;
  return (X: number, Z: number): Pt => [x.W / 2 + (F * X) / Z, g.yh * x.H + (F * g.camH) / Z];
}

/** Бугор облака кубической кривой: от (px,py) к (nx,ny), высота h (вверх при h > 0). */
const bump = (px: number, py: number, nx: number, ny: number, h: number) => {
  const k = (nx - px) * 0.08;
  return ` C${f1(px + k)},${f1(py - h)} ${f1(nx - k)},${f1(ny - h)} ${f1(nx)},${f1(ny)}`;
};

/** Верхний край облачного вала: бугры по ширине, низ — до низа кадра (вал закрывает всё за собой). */
function cloudBank(x: Ctx, top: number, amp: number, rMin: number, rMax: number, fill: string, stroke: string, sw: number, bottom = x.H + 4) {
  let px = -rMax;
  let py = top;
  let d = `M${f1(px)},${f1(bottom)} L${f1(px)},${f1(top)}`;
  while (px < x.W + rMax) {
    const r = rMin + (rMax - rMin) * x.rnd();
    const nx = px + 2 * r * (0.75 + 0.35 * x.rnd());
    const ny = top + (x.rnd() - 0.5) * amp;
    d += bump(px, py, nx, ny, r * 1.25);
    px = nx;
    py = ny;
  }
  d += ` L${f1(px)},${f1(bottom)} Z`;
  path(x, d, fill, stroke, sw, 'clouds');
}

/** Отдельное кучевое облако контуром (плоский низ). */
function cumulus(x: Ctx, cx: number, base: number, w: number, fill: string) {
  const n = 4;
  const step = w / n;
  let d = `M${f1(cx - w / 2)},${f1(base)}`;
  const lift = [0.25, 0.5, 0.42, 0.18];
  let py = base;
  for (let i = 0; i < n; i++) {
    const ny = i === n - 1 ? base : base - lift[i]! * step * 0.7;
    d += bump(cx - w / 2 + step * i, py, cx - w / 2 + step * (i + 1), ny, step * (0.55 + lift[i]!));
    py = ny;
  }
  d += ' Z';
  path(x, d, fill, x.c.ink2, x.thin, 'cloud');
}

/** Облака снизу (нижняя кромка, висят от верха кадра): бугры вниз. */
function cloudCeiling(x: Ctx, bottom: number, amp: number, rMin: number, rMax: number) {
  let px = -rMax;
  let py = bottom;
  let d = `M${f1(px)},-4 L${f1(px)},${f1(bottom)}`;
  while (px < x.W + rMax) {
    const r = rMin + (rMax - rMin) * x.rnd();
    const nx = px + 2 * r * (0.8 + 0.3 * x.rnd());
    const ny = bottom + (x.rnd() - 0.5) * amp;
    d += bump(px, py, nx, ny, -r * 0.9);
    px = nx;
    py = ny;
  }
  d += ` L${f1(px)},-4 Z`;
  path(x, d, x.c.desk, x.c.ink2, x.thin, 'clouds');
  path(x, d, 'url(#hatch)', null);
}

/** Светило и звёзды. where — центр, r — радиус; below — нижняя граница видимого неба (горизонт). */
function sky(x: Ctx, o: { sun: Pt; r: number; lowSun?: Pt; moon: Pt; stars: number; below: number; keepOut?: [number, number, number, number] }) {
  const { c } = x;
  if (x.mode === 'day') {
    const [sx, sy] = o.sun;
    x.out.push(`<circle data-part="sun" cx="${f1(sx)}" cy="${f1(sy)}" r="${f1(o.r)}" fill="${c.paper}" stroke="${c.ink}" stroke-width="${f1(x.thin)}"/>`);
    const L = o.r * 1.7;
    pline(x, [[sx - L, sy], [sx + L, sy]], c.ink2, x.thin, axisDash(x));
    pline(x, [[sx, sy - L], [sx, sy + L]], c.ink2, x.thin, axisDash(x));
  } else if (x.mode === 'twilight') {
    const [sx, sy] = o.lowSun ?? [o.sun[0], o.below];
    x.out.push(`<circle data-part="sun" cx="${f1(sx)}" cy="${f1(sy)}" r="${f1(o.r * 1.15)}" fill="${c.paper}" stroke="${c.accent}" stroke-width="${f1(x.main)}"/>`);
    pline(x, [[sx - o.r * 2.2, sy], [sx + o.r * 2.2, sy]], c.ink2, x.thin, axisDash(x));
  } else {
    const [mx, my] = o.moon;
    const r = o.r * 0.8;
    x.out.push(`<circle data-part="moon" cx="${f1(mx)}" cy="${f1(my)}" r="${f1(r)}" fill="url(#hatch)" stroke="${c.ink}" stroke-width="${f1(x.thin)}"/>`);
    x.out.push(`<circle cx="${f1(mx + r * 0.45)}" cy="${f1(my - r * 0.2)}" r="${f1(r * 0.92)}" fill="${c.paper}"/>`);
  }
  const n = x.mode === 'night' ? o.stars : x.mode === 'twilight' ? Math.round(o.stars / 6) : 0;
  const a = 2.6 * x.u;
  const ko = o.keepOut;
  for (let i = 0, guard = 0; i < n && guard < n * 8; guard++) {
    const sx = x.rnd() * x.W;
    const sy = x.rnd() * (o.below - 8 * x.u);
    if (ko && sx > ko[0] * x.W && sx < ko[2] * x.W && sy > ko[1] * x.H && sy < ko[3] * x.H) continue;
    i++;
    const k = x.rnd() < 0.25 ? 1.6 : 1;
    pline(x, [[sx - a * k, sy], [sx + a * k, sy]], x.c.ink2, x.thin);
    pline(x, [[sx, sy - a * k], [sx, sy + a * k]], x.c.ink2, x.thin);
  }
}

// ------------------------------------------------------------ ступени

function ground(x: Ctx, poster: boolean) {
  const { c, W, H } = x;
  const g: GroundView = GROUND_VIEW[x.shape];
  const P = groundProj(x, g);
  const yh = g.yh * H;
  const F = g.f * H;
  const Zf = (F * g.camH) / ((g.yFar - g.yh) * H);
  const Zn = (F * g.camH) / ((g.yNear - g.yh) * H);
  const s = Zf - Zn;
  const Zc = (Zf + Zn) / 2;
  const Xp = ((g.cx - 0.5) * W * Zc) / F;

  sky(x, { sun: [0.2 * W, 0.13 * H], r: 0.04 * W, lowSun: [0.16 * W, yh], moon: [0.18 * W, 0.12 * H], stars: 36, below: yh });
  if (x.mode !== 'night') {
    cumulus(x, 0.44 * W, 0.12 * H, 0.16 * W, c.paper);
    cumulus(x, 0.86 * W, 0.2 * H, 0.11 * W, c.paper);
  }
  // земля
  poly(x, [[0, yh], [W, yh], [W, H], [0, H]], c.desk, null);
  // лесополоса у горизонта
  const belt = (x0: number, x1: number) => {
    let d = `M${f1(x0)},${f1(yh)}`;
    let px = x0;
    while (px < x1) {
      const r = (2.2 + 2.6 * x.rnd()) * x.u;
      const nx = Math.min(x1, px + 2 * r);
      d += bump(px, yh, nx, yh, r * 1.3);
      px = nx;
    }
    path(x, `${d} Z`, c.grid, c.ink2, x.thin);
  };
  belt(0.02 * W, 0.34 * W);
  belt(0.7 * W, 0.98 * W);
  pline(x, [[0, yh], [W, yh]], c.ink, x.thin);
  // межи полей: поперёк и к точке схода
  for (const Z of [26, 48, 90, 180, 420]) {
    const y = P(0, Z)[1];
    pline(x, [[0, y], [W, y]], c.ink2, x.thin);
  }
  for (const X of [-260, -120, -55, 70, 150, 320]) pline(x, [P(Xp + X, 22), P(Xp + X, 4000)], c.ink2, x.thin);
  // дорога справа к горизонту
  const rx0 = Xp + s * 3.2;
  const road = [P(rx0, 1.2), P(rx0 + 3.6, 1.2), P(rx0 + 3.6, 5000), P(rx0, 5000)];
  poly(x, road, c.grid, null);
  pline(x, [road[0]!, road[3]!], c.ink, x.thin);
  pline(x, [road[1]!, road[2]!], c.ink, x.thin);
  pline(x, [P(rx0 + 1.8, 1.2), P(rx0 + 1.8, 5000)], c.ink2, x.thin, ` stroke-dasharray="${f1(10 * x.u)} ${f1(8 * x.u)}"`);
  if (poster) return;

  // бетонная плита вокруг площадки, швы
  const A = 2.3 * s;
  const ap: Pt[] = [P(Xp - A, Zn - 2.2), P(Xp + A, Zn - 2.2), P(Xp + A, Zf + 7), P(Xp - A, Zf + 7)];
  poly(x, ap, c.paper, c.ink, x.thin, 'apron');
  for (const k of [-1, 1]) pline(x, [P(Xp + k * A * 0.5, Zn - 2.2), P(Xp + k * A * 0.5, Zf + 7)], c.ink2, x.thin);
  for (const Z of [Zf + 2.4, Zf + 4.8]) pline(x, [P(Xp - A, Z), P(Xp + A, Z)], c.ink2, x.thin);
  // площадка: разрез плиты штриховкой под ближним краем, заливка сеткой, основная линия
  const pad: Pt[] = [P(Xp - s / 2, Zn), P(Xp + s / 2, Zn), P(Xp + s / 2, Zf), P(Xp - s / 2, Zf)];
  const cut = 0.026 * H;
  const sec: Pt[] = [pad[0]!, pad[1]!, [pad[1]![0], pad[1]![1] + cut], [pad[0]![0], pad[0]![1] + cut]];
  poly(x, sec, c.paper, null);
  poly(x, sec, 'url(#hatch)', c.ink, x.main, 'pad-cut');
  poly(x, pad, c.grid, c.ink, x.main, 'pad');
  // круг разметки и «H»
  const ring: Pt[] = [];
  for (let i = 0; i < 48; i++) {
    const a = (i / 48) * Math.PI * 2;
    ring.push(P(Xp + Math.cos(a) * s * 0.4, Zc + Math.sin(a) * s * 0.4));
  }
  poly(x, ring, 'none', c.ink, x.thin, 'pad-ring');
  const hw = s * 0.16;
  const hh = s * 0.24;
  const bar = s * 0.06;
  const Hl: Array<[number, number]> = [
    [-hw, -hh], [-hw + bar, -hh], [-hw + bar, -bar / 2], [hw - bar, -bar / 2], [hw - bar, -hh], [hw, -hh],
    [hw, hh], [hw - bar, hh], [hw - bar, bar / 2], [-hw + bar, bar / 2], [-hw + bar, hh], [-hw, hh],
  ];
  poly(x, Hl.map(([a, b]) => P(Xp + a, Zc - b)), c.paper, c.ink, x.thin, 'pad-h');
  // ось взлёта — штрихпунктир от центра площадки вверх
  const pc = P(Xp, Zc);
  pline(x, [[pc[0], pc[1] + 0.1 * (pad[0]![1] - pc[1])], [pc[0], 0.03 * H]], c.ink, x.thin, axisDash(x));
}

function fields(x: Ctx) {
  const { c, W, H } = x;
  const g = { yh: x.shape === 'wide' ? 0.1 : 0.13, f: GROUND_VIEW[x.shape].f, camH: 160 };
  const P = groundProj(x, g);
  const F = g.f * H;
  const yh = g.yh * H;
  poly(x, [[0, yh], [W, yh], [W, H], [0, H]], c.desk, null);
  const Zmin = (F * g.camH) / ((1 - g.yh) * H) * 0.92;
  const fills = [c.desk, c.paper, c.grid, c.paper, c.desk];
  // поля: ряды вглубь (шаг растёт), в ряду — участки разной ширины со сдвигом
  let Z0 = Zmin;
  let row = 0;
  while (Z0 < 9000) {
    const Z1 = Z0 * (1.32 + 0.1 * x.rnd());
    // у горизонта ряды тоньше 4 px окна — не рисуем межи (иначе тёмная полоса), только две линии дали
    if (P(0, Z0)[1] - P(0, Z1)[1] < 4 * x.u) {
      const y0 = P(0, Z0)[1];
      pline(x, [[0, (y0 + yh) / 2], [W, (y0 + yh) / 2]], c.ink2, x.thin);
      break;
    }
    const halfX = ((W / 2 + 40 * x.u) * Z1) / F;
    let X0 = -halfX - 200 * x.rnd();
    while (X0 < halfX) {
      const X1 = X0 + 110 + 220 * x.rnd() + Z0 * 0.04;
      const q: Pt[] = [P(X0, Z0), P(X1, Z0), P(X1, Z1), P(X0, Z1)];
      const fill = fills[Math.floor(x.rnd() * fills.length)]!;
      poly(x, q, fill, c.ink2, x.thin, 'field');
      const near = q[0]![1] - q[3]![1];
      if (near > 14 * x.u && x.rnd() < 0.24) poly(x, q, 'url(#hatch)', null);
      X0 = X1;
    }
    Z0 = Z1;
    row++;
    if (row > 40) break;
  }
  // дорога наискось к горизонту
  const roadX = (Z: number) => Zmin * (0.12 + 0.45 * Math.sin(1.5 * Math.log(Z / Zmin) - 0.6)) * (Z / Zmin) ** 0.9;
  const L: Pt[] = [];
  const R: Pt[] = [];
  for (let Z = Zmin; Z < 9000; Z *= 1.06) {
    L.push(P(roadX(Z) - 7, Z));
    R.push(P(roadX(Z) + 7, Z));
  }
  poly(x, [...L, ...R.reverse()], c.paper, null, 0, 'road');
  pline(x, L, c.ink, x.main);
  pline(x, R.reverse(), c.ink, x.main);
  // постройки у дороги
  for (const [Z, side] of [[Zmin * 1.25, 1], [Zmin * 1.5, -1], [Zmin * 1.7, 1], [Zmin * 2.6, 1]] as const) {
    const X = roadX(Z) + side * 24;
    const q: Pt[] = [P(X, Z), P(X + side * 18, Z), P(X + side * 18, Z + 26), P(X, Z + 26)];
    poly(x, q, c.paper, c.ink, x.thin, 'house');
  }
  pline(x, [[0, yh], [W, yh]], c.ink, x.thin);
  // нижняя кромка облаков у верха кадра (подходим к 300 м)
  cloudCeiling(x, (x.shape === 'wide' ? 0.07 : 0.07) * H, 0.02 * H, 9 * x.u, 22 * x.u);
}

function clouds(x: Ctx) {
  const { c, H } = x;
  sky(x, { sun: [0.78 * x.W, 0.09 * H], r: 0.035 * x.W, moon: [0.8 * x.W, 0.1 * H], stars: 18, below: 0.24 * H });
  const tops = x.shape === 'wide' ? [0.22, 0.4, 0.6, 0.82] : [0.24, 0.42, 0.61, 0.82];
  const fills = [c.grid, c.desk, c.paper, c.desk];
  tops.forEach((t, i) => {
    const r = (10 + i * 9) * x.u;
    cloudBank(x, t * H, 0.06 * H, r * 0.7, r * 1.4, fills[i]!, c.ink2, x.thin);
    if (i === 0) {
      // нижняя сторона дальнего вала — штриховка (тень)
      poly(x, [[0, (t + 0.05) * H], [x.W, (t + 0.05) * H], [x.W, H], [0, H]], 'url(#hatch)', null);
    }
    if (i < 3) {
      // клочья тумана — тонкий пунктир по валу
      const y = (t + 0.1) * H;
      pline(x, [[0.08 * x.W, y], [0.46 * x.W, y]], c.ink2, x.thin, ` stroke-dasharray="${f1(18 * x.u)} ${f1(10 * x.u)}"`);
      pline(x, [[0.6 * x.W, y + 6 * x.u], [0.94 * x.W, y + 6 * x.u]], c.ink2, x.thin, ` stroke-dasharray="${f1(18 * x.u)} ${f1(10 * x.u)}"`);
    }
  });
}

function above(x: Ctx) {
  const { c, W, H } = x;
  const yh = (x.shape === 'wide' ? 0.68 : 0.7) * H;
  // модель проекта стоит в центре — светила и звёзды по краям
  sky(x, { sun: [0.86 * W, 0.14 * H], r: 0.035 * W, lowSun: [0.88 * W, yh], moon: [0.86 * W, 0.15 * H], stars: 44, below: yh, keepOut: [0.12, 0.12, 0.88, 0.95] });
  pline(x, [[0, yh], [W, yh]], c.ink, x.thin);
  cloudBank(x, yh + 0.01 * H, 0.01 * H, 3 * x.u, 6 * x.u, c.desk, c.ink2, x.thin);
  cloudBank(x, yh + 0.09 * H, 0.03 * H, 9 * x.u, 16 * x.u, c.grid, c.ink2, x.thin);
  poly(x, [[0, yh + 0.14 * H], [W, yh + 0.14 * H], [W, H], [0, H]], 'url(#hatch)', null);
  cloudBank(x, yh + 0.2 * H, 0.04 * H, 18 * x.u, 30 * x.u, c.paper, c.ink2, x.thin);
}

function high(x: Ctx) {
  const { c, W, H } = x;
  const yc = (x.shape === 'wide' ? 0.66 : 0.62) * H;
  const sag = 0.035 * H;
  const arc = (dy: number): Pt[] => {
    const p: Pt[] = [];
    for (let i = 0; i <= 40; i++) {
      const t = i / 40;
      p.push([t * W, yc + dy + sag * (2 * t - 1) ** 2]);
    }
    return p;
  };
  sky(x, { sun: [0.82 * W, 0.16 * H], r: 0.05 * W, lowSun: [0.84 * W, yc + sag * 0.45], moon: [0.18 * W, 0.16 * H], stars: 70, below: yc });
  // кривизна Земли и граница атмосферы
  const limb = arc(0);
  poly(x, [...limb, [W, H], [0, H]], c.desk, null, 0, 'earth');
  pline(x, arc(-0.03 * H), c.ink2, x.thin, ` stroke-dasharray="${f1(12 * x.u)} ${f1(6 * x.u)}"`);
  cloudBank(x, yc + sag + 0.06 * H, 0.015 * H, 3 * x.u, 7 * x.u, c.paper, c.ink2, x.thin);
  cloudBank(x, yc + sag + 0.16 * H, 0.03 * H, 8 * x.u, 15 * x.u, c.grid, c.ink2, x.thin);
  poly(x, [...limb, [W, limb[limb.length - 1]![1]]], 'none', null);
  pline(x, limb, c.ink, x.main);
}

/** SVG кадра. */
export function frameSvg(o: ArtOpts): string {
  const W = o.poster?.width ?? o.width;
  const H = o.poster?.height ?? frameHeight(o.shape, o.width);
  const refW = o.poster ? (W > H ? 600 : 390) : FRAME_SHAPES[o.shape].refW;
  const u = W / refW;
  const c = FRAME_COLORS[o.mode];
  const seed = [...`${o.step}`].reduce((a, ch) => a * 31 + ch.charCodeAt(0), 7);
  const x: Ctx = { W, H, u, main: (o.shape === 'wide' ? 1.5 : 2) * u, thin: u, c, mode: o.mode, shape: o.shape, rnd: mulberry32(seed), out: [] };
  const hatch = 6 * u;
  x.out.push(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">`,
    `<defs><pattern id="hatch" patternUnits="userSpaceOnUse" width="${f1(hatch)}" height="${f1(hatch)}" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="${f1(hatch)}" stroke="${c.ink2}" stroke-width="${f1(x.thin)}"/></pattern></defs>`,
    `<rect width="${W}" height="${H}" fill="${c.paper}"/>`,
  );
  if (o.step === 'ground') ground(x, Boolean(o.poster));
  else if (o.step === 'fields') fields(x);
  else if (o.step === 'clouds') clouds(x);
  else if (o.step === 'above') above(x);
  else high(x);
  x.out.push('</svg>');
  return x.out.join('\n');
}

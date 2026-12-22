/**
 * Окно «Вид А» (концепт v3.1, §2.3, §7; R47, О2, О5): взлёт по прокрутке. Чистая логика, без three.js и DOM
 * (tests/scene/view-flight.test.ts).
 *
 *  - Блоки страницы (Кто → Образование → Опыт → Пет-проекты → Подвал) задают отрезки прокрутки; координата u ∈ [0; 5]
 *    — номер блока + доля пройденного внутри него (по линии чтения — середине окна браузера).
 *  - Высота камеры — функция u по ключам на границах блоков (1,6 → 40 → 280 → 750 → 1500 → 2000 м), между ключами
 *    easeInOutCubic; поверх — критически задемпфированная пружина ω = 8 рад/с, ζ = 1 (без перелёта, монотонно).
 *  - Дрон в окне: точка и масштаб по блоку (центр-справа; в «Пет-проектах» — верхний левый угол, 0,4; в подвале —
 *    центр), переход — перелёт по прокрутке, не по таймеру. Дрон не исчезает и не масштабируется из нуля.
 *  - Взлёт при загрузке — один раз: винты 0,8 с → подъём на 1,2 м за 1,2 с (easeOutCubic) → висение.
 */
import { clamp, DEG, type V3 } from './vec.ts';

export const BLOCK_IDS = ['who', 'education', 'experience', 'projects', 'footer'] as const;
export type BlockId = (typeof BLOCK_IDS)[number];

/** Высота камеры (м) на границах блоков: u = 0 … 5. */
export const ALT_KEYS = [1.6, 40, 280, 750, 1500, 2000] as const;
/** Без разметки блоков — доли прокрутки из концепта (§7): границы блоков. */
export const CONCEPT_FRACTIONS = [0, 0.18, 0.48, 0.64, 0.9, 1] as const;
/** reduced motion: один статичный кадр на блок (высота камеры, м). Кто — у площадки, дрон уже висит. */
export const REDUCED_ALT = [1.6, 160, 520, 1100, 1800] as const;

/** Слой облаков (м): кромки и ярусы спрайтов. */
export const CLOUDS = { base: 300, top: 700, layers: [330, 470, 630], layersLite: [370, 600] } as const;

export const TAKEOFF = {
  /** раскрутка винтов, с */
  spin: 0.8,
  /** подъём, с */
  lift: 1.2,
  /** высота висения над площадкой, м */
  height: 1.2,
  /** задержка после передачи прелоадера, с */
  delay: 0.25,
} as const;

/** Пружина концепта (§7). */
export const SPRING = { omega: 8, zeta: 1 } as const;

/** Вертикальный угол обзора камеры окна, градусы. */
export const VIEW_VFOV = 36;
/** Размах дрона в метрах мира окна (модель нормируется к нему). */
export const DRONE_SPAN_M = 1.9;
/** Зазор между рамками дрона и модели проекта, px (§2.3). */
export const MODEL_GAP_PX = 24;

export const easeInOutCubic = (t: number): number => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
export const easeOutCubic = (t: number): number => 1 - (1 - clamp(t, 0, 1)) ** 3;
export const smoothstep = (a: number, b: number, x: number): number => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

// ------------------------------------------------------------------ блоки и прокрутка

/** Блок страницы в координатах документа (px от верха страницы). */
export interface BlockRect {
  id: BlockId;
  top: number;
  bottom: number;
}

/** Отрезок прокрутки блока: scrollY от start до end. */
export interface BlockSpan {
  id: BlockId;
  start: number;
  end: number;
}

/** Линия чтения: доля высоты окна браузера, которую считаем «текущей строкой». */
export const READ_LINE = 0.5;

/**
 * Отрезки прокрутки по блокам. Блок «идёт», пока его верх и низ проходят линию чтения. Отрезки смыкаются
 * (конец блока = начало следующего), зажаты в [0; limit]; первый начинается в 0, последний кончается в limit —
 * так верх страницы — всегда площадка, а низ — 2000 м.
 */
export function blockSpans(rects: BlockRect[], viewH: number, limit: number): BlockSpan[] {
  const sorted = [...rects].sort((a, b) => a.top - b.top);
  const lim = Math.max(1, limit);
  const out: BlockSpan[] = [];
  for (let i = 0; i < sorted.length; i++) {
    const r = sorted[i]!;
    const start = i === 0 ? 0 : clamp(r.top - viewH * READ_LINE, 0, lim);
    out.push({ id: r.id, start, end: lim });
  }
  for (let i = 0; i < out.length - 1; i++) out[i]!.end = Math.max(out[i]!.start, out[i + 1]!.start);
  if (out.length) out[out.length - 1]!.end = lim;
  return out;
}

/** Без разметки: доли концепта от полной прокрутки. */
export function conceptSpans(limit: number): BlockSpan[] {
  const lim = Math.max(1, limit);
  return BLOCK_IDS.map((id, i) => ({ id, start: CONCEPT_FRACTIONS[i]! * lim, end: CONCEPT_FRACTIONS[i + 1]! * lim }));
}

/**
 * Координата u ∈ [0; 5] по прокрутке, непрерывная и неубывающая. Блок, которого на странице нет, «поглощает»
 * предыдущий отрезок: он растягивается до номера следующего найденного блока (и до 5 в конце), так высота не
 * прыгает. Первый отрезок всегда начинается с u = 0 (верх страницы — площадка).
 */
export function blockCoord(y: number, spans: BlockSpan[]): number {
  if (!spans.length) return 0;
  const idx = (id: BlockId) => BLOCK_IDS.indexOf(id);
  const n = spans.length;
  for (let i = 0; i < n; i++) {
    const s = spans[i]!;
    const u0 = i === 0 ? 0 : idx(s.id);
    const u1 = i < n - 1 ? idx(spans[i + 1]!.id) : BLOCK_IDS.length;
    if (i < n - 1 && y >= s.end) continue;
    const len = s.end - s.start;
    const f = len > 1e-6 ? clamp((y - s.start) / len, 0, 1) : y >= s.end ? 1 : 0;
    return clamp(u0 + (u1 - u0) * f, 0, BLOCK_IDS.length);
  }
  return BLOCK_IDS.length;
}

/** Прогресс полёта страницы 0…1 (доли концепта, src/shared/flight.ts → ctx.flight.progress) → u ∈ [0; 5]. */
export function progressToU(p: number): number {
  const f = CONCEPT_FRACTIONS;
  const x = clamp(p, 0, 1);
  for (let i = 0; i < f.length - 1; i++) {
    if (x <= f[i + 1]!) return i + (f[i + 1]! > f[i]! ? (x - f[i]!) / (f[i + 1]! - f[i]!) : 1);
  }
  return BLOCK_IDS.length;
}

/** Индекс блока по u (подвал при u = 5 — 4). */
export const blockIndex = (u: number): number => clamp(Math.floor(u), 0, BLOCK_IDS.length - 1);

// ------------------------------------------------------------------ высота и наклон камеры

/** Высота камеры, м: ключи на границах блоков, easeInOutCubic внутри — монотонно неубывающая. */
export function altitudeAt(u: number): number {
  const n = ALT_KEYS.length - 1;
  const x = clamp(u, 0, n);
  const i = Math.min(n - 1, Math.floor(x));
  return mix(ALT_KEYS[i]!, ALT_KEYS[i + 1]!, easeInOutCubic(x - i));
}

/** Наклон камеры от высоты (плюс — вверх), градусы: у площадки — горизонт, над полями — взгляд вниз, у облаков — к кромке. */
export const PITCH_KEYS: ReadonlyArray<readonly [number, number]> = [
  [1.6, 0],
  [12, -14],
  [40, -20],
  [140, -14],
  [240, -4],
  [300, 0],
  [700, 0],
  [900, 1.5],
  [1500, 3],
  [2000, 6],
];

export function pitchAt(alt: number, pitch0 = 0): number {
  const k = PITCH_KEYS;
  if (alt <= k[0]![0]) return pitch0;
  let p = k[k.length - 1]![1];
  for (let i = 0; i < k.length - 1; i++) {
    const [a0, p0] = k[i]!;
    const [a1, p1] = k[i + 1]!;
    if (alt <= a1) {
      p = mix(i === 0 ? pitch0 : p0, p1, smoothstep(a0, a1, alt));
      break;
    }
  }
  return p;
}

/** Медленный разворот взгляда при наборе высоты (градусы): 0 у площадки → −14° на 2000 м. */
export const yawAt = (alt: number): number => -14 * clamp(Math.log(Math.max(alt, 1.6) / 1.6) / Math.log(2000 / 1.6), 0, 1);

/** Насколько камера внутри облачного слоя: 0 вне, 1 в середине (туман окна). */
export const mistAt = (alt: number): number => smoothstep(CLOUDS.base - 20, CLOUDS.base + 70, alt) * (1 - smoothstep(CLOUDS.top - 70, CLOUDS.top + 15, alt));

/** reduced motion: статичный кадр текущего блока. */
export const reducedAltitude = (u: number): number => REDUCED_ALT[blockIndex(u)]!;

// ------------------------------------------------------------------ пружина

/** Критически задемпфированная пружина (ω, ζ = 1 по умолчанию): без перелёта, отклик на монотонный вход монотонен. */
export class CritSpring {
  x = NaN;
  v = 0;
  readonly omega: number;
  readonly zeta: number;
  constructor(omega: number = SPRING.omega, zeta: number = SPRING.zeta) {
    this.omega = omega;
    this.zeta = zeta;
  }
  step(target: number, dt: number): number {
    if (!Number.isFinite(this.x) || !Number.isFinite(target)) return this.snap(target);
    // точное решение для ζ = 1 на шаге (устойчиво при любом dt)
    const w = this.omega;
    if (this.zeta === 1) {
      const e = Math.exp(-w * dt);
      const d0 = this.x - target;
      const c = this.v + w * d0;
      this.x = target + (d0 + c * dt) * e;
      this.v = (c - w * (d0 + c * dt)) * e;
      return this.x;
    }
    const n = Math.max(1, Math.ceil(dt * 240));
    const h = dt / n;
    for (let i = 0; i < n; i++) {
      this.v += (w * w * (target - this.x) - 2 * this.zeta * w * this.v) * h;
      this.x += this.v * h;
    }
    return this.x;
  }
  snap(target: number): number {
    this.x = target;
    this.v = 0;
    return this.x;
  }
}

// ------------------------------------------------------------------ взлёт

export interface TakeoffState {
  /** 0 — винты стоят, 1 — висение */
  spin: number;
  /** доля подъёма 0…1 (уже с easeOutCubic) */
  lift: number;
  done: boolean;
}

/** t — секунды от начала взлёта (NaN — ещё не начинали). */
export function takeoffAt(t: number): TakeoffState {
  if (!Number.isFinite(t) || t <= 0) return { spin: 0, lift: 0, done: false };
  const spin = clamp(t / TAKEOFF.spin, 0, 1);
  const lift = easeOutCubic((t - TAKEOFF.spin) / TAKEOFF.lift);
  return { spin, lift, done: t >= TAKEOFF.spin + TAKEOFF.lift };
}

// ------------------------------------------------------------------ дрон в окне

export interface Placement {
  /** центр дрона, px окна «Вид А» */
  x: number;
  y: number;
  /** масштаб относительно базового размера */
  scale: number;
  /** размах дрона на экране при масштабе 1, px */
  spanPx: number;
}

/** Базовый экранный размах дрона в окне, px: 42 % ширины, не больше 0,55 высоты (окно 390 × 200 — по высоте: иначе взлёт не влезает). */
export const baseSpanPx = (W: number, H: number): number => Math.max(40, Math.min(0.42 * W, 0.55 * H));

/**
 * Нижняя полоса окна, куда дрон не опускается (ФС-С33): справа — подпись высоты страницы 160 × 32 px, слева на
 * телефоне — кнопки движения ≈ 200 × 40 px. Проще и надёжнее держать свободной всю полосу 44 px.
 */
export const RESERVE_BOTTOM_PX = 44;
/** Те же углы прямоугольниками (для выносок и проверок), px окна. */
export const reservedZones = (W: number, H: number): Array<{ left: number; top: number; right: number; bottom: number }> => [
  { left: W - 160, top: H - 32, right: W, bottom: H },
  { left: 0, top: H - 40, right: Math.min(W, 200), bottom: H },
];

/** Высота экранной рамки дрона от размаха (модель широкая, ≈ 5 : 1, с запасом на ракурс). */
export const DRONE_ASPECT = 0.32;

/** Точка «центр-справа» (блоки 1–3) — доли окна. */
const CRUISE = { fx: 0.64, fy: 0.56 } as const;
/** Подвал: центр. */
const FOOTER = { fx: 0.5, fy: 0.5 } as const;

/** Масштаб дрона в углу на «Пет-проектах» (390 px — 0,5, §7). */
export const cornerScale = (W: number): number => (W < 520 ? 0.5 : 0.4);

/** Центр дрона в углу (верхний левый) при данном масштабе: рамка целиком в окне с полем 16 px. */
export function cornerPoint(W: number, H: number, scale: number): { x: number; y: number } {
  const span = baseSpanPx(W, H) * scale;
  const m = 16;
  return { x: m + span / 2, y: m + (span * DRONE_ASPECT) / 2 + 4 };
}

const cruiseMemo = new Map<string, number>();

/**
 * Высота точки висения в окне (px): 0,56 высоты, но выше, если иначе стоящий на «H» дрон (на 1,2 м ниже точки
 * висения, камера на 1,6 м) не помещается в низкое окно (телефон 390 × 200). Считается по настоящей проекции.
 */
export function cruiseY(W: number, H: number): number {
  const key = `${Math.round(W)}x${Math.round(H)}`;
  const hit = cruiseMemo.get(key);
  if (hit != null) return hit;
  const spanPx = baseSpanPx(W, H);
  const d = depthForSize(DRONE_SPAN_M, spanPx, H);
  const halfH = (spanPx * DRONE_ASPECT) / 2;
  const top = halfH + 10;
  let y = CRUISE.fy * H;
  for (; y > top; y -= 2) {
    const l = screenToCamera(W / 2, y, d, W, H);
    const pitch = padPitch(l[1], d, ALT_KEYS[0], TAKEOFF.height);
    const w = cameraToWorld(l, ALT_KEYS[0], pitch, 0);
    const s = worldToScreen([w[0], 0.1, w[2]], ALT_KEYS[0], pitch, 0, W, H);
    // низ стоящего дрона — выше нижней полосы окна (вид сверху: фюзеляж удлиняет рамку — запас ×2,2 к высоте)
    if (s && s.y + (halfH * 2.2 * d) / Math.max(0.5, s.depth) <= H - RESERVE_BOTTOM_PX) break;
  }
  const out = Math.max(top, y);
  if (cruiseMemo.size > 64) cruiseMemo.clear();
  cruiseMemo.set(key, out);
  return out;
}

export interface PlacementOpts {
  /** в «Пет-проектах» показана модель (или постер страницы) — дрон уходит в угол */
  project: boolean;
  /** крупный план по кнопке: 0…1 */
  closeup?: number;
}

/**
 * Где дрон в окне при координате u. Переходы между точками — по прокрутке: вход в «Пет-проекты» за первые 12 %
 * блока (≈ 600 мс обычной прокрутки), выход в подвал — за первые 15 % подвала.
 */
export function placementAt(u: number, W: number, H: number, o: PlacementOpts): Placement {
  const spanPx = baseSpanPx(W, H);
  const cruise = { x: CRUISE.fx * W, y: cruiseY(W, H), s: 1 };
  // на очень широком низком окне (390 × 200) «центр-справа» ближе к центру, чтобы крыло не упиралось в край
  const half = spanPx / 2;
  cruise.x = Math.min(cruise.x, W - half - 12);
  const cs = cornerScale(W);
  const c = cornerPoint(W, H, cs);
  const corner = { x: c.x, y: c.y, s: cs };
  const footer = { x: FOOTER.fx * W, y: FOOTER.fy * H, s: 1 };
  const wIn = o.project ? smoothstep(3, 3.12, u) : 0;
  const wOut = smoothstep(4, 4.15, u);
  const proj = { x: mix(cruise.x, corner.x, wIn), y: mix(cruise.y, corner.y, wIn), s: mix(1, corner.s, wIn) };
  const p = { x: mix(proj.x, footer.x, wOut), y: mix(proj.y, footer.y, wOut), s: mix(proj.s, footer.s, wOut) };
  const k = clamp(o.closeup ?? 0, 0, 1);
  if (k > 0) {
    const s = Math.min(1.45, (0.86 * W) / spanPx);
    p.x = mix(p.x, W / 2, k);
    p.y = mix(p.y, H * 0.52, k);
    p.s = mix(p.s, s, k);
  }
  return { x: p.x, y: p.y, scale: p.s, spanPx };
}

/** Экранная рамка дрона по точке и масштабу (для проверки «в окне» и зазора с моделью). */
export function droneBox(p: Placement): { left: number; top: number; right: number; bottom: number } {
  const w = p.spanPx * p.scale;
  const h = w * DRONE_ASPECT;
  return { left: p.x - w / 2, top: p.y - h / 2, right: p.x + w / 2, bottom: p.y + h / 2 };
}

export interface ScreenRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/**
 * Область модели проекта в окне (§2.3): центр окна, но не ближе MODEL_GAP_PX к рамке дрона. Из двух полос —
 * под дроном и правее дрона — берётся та, где квадрат модели больше; поле 16 px от краёв, снизу — над полосой 44 px.
 */
export function modelRegion(W: number, H: number, drone: ScreenRect): ScreenRect {
  const m = 16;
  const g = MODEL_GAP_PX;
  // снизу — над полосой подписи высоты и кнопок движения (ФС-С33)
  const b = H - RESERVE_BOTTOM_PX;
  const below: ScreenRect = { left: m, top: Math.max(m, drone.bottom + g), right: W - m, bottom: b };
  const right: ScreenRect = { left: Math.max(m, drone.right + g), top: m, right: W - m, bottom: b };
  const sq = (r: ScreenRect) => Math.max(0, Math.min(r.right - r.left, r.bottom - r.top));
  return sq(right) > sq(below) ? right : below;
}

/** Пересекаются ли рамки с зазором gap. */
export const overlapsWithGap = (a: ScreenRect, b: ScreenRect, gap: number): boolean =>
  a.left < b.right + gap && b.left < a.right + gap && a.top < b.bottom + gap && b.top < a.bottom + gap;

// ------------------------------------------------------------------ камера: экран ↔ мир

/** Точка окна (px) → точка в осях камеры (камера смотрит в −Z) на глубине d. */
export function screenToCamera(x: number, y: number, d: number, W: number, H: number, vfovDeg = VIEW_VFOV): V3 {
  const tanV = Math.tan((vfovDeg * DEG) / 2);
  const nx = (x / W) * 2 - 1;
  const ny = 1 - (y / H) * 2;
  return [nx * tanV * (W / H) * d, ny * tanV * d, -d];
}

/** Глубина, на которой предмет размером sizeM занимает sizePx по вертикали/горизонтали окна. */
export const depthForSize = (sizeM: number, sizePx: number, H: number, vfovDeg = VIEW_VFOV): number =>
  (sizeM * H) / (2 * Math.tan((vfovDeg * DEG) / 2) * Math.max(1, sizePx));

/**
 * Наклон камеры при загрузке (плюс — вверх), чтобы висящий над «H» дрон (hoverAlt) попал в свою точку окна:
 * точка в осях камеры (·, yL, −d), камера на высоте camAlt. Решение yL·cos p + d·sin p = hoverAlt − camAlt.
 */
export function padPitch(yL: number, d: number, camAlt: number, hoverAlt: number): number {
  const c = hoverAlt - camAlt;
  const R = Math.hypot(yL, d);
  const phi = Math.atan2(d, yL);
  const a = Math.acos(clamp(c / R, -1, 1));
  const p1 = phi - a;
  const p2 = phi + a - 2 * Math.PI;
  const best = Math.abs(p1) <= Math.abs(p2) ? p1 : p2;
  return clamp(best / DEG, -30, 30);
}

/** Мир → px окна (обратное cameraToWorld + перспектива); null — точка за камерой. depth — расстояние вдоль взгляда. */
export function worldToScreen(p: V3, alt: number, pitchDeg: number, yawDeg: number, W: number, H: number, vfovDeg = VIEW_VFOV): { x: number; y: number; depth: number } | null {
  const a = pitchDeg * DEG;
  const b = yawDeg * DEG;
  const x0 = p[0];
  const y0 = p[1] - alt;
  const z0 = p[2];
  // обратный разворот (−yaw), затем обратный наклон (−pitch)
  const x1 = x0 * Math.cos(b) - z0 * Math.sin(b);
  const z1 = x0 * Math.sin(b) + z0 * Math.cos(b);
  const y2 = y0 * Math.cos(a) + z1 * Math.sin(a);
  const z2 = -y0 * Math.sin(a) + z1 * Math.cos(a);
  if (z2 > -1e-3) return null;
  const tanV = Math.tan((vfovDeg * DEG) / 2);
  const depth = -z2;
  const nx = x1 / (depth * tanV * (W / H));
  const ny = y2 / (depth * tanV);
  return { x: (nx * 0.5 + 0.5) * W, y: (0.5 - ny * 0.5) * H, depth };
}

/** Поворот точки из осей камеры в мир: камера на (0, alt, 0), наклон pitch (вверх +), рыскание yaw (влево +). */
export function cameraToWorld(p: V3, alt: number, pitchDeg: number, yawDeg: number): V3 {
  const a = pitchDeg * DEG;
  const b = yawDeg * DEG;
  const y1 = p[1] * Math.cos(a) - p[2] * Math.sin(a);
  const z1 = p[1] * Math.sin(a) + p[2] * Math.cos(a);
  const x2 = p[0] * Math.cos(b) + z1 * Math.sin(b);
  const z2 = -p[0] * Math.sin(b) + z1 * Math.cos(b);
  return [x2, alt + y1, z2];
}

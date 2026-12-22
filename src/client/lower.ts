/**
 * Нижние секции v4 «приборы полёта» (R41, R45; motion docs/motion/lower-sections.md):
 *  - навыки: прорисовка орбит, луч радара по прокрутке (scrub), захват узлов (бирки выезжают из центра),
 *    наведение — HUD-уголки, пульс узла и «взгляд» дрона (lookAt, С-ФС29);
 *  - маршрут опыта и образования: путь через центры вех (Catmull-Rom), линия рисуется по прокрутке,
 *    самолётик на голове, вехи и карточки проявляются, когда голова их проходит;
 *  - «Все проекты»: дуга по горизонтальной прокрутке, захват центральной карточки, стрелки, клавиатура,
 *    перетаскивание мышью с доводкой к центру, влёт строя;
 *  - контакты: «проверка каналов» — уголки на каждом ряду по очереди.
 * Только transform / opacity / stroke-dashoffset. reduced motion — всё в конечном состоянии, без луча и дуги.
 * Без раскладки (happy-dom) и без getTotalLength — тихо оставляет всё видимым.
 */
import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { type Pt, beamAngle, catmullRom, ribbonArc } from '../shared/lower-layout.ts';
import { M, stagger } from './motion/eases.ts';

/** Режим «орбиты» навыков — тот же запрос, что в main.css (иначе список). */
export const SKILLS_ORBIT_QUERY = '(min-width: 1280px) and (min-height: 760px) and (orientation: landscape)';
/** Маршрут вертикальной линией (телефон, планшет) — ниже этой ширины */
export const ROUTE_DESKTOP_QUERY = '(min-width: 1024px)';

const mq = (q: string) => (typeof matchMedia === 'function' ? matchMedia(q) : null);
const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

export interface LowerOptions {
  reduced: boolean;
  fine: boolean;
  /** «Взгляд» дрона на точку окна (px) или null — отпустить */
  look?: (p: { x: number; y: number } | null) => void;
}

export function initLower(o: LowerOptions) {
  const skills = initSkillsOrbit(o);
  const route = initRoute(o);
  const ribbon = initRibbon(o);
  initChannels(o);
  return { skills, route, ribbon };
}

// ---------------------------------------------------------------- навыки

export function initSkillsOrbit(o: LowerOptions) {
  const sec = document.getElementById('skills');
  const svg = sec?.querySelector<SVGSVGElement>('.skills-orbit__rings');
  if (!sec || !svg) return null;
  const tags = [...sec.querySelectorAll<HTMLElement>('.orbit-tag')];
  const nodes = [...svg.querySelectorAll<SVGGElement>('.orbit-node')];
  const leads = [...svg.querySelectorAll<SVGLineElement>('.orbit-lead')];
  const masks = [...svg.querySelectorAll<SVGPathElement>('.orbit-ring__mask')];
  const ticks = svg.querySelector<SVGGElement>('.orbit-ticks');
  const beam = svg.querySelector<SVGGElement>('[data-beam]');
  const byNode = (i: number) => ({
    tag: tags.find((t) => t.dataset.node === String(i)),
    node: nodes.find((n) => n.dataset.node === String(i)),
    lead: leads.find((l) => l.dataset.node === String(i)),
  });
  const orbitMode = mq(SKILLS_ORBIT_QUERY);
  const animate = !o.reduced && Boolean(orbitMode?.matches);

  // ---- наведение: бирка или её узел (pointer: fine), задержка входа hoverIntent 0,04 с ----
  let active = -1;
  let intent = 0;
  const setActive = (i: number) => {
    if (i === active) return;
    if (active >= 0) {
      const a = byNode(active);
      a.tag?.classList.remove('is-active');
      a.node?.classList.remove('is-active');
      a.lead?.classList.remove('is-active');
    }
    active = i;
    sec.classList.toggle('has-active', i >= 0);
    if (i < 0) { o.look?.(null); return; }
    const b = byNode(i);
    b.tag?.classList.add('is-active');
    b.node?.classList.add('is-active');
    b.lead?.classList.add('is-active');
    const core = b.node?.querySelector('.orbit-node__core')?.getBoundingClientRect();
    if (core && core.width && orbitMode?.matches) o.look?.({ x: core.left + core.width / 2, y: core.top + core.height / 2 });
  };
  if (o.fine) {
    const enter = (i: number) => { window.clearTimeout(intent); intent = window.setTimeout(() => setActive(i), 40); };
    const leave = () => { window.clearTimeout(intent); intent = window.setTimeout(() => setActive(-1), 60); };
    for (const t of tags) {
      const i = Number(t.dataset.node);
      t.addEventListener('pointerenter', () => enter(i));
      t.addEventListener('pointerleave', leave);
    }
    for (const n of nodes) {
      const i = Number(n.dataset.node);
      n.addEventListener('pointerenter', () => enter(i));
      n.addEventListener('pointerleave', leave);
    }
  }

  if (!animate) return { animated: false };

  // ---- луч радара и захват узлов (орбиты, без reduced motion) ----
  const order = nodes.map((n) => ({ i: Number(n.dataset.node), a: beamAngle(Number(n.dataset.angle)) })).sort((x, y) => x.a - y.a);
  const captured = new Set<number>();
  const center = { x: 50, y: 57.8 };
  // бирки управляются здесь: поток reveal.ts их не трогает
  const box = sec.querySelector<HTMLElement>('.skills-orbit__stage')?.getBoundingClientRect();
  for (const t of tags) {
    t.removeAttribute('data-flow');
    const r = t.getBoundingClientRect();
    // из центра к месту: (центр − бирка) · 0,35
    const dx = box?.width ? ((box.width * center.x) / 100 - (r.left - box.left + r.width / 2)) * 0.35 : 0;
    const dy = box?.height ? ((box.height * center.y) / 100 - (r.top - box.top + r.height / 2)) * 0.35 : 0;
    gsap.set(t, { opacity: 0, x: dx, y: dy, scale: 0.92 });
  }
  gsap.set(nodes, { opacity: 0 });
  gsap.set(leads, { scaleY: 0, transformOrigin: '50% 50%' });
  for (const m of masks) m.style.strokeDashoffset = m.dataset.len ?? '0';
  if (ticks) gsap.set(ticks, { opacity: 0 });

  let queue = 0;
  const capture = (i: number) => {
    if (captured.has(i)) return;
    captured.add(i);
    const { tag, node, lead } = byNode(i);
    const delay = Math.min(queue * 0.06, 0.45);
    queue++;
    window.setTimeout(() => { queue = Math.max(0, queue - 1); }, 120);
    const tl = gsap.timeline({ delay });
    if (node) {
      tl.fromTo(node, { opacity: 0 }, { opacity: 1, duration: M.micro, ease: 'snap' }, 0);
      const core = node.querySelector('.orbit-node__core');
      if (core) tl.fromTo(core, { scale: 0, transformOrigin: '50% 50%' }, { scale: 1, duration: M.short, ease: 'snap', clearProps: 'transform' }, 0);
      const pulse = node.querySelector('.orbit-node__pulse');
      if (pulse) tl.fromTo(pulse, { opacity: 0.7, scale: 0.15, transformOrigin: '50% 50%' }, { opacity: 0, scale: 1, duration: M.flow, ease: 'exit', clearProps: 'all' }, 0);
    }
    if (lead) {
      const up = (tag?.classList.contains('orbit-tag--up') ?? true);
      tl.fromTo(lead, { scaleY: 0, transformOrigin: up ? '50% 100%' : '50% 0%' }, { scaleY: 1, duration: M.short, ease: 'enter' }, 0.06);
    }
    if (tag) {
      tl.to(tag, { opacity: 1, x: 0, y: 0, scale: 1, duration: M.flow, ease: 'gust', clearProps: 'transform' }, 0.12);
      const chips = [...tag.querySelectorAll('.chip')];
      tl.fromTo(chips, { opacity: 0, x: -8 }, { opacity: 1, x: 0, duration: M.short, ease: 'snap', stagger: stagger(0.03, 0.18, chips.length), clearProps: 'transform,opacity' }, 0.24);
    }
  };

  let beamOff = false;
  const apply = (p: number) => {
    // орбиты: 0–0,14
    const draw = clamp01(p / 0.14);
    for (const m of masks) m.style.strokeDashoffset = String(Number(m.dataset.len ?? 0) * (1 - draw));
    if (ticks) ticks.style.opacity = String(clamp01((p - 0.06) / 0.12));
    // луч: 0,10–0,72, −90° → 270°
    const bp = clamp01((p - 0.1) / 0.62);
    const angle = -90 + 360 * gsap.parseEase('traverse')(bp);
    if (beam) {
      beam.setAttribute('transform', `rotate(${angle.toFixed(2)})`);
      if (p > 0.1 && p < 0.72) {
        if (beamOff || beam.style.opacity !== '1') { gsap.killTweensOf(beam); beam.style.opacity = '1'; beamOff = false; }
      } else if (!beamOff) {
        beamOff = true;
        gsap.to(beam, { opacity: 0, duration: M.hoverOut, ease: 'release' });
      }
    }
    if (p > 0.1) for (const n of order) if (n.a <= angle) capture(n.i);
    if (p >= 0.72) for (const n of order) capture(n.i);
  };
  ScrollTrigger.create({
    trigger: sec, start: 'top top', end: 'bottom bottom', scrub: true,
    onUpdate: (self) => apply(self.progress),
    onLeave: () => apply(1),
    onRefresh: (self) => apply(self.progress),
  });
  // окно стало узким (поворот, ресайз) — режим списка: всё на месте сразу
  orbitMode?.addEventListener?.('change', () => {
    if (orbitMode.matches) return;
    gsap.set([...tags, ...nodes, ...leads], { clearProps: 'all' });
    if (ticks) gsap.set(ticks, { clearProps: 'all' });
    for (const m of masks) m.style.strokeDashoffset = '0';
    nodes.forEach((n) => captured.add(Number(n.dataset.node)));
  });
  return { animated: true };
}

// ---------------------------------------------------------------- маршрут

interface RouteGeom {
  past: SVGPathElement;
  /** длины пройденной части до каждой датированной вехи */
  marks: number[];
  /** выборка (длина → y) для «головы» по прокрутке */
  samples: Array<{ l: number; y: number }>;
  total: number;
}

export function initRoute(o: LowerOptions) {
  const band = document.querySelector<HTMLElement>('[data-route-band]');
  const svg = band?.querySelector<SVGSVGElement>('[data-route-svg]');
  const plane = band?.querySelector<HTMLElement>('[data-route-plane]');
  if (!band || !svg || !plane) return null;
  const wps = [...band.querySelectorAll<HTMLElement>('.waypoint')];
  const dated = wps.filter((w) => !w.hasAttribute('data-branch'));
  const branch = wps.filter((w) => w.hasAttribute('data-branch'));
  const desktop = mq(ROUTE_DESKTOP_QUERY);
  const NS = 'http://www.w3.org/2000/svg';
  let geom: RouteGeom | null = null;
  let progressHead = o.reduced ? Infinity : 0;
  const on = new Set<HTMLElement>();
  const animate = !o.reduced;
  const cards = wps.map((w) => w.querySelector<HTMLElement>('.waypoint__card')).filter((c): c is HTMLElement => Boolean(c));

  const center = (w: HTMLElement): Pt | null => {
    const m = w.querySelector<HTMLElement>('.waypoint__mark');
    if (!m) return null;
    const br = band.getBoundingClientRect();
    const r = m.getBoundingClientRect();
    if (!r.width && !r.height) return null;
    return { x: r.left - br.left + r.width / 2, y: r.top - br.top + r.height / 2 };
  };

  const path = (d: string, cls: string) => {
    const p = document.createElementNS(NS, 'path');
    p.setAttribute('d', d);
    p.setAttribute('class', cls);
    return p;
  };

  const activate = (w: HTMLElement, instant = false) => {
    if (on.has(w)) return;
    on.add(w);
    w.classList.add('is-on');
    const mark = w.querySelector('.waypoint__mark');
    const date = w.querySelector('.waypoint__date');
    const tick = w.querySelector('.waypoint__tick');
    const card = w.querySelector<HTMLElement>('.waypoint__card');
    if (instant || o.reduced) {
      gsap.set([mark, date, tick, card].filter(Boolean), { clearProps: 'all' });
      return;
    }
    const tl = gsap.timeline();
    if (mark) tl.fromTo(mark, { scale: 0, rotate: -45 }, { scale: 1, rotate: 0, duration: M.short, ease: 'snap', clearProps: 'transform' }, 0);
    if (tick) tl.fromTo(tick, { scaleX: 0, transformOrigin: '0 50%' }, { scaleX: 1, duration: M.short, ease: 'enter', clearProps: 'transform' }, 0.06);
    if (date) tl.fromTo(date, { opacity: 0, x: -24 }, { opacity: 1, x: 0, duration: M.flow, ease: 'gust', clearProps: 'transform,opacity' }, 0.12);
    if (card) {
      tl.fromTo(card, { opacity: 0, x: -32 }, { opacity: 1, x: 0, duration: M.flow, ease: 'gust', clearProps: 'transform' }, 0.12);
      const chips = [...card.querySelectorAll('.chip')];
      if (chips.length) tl.fromTo(chips, { opacity: 0 }, { opacity: 1, duration: M.short, ease: 'snap', stagger: stagger(0.03, 0.18, chips.length), clearProps: 'opacity' }, 0.3);
    }
  };

  const build = () => {
    const w = band.clientWidth;
    const h = band.scrollHeight;
    const datedPts = dated.map(center);
    if (!w || datedPts.some((p) => !p) || !datedPts.length) { geom = null; return; }
    const pts = datedPts as Pt[];
    const isDesk = Boolean(desktop?.matches);
    const first = pts[0]!;
    const start: Pt = isDesk ? { x: -24, y: Math.max(0, first.y - 220) } : { x: first.x, y: Math.max(0, first.y - 46) };
    const last = pts[pts.length - 1]!;
    const past = catmullRom([start, ...pts]);
    const end: Pt = isDesk ? { x: w * 0.93, y: h + 40 } : { x: last.x, y: h };
    const future = isDesk
      ? `M${last.x} ${last.y}C${last.x + 140} ${last.y + 50} ${end.x - 30} ${end.y - 260} ${end.x} ${end.y}`
      : `M${last.x} ${last.y}L${end.x} ${end.y}`;
    svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
    svg.setAttribute('width', String(w));
    svg.setAttribute('height', String(h));
    svg.replaceChildren();
    const g = document.createElementNS(NS, 'g');
    if (isDesk) {
      // «полоса взлёта»: две короткие черты у начала
      g.append(path(`M18 ${start.y + 8}l36 -10M8 ${start.y + 30}l36 -10`, 'route__runway'));
    }
    g.append(path(future, 'route__future'));
    for (const b of branch) {
      const p = center(b);
      if (p) g.append(path(`M${last.x} ${last.y}C${last.x - 20} ${last.y + 90} ${p.x + 80} ${p.y - 70} ${p.x} ${p.y}`, 'route__branch'));
    }
    const halo = path(past.d, 'route__past-halo');
    const line = path(past.d, 'route__past');
    const core = path(past.d, 'route__core');
    g.append(halo, line, core);
    svg.append(g);
    if (typeof line.getTotalLength !== 'function') { geom = null; return; }
    let total = 0;
    try { total = line.getTotalLength(); } catch { total = 0; }
    if (!total) { geom = null; return; }
    // длины до вех: сумма длин сегментов (сегмент i ведёт к вехе i)
    const marks: number[] = [];
    let acc = 0;
    for (const seg of past.segments) {
      const sp = path(seg, '');
      svg.append(sp);
      acc += sp.getTotalLength();
      sp.remove();
      marks.push(acc);
    }
    const samples: RouteGeom['samples'] = [];
    for (let i = 0; i <= 160; i++) {
      const l = (total * i) / 160;
      samples.push({ l, y: line.getPointAtLength(l).y });
    }
    geom = { past: line, marks, samples, total };
    for (const el of [halo, line, core]) {
      el.style.strokeDasharray = `${total} ${total}`;
    }
    band.classList.add('is-built');
    render();
  };

  const render = () => {
    if (!geom) return;
    const head = Math.min(progressHead, geom.total);
    for (const el of svg.querySelectorAll<SVGPathElement>('.route__past-halo, .route__past, .route__core')) {
      el.style.strokeDashoffset = String(geom.total - head);
    }
    const futureOn = head >= geom.marks[geom.marks.length - 1]! - 1;
    svg.querySelectorAll<SVGPathElement>('.route__future, .route__branch').forEach((p) => { p.style.opacity = futureOn ? '1' : '0'; });
    const at = Math.max(0.5, Math.min(head, geom.total - 0.5));
    const p0 = geom.past.getPointAtLength(at - 0.5);
    const p1 = geom.past.getPointAtLength(at + 0.5);
    const ang = (Math.atan2(p1.y - p0.y, p1.x - p0.x) * 180) / Math.PI;
    const pt = geom.past.getPointAtLength(head);
    plane.style.transform = `translate(${(pt.x - 15).toFixed(1)}px, ${(pt.y - 10).toFixed(1)}px) rotate(${ang.toFixed(1)}deg)`;
    dated.forEach((w, i) => { if (head >= geom!.marks[i]! - 2) activate(w); });
    if (futureOn) branch.forEach((w) => activate(w));
  };

  // карточки и вехи проявляет «голова» линии (поток reveal.ts их не трогает); без пути — всё сразу
  if (animate) {
    for (const c of cards) c.removeAttribute('data-flow');
    gsap.set(cards, { opacity: 0 });
    gsap.set(band.querySelectorAll('.waypoint__date'), { opacity: 0 });
  }
  build();
  if (!geom) {
    // нет раскладки/геометрии: всё видно
    wps.forEach((w) => activate(w, true));
    return { built: false };
  }
  if (animate) {
    const follow = () => {
      if (!geom) return;
      // голова — там, где линия пересекает 66 % высоты окна (самолётик всегда в кадре)
      const target = window.innerHeight * 0.66 - band.getBoundingClientRect().top;
      let l = 0;
      for (const s of geom.samples) { if (s.y <= target) l = Math.max(l, s.l); }
      progressHead = Math.max(progressHead, l); // пройденное не стирается
      render();
    };
    ScrollTrigger.create({
      trigger: band, start: 'top bottom', end: 'bottom top',
      onUpdate: follow,
      onLeave: () => { progressHead = Infinity; render(); },
      onRefresh: follow,
    });
    follow(); // открыли страницу ниже начала маршрута (якорь, перезагрузка)
  } else {
    progressHead = Infinity;
    render();
  }
  // пересчёт пути: размер, язык, шрифты
  let t = 0;
  const rebuild = () => { window.clearTimeout(t); t = window.setTimeout(() => { build(); ScrollTrigger.refresh(); }, 120); };
  if (typeof ResizeObserver === 'function') new ResizeObserver(rebuild).observe(band);
  document.addEventListener('langchange', rebuild);
  document.fonts?.ready.then(rebuild, () => {});
  return { built: true };
}

// ---------------------------------------------------------------- лента «Все проекты»

export function initRibbon(o: LowerOptions) {
  const root = document.querySelector<HTMLElement>('[data-ribbon]');
  const track = root?.querySelector<HTMLElement>('[data-ribbon-track]');
  if (!root || !track) return null;
  const cards = [...track.querySelectorAll<HTMLElement>('.ribbon__card')];
  const controls = root.querySelector<HTMLElement>('[data-ribbon-controls]');
  const prev = root.querySelector<HTMLButtonElement>('[data-ribbon-prev]');
  const next = root.querySelector<HTMLButtonElement>('[data-ribbon-next]');
  const runner = root.querySelector<HTMLElement>('[data-ribbon-runner]');
  const rail = runner?.parentElement ?? null;
  if (controls) controls.hidden = false;
  const soft = () => Boolean(mq('(max-width: 767.98px)')?.matches);
  let hovered: HTMLElement | null = null;
  let locked: HTMLElement | null = null;
  let raf = 0;

  const centerOf = (c: HTMLElement) => c.offsetLeft + c.offsetWidth / 2;
  const stepOf = () => (cards.length > 1 ? cards[1]!.offsetLeft - cards[0]!.offsetLeft : cards[0]?.offsetWidth ?? 1) || 1;
  const nearest = (x = track.scrollLeft + track.clientWidth / 2) => {
    let best = 0;
    let dist = Infinity;
    cards.forEach((c, i) => { const d = Math.abs(centerOf(c) - x); if (d < dist) { dist = d; best = i; } });
    return best;
  };

  const update = () => {
    raf = 0;
    const mid = track.scrollLeft + track.clientWidth / 2;
    const step = stepOf();
    const s = soft();
    if (!o.reduced) {
      for (const c of cards) {
        const a = ribbonArc((centerOf(c) - mid) / step, s);
        c.style.setProperty('--ry', `${a.y.toFixed(1)}px`);
        c.style.setProperty('--rs', a.scale.toFixed(3));
        c.style.setProperty('--rr', `${a.rotate.toFixed(2)}deg`);
      }
    }
    const lock = hovered ?? cards[nearest(mid)] ?? null;
    if (lock !== locked) {
      locked?.classList.remove('is-locked');
      lock?.classList.add('is-locked');
      locked = lock;
    }
    const max = track.scrollWidth - track.clientWidth;
    if (prev) prev.disabled = track.scrollLeft <= 1;
    if (next) next.disabled = track.scrollLeft >= max - 1;
    if (runner && rail) {
      const rw = rail.clientWidth;
      const w = Math.max(24, (track.clientWidth / Math.max(1, track.scrollWidth)) * rw);
      runner.style.setProperty('--rw', `${w.toFixed(0)}px`);
      runner.style.setProperty('--rx', `${(max > 0 ? (track.scrollLeft / max) * (rw - w) : 0).toFixed(1)}px`);
    }
  };
  const schedule = () => { if (!raf) raf = requestAnimationFrame(update); };

  const goTo = (i: number) => {
    const c = cards[Math.max(0, Math.min(cards.length - 1, i))];
    if (!c) return;
    const x = Math.max(0, Math.min(track.scrollWidth - track.clientWidth, centerOf(c) - track.clientWidth / 2));
    gsap.killTweensOf(track);
    if (o.reduced) { track.scrollLeft = x; schedule(); return; }
    track.classList.add('is-dragging'); // без snap на время доводки
    gsap.to(track, {
      scrollLeft: x, duration: 0.84, ease: 'traverse', onUpdate: schedule,
      onComplete: () => { track.classList.remove('is-dragging'); schedule(); },
    });
  };
  const current = () => (locked ? cards.indexOf(locked) : nearest());

  track.addEventListener('scroll', schedule, { passive: true });
  window.addEventListener('resize', schedule);
  prev?.addEventListener('click', () => goTo(nearest() - 1));
  next?.addEventListener('click', () => goTo(nearest() + 1));
  track.addEventListener('keydown', (e) => {
    if (e.target !== track) return;
    const k = { ArrowLeft: current() - 1, ArrowRight: current() + 1, Home: 0, End: cards.length - 1 }[e.key];
    if (k === undefined) return;
    e.preventDefault();
    goTo(k);
  });
  cards.forEach((c, i) => {
    c.addEventListener('focusin', () => { hovered = c; c.classList.add('is-active'); goTo(i); schedule(); });
    c.addEventListener('focusout', () => { if (hovered === c) hovered = null; c.classList.remove('is-active'); schedule(); });
    if (o.fine) {
      c.addEventListener('pointerenter', () => { if (!dragging) { hovered = c; c.classList.add('is-active'); schedule(); } });
      c.addEventListener('pointerleave', () => { if (hovered === c) hovered = null; c.classList.remove('is-active'); schedule(); });
    }
  });

  // мышь: перетаскивание с инерцией и доводкой к центру карточки; клик после сдвига > 6 px гасится
  let dragging = false;
  let moved = 0;
  if (o.fine) {
    let x0 = 0;
    let s0 = 0;
    let lastX = 0;
    let lastT = 0;
    let v = 0;
    track.addEventListener('pointerdown', (e) => {
      if (e.pointerType !== 'mouse' || e.button !== 0) return;
      if ((e.target as Element).closest('button')) return;
      dragging = true; moved = 0; x0 = lastX = e.clientX; s0 = track.scrollLeft; lastT = performance.now(); v = 0;
      gsap.killTweensOf(track);
    });
    window.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      const dx = e.clientX - x0;
      moved = Math.max(moved, Math.abs(dx));
      if (moved > 6) track.classList.add('is-dragging');
      track.scrollLeft = s0 - dx;
      const now = performance.now();
      const dt = Math.max(1, now - lastT);
      v = 0.8 * ((lastX - e.clientX) / dt) + 0.2 * v; // px/мс
      lastX = e.clientX; lastT = now;
    });
    window.addEventListener('pointerup', () => {
      if (!dragging) return;
      dragging = false;
      if (moved > 6) goTo(nearest(track.scrollLeft + track.clientWidth / 2 + v * 280));
      else track.classList.remove('is-dragging');
    });
    track.addEventListener('click', (e) => { if (moved > 6) { e.preventDefault(); e.stopPropagation(); moved = 0; } }, true);
    track.addEventListener('dragstart', (e) => e.preventDefault());
  }

  // влёт строя справа налево (разово); открыли страницу уже ниже ленты — строй сразу на месте
  if (!o.reduced && cards.length && root.getBoundingClientRect().top > window.innerHeight * 0.8) {
    const arts = cards.map((c) => c.querySelector('article')).filter(Boolean);
    gsap.set(arts, { opacity: 0, x: 140 });
    let done = false;
    const flyIn = () => {
      if (done) return;
      done = true;
      gsap.to(arts, { opacity: 1, x: 0, duration: 0.84, ease: 'traverse', stagger: stagger(0.06, 0.36, arts.length), clearProps: 'transform,opacity' });
      if (rail) gsap.fromTo(rail, { scaleX: 0, transformOrigin: '0 50%' }, { scaleX: 1, duration: M.long, ease: 'enter', clearProps: 'transform' });
    };
    ScrollTrigger.create({ trigger: root, start: 'top 80%', onEnter: flyIn, onLeave: flyIn, onEnterBack: flyIn, onLeaveBack: () => {}, once: false });
  }
  // старт: центр — первая карточка
  update();
  return { goTo };
}

// ---------------------------------------------------------------- контакты

export function initChannels(o: LowerOptions) {
  const list = document.querySelector<HTMLElement>('.channels');
  if (!list || o.reduced) return;
  const rows = [...list.querySelectorAll<HTMLElement>('.channel')];
  ScrollTrigger.create({
    trigger: list, start: 'top 70%', once: true,
    onEnter: () => {
      rows.forEach((r, i) => {
        window.setTimeout(() => {
          r.classList.add('is-check');
          window.setTimeout(() => r.classList.remove('is-check'), 360);
        }, 600 + i * 120);
      });
    },
  });
}

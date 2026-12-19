/**
 * Витрина проектов главной (R29): секции [data-exhibit] с липким кадром.
 * Страница отвечает за: прогресс прокрутки каждой секции (для сцены — функции в ctx.showcase,
 * для CSS — переменная --p и класс .is-exploded для запасных кадров), видимость (событие 'showcase'),
 * состояние модели от сцены (data-model-state: pending → loading → ready | failed).
 * Модель рисует сцена (src/scene) на своём холсте в прямоугольнике stage.
 */
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import type { ExhibitState, ShowcaseItem } from './scene-contract.ts';

export interface ShowcaseOptions {
  /** Модели из site-data: slug → путь от корня сайта или null */
  models: Array<{ slug: string; model: string | null; temporary: boolean }>;
  assetUrl(path: string): string;
  onActive(slug: string, active: boolean): void;
  root?: ParentNode;
}

export interface Showcase {
  items: ShowcaseItem[];
  setState(slug: string, state: ExhibitState): void;
}

const clamp01 = (x: number) => (x <= 0 ? 0 : x > 1 ? 1 : x);

/** Прогресс «пина»: 0 — верх секции у верха окна, 1 — низ секции у низа окна. */
export function pinProgress(top: number, height: number, viewport: number): number {
  const run = height - viewport;
  return run > 0 ? clamp01(-top / run) : top <= 0 ? 1 : 0;
}

/** Вход снизу: 0 — верх секции у низа окна, 1 — у верха. */
export const enterProgress = (top: number, viewport: number) => clamp01(1 - top / viewport);

/** Порог разнесённого вида для запасных кадров (середина пина) */
export const EXPLODE_AT = 0.42;

export function initShowcase(o: ShowcaseOptions): Showcase {
  const root = o.root ?? document;
  const bySlug = new Map(o.models.map((m) => [m.slug, m]));
  const items: ShowcaseItem[] = [];

  root.querySelectorAll<HTMLElement>('[data-exhibit]').forEach((el) => {
    const slug = el.dataset.exhibit!;
    const frame = el.querySelector<HTMLElement>('.exhibit__frame') ?? el;
    const stage = el.querySelector<HTMLElement>('[data-exhibit-stage]') ?? frame;
    const m = bySlug.get(slug);
    const vh = () => window.innerHeight || document.documentElement.clientHeight;
    const rect = () => el.getBoundingClientRect();
    const item: ShowcaseItem = {
      slug,
      el,
      frame,
      stage,
      side: el.dataset.side === '-1' ? -1 : 1,
      model: m?.model ? { url: o.assetUrl(m.model), temporary: m.temporary } : null,
      progress: () => { const r = rect(); return pinProgress(r.top, r.height, vh()); },
      enter: () => enterProgress(rect().top, vh()),
      visible: () => { const r = rect(); return r.bottom > 0 && r.top < vh(); },
    };
    items.push(item);

    // CSS: --p (шкала, запасные кадры) и смена общего вида на разнесённый
    let exploded = false;
    const apply = (p: number) => {
      el.style.setProperty('--p', p.toFixed(4));
      const ex = p >= EXPLODE_AT && p < 0.92;
      if (ex !== exploded) { exploded = ex; el.classList.toggle('is-exploded', ex); }
    };
    apply(item.progress());
    ScrollTrigger.create({
      trigger: el,
      start: 'top top',
      end: 'bottom bottom',
      onUpdate: (self) => apply(self.progress),
      onRefresh: (self) => apply(self.progress),
    });
    ScrollTrigger.create({
      trigger: el,
      start: 'top bottom',
      end: 'bottom top',
      onToggle: (self) => {
        el.classList.toggle('is-active', self.isActive);
        o.onActive(slug, self.isActive);
      },
    });
  });

  return {
    items,
    setState(slug, state) {
      const el = items.find((i) => i.slug === slug)?.el;
      if (el) el.dataset.modelState = state;
    },
  };
}

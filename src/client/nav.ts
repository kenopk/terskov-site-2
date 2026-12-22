/**
 * Шапка: активный пункт по секции в окне (2 px signal под словом, концепт 19.5),
 * бегунок переключателя языка (motion langSwitch.indicator, 0,6 с traverse — CSS),
 * меню на телефоне (UX mobile.md: кнопка «Меню», Esc закрывает, фокус возвращается).
 */
import { ScrollTrigger } from 'gsap/ScrollTrigger';

export function initNav() {
  const links = new Map<string, HTMLAnchorElement>();
  document.querySelectorAll<HTMLAnchorElement>('[data-nav]').forEach((a) => links.set(a.dataset.nav!, a));
  if (links.size) {
    const setActive = (id: string | null) => links.forEach((a, k) => {
      if (k === id) a.setAttribute('aria-current', 'location');
      else a.removeAttribute('aria-current');
    });
    links.forEach((_, id) => {
      const sec = document.getElementById(id);
      if (!sec) return;
      ScrollTrigger.create({
        trigger: sec, start: 'top 50%', end: 'bottom 50%',
        onToggle: (self) => {
          if (self.isActive) setActive(id);
          else if (links.get(id)?.hasAttribute('aria-current')) setActive(null);
        },
      });
    });
  }

  // бегунок языка
  const sw = document.querySelector<HTMLElement>('.lang-switch');
  const placeBar = () => {
    const on = sw?.querySelector<HTMLElement>('[aria-current="true"], [aria-pressed="true"]');
    if (!sw || !on) return;
    const r = on.getBoundingClientRect();
    const p = sw.getBoundingClientRect();
    sw.style.setProperty('--bar-x', `${(r.left - p.left).toFixed(1)}px`);
    sw.style.setProperty('--bar-w', `${r.width.toFixed(1)}px`);
  };
  placeBar();
  document.addEventListener('langchange', placeBar);
  sw?.addEventListener('click', () => requestAnimationFrame(placeBar));
  window.addEventListener('resize', placeBar);
  document.fonts?.ready.then(placeBar).catch(() => {});

  // меню на узких экранах
  const btn = document.querySelector<HTMLButtonElement>('[data-menu]');
  const nav = document.getElementById('site-nav');
  if (!btn || !nav) return;
  const mq = matchMedia('(max-width: 767.98px)');
  const set = (open: boolean) => {
    btn.setAttribute('aria-expanded', String(open));
    document.documentElement.classList.toggle('menu-open', open);
    btn.querySelector<HTMLElement>('[data-menu-open]')!.hidden = open;
    btn.querySelector<HTMLElement>('[data-menu-close]')!.hidden = !open;
    if (open) nav.querySelector<HTMLElement>('a')?.focus();
  };
  const sync = () => { btn.hidden = !mq.matches; if (!mq.matches) set(false); };
  sync();
  mq.addEventListener('change', sync);
  btn.addEventListener('click', () => set(btn.getAttribute('aria-expanded') !== 'true'));
  nav.addEventListener('click', (e) => { if ((e.target as Element).closest('a')) set(false); });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && btn.getAttribute('aria-expanded') === 'true') { set(false); btn.focus(); }
  });
}

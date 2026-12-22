/**
 * Реакция на указатель (только (hover: hover) and (pointer: fine), motion cursor.*):
 *  - метка назначения у курсора в строке проекта (хост ссылки или «Репозитории: N»),
 *    едет за указателем по горизонтали внутри строки, сглаживание λ = 14; aria-hidden;
 *  - намерение наведения 40 мс (класс .is-hover), подчёркивание/стрелка/сведения — CSS;
 *  - нажатие: стрелка «выстреливает» (класс .is-press на 0,12 с);
 *  - наведение/фокус на строку → событие для сцены (дрон доворачивает нос).
 * Системный курсор не скрывается и не заменяется.
 */
import { gsap } from 'gsap';

export interface PointerOptions {
  fine: boolean;
  onProjectHover?: (d: { slug: string; rect: DOMRect } | null) => void;
  onPointer?: (d: { x: number; y: number }) => void;
}

export function initPointer(o: PointerOptions) {
  const rows = [...document.querySelectorAll<HTMLElement>('.project')];
  let label: HTMLElement | null = null;
  let row: HTMLElement | null = null;
  let tx = 0;
  let x = 0;
  let intent = 0;

  const labelText = (r: HTMLElement) => {
    if (r.dataset.kind === 'repo') return r.querySelector<HTMLElement>('.project__link')?.dataset.host ?? '';
    if (r.dataset.kind === 'many') return r.querySelector('.project__toggle [data-i18n]')?.textContent ?? '';
    return '';
  };

  const enter = (r: HTMLElement) => {
    window.clearTimeout(intent);
    intent = window.setTimeout(() => {
      r.classList.add('is-hover');
      o.onProjectHover?.({ slug: r.dataset.project!, rect: r.getBoundingClientRect() });
    }, 40);
  };
  const leave = (r: HTMLElement) => {
    window.clearTimeout(intent);
    r.classList.remove('is-hover');
    o.onProjectHover?.(null);
  };

  rows.forEach((r) => {
    if (r.dataset.kind === 'none') return;
    r.addEventListener('focusin', () => { r.classList.add('is-hover'); o.onProjectHover?.({ slug: r.dataset.project!, rect: r.getBoundingClientRect() }); });
    r.addEventListener('focusout', (e) => { if (!r.contains(e.relatedTarget as Node | null)) leave(r); });
    r.addEventListener('pointerdown', () => {
      r.classList.add('is-press');
      window.setTimeout(() => r.classList.remove('is-press'), 160);
    });
  });

  if (!o.fine) return;

  label = document.createElement('span');
  label.className = 'cursor-label';
  label.setAttribute('aria-hidden', 'true');
  document.body.append(label);

  rows.forEach((r) => {
    if (r.dataset.kind === 'none') return;
    r.addEventListener('pointerenter', (e) => {
      row = r;
      enter(r);
      const text = labelText(r);
      label!.textContent = text;
      x = tx = e.clientX;
      if (text) gsap.to(label, { opacity: 1, duration: 0.24, ease: 'snap', delay: 0.04, overwrite: true });
    });
    r.addEventListener('pointermove', (e) => { tx = e.clientX; });
    r.addEventListener('pointerleave', () => {
      if (row === r) row = null;
      leave(r);
      gsap.to(label, { opacity: 0, duration: 0.24, ease: 'release', overwrite: true });
    });
  });

  gsap.ticker.add((_t, dt) => {
    if (!row || !label) return;
    const k = 1 - Math.exp((-14 * dt) / 1000);
    x += (tx - x) * k;
    const rr = row.getBoundingClientRect();
    const title = row.querySelector('.project__title')?.getBoundingClientRect();
    const w = label.offsetWidth;
    const lx = Math.min(Math.max(x + 18, rr.left), rr.right - w);
    const ly = (title ? title.bottom : rr.top + 24) - label.offsetHeight;
    label.style.transform = `translate3d(${lx.toFixed(1)}px, ${ly.toFixed(1)}px, 0)`;
  });

  if (o.onPointer) {
    window.addEventListener('pointermove', (e) => {
      o.onPointer!({ x: (e.clientX / window.innerWidth) * 2 - 1, y: (e.clientY / window.innerHeight) * 2 - 1 });
    }, { passive: true });
  }
}

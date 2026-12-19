/**
 * Кнопки-раскрытия (списки ссылок у проектов, «Авторы» в превью).
 * Без JS список виден, кнопка скрыта; с JS кнопка появляется, список сворачивается,
 * aria-expanded отражает состояние. Если цель лежит в обёртке [data-drawer],
 * высота раскрывается анимацией CSS (grid-template-rows 0fr → 1fr, motion projects.disclosure) —
 * единственная анимация раскладки, по клику.
 */
const CLOSE_MS = 400;

export function initDisclosures(root: ParentNode = document) {
  root.querySelectorAll<HTMLButtonElement>('button[data-disclosure]').forEach((btn) => {
    const list = document.getElementById(btn.getAttribute('aria-controls') ?? '');
    if (!list) return;
    const drawer = list.closest<HTMLElement>('[data-drawer]');
    let timer = 0;
    const set = (open: boolean, animate = true) => {
      btn.setAttribute('aria-expanded', String(open));
      btn.closest('.project')?.classList.toggle('is-open', open);
      window.clearTimeout(timer);
      if (open) {
        list.hidden = false;
        // кадр на применение hidden=false, затем — раскрытие
        if (drawer) requestAnimationFrame(() => drawer.classList.add('is-open'));
      } else if (drawer && animate) {
        drawer.classList.remove('is-open');
        const done = () => { if (btn.getAttribute('aria-expanded') === 'false') list.hidden = true; };
        drawer.addEventListener('transitionend', done, { once: true });
        timer = window.setTimeout(done, CLOSE_MS);
      } else {
        drawer?.classList.remove('is-open');
        list.hidden = true;
      }
    };
    btn.hidden = false;
    btn.closest('.project')?.querySelector('[data-no-js-arrow]')?.remove();
    set(false, false);
    btn.addEventListener('click', () => set(btn.getAttribute('aria-expanded') !== 'true'));
    list.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        set(false);
        btn.focus();
      }
    });
  });
}

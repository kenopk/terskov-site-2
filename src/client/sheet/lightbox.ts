/**
 * Лайтбокс документов об образовании (концепт v3 §6, v3.1 §6): <dialog> + showModal() — фон inert, Esc закрывает
 * (браузер), Tab не выходит из окна (ловушка ниже — страховка для старых браузеров), клик по фону закрывает,
 * ← / → и Home / End — соседние документы. Страница документа — готовый WebP (грузится только при открытии);
 * «Открыть PDF» — в новой вкладке, скачивания по умолчанию нет. Фокус возвращается на миниатюру.
 * Без JS миниатюра — ссылка на ту же картинку в новой вкладке.
 */
export interface LightboxOptions {
  t(key: string): string;
  onOpen?(): void;
  onClose?(): void;
}

const FOCUSABLE = 'a[href]:not([hidden]), button:not([disabled]):not([hidden])';

export function initLightbox(o: LightboxOptions): { open(i: number): void } | null {
  const dlg = document.querySelector<HTMLDialogElement>('[data-lightbox-dialog]');
  const links = [...document.querySelectorAll<HTMLAnchorElement>('a[data-lightbox]')];
  if (!dlg || !links.length || typeof dlg.showModal !== 'function') return null;
  const img = dlg.querySelector<HTMLImageElement>('[data-lb-img]')!;
  const title = dlg.querySelector<HTMLElement>('[data-lb-title]')!;
  const count = dlg.querySelector<HTMLElement>('[data-lb-count]')!;
  const pdf = dlg.querySelector<HTMLAnchorElement>('[data-lb-pdf]');
  let cur = 0;
  let opener: HTMLElement | null = null;

  const show = (i: number) => {
    cur = (i + links.length) % links.length;
    const a = links[cur]!;
    const n = Number(a.dataset.lightbox);
    img.removeAttribute('src');
    img.width = Number(a.dataset.pageW) || 0;
    img.height = Number(a.dataset.pageH) || 0;
    img.src = a.dataset.page ?? a.href;
    img.alt = o.t(`cert.${n}.alt`);
    const row = a.closest('tr');
    const pos = row?.querySelector('.spec__pos')?.textContent?.trim() ?? String(cur + 1);
    title.textContent = `${o.t('v31.spec.colPos')} ${pos} · ${o.t(`cert.${n}.title`)}`;
    count.textContent = o.t('v31.lb.count').replace('{n}', String(cur + 1)).replace('{total}', String(links.length));
    if (pdf) {
      if (a.dataset.pdf) { pdf.href = a.dataset.pdf; pdf.hidden = false; } else pdf.hidden = true;
    }
  };

  const open = (i: number) => {
    opener = links[i] ?? null;
    show(i);
    dlg.showModal();
    dlg.querySelector<HTMLElement>('[data-lb-close]')?.focus();
    o.onOpen?.();
  };

  links.forEach((a, i) => a.addEventListener('click', (e) => {
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    open(i);
  }));
  dlg.querySelector('[data-lb-close]')?.addEventListener('click', () => dlg.close());
  dlg.querySelectorAll<HTMLButtonElement>('[data-lb-step]').forEach((b) => b.addEventListener('click', () => show(cur + Number(b.dataset.lbStep))));
  // клик по подложке (вне содержимого окна) закрывает
  dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
  dlg.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowRight') { e.preventDefault(); show(cur + 1); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); show(cur - 1); }
    else if (e.key === 'Home') { e.preventDefault(); show(0); }
    else if (e.key === 'End') { e.preventDefault(); show(links.length - 1); }
    else if (e.key === 'Tab') {
      const f = [...dlg.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => !el.closest('[hidden]'));
      if (!f.length) return;
      const first = f[0]!;
      const last = f[f.length - 1]!;
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
  });
  dlg.addEventListener('close', () => {
    img.removeAttribute('src');
    opener?.focus({ preventScroll: true });
    o.onClose?.();
  });
  return { open };
}

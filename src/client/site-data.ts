/** Чтение встроенных данных страницы (<script id="site-data">), см. src/render/pages.ts. */
import type { SiteData } from '../render/pages.ts';

export type { SiteData };

export function readSiteData(doc: Document = document): SiteData | null {
  const el = doc.getElementById('site-data');
  if (!el?.textContent) return null;
  return JSON.parse(el.textContent) as SiteData;
}

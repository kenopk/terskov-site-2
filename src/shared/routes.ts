/** Адреса страниц. Общий модуль для пререндера и клиента. */
import type { Lang } from '../content/schema.ts';

export const ROUTES = ['home', 'projects', 'credits'] as const;
export type Route = (typeof ROUTES)[number];

const SEGMENT: Record<Route, string> = { home: '', projects: 'projects/', credits: 'credits/' };

export function routePath(lang: Lang, route: Route, base: string): string {
  return `${base}${lang}/${SEGMENT[route]}`;
}

export function parsePath(pathname: string, base: string): { lang: Lang; route: Route } | null {
  if (!pathname.startsWith(base)) return null;
  const rest = pathname.slice(base.length).replace(/index\.html$/, '');
  const m = /^(ru|en)\/(?:(projects|credits)\/)?$/.exec(rest);
  if (!m) return null;
  return { lang: m[1] as Lang, route: (m[2] as Route | undefined) ?? 'home' };
}

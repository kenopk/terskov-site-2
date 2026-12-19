/**
 * Настройки сборки из окружения.
 *   SITE_URL  — полный адрес сайта (для canonical, hreflang, OG, sitemap).
 *               В GitHub Actions берётся из actions/configure-pages (base_url).
 *   BASE_PATH — базовый путь (/ или /<repo>/). По умолчанию — путь из SITE_URL.
 */
export interface BuildConfig {
  base: string;
  siteUrl: string;
}

export function normalizeBase(input: string): string {
  const trimmed = input.trim().replace(/^\/+|\/+$/g, '');
  return trimmed ? `/${trimmed}/` : '/';
}

export function resolveConfig(env: Record<string, string | undefined>): BuildConfig {
  const url = new URL(env.SITE_URL || 'http://localhost:4173/');
  const base = normalizeBase(env.BASE_PATH ?? url.pathname);
  return { base, siteUrl: `${url.origin}${base}` };
}

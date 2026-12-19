/** Неизменяемые свойства языков (самоназвания не переводятся). */
import type { Lang } from '../content/schema.ts';

export const LANG_META: Record<Lang, { label: string; name: string; ogLocale: string }> = {
  ru: { label: 'RU', name: 'Русский', ogLocale: 'ru_RU' },
  en: { label: 'EN', name: 'English', ogLocale: 'en_US' },
};

export const otherLang = (lang: Lang): Lang => (lang === 'ru' ? 'en' : 'ru');

/** Ключ localStorage для запомненного языка. */
export const LANG_STORAGE_KEY = 'lang';

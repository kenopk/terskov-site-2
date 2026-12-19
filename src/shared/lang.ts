/**
 * Выбор языка для корня сайта. Функция встраивается в dist/index.html
 * через toString(), поэтому тело написано на простом ES5 без внешних ссылок.
 */
export function detectLang(stored: string | null, languages: readonly string[]): 'ru' | 'en' {
  if (stored === 'ru' || stored === 'en') return stored;
  var ruLike = ['ru', 'uk', 'be', 'kk'];
  for (var i = 0; i < languages.length; i++) {
    var code = String(languages[i] || '').toLowerCase().slice(0, 2);
    if (code === 'en') return 'en';
    if (ruLike.indexOf(code) !== -1) return 'ru';
  }
  return 'en';
}

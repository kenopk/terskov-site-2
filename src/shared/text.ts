/**
 * Короткие списки из строк контента (без новых формулировок): «C, C++, ассемблер» → ['C', 'C++', 'ассемблер'].
 * Делим по «;» и «,» вне скобок. Используется пререндером и словарём (одинаково для обоих языков).
 */
export function splitList(s: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let cur = '';
  for (const ch of s) {
    if (ch === '(') depth++;
    else if (ch === ')') depth = Math.max(0, depth - 1);
    if (depth === 0 && (ch === ',' || ch === ';')) { out.push(cur); cur = ''; continue; }
    cur += ch;
  }
  out.push(cur);
  return out.map((x) => x.trim()).filter(Boolean);
}

/** Части строки на двух языках — только если их число совпадает (иначе смена языка сломала бы разметку). */
export function splitPair(ru: string, en: string): { ru: string[]; en: string[] } | null {
  const a = splitList(ru);
  const b = splitList(en);
  return a.length > 1 && a.length === b.length ? { ru: a, en: b } : null;
}

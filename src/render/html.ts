/** Мини-шаблонизатор: экранирование и сборка атрибутов. Без зависимостей. */

const ESC: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

export const esc = (value: unknown): string => String(value).replace(/[&<>"']/g, (c) => ESC[c]!);

type AttrValue = string | number | boolean | null | undefined;

/** attrs({href: '/x', hidden: true, title: null}) → ' href="/x" hidden' */
export function attrs(map: Record<string, AttrValue>): string {
  let out = '';
  for (const [k, v] of Object.entries(map)) {
    if (v === false || v === null || v === undefined) continue;
    out += v === true ? ` ${k}` : ` ${k}="${esc(v)}"`;
  }
  return out;
}

/** JSON для <script type="application/json">: «<» экранируется, тег не закрыть. */
export const jsonForScript = (data: unknown): string =>
  JSON.stringify(data).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');

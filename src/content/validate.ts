/**
 * Проверка данных схемой и перевод ошибок Zod в сообщения вида
 * «content/projects/foo/project.json: поле title.en — обязательно».
 */
import type { z } from 'zod';

export class ContentError extends Error {
  readonly messages: string[];
  constructor(messages: string[]) {
    super(`Ошибка в контенте:\n  ${messages.join('\n  ')}`);
    this.name = 'ContentError';
    this.messages = messages;
  }
}

export function formatPath(path: readonly PropertyKey[]): string {
  let out = '';
  for (const p of path) {
    if (typeof p === 'number') out += `[${p}]`;
    else out += out ? `.${String(p)}` : String(p);
  }
  return out;
}

const TYPE_RU: Record<string, string> = {
  string: 'строка', number: 'число', int: 'целое число', boolean: 'true или false',
  array: 'массив', object: 'объект', tuple: 'массив', null: 'null',
};

// Тип issue у Zod 4 — объединение; описываем только то, что читаем.
type Issue = z.core.$ZodIssue & {
  input?: unknown;
  expected?: string;
  origin?: string;
  maximum?: number | bigint;
  minimum?: number | bigint;
  values?: readonly unknown[];
  format?: string;
  keys?: readonly string[];
};

function describeIssue(issue: Issue): string {
  switch (issue.code) {
    case 'invalid_type':
      if (issue.input === undefined) return 'обязательно';
      return `ожидается ${TYPE_RU[issue.expected ?? ''] ?? issue.expected}`;
    case 'too_big':
      if (issue.origin === 'string') {
        const len = typeof issue.input === 'string' ? ` (сейчас ${issue.input.length})` : '';
        return `не длиннее ${issue.maximum} символов${len}`;
      }
      if (issue.origin === 'array') return `не больше ${issue.maximum} элементов`;
      return `не больше ${issue.maximum}`;
    case 'too_small':
      if (issue.origin === 'string' && Number(issue.minimum) === 1) return 'не может быть пустым';
      if (issue.origin === 'string') return `не короче ${issue.minimum} символов`;
      if (issue.origin === 'array') return `не меньше ${issue.minimum} элементов`;
      return `не меньше ${issue.minimum}`;
    case 'invalid_value':
      return `допустимые значения: ${(issue.values ?? []).map(String).join(' | ')}`;
    case 'invalid_format':
      if (issue.format === 'url') return 'некорректный URL (нужен https://…)';
      if (issue.format === 'email') return 'некорректный e-mail';
      if (issue.format === 'regex') return issue.message;
      return `некорректный формат (${issue.format})`;
    case 'unrecognized_keys':
      return (issue.keys ?? []).map((k) => `неизвестное поле «${k}»`).join(', ');
    default:
      return issue.message;
  }
}

export function formatIssues(file: string, issues: readonly z.core.$ZodIssue[]): string[] {
  return issues.map((raw) => {
    const issue = raw as Issue;
    const where = formatPath(issue.path);
    return `${file}: ${where ? `поле ${where}` : 'файл'} — ${describeIssue(issue)}`;
  });
}

/** Проверяет `data` схемой. При ошибке бросает ContentError со всеми найденными проблемами. */
export function parseWith<S extends z.ZodType>(schema: S, data: unknown, file: string): z.output<S> {
  const result = schema.safeParse(data, { reportInput: true });
  if (result.success) return result.data;
  throw new ContentError(formatIssues(file, result.error.issues));
}

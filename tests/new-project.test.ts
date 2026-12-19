import { cpSync, existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createProject } from '../scripts/lib/new-project.ts';

function root() {
  const dir = mkdtempSync(join(tmpdir(), 'np-'));
  cpSync(resolve(import.meta.dirname, '../content/projects/_template'), join(dir, 'content/projects/_template'), { recursive: true });
  return dir;
}

describe('new-project', () => {
  it('копирует _template в content/projects/<slug>', () => {
    const r = root();
    const out = createProject(r, 'my-board');
    expect(out).toBe(join(r, 'content/projects/my-board'));
    expect(JSON.parse(readFileSync(join(out, 'project.json'), 'utf8')).status).toBe('idea');
    expect(existsSync(join(out, 'README.md'))).toBe(true);
  });

  it.each(['', 'My-Board', 'плата', '_x', 'a--b', '-a', 'a b'])('отклоняет slug «%s»', (slug) => {
    expect(() => createProject(root(), slug)).toThrow(/slug/);
  });

  it('не перезаписывает существующий проект', () => {
    const r = root();
    createProject(r, 'dup');
    expect(() => createProject(r, 'dup')).toThrow(/уже существует/);
  });
});

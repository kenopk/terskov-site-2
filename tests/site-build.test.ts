import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { skyPoster } from '../scripts/lib/site-build.ts';
import { sampleContent } from './fixtures.ts';

function root(files: string[]) {
  const dir = mkdtempSync(join(tmpdir(), 'sky-'));
  mkdirSync(join(dir, 'assets/images/sky'), { recursive: true });
  for (const f of files) writeFileSync(join(dir, 'assets/images/sky', f), 'x');
  return dir;
}

describe('постер неба (статичный кадр сцены)', () => {
  it('нет файлов — null (страница покажет градиент)', () => {
    const r = root([]);
    expect(skyPoster(r, sampleContent(), join(r, 'out'), './', true)).toBeNull();
  });

  it('имена сцены sky-WxH: горизонтальные — srcset, вертикальный — портрет, пресеты секций и AVIF в превью не берём', () => {
    const r = root(['sky-1920x1080.webp', 'sky-1920x1080.jpg', 'sky-1280x720.webp', 'sky-390x844.webp', 'sky-640x360-contacts.webp', 'sky-1920x1080.avif']);
    const out = join(r, 'out');
    const p = skyPoster(r, sampleContent(), out, './', true)!;
    expect(p.src).toBe('./assets/images/sky/sky-1920x1080.webp');
    expect(p.srcset).toBe('./assets/images/sky/sky-1280x720.webp 1280w, ./assets/images/sky/sky-1920x1080.webp 1920w');
    expect(p.portrait).toBe('./assets/images/sky/sky-390x844.webp');
    expect(existsSync(join(out, 'assets/images/sky/sky-1920x1080.webp'))).toBe(true);
    expect(existsSync(join(out, 'assets/images/sky/sky-640x360-contacts.webp'))).toBe(false);
    expect(existsSync(join(out, 'assets/images/sky/sky-1920x1080.avif'))).toBe(false);
    expect(existsSync(join(out, 'assets/images/sky/sky-1920x1080.jpg'))).toBe(false);
  });

  it('файл из site.json (sky-1920.webp) — главный', () => {
    const r = root(['sky-1920.webp', 'sky-1280.webp']);
    const p = skyPoster(r, sampleContent(), join(r, 'out'), '/repo/', false)!;
    expect(p.src).toBe('/repo/assets/images/sky/sky-1920.webp');
    expect(p.srcset).toContain('sky-1280.webp 1280w');
  });
});

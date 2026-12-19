import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { checkStatic } from '../scripts/lib/check-static.ts';

function site(files: Record<string, string>) {
  const dir = mkdtempSync(join(tmpdir(), 'static-'));
  for (const [rel, body] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, rel)), { recursive: true });
    writeFileSync(join(dir, rel), body);
  }
  return dir;
}

describe('проверка самодостаточной статики (превью)', () => {
  it('чистая сборка: относительные пути, файлы есть, внешние — только переходы', () => {
    const dir = site({
      'index.html': `<link rel="stylesheet" href="./static/a.css"><script type="module" src="./static/a.js"></script>
<img src="./assets/x.webp" srcset="./assets/x.webp 1x"><a href="https://github.com/kenopk">gh</a><a href="mailto:a@b.c">m</a><a href="#top">top</a>
<script type="application/json" id="site-data">{"u":"https://example.com"}</script>`,
      'static/a.css': `@font-face{src:url(./f.woff2)}`,
      'static/f.woff2': 'x',
      'static/a.js': `import("./b.js");const m="assets/models/drone.glb";`,
      'static/b.js': '',
      'assets/x.webp': 'x',
      'assets/models/drone.glb': 'x',
    });
    const r = checkStatic(dir);
    expect(r.problems).toEqual([]);
    expect(r.externalLinks).toEqual(['https://github.com/kenopk']);
  });

  it('ловит абсолютные пути, внешние ресурсы, нет файла, AVIF, чужие ссылки', () => {
    const dir = site({
      'index.html': `<link rel="stylesheet" href="/static/a.css"><script src="https://cdn.example.com/x.js"></script>
<img src="./missing.webp"><a href="https://example.com">x</a>`,
      'static/a.css': `body{background:url(https://example.com/i.png)}`,
      'assets/p.avif': 'x',
      'static/c.js': `fetch("https://api.example.com/data")`,
    });
    const p = checkStatic(dir).problems.join('\n');
    expect(p).toMatch(/абсолютный путь — \/static\/a\.css/);
    expect(p).toMatch(/внешний адрес ресурса — https:\/\/cdn\.example\.com/);
    expect(p).toMatch(/файла нет — \.\/missing\.webp/);
    expect(p).toMatch(/внешний адрес ссылки — https:\/\/example\.com/);
    expect(p).toMatch(/url\(|внешний адрес ресурса — https:\/\/example\.com\/i\.png/);
    expect(p).toMatch(/AVIF/);
    expect(p).toMatch(/fetch не по относительному пути/);
  });
});

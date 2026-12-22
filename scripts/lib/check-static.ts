/**
 * Проверка сборки-превью для артефакта claude.ai (и вообще «самодостаточной» статики):
 *  - каждая ссылка на файл в HTML (src, href, data-src — отложенные кадры витрины, srcset, imagesrcset) и в CSS (url()) — относительная и файл существует;
 *  - нет абсолютных путей («/…») и внешних адресов, кроме разрешённых ссылок-переходов
 *    (github.com, gitflic.ru, t.me, bitbucket.org — исходник шрифта OpenGost, mailto:) — они только в <a href>;
 *  - в JS нет загрузок с внешних адресов (import()/fetch/new URL с http(s)) и абсолютных путей к своим файлам;
 *  - нет AVIF (claude.ai не проверяет AVIF), нет service worker.
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, extname, join, normalize, relative } from 'node:path';

// gsap.com — ссылка на текст лицензии GSAP в «Авторах» (заявка Л3), только переход
export const LINK_HOSTS = ['github.com', 'gitflic.ru', 't.me', 'gsap.com', 'bitbucket.org'];

export interface CheckReport {
  problems: string[];
  checked: number;
  externalLinks: string[];
}

function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((d) => {
    const p = join(dir, d.name);
    return d.isDirectory() ? walk(p) : [p];
  });
}

const isExternal = (u: string) => /^[a-z][a-z0-9+.-]*:/i.test(u) || u.startsWith('//');
const hostOf = (u: string) => {
  try { return new URL(u).hostname; } catch { return ''; }
};

export function checkStatic(outDir: string): CheckReport {
  const problems: string[] = [];
  const externalLinks = new Set<string>();
  let checked = 0;
  const files = walk(outDir);
  const rel = (f: string) => relative(outDir, f).split('\\').join('/');

  const checkRef = (from: string, raw: string, kind: 'link' | 'resource') => {
    const u = raw.trim();
    if (!u || u.startsWith('#') || u.startsWith('data:')) return;
    checked++;
    if (u.startsWith('mailto:')) {
      if (kind !== 'link') problems.push(`${rel(from)}: mailto не в ссылке — ${u}`);
      return;
    }
    if (isExternal(u)) {
      const host = hostOf(u);
      if (kind === 'link' && u.startsWith('https://') && LINK_HOSTS.some((h) => host === h || host.endsWith(`.${h}`))) {
        externalLinks.add(u);
        return;
      }
      problems.push(`${rel(from)}: внешний адрес ${kind === 'link' ? 'ссылки' : 'ресурса'} — ${u}`);
      return;
    }
    if (u.startsWith('/')) {
      problems.push(`${rel(from)}: абсолютный путь — ${u}`);
      return;
    }
    const path = u.split(/[?#]/)[0]!;
    const target = normalize(join(dirname(from), decodeURIComponent(path)));
    if (!target.startsWith(normalize(outDir))) {
      problems.push(`${rel(from)}: путь выходит за пределы сборки — ${u}`);
      return;
    }
    if (!existsSync(target) || (statSync(target).isDirectory() && !existsSync(join(target, 'index.html')))) {
      problems.push(`${rel(from)}: файла нет — ${u}`);
    }
  };

  for (const f of files) {
    const ext = extname(f).toLowerCase();
    if (ext === '.avif') problems.push(`${rel(f)}: AVIF не допускается в артефакте (только WebP/PNG/JPEG)`);
    if (/(^|\/)(sw|service-worker)\.js$/.test(rel(f))) problems.push(`${rel(f)}: service worker не допускается`);

    if (ext === '.html') {
      const html = readFileSync(f, 'utf8');
      // текст встроенного JSON (site-data) не проверяем как ссылки
      const body = html.replace(/<script type="application\/json"[\s\S]*?<\/script>/g, '');
      for (const m of body.matchAll(/<a\b[^>]*?\shref="([^"]*)"/g)) checkRef(f, m[1]!.replace(/&amp;/g, '&'), 'link');
      for (const m of body.matchAll(/<(?:link|script|img|source|iframe|video|audio)\b[^>]*?\s(?:src|href|data-src)="([^"]*)"/g)) checkRef(f, m[1]!.replace(/&amp;/g, '&'), 'resource');
      for (const m of body.matchAll(/\s(?:srcset|imagesrcset)="([^"]*)"/g)) {
        for (const part of m[1]!.split(',')) checkRef(f, part.trim().split(/\s+/)[0]!, 'resource');
      }
      for (const m of body.matchAll(/url\(\s*['"]?([^'")]+)['"]?\s*\)/g)) checkRef(f, m[1]!, 'resource');
      if (/serviceWorker\.register/.test(body)) problems.push(`${rel(f)}: регистрация service worker`);
      // модели, которые сцена загрузит по site-data (дрон и витрина): файл есть, не .glb (артефакт его не отдаёт)
      const sd = /<script type="application\/json" id="site-data">([\s\S]*?)<\/script>/.exec(html);
      if (sd) {
        let data: { drone?: { model?: { src?: string } }; showcase?: Array<{ model: string | null }> } = {};
        try { data = JSON.parse(sd[1]!) as typeof data; } catch { problems.push(`${rel(f)}: site-data — некорректный JSON`); }
        const models = [data.drone?.model?.src, ...(data.showcase ?? []).map((x) => x.model)].filter((x): x is string => Boolean(x));
        for (const m of models) {
          checked++;
          if (/\.glb$/i.test(m)) problems.push(`${rel(f)}: модель .glb в site-data (в артефакте нужен .gltf.json) — ${m}`);
          else checkRef(f, m, 'resource');
        }
      }
    } else if (ext === '.css') {
      const css = readFileSync(f, 'utf8');
      for (const m of css.matchAll(/url\(\s*['"]?([^'")]+)['"]?\s*\)/g)) checkRef(f, m[1]!, 'resource');
      for (const m of css.matchAll(/@import\s+(?:url\()?['"]([^'"]+)['"]/g)) checkRef(f, m[1]!, 'resource');
    } else if (ext === '.js') {
      const js = readFileSync(f, 'utf8');
      if (/serviceWorker\.register/.test(js)) problems.push(`${rel(f)}: регистрация service worker`);
      for (const m of js.matchAll(/\bimport\(\s*["'`](https?:[^"'`]+|\/[^"'`]+)["'`]/g)) problems.push(`${rel(f)}: динамический импорт не по относительному пути — ${m[1]}`);
      for (const m of js.matchAll(/\bfetch\(\s*["'`](https?:[^"'`]+|\/[^"'`]+)["'`]/g)) problems.push(`${rel(f)}: fetch не по относительному пути — ${m[1]}`);
      for (const m of js.matchAll(/new URL\(\s*["'`](https?:[^"'`]+|\/[^"'`]+)["'`]/g)) problems.push(`${rel(f)}: new URL с внешним/абсолютным адресом — ${m[1]}`);
      for (const m of js.matchAll(/["'`](\/(?:static|assets)\/[^"'`]+)["'`]/g)) problems.push(`${rel(f)}: абсолютный путь к своему файлу — ${m[1]}`);
      // относительные пути к своим файлам, которые бандл собирается грузить
      for (const m of js.matchAll(/["'`](\.{0,2}\/?(?:static|assets)\/[\w./-]+\.(?:js|css|woff2|glb|gltf|bin|webp|png|jpe?g|ktx2|hdr|json))["'`]/g)) {
        const p = m[1]!;
        const fromRoot = join(outDir, p.replace(/^\.\//, '').replace(/^\//, ''));
        const fromHere = join(dirname(f), p);
        checked++;
        if (!existsSync(fromRoot) && !existsSync(fromHere)) problems.push(`${rel(f)}: файла нет — ${p}`);
      }
    }
  }
  return { problems, checked, externalLinks: [...externalLinks].sort() };
}

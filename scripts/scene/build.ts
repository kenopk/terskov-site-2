/**
 * Шаг сборки сцены (вызывается из npm run build / build:preview, см. docs/requests/scene.md п. 3):
 * перерисовывает постеры неба (scripts/scene/render-fallback.mjs), только если изменились пресеты,
 * шейдер-двойник или шум — по хешу исходников в assets/images/sky/sky.hash. Иначе ничего не делает (≈0 с).
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const SOURCES = ['src/scene/sky/presets.ts', 'src/scene/sky/sky-model.ts', 'src/scene/sky/noise.ts', 'scripts/scene/render-fallback.mjs'];
const OUTPUTS = ['sky-1920.webp', 'sky-1280.webp', 'sky-390x844.webp'];

export function skySourceHash(root: string): string {
  const h = createHash('sha256');
  for (const f of SOURCES) h.update(readFileSync(join(root, f)));
  return h.digest('hex').slice(0, 16);
}

export default async function buildScene(root: string): Promise<void> {
  const dir = join(root, 'assets/images/sky');
  const stamp = join(dir, 'sky.hash');
  const hash = skySourceHash(root);
  const fresh = existsSync(stamp) && readFileSync(stamp, 'utf8').trim() === hash && OUTPUTS.every((f) => existsSync(join(dir, f)));
  if (fresh) {
    console.log('✔ небо: постеры актуальны');
    return;
  }
  console.log('… небо: перерисовываю постеры (CPU-рендер шейдера, ≈30 с)');
  const r = spawnSync(process.execPath, [join(root, 'scripts/scene/render-fallback.mjs')], { cwd: root, stdio: 'inherit' });
  if (r.status !== 0) throw new Error('scene: render-fallback.mjs завершился с ошибкой');
  writeFileSync(stamp, `${hash}\n`);
}

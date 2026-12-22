/**
 * Шаг сборки сцены (вызывается из npm run build / build:preview, см. docs/requests/scene.md п. 3):
 * перерисовывает запасные кадры окна «Вид А» и постеры страницы (scripts/scene/render-frames.ts), только если
 * изменился рисунок или его параметры — по хешу исходников в assets/images/view-a/frames.hash. Иначе ≈0 с.
 * (Прежний CPU-рендер фото-неба v2 — scripts/scene/render-fallback.mjs — в сборке больше не участвует, приёмка v3.1 В1.)
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { FRAME_MODES, FRAME_SHAPES, FRAME_STEPS, FRAME_WIDTHS, type FrameShape, frameName } from '../../src/scene/frames/frames.ts';
import { renderFrames } from './render-frames.ts';

const SOURCES = ['src/scene/frames/frames.ts', 'src/scene/frames/art.ts', 'scripts/scene/render-frames.ts'];
const POSTERS = ['sky-1920.webp', 'sky-1280.webp', 'sky-390x844.webp'];

export function framesSourceHash(root: string): string {
  const h = createHash('sha256');
  for (const f of SOURCES) h.update(readFileSync(join(root, f)));
  return h.digest('hex').slice(0, 16);
}

export function frameFiles(): string[] {
  const out: string[] = [];
  for (const step of FRAME_STEPS)
    for (const mode of FRAME_MODES)
      for (const shape of Object.keys(FRAME_SHAPES) as FrameShape[]) for (const w of FRAME_WIDTHS) out.push(frameName(step, mode, shape, w));
  return out;
}

export default async function buildScene(root: string): Promise<void> {
  const dir = join(root, 'assets/images/view-a');
  const stamp = join(dir, 'frames.hash');
  const hash = framesSourceHash(root);
  const fresh =
    existsSync(stamp) &&
    readFileSync(stamp, 'utf8').trim() === hash &&
    frameFiles().every((f) => existsSync(join(dir, f))) &&
    POSTERS.every((f) => existsSync(join(root, 'assets/images/sky', f)));
  if (fresh) {
    console.log('✔ «Вид А»: запасные кадры актуальны');
    return;
  }
  console.log('… «Вид А»: рисую запасные кадры (чертёж → WebP, ≈10 с)');
  const r = await renderFrames(root);
  writeFileSync(stamp, `${hash}\n`);
  console.log(`✔ «Вид А»: ${r.files} кадров, ${(r.bytes / 1024).toFixed(0)} КБ`);
}

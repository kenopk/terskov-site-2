// @vitest-environment happy-dom
/**
 * Запасные кадры окна «Вид А» (приёмка v3.1, В1): выбор кадра по прогрессу полёта и палитре листа,
 * площадка «H» только на нижней ступени, цвета кадров — только из design-tokens-v3.json, без фиолетово-розового (R48),
 * в память — только текущий и один соседний кадр.
 */
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';
import { afterEach, describe, expect, it } from 'vitest';
import { frameFiles } from '../../scripts/scene/build.ts';
import type { SceneContext, SceneEvents } from '../../src/client/scene-contract.ts';
import { CONCEPT_FRACTIONS, progressToU } from '../../src/scene/core/flight.ts';
import { frameSvg } from '../../src/scene/frames/art.ts';
import {
  FRAME_COLORS,
  FRAME_MODES,
  FRAME_SHAPES,
  FRAME_STEPS,
  type FrameShape,
  frameMode,
  frameName,
  neighborStep,
  PAD_STEP,
  pickShape,
  pickWidth,
  stepAt,
} from '../../src/scene/frames/frames.ts';
import { ViewFrames } from '../../src/scene/view-frames.ts';

const ROOT = join(import.meta.dirname, '../..');
/** файл токенов дизайна: в рабочей копии нет — берём из документов проекта, если они доступны */
const TOKEN_PATHS = [join(ROOT, 'docs/tz-v3/design-tokens-v3.json'), '/mnt/project-files/site-rezume-v2/docs/tz-v3/design-tokens-v3.json'];
const tokenPath = TOKEN_PATHS.find((p) => existsSync(p));
const tokens = tokenPath ? (JSON.parse(readFileSync(tokenPath, 'utf8')) as { color: Record<string, Record<string, string>> }) : null;

function hsv(hex: string): { h: number; s: number; v: number } {
  const n = parseInt(hex.replace('#', ''), 16);
  const r = ((n >> 16) & 255) / 255;
  const g = ((n >> 8) & 255) / 255;
  const b = (n & 255) / 255;
  return hsvRgb(r, g, b);
}
function hsvRgb(r: number, g: number, b: number): { h: number; s: number; v: number } {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  let h = 0;
  if (d > 0) {
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  return { h, s: max ? d / max : 0, v: max };
}
/** фиолетово-розовый: тон 255…345°, заметная насыщенность */
const purplish = (c: { h: number; s: number; v: number }) => c.h >= 255 && c.h <= 345 && c.s > 0.2 && c.v > 0.15;

describe('выбор кадра', () => {
  it('ступень по прогрессу полёта: блок страницы = ступень, «Проекты» — небо над облаками', () => {
    const f = CONCEPT_FRACTIONS;
    const mid = (i: number) => (f[i]! + f[i + 1]!) / 2;
    expect(stepAt(progressToU(0))).toBe('ground');
    expect(stepAt(progressToU(mid(0)))).toBe('ground');
    expect(stepAt(progressToU(mid(1)))).toBe('fields');
    expect(stepAt(progressToU(mid(2)))).toBe('clouds');
    expect(stepAt(progressToU(mid(3)))).toBe('above');
    expect(stepAt(progressToU(1))).toBe('high');
    expect(stepAt(Number.NaN)).toBe('ground');
    expect(stepAt(-3)).toBe('ground');
    // монотонно: при прокрутке вниз ступень только растёт
    let prev = 0;
    for (let p = 0; p <= 1.0001; p += 0.01) {
      const i = FRAME_STEPS.indexOf(stepAt(progressToU(p)));
      expect(i).toBeGreaterThanOrEqual(prev);
      prev = i;
    }
  });

  it('палитра по классу theme-* / data-sky: день, сумерки (утро и вечер — один кадр), ночь', () => {
    expect(frameMode('day')).toBe('day');
    expect(frameMode('twilight-am')).toBe('twilight');
    expect(frameMode('twilight-pm')).toBe('twilight');
    expect(frameMode('night')).toBe('night');
  });

  it('форма и ширина кадра по окну', () => {
    expect(pickShape(600, 570)).toBe('square');
    expect(pickShape(390, 200)).toBe('wide');
    expect(pickWidth(600, 1)).toBe(960);
    expect(pickWidth(600, 2)).toBe(1600);
    expect(pickWidth(390, 3)).toBe(960);
  });

  it('соседняя ступень — по направлению полёта, на краях её нет', () => {
    expect(neighborStep('ground', 1)).toBe('fields');
    expect(neighborStep('ground', -1)).toBeNull();
    expect(neighborStep('high', 1)).toBeNull();
    expect(neighborStep('above', -1)).toBe('clouds');
  });
});

describe('рисунок кадров', () => {
  const shapes = Object.keys(FRAME_SHAPES) as FrameShape[];

  it('площадка «H» — только на нижней ступени (и не на постере страницы)', () => {
    expect(PAD_STEP).toBe('ground');
    for (const step of FRAME_STEPS)
      for (const mode of FRAME_MODES)
        for (const shape of shapes) {
          const svg = frameSvg({ step, mode, shape, width: 960 });
          expect(svg.includes('data-part="pad"'), `${step}/${mode}/${shape}`).toBe(step === 'ground');
        }
    const poster = frameSvg({ step: 'ground', mode: 'day', shape: 'wide', width: 1920, poster: { width: 1920, height: 1080 } });
    expect(poster).not.toContain('data-part="pad"');
  });

  it('цвета палитр кадров = design-tokens-v3.json, без фиолетово-розового (R48)', () => {
    for (const mode of FRAME_MODES) {
      const t = tokens?.color[mode];
      for (const [k, v] of Object.entries(FRAME_COLORS[mode])) {
        if (t) expect(v.toUpperCase(), `${mode}.${k}`).toBe(t[k]!.toUpperCase());
        expect(purplish(hsv(v)), `${mode}.${k} ${v}`).toBe(false);
      }
    }
  });

  it('в чертежах кадров нет цветов вне палитры листа', () => {
    const allowed = new Set(FRAME_MODES.flatMap((m) => Object.values(FRAME_COLORS[m]).map((c) => c.toUpperCase())));
    for (const step of FRAME_STEPS)
      for (const mode of FRAME_MODES)
        for (const shape of shapes) {
          const svg = frameSvg({ step, mode, shape, width: 960 });
          for (const m of svg.matchAll(/#[0-9a-fA-F]{6}\b/g)) expect(allowed.has(m[0].toUpperCase()), `${step}/${mode}/${shape}: ${m[0]}`).toBe(true);
          expect(svg).not.toMatch(/rgb\(|hsl\(/);
        }
  });
});

describe('файлы кадров сборки', () => {
  it('все кадры на месте, общий вес в рамках (≤ 3 МБ на 60 файлов)', () => {
    const files = frameFiles();
    expect(files.length).toBe(FRAME_STEPS.length * FRAME_MODES.length * 2 * 2);
    let bytes = 0;
    for (const f of files) {
      const p = join(ROOT, 'assets/images/view-a', f);
      expect(existsSync(p), f).toBe(true);
      bytes += statSync(p).size;
    }
    expect(bytes).toBeLessThan(3 * 1024 * 1024);
  });

  it('в пикселях кадров нет фиолетово-розового', async () => {
    for (const step of FRAME_STEPS)
      for (const mode of FRAME_MODES) {
        const { data, info } = await sharp(join(ROOT, 'assets/images/view-a', frameName(step, mode, 'wide', 960)))
          .resize(240)
          .raw()
          .toBuffer({ resolveWithObject: true });
        let bad = 0;
        for (let i = 0; i < data.length; i += info.channels) if (purplish(hsvRgb(data[i]! / 255, data[i + 1]! / 255, data[i + 2]! / 255))) bad++;
        expect(bad / (info.width * info.height), `${step}/${mode}`).toBeLessThan(0.002);
      }
  }, 30000);
});

describe('показ кадров в окне', () => {
  afterEach(() => {
    document.body.innerHTML = '';
    document.documentElement.className = '';
    document.documentElement.removeAttribute('data-sky');
  });

  function env(win: [number, number] = [600, 570]) {
    const view = document.createElement('figure');
    view.getBoundingClientRect = () => ({ left: 0, top: 0, width: win[0], height: win[1], right: win[0], bottom: win[1], x: 0, y: 0, toJSON() {} }) as DOMRect;
    document.body.appendChild(view);
    let progress = 0;
    const listeners = new Map<string, Set<(d: unknown) => void>>();
    const regions: Array<[string, unknown]> = [];
    const ctx = {
      data: { showcase: [{ slug: 'ter-1' }] },
      canvasHost: view,
      motion: { reduced: false },
      ticker: { add: () => {}, remove: () => {} },
      flight: { progress: () => progress },
      getScroll: () => ({ y: 0, velocity: 0, direction: 0, limit: 1000 }),
      on: <K extends keyof SceneEvents>(type: K, fn: (d: SceneEvents[K]) => void) => {
        if (!listeners.has(type)) listeners.set(type, new Set());
        listeners.get(type)!.add(fn as (d: unknown) => void);
        return () => listeners.get(type)!.delete(fn as (d: unknown) => void);
      },
      report: { modelRect: (s: string, r: unknown) => regions.push([s, r]) },
    } as unknown as SceneContext;
    const preloaded: string[] = [];
    const f = new ViewFrames(ctx, view, {
      urlFor: (n) => `/f/${n}`,
      load: () => Promise.resolve(),
      preload: (u) => preloaded.push(u),
      fallback: true,
    });
    return { f, view, preloaded, regions, setProgress: (p: number) => { progress = p; } };
  }
  const flush = () => new Promise((r) => setTimeout(r, 0));

  it('кадр по прогрессу и палитре; кроссфейд двух <img>; грузится только текущий и соседний', async () => {
    document.documentElement.classList.add('theme-day');
    const e = env();
    expect(e.f.start()).toBe(true);
    await flush();
    expect(e.f.shown).toBe(`/f/${frameName('ground', 'day', 'square', 960)}`);
    expect(e.preloaded).toEqual([`/f/${frameName('fields', 'day', 'square', 960)}`]);
    const imgs = e.view.querySelectorAll('[data-scene-frames] img');
    expect(imgs.length).toBe(2);
    expect(imgs[0]!.getAttribute('style')).toContain('transition');

    const f = CONCEPT_FRACTIONS;
    e.setProgress((f[3]! + f[4]!) / 2);
    e.f.update();
    await flush();
    expect(e.f.step).toBe('above');
    expect(e.f.shown).toBe(`/f/${frameName('above', 'day', 'square', 960)}`);
    // за всё время — только показанные кадры и по одному соседу, без полного набора
    expect(e.f.requested.length).toBeLessThanOrEqual(4);
    // «Проекты»: модель проекта на фоне неба — область сообщена странице
    expect(e.regions.some(([s, r]) => s === 'ter-1' && r)).toBe(true);

    document.documentElement.classList.replace('theme-day', 'theme-night');
    e.f.update();
    await flush();
    expect(e.f.mode).toBe('night');
    expect(e.f.shown).toBe(`/f/${frameName('above', 'night', 'square', 960)}`);
    e.f.destroy();
    expect(e.view.querySelector('[data-scene-frames]')).toBeNull();
  });

  it('полоса телефона — кадр wide', async () => {
    const e = env([390, 200]);
    e.f.start();
    await flush();
    expect(e.f.shape).toBe('wide');
    expect(e.f.shown).toContain('-wide-960.webp');
    e.f.destroy();
  });
});

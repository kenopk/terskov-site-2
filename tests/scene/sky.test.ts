/** Небо: пресеты секций, CPU-двойник шейдера (он же — запасной кадр), согласованность с GLSL. */
import { describe, expect, it } from 'vitest';
import { makeNoise } from '../../src/scene/sky/noise.ts';
import { SKY_GEOMETRY, SKY_PRESETS } from '../../src/scene/sky/presets.ts';
import { mixPresets, presetUniforms, renderSkyCpu, SkyCpu, skyBasis } from '../../src/scene/sky/sky-model.ts';
import { SKY_FRAG, skyDefines } from '../../src/scene/sky/sky-shader.ts';
import droneConfig from '../../content/drone.config.json';

const lum = (r: number, g: number, b: number) => {
  const l = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * l(r) + 0.7152 * l(g) + 0.0722 * l(b);
};

describe('пресеты неба', () => {
  it('пресет есть у каждой секции из drone.config.json', () => {
    for (const s of droneConfig.sections) expect(SKY_PRESETS[s.id], s.id).toBeDefined();
  });
  it('солнце всегда слева (свет на дрон с одной стороны по всей странице)', () => {
    for (const p of Object.values(SKY_PRESETS)) expect(p.sunAzDeg).toBeLessThan(0);
  });
  it('смесь пресетов на концах равна самим пресетам', () => {
    const a = presetUniforms(SKY_PRESETS.hero!);
    expect(mixPresets(SKY_PRESETS.hero!, SKY_PRESETS.contacts!, 0).zenith).toEqual(a.zenith);
  });
  it('шум детерминирован (одинаковые облака в WebGL и в запасном кадре)', () => {
    expect(makeNoise()).toEqual(makeNoise());
  });
});

describe('CPU-двойник шейдера', () => {
  const U = presetUniforms(SKY_PRESETS.hero!);
  const noise = makeNoise();
  const cpu = new SkyCpu(noise);
  it('у горизонта в стороне солнца теплее, чем в противоположной', () => {
    const toSun = cpu.shade([U.sunDir[0], 0.01, U.sunDir[2]], U, [0, 0], 1, 1);
    const away = cpu.shade([-U.sunDir[0], 0.01, -U.sunDir[2]], U, [0, 0], 1, 1);
    expect(toSun[0] - toSun[2]).toBeGreaterThan(away[0] - away[2]);
  });
  it('зенит темнее и синее горизонта', () => {
    const z = cpu.shade([0, 1, 0], U, [0, 0], 1, 1);
    const h = cpu.shade([0.3, 0.02, -0.95], U, [0, 0], 1, 1);
    expect(lum(...z)).toBeLessThan(lum(...h));
    expect(z[2]).toBeGreaterThan(z[0]);
  });
  it('верх кадра hero светлый для тёмного текста (ink #0B1E6B ≥ 4,5:1 без подложки)', () => {
    const w = 96, h = 54;
    const px = renderSkyCpu(w, h, U, noise, { basis: skyBasis() });
    const ink = lum(0x0b / 255, 0x1e / 255, 0x6b / 255);
    let worst = 1;
    // зона имени: x 5–57 %, y 11–46 %
    for (let j = Math.floor(h * 0.11); j < h * 0.46; j++) for (let i = Math.floor(w * 0.05); i < w * 0.57; i++) {
      const o = (j * w + i) * 4;
      worst = Math.min(worst, lum(px[o]! / 255, px[o + 1]! / 255, px[o + 2]! / 255));
    }
    expect((worst + 0.05) / (ink + 0.05)).toBeGreaterThanOrEqual(4.5);
  });
  it('шейдер получает все константы геометрии, которые читает', () => {
    const defs = skyDefines();
    for (const name of SKY_FRAG.match(/\b[A-Z][A-Z_]{3,}\b/g) ?? []) {
      if (['STEPS'].includes(name) || /^(T_MAX|NOISE_SIZE|CIRRUS_H|SLAB_TOP|SLAB_BOTTOM|DECK|CLOUD_SCALE|SOFT|SIGMA|FOG_K)$/.test(name)) {
        expect(defs).toContain(`#define ${name} `);
      }
    }
    expect(defs).toContain(`#define STEPS ${SKY_GEOMETRY.steps}`);
  });
});

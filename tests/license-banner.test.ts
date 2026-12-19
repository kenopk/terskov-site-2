import { describe, expect, it } from 'vitest';
import { licenseBanner } from '../scripts/lib/license-banner.ts';

describe('баннер уведомлений о правах (Л1)', () => {
  it('по модулям чанка: GSAP, three, meshopt, Lenis; без сторонних — пусто', () => {
    expect(licenseBanner(['/x/src/main.ts'])).toBe('');
    const b = licenseBanner(['/p/node_modules/gsap/index.js', '/p/node_modules/lenis/dist/lenis.mjs']);
    expect(b.startsWith('/*!')).toBe(true);
    expect(b).toMatch(/GreenSock/);
    expect(b).toMatch(/darkroom/);
    expect(b).not.toMatch(/three\.js/);
    const m = licenseBanner(['/p/node_modules/three/examples/jsm/libs/meshopt_decoder.module.js']);
    expect(m).toMatch(/Kapoulkine/);
    expect(m).not.toMatch(/three\.js authors/);
    expect(licenseBanner(['/p/node_modules/three/build/three.module.js'])).toMatch(/three\.js authors/);
  });
});

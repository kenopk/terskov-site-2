// @vitest-environment happy-dom
/**
 * Раунд 3 (R40, R42, R43, баги R3-2…R3-9): чистая логика новых частей сцены.
 *  - R40: лестница качества lite, LowFpsWatch (нижняя ступень → статичный), кадрирование витрины в портрете;
 *  - R42: тень дрона на облаках (пятно ниже и правее дрона, на облаках, а не в небе) и тень-подложка моделей;
 *  - R3-2: «телепорт» дрона на большом скачке прокрутки; R3-4: кэш моделей (планировщик + байты без повторного fetch);
 *  - R3-3: палец не выше собранной модели (там HUD-таб); R43: шрифт HUD-ярлыка — Commissioner.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Box3, type Object3D } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cloudShadow, horizonY, type SkyBasis } from '../../src/scene/core/cloud-shadow.ts';
import { boxCorners, exhibitSpec, HEADER_PX, rotateYXZ } from '../../src/scene/core/framing.ts';
import { liteLadder, LowFpsWatch, QualityGovernor } from '../../src/scene/core/quality.ts';
import { boundsOf } from '../../src/scene/core/rect.ts';
import { planCache } from '../../src/scene/core/showcase.ts';
import { TRANSIT, TransitGate } from '../../src/scene/core/transit.ts';
import { DEG, type V3 } from '../../src/scene/core/vec.ts';
import { HUD_TAB_FONT } from '../../src/scene/overlay/hud.ts';
import { escortStrip } from '../../src/scene/showcase-director.ts';
import { loadModel, modelBytesCache } from '../../src/scene/webgl/load-model.ts';
import { APPROACH_FIT, SHADOW, shadowOpacity, ShowcaseRig } from '../../src/scene/webgl/showcase.ts';

describe('R40: облегчённый профиль — качество', () => {
  it('лестница lite: dpr не выше 1,5, небо 0,3 → 0,25 → через кадр, уровни по порядку', () => {
    const L = liteLadder(3);
    expect(L[0]).toEqual({ dpr: 1.5, skyScale: 0.3, skyEvery: 1, level: 0 });
    expect(L.map((s) => s.dpr)).toEqual([1.5, 1.25, 1, 1, 1]);
    expect(L.at(-2)!.skyScale).toBe(0.25);
    expect(L.at(-1)!.skyEvery).toBe(2);
    L.forEach((s, i) => expect(s.level).toBe(i));
    expect(liteLadder(1)[0]!.dpr).toBe(1);
  });

  it('регулятор lite снижает и возвращает качество; toBottom — сразу на нижнюю ступень', () => {
    const g = new QualityGovernor({ dprStart: 3, minDpr: 1, step: 0.25, frameMsThreshold: 20, framesWindow: 30, lite: true, recoverMs: 2000 });
    expect(g.state.dpr).toBe(1.5);
    let down = 0;
    for (let i = 0; i < 200; i++) if (g.frame(30)) down++;
    expect(down).toBeGreaterThan(0);
    expect(g.state.level).toBeGreaterThan(0);
    const lvl = g.state.level;
    for (let i = 0; i < 600; i++) g.frame(10);
    expect(g.state.level).toBeLessThan(lvl);
    expect(g.toBottom()!.level).toBe(g.ladder.length - 1);
    expect(g.toBottom()).toBeNull();
  });

  it('слабый телефон (low) стартует с dpr 1', () => {
    const g = new QualityGovernor({ dprStart: 3, minDpr: 1, step: 0.25, frameMsThreshold: 20, framesWindow: 30, lite: true, low: true });
    expect(g.state.dpr).toBe(1);
  });
});

describe('R40: устойчиво низкий fps → статичный', () => {
  const feed = (w: LowFpsWatch, ms: number, secs: number, atBottom: boolean, hidden = false) => {
    const out: string[] = [];
    for (let t = 0; t < secs * 1000; t += ms) {
      const v = w.frame(ms, hidden, atBottom);
      if (v !== 'ok') out.push(v);
    }
    return out;
  };
  it('Ф1: 15 кадров/с — глубже по лестнице, на нижней ступени статики нет (15 > 12)', () => {
    const w = new LowFpsWatch();
    // первые 3 с не считаются, ещё ≈ 4 с — глубже
    expect(feed(w, 66, 6.5, false)).toEqual([]);
    expect(feed(w, 66, 1.5, false)).toEqual(['deeper']);
    expect(feed(w, 66, 30, true)).toEqual([]);
  });
  it('Ф1: 8 кадров/с на нижней ступени дольше 6 с — статичный, один раз', () => {
    const w = new LowFpsWatch();
    expect(feed(w, 125, 8.5, true)).toEqual([]);
    expect(feed(w, 125, 1.5, true)).toEqual(['static']);
    expect(feed(w, 125, 10, true)).toEqual([]);
  });
  it('Ф1: noStatic (анимацию вернули после авто-статики) — статики нет никогда', () => {
    const w = new LowFpsWatch({ noStatic: true });
    expect(feed(w, 125, 60, true)).toEqual([]);
  });
  it('30 кадров/с, скрытая вкладка, паузы > 250 мс и редкие рывки — не срабатывает', () => {
    const w = new LowFpsWatch();
    expect(feed(w, 33, 20, true)).toEqual([]);
    expect(feed(w, 80, 20, true, true)).toEqual([]);
    expect(feed(w, 400, 20, true)).toEqual([]);
    const w2 = new LowFpsWatch();
    const out: string[] = [];
    for (let i = 0; i < 2000; i++) {
      const v = w2.frame(i % 30 === 0 ? 120 : 16.7, false, true);
      if (v !== 'ok') out.push(v);
    }
    expect(out).toEqual([]);
  });
  it('медленно, потом быстро — счёт обнуляется', () => {
    const w = new LowFpsWatch();
    feed(w, 16, 3.5, true);
    feed(w, 60, 3, true);
    expect(w.slow).toBeGreaterThan(1500);
    feed(w, 16, 1, true);
    expect(w.slow).toBe(0);
  });
});

describe('R40: портретная раскладка витрины (390×844, 834×1194)', () => {
  for (const [W, H, plateH] of [[390, 844, 380], [834, 1194, 460]] as const) {
    it(`${W}×${H}: модель между полосой дрона и плашкой, на всю ширину`, () => {
      const strip = escortStrip(W, H);
      expect(strip).toBeGreaterThan(HEADER_PX + 60);
      expect(strip).toBeLessThan(H * 0.25);
      const plate = { left: 0, right: W, top: H - plateH, bottom: H };
      const spec = exhibitSpec(W, H, 28, { plate, stage: { left: 0, right: W, top: 80, bottom: 80 + H * 0.5 }, topReserve: strip });
      expect(spec.box.top).toBe(strip);
      expect(spec.box.bottom).toBeLessThanOrEqual(plate.top);
      expect(spec.box.right - spec.box.left).toBeGreaterThan(W * 0.9);
      expect(spec.box.bottom - spec.box.top).toBeGreaterThan(H * 0.2);
    });
  }
  it('плашка выше середины (длинный текст) — модель всё равно над ней, не под', () => {
    const W = 390;
    const H = 844;
    const strip = escortStrip(W, H);
    const plate = { left: 0, right: W, top: 330, bottom: H };
    const spec = exhibitSpec(W, H, 28, { plate, stage: { left: 0, right: W, top: 80, bottom: 500 }, topReserve: strip });
    expect(spec.box.bottom).toBeLessThanOrEqual(plate.top);
  });
  it('десктоп — полоса 16 % высоты, как раньше', () => {
    expect(escortStrip(1920, 897)).toBe(Math.round(897 * 0.16));
  });
});

describe('R42: тень дрона на облаках', () => {
  // камера неба: смотрит вперёд (−Z) с подъёмом 3,6° — горизонт ниже центра кадра (как Stage.updateSkyBasis)
  const basis = (W: number, H: number): SkyBasis => {
    const a = 3.6 * DEG;
    const tanY = Math.tan(17.5 * DEG);
    return { right: [1, 0, 0], up: [0, Math.cos(a), Math.sin(a)], fwd: [0, Math.sin(a), -Math.cos(a)], tanX: tanY * (W / H), tanY };
  };
  const W = 1440;
  const H = 900;
  it('пятно ниже и правее дрона (солнце слева), на облаках (ниже горизонта)', () => {
    const b = basis(W, H);
    const rect = { left: 520, right: 920, top: 560, bottom: 640 };
    const s = cloudShadow({ basis: b, W, H, rect, slabTop: 0.9 })!;
    expect(s).not.toBeNull();
    expect(s.sx).toBeGreaterThan((rect.left + rect.right) / 2);
    expect(s.sy).toBeGreaterThan(rect.bottom);
    expect(s.sy).toBeGreaterThan(horizonY(b, s.sx, W, H));
    expect(s.k).toBeGreaterThan(0.1);
    expect(s.k).toBeLessThanOrEqual(0.42);
    expect(s.z).toBeLessThan(0); // впереди камеры
  });
  it('дрон высоко над горизонтом — пятно на облаках у горизонта и слабее; совсем высоко — нет тени', () => {
    const b = basis(W, H);
    const near = cloudShadow({ basis: b, W, H, rect: { left: 600, right: 840, top: 560, bottom: 620 }, slabTop: 0.9 })!;
    const high = cloudShadow({ basis: b, W, H, rect: { left: 600, right: 840, top: 260, bottom: 300 }, slabTop: 0.9 })!;
    expect(high.k).toBeLessThan(near.k);
    expect(high.sy).toBeGreaterThanOrEqual(horizonY(b, high.sx, W, H));
    expect(cloudShadow({ basis: b, W, H, rect: { left: 600, right: 640, top: 0, bottom: 10 }, slabTop: 0.9 })).toBeNull();
  });
  it('крупнее дрон — шире пятно; k = 0 — нет тени', () => {
    const b = basis(W, H);
    const small = cloudShadow({ basis: b, W, H, rect: { left: 680, right: 760, top: 600, bottom: 620 }, slabTop: 0.9 })!;
    const big = cloudShadow({ basis: b, W, H, rect: { left: 420, right: 1020, top: 560, bottom: 640 }, slabTop: 0.9 })!;
    expect(big.r).toBeGreaterThan(small.r * 2);
    expect(cloudShadow({ basis: b, W, H, rect: { left: 420, right: 1020, top: 560, bottom: 640 }, slabTop: 0.9, k: 0 })).toBeNull();
  });
  it('тень-подложка моделей: слабее на разлёте и при взгляде сверху, 0 — невидимая модель', () => {
    expect(shadowOpacity(1, 0, 20)).toBeCloseTo(SHADOW.opacity, 6);
    expect(shadowOpacity(1, 1, 20)).toBeLessThan(SHADOW.opacity * 0.5);
    expect(shadowOpacity(1, 0, 60)).toBeLessThan(SHADOW.opacity * 0.5);
    expect(shadowOpacity(0, 0, 20)).toBe(0);
  });
});

describe('R3-2: телепорт дрона на большом скачке прокрутки', () => {
  const H = 900;
  it('переход по меню (8 высот окна за 1,2 с): дрон гаснет и проявляется только на месте', () => {
    const g = new TransitGate();
    const dt = 1 / 60;
    let y = 0;
    for (let i = 0; i < 30; i++) g.frame(y, H, dt);
    const scales: number[] = [];
    let reappear = 0;
    for (let i = 0; i < 72; i++) {
      // ease-in-out Lenis-подобный скачок
      const u = (i + 1) / 72;
      y = 8 * H * (u < 0.5 ? 2 * u * u : 1 - (-2 * u + 2) ** 2 / 2);
      scales.push(g.frame(y, H, dt).scale);
    }
    // в середине скачка дрон скрыт
    expect(Math.max(...scales.slice(18, 60))).toBe(0);
    // после остановки — проявляется (не сразу)
    const after: number[] = [];
    for (let i = 0; i < 60; i++) {
      const f = g.frame(y, H, dt);
      if (f.reappeared) reappear++;
      after.push(f.scale);
    }
    expect(reappear).toBe(1);
    expect(after.at(-1)).toBe(1);
    expect(after[0]).toBe(0);
  });
  it('скачок за один кадр (якорь без анимации) — скрыт сразу', () => {
    const g = new TransitGate();
    g.frame(0, H, 1 / 60);
    g.frame(0, H, 1 / 60);
    const f = g.frame(3 * H, H, 1 / 60);
    expect(f.hidden).toBe(true);
  });
  it('обычная прокрутка (до 1,5 высоты окна в секунду) дрон не прячет; хореография — не трогаем', () => {
    const g = new TransitGate();
    let y = 0;
    for (let i = 0; i < 300; i++) {
      y += (1.5 * H) / 60;
      expect(g.frame(y, H, 1 / 60).scale).toBe(1);
    }
    const b = new TransitGate();
    b.frame(0, H, 1 / 60);
    expect(b.frame(5 * H, H, 1 / 60, true).scale).toBe(1);
    expect(TRANSIT.fastVh).toBeGreaterThan(1.5);
  });
});

describe('R3-4: кэш моделей', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    modelBytesCache().clear();
  });
  it('планировщик: не больше 4 разобранных моделей, выгружается самая далёкая', () => {
    expect(planCache(3, 7, [], [], 4)).toEqual({ load: [3, 4, 2], unload: [] });
    // возврат к 0 после 0..4: в памяти 1,2,3,4 → грузим 0 (и 1), выгружаем самую далёкую — 4, потом 3
    const p = planCache(0, 7, [1, 2, 3, 4], [1, 2, 3, 4], 4);
    expect(p.load).toEqual([0, 1]);
    expect(p.unload).toEqual([4]);
    // при равном расстоянии — давно не показанная
    expect(planCache(3, 7, [1, 5, 2, 4], [10, 1, 5, 6], 4).unload).toEqual([5]);
    expect(planCache(-1, 7, [1, 2], [], 4)).toEqual({ load: [], unload: [] });
  });
  it('байты модели — в памяти: повторная загрузка без запроса к сети', async () => {
    const buf = readFileSync(join(import.meta.dirname, '../../assets/models/projects/ter-1/model.glb'));
    let n = 0;
    vi.stubGlobal('fetch', async () => {
      n++;
      return new Response(buf);
    });
    const a = await loadModel('https://site.test/assets/models/projects/ter-1/model.glb');
    const b = await loadModel('https://site.test/assets/models/projects/ter-1/model.glb');
    expect(n).toBe(1);
    expect(a.gltf.scene).not.toBe(b.gltf.scene); // разобрана заново — своя геометрия
    expect(modelBytesCache().has('https://site.test/assets/models/projects/ter-1/model.glb')).toBe(true);
  });
  it('неудачная загрузка в кэш не попадает', async () => {
    vi.stubGlobal('fetch', async () => new Response('', { status: 404 }));
    await expect(loadModel('https://site.test/x.glb')).rejects.toThrow();
    expect(modelBytesCache().count).toBe(0);
  });
});

describe('R3-3: палец не выше собранной модели (над ней — HUD-таб)', () => {
  const dir = join(import.meta.dirname, '../../assets/models/projects');
  for (const k of [1, 3]) {
    it(`отпечаток, палец ×${k}`, async () => {
      const buf = readFileSync(join(dir, 'fingerprint-login', 'model.glb'));
      const gltf = await new GLTFLoader().parseAsync(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), '');
      (gltf.scene.getObjectByName('finger') as Object3D | undefined)?.scale.multiplyScalar(k);
      const rig = new ShowcaseRig(null, '#ff4f00', () => {});
      const ex = rig.register('fingerprint-login', 'x', true);
      rig.install(ex, gltf.scene);
      const bind = ex.actions.find((a) => a.track.kind === 'approach');
      if (!bind) return; // 3D переделывает палец — узла может временно не быть
      const finger = bind.nodes[0]!;
      finger.visible = true;
      for (const v of [0, 0.5, 1]) {
        finger.position.copy(bind.base[0]!).addScaledVector(bind.off[0]!, v);
        ex.holder.updateMatrixWorld(true);
        const b = new Box3().setFromObject(finger);
        const c = boxCorners(b.min.toArray() as V3, b.max.toArray() as V3);
        APPROACH_FIT.views.forEach(([p, y]) => {
          const pitch = (p + ex.pitchOffset) * DEG;
          const yaw = (y + ex.yawOffset) * DEG;
          const top = boundsOf(rotateYXZ(boxCorners(ex.boxA[0], ex.boxA[1]), pitch, yaw, 0).map(([x, yy]) => ({ x, y: yy }))).bottom;
          const f = boundsOf(rotateYXZ(c, pitch, yaw, 0).map(([x, yy]) => ({ x, y: yy })));
          expect(f.bottom, `v=${v}`).toBeLessThanOrEqual(top + 1e-6);
        });
      }
    });
  }
});

describe('R43: HUD-ярлык — Commissioner, не моно', () => {
  it('шрифт ярлыка', () => {
    expect(HUD_TAB_FONT).toContain('Commissioner');
    expect(HUD_TAB_FONT).not.toMatch(/mono/i);
  });
});

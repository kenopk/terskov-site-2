// @vitest-environment happy-dom
/**
 * Раунд 2, живая проверка: N1 — палец в действии отпечатка соразмерен датчику (≤ 1,3 диаметра) и не выходит за
 * рамку HUD собранной модели ни в начале пути, ни в точке касания (даже если в файле он огромный — как было);
 * п. 4 — модели витрины крупнее: каждый ракурс пина вписан отдельно (без огибающей), разнесённый вид — 90 % × 88 %
 * области; на 1920×897 и 1440×900 плоские модели в разнесённом виде занимают 42–56 % ширины окна.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Box3, type Object3D } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { describe, expect, it } from 'vitest';
import { curves } from '../../motion-tokens.json';
import { makeEases } from '../../src/scene/core/easing.ts';
import { boxCorners, exhibitSpec, rotateYXZ } from '../../src/scene/core/framing.ts';
import { boundsOf } from '../../src/scene/core/rect.ts';
import { HIDDEN } from '../../src/scene/core/showcase.ts';
import { DEG, type V3 } from '../../src/scene/core/vec.ts';
import { APPROACH_FIT, ShowcaseRig, SHOWCASE_FOV } from '../../src/scene/webgl/showcase.ts';

const dir = join(import.meta.dirname, '../../assets/models/projects');
const E = makeEases(curves);

async function load(slug: string, tweak?: (root: Object3D) => void) {
  const buf = readFileSync(join(dir, slug, 'model.glb'));
  const gltf = await new GLTFLoader().parseAsync(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), '');
  tweak?.(gltf.scene);
  const rig = new ShowcaseRig(null, '#ff4f00', () => {});
  const ex = rig.register(slug, 'x', true);
  rig.install(ex, gltf.scene);
  ex.state = 'ready';
  return { rig, ex };
}

describe('N1: палец соразмерен датчику и внутри рамки', () => {
  for (const [name, k] of [['как в файле', 1], ['в файле втрое больше (как в раунде 2)', 3]] as const) {
    it(`отпечаток, ${name}`, async () => {
      const { ex } = await load('fingerprint-login', (root) => root.getObjectByName('finger')?.scale.multiplyScalar(k));
      const bind = ex.actions.find((a) => a.track.kind === 'approach')!;
      const finger = bind.nodes[0]!;
      const fit = finger.userData.fit as { scale: number; sensor: number; limit: number };
      expect(fit.sensor).toBeGreaterThan(0.2); // датчик под точкой касания найден
      const frames = APPROACH_FIT.views.map(([p, y]) => {
        const r = boundsOf(rotateYXZ(boxCorners(ex.boxA[0], ex.boxA[1]), (p + ex.pitchOffset) * DEG, (y + ex.yawOffset) * DEG, 0).map(([x, yy]) => ({ x, y: yy })));
        const m = APPROACH_FIT.margin * Math.max(r.right - r.left, r.bottom - r.top);
        return { l: r.left - m, r: r.right + m, t: r.top - m, b: r.bottom + m };
      });
      finger.visible = true;
      for (const v of [0, 0.5, 1]) {
        finger.position.copy(bind.base[0]!).addScaledVector(bind.off[0]!, v);
        ex.holder.updateMatrixWorld(true);
        const b = new Box3().setFromObject(finger);
        const size = b.getSize(b.min.clone());
        expect(Math.max(size.x, size.y, size.z)).toBeLessThanOrEqual(fit.limit + 1e-6);
        expect(fit.limit).toBeCloseTo(APPROACH_FIT.sizeOfSensor * fit.sensor, 6);
        const c = boxCorners(b.min.toArray() as V3, b.max.toArray() as V3);
        APPROACH_FIT.views.forEach(([p, y], i) => {
          const r = boundsOf(rotateYXZ(c, (p + ex.pitchOffset) * DEG, (y + ex.yawOffset) * DEG, 0).map(([x, yy]) => ({ x, y: yy })));
          const f = frames[i]!;
          expect(r.left >= f.l - 1e-6 && r.right <= f.r + 1e-6 && r.top >= f.t - 1e-6 && r.bottom <= f.b + 1e-6, `v=${v} ракурс ${i}`).toBe(true);
        });
      }
      // касается стекла в той же точке и движется (путь не нулевой)
      expect(bind.off[0]!.length()).toBeGreaterThan(0.02);
    });
  }

  it('рамка HUD не учитывает палец (он и так внутри неё)', async () => {
    const { rig, ex } = await load('fingerprint-login');
    rig.resize(1440, 900);
    const spec = exhibitSpec(1440, 900, SHOWCASE_FOV, { plate: { left: 58, right: 490, top: 270, bottom: 630 }, topReserve: 144 });
    const st = { ...HIDDEN, visible: true, opacity: 1, yawDeg: 30, pitchDeg: 27 };
    rig.apply(ex.slug, st, spec, E, 0, false, 0);
    const a = rig.screenRect(ex, 1440, 900);
    rig.apply(ex.slug, st, spec, E, 0, false, 0.3); // палец у стекла
    const b = rig.screenRect(ex, 1440, 900);
    expect(Math.abs(a.top - b.top) + Math.abs(a.left - b.left)).toBeLessThan(1);
  });
});

describe('п. 4: модели витрины крупнее', () => {
  const sizes: Array<[number, number]> = [[1920, 897], [1440, 900]];
  for (const slug of ['fingerprint-login', 'card-access', 'esp32-drivers', 'ter-1']) {
    it(`${slug}: разнесённый вид 42–56 % ширины окна, собранный ≤ 56 %`, async () => {
      const { rig, ex } = await load(slug);
      for (const [vw, vh] of sizes) {
        rig.resize(vw, vh);
        const pw = Math.min(Math.max(0.3 * vw, 360), 600);
        const plate = { left: 0.04 * vw, right: 0.04 * vw + pw, top: vh * 0.3, bottom: vh * 0.7 };
        const spec = exhibitSpec(vw, vh, SHOWCASE_FOV, { plate, topReserve: Math.round(vh * 0.16) });
        const w = (explode: number, yaw: number, pitch: number) => {
          rig.apply(slug, { ...HIDDEN, visible: true, opacity: 1, explode, yawDeg: yaw, pitchDeg: pitch }, spec, E, 0, false, 0);
          const r = rig.screenRect(ex, vw, vh);
          expect(r.left).toBeGreaterThanOrEqual(spec.box.left - 2);
          expect(r.right).toBeLessThanOrEqual(spec.box.right + 2);
          expect(r.top).toBeGreaterThanOrEqual(spec.box.top - 2);
          expect(r.bottom).toBeLessThanOrEqual(spec.box.bottom + 2);
          return (r.right - r.left) / vw;
        };
        const e = Math.max(w(1, 4, 32), w(1, 20, 30));
        expect(e, `${vw}: разнесённый`).toBeGreaterThanOrEqual(0.42);
        expect(e).toBeLessThanOrEqual(0.56);
        expect(w(0, -26, 24)).toBeLessThanOrEqual(0.56);
      }
    });
  }
});

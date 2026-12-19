// @vitest-environment happy-dom
/**
 * Модели проектов, которые лежат в assets/models/projects/<slug>/model.glb (делает 3D-дизайнер):
 * сцена должна их встроить — радиус 1, части для разнесённого вида (extras.explode или автоматически),
 * подписи (anchor_* с extras.label). Нет папки — тест ничего не проверяет.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Sphere } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { describe, expect, it } from 'vitest';
import { ShowcaseRig, visibleBox } from '../../src/scene/webgl/showcase.ts';

const dir = join(import.meta.dirname, '../../assets/models/projects');
const slugs = existsSync(dir) ? readdirSync(dir).filter((s) => existsSync(join(dir, s, 'model.glb'))) : [];

describe('модели проектов из assets', () => {
  it.skipIf(!slugs.length)('есть хотя бы одна модель', () => expect(slugs.length).toBeGreaterThan(0));
  for (const slug of slugs) {
    it(`${slug}: встраивается в витрину, разлёт меняет габарит, подписи найдены`, async () => {
      const buf = readFileSync(join(dir, slug, 'model.glb'));
      const gltf = await new GLTFLoader().parseAsync(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), '');
      const rig = new ShowcaseRig(null, '#ff4f00', () => {});
      const ex = rig.register(slug, 'x', true);
      rig.install(ex, gltf.scene);
      expect(ex.parts.length).toBeGreaterThan(0);
      expect(ex.fitRadius).toBeGreaterThanOrEqual(1);
      expect(ex.fitRadius).toBeLessThan(4);
      // собранная модель — радиус ≈ 1 после нормализации (без узлов действия вне габарита — палец)
      const s = visibleBox(ex.holder).getBoundingSphere(new Sphere());
      expect(s.radius).toBeGreaterThan(0.9);
      expect(s.radius).toBeLessThan(1.1);
      for (const a of ex.anchors) {
        const l = a.label;
        expect(typeof l === 'string' ? l : l.ru).toBeTruthy();
      }
      // подписи с extras.follows едут вместе со своей частью
      const follower = ex.anchors.find((a) => a.follow >= 0 && ex.parts[a.follow]!.dir.lengthSq() > 1e-8);
      if (follower) {
        const p0 = follower.node.position.clone();
        (rig as unknown as { applyExplode(e: unknown, k: number, t: null): void }).applyExplode(ex, 1, null);
        expect(follower.node.position.distanceTo(p0)).toBeGreaterThan(1e-4);
        (rig as unknown as { applyExplode(e: unknown, k: number, t: null): void }).applyExplode(ex, 0, null);
        expect(follower.node.position.distanceTo(p0)).toBeLessThan(1e-9);
      }
      // в отчёт для руководителя
      console.info(`${slug}: частей ${ex.parts.length} (рангов ${ex.nParts}), подписей ${ex.anchors.length} (едут с частью ${ex.anchors.filter((a) => a.follow >= 0).length}), ракурс ${ex.yawOffset}/${ex.pitchOffset}, радиус разнесённого ${ex.fitRadius.toFixed(2)}, временная ${ex.temporary}`);
    });
  }
});

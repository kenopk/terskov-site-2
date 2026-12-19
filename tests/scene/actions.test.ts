// @vitest-environment happy-dom
/**
 * «Действие устройства» (R36): сценарии по времени, часы по прокрутке; на настоящих моделях 3D-дизайнера —
 * палец касается датчика и уходит, подсветка и замок; карта к антенне, светодиод, качалка 90°; кнопка, экран.
 * Нет узлов — без ошибок.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Vector3 } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { describe, expect, it } from 'vitest';
import { ACTIONS, actionClock, keysAt } from '../../src/scene/core/actions.ts';
import { ShowcaseRig, visibleBox } from '../../src/scene/webgl/showcase.ts';

const dir = join(import.meta.dirname, '../../assets/models/projects');

async function load(slug: string) {
  const buf = readFileSync(join(dir, slug, 'model.glb'));
  const gltf = await new GLTFLoader().parseAsync(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), '');
  const rig = new ShowcaseRig(null, '#ff4f00', () => {});
  const ex = rig.register(slug, 'x', true);
  rig.install(ex, gltf.scene);
  // как в кадре: сначала разлёт ставит части в позу (здесь — собрано), потом действие добавляет смещения
  const play = (ts: number) => {
    (rig as unknown as { applyExplode(e: unknown, k: number, t: null): void }).applyExplode(ex, 0, null);
    for (const a of ex.actions) (rig as unknown as { applyAction(b: unknown, ts: number, time: number): void }).applyAction(a, ts, 1);
    ex.holder.updateMatrixWorld(true);
  };
  return { rig, ex, play, scene: gltf.scene };
}

const has = (slug: string) => existsSync(join(dir, slug, 'model.glb'));

describe('сценарии и часы', () => {
  it('ключи: до первого — первое значение, между — кривая, после — последнее', () => {
    const k: Array<[number, number]> = [[1, 0], [2, 1]];
    expect(keysAt(k, 0)).toBe(0);
    expect(keysAt(k, 1.5)).toBeCloseTo(0.5, 6);
    expect(keysAt(k, 5)).toBe(1);
  });
  it('часы: вперёд за длительность сценария, назад быстрее; без триггера стоят в нуле', () => {
    let c = 0;
    for (let i = 0; i < 60; i++) c = actionClock(c, true, 1 / 60, 3.2);
    expect(c).toBeCloseTo(1 / 3.2, 2);
    for (let i = 0; i < 300; i++) c = actionClock(c, true, 1 / 60, 3.2);
    expect(c).toBe(1);
    for (let i = 0; i < 30; i++) c = actionClock(c, false, 1 / 60, 3.2);
    expect(c).toBeLessThan(0.5);
    expect(actionClock(NaN, false, 0.1)).toBe(0);
  });
  it('сценарии есть у трёх моделей с действием', () => {
    expect(Object.keys(ACTIONS).sort()).toEqual(['card-access', 'esp32-drivers', 'fingerprint-login']);
  });
});

describe.skipIf(!has('fingerprint-login'))('отпечаток', () => {
  it('палец скрыт, подлетает к датчику, подсветка и замок загораются, палец уходит, замок остаётся', async () => {
    const { ex, play, scene } = await load('fingerprint-login');
    const finger = scene.getObjectByName('finger')!;
    const glass = scene.getObjectByName('sensor_glass')!;
    const glow = () => {
      let v = 0;
      scene.traverse((o) => {
        const m = (o as { material?: { name: string; emissiveIntensity: number } }).material;
        if (m && !Array.isArray(m) && m.name === 'sensor_glow') v = Math.max(v, m.emissiveIntensity);
      });
      return v;
    };
    const lock = () => {
      let v = 0;
      scene.traverse((o) => {
        const m = (o as { material?: { name: string; emissiveIntensity: number } }).material;
        if (m && !Array.isArray(m) && m.name === 'lock_led') v = Math.max(v, m.emissiveIntensity);
      });
      return v;
    };
    play(0);
    expect(finger.visible).toBe(false);
    expect(glow()).toBe(0);
    const d0 = finger.getWorldPosition(new Vector3()).distanceTo(glass.getWorldPosition(new Vector3()));
    play(0.9);
    expect(finger.visible).toBe(true);
    const d1 = finger.getWorldPosition(new Vector3()).distanceTo(glass.getWorldPosition(new Vector3()));
    expect(d1).toBeLessThan(d0 * 0.5);
    expect(glow()).toBeGreaterThan(1);
    play(1.6);
    expect(lock()).toBeGreaterThan(3);
    play(3.2);
    expect(finger.visible).toBe(false);
    expect(glow()).toBeLessThan(0.05);
    expect(lock()).toBeGreaterThan(3);
    // палец не раздувает габарит (кадрирование и HUD)
    play(0);
    expect(visibleBox(ex.holder).getBoundingSphere(new (await import('three')).Sphere()).radius).toBeLessThan(1.1);
  });
});

describe.skipIf(!has('card-access'))('карта', () => {
  it('карта к антенне, светодиод, качалка на 90°, всё возвращается', async () => {
    const { play, scene } = await load('card-access');
    const card = scene.getObjectByName('card')!;
    const arm = scene.getObjectByName('servo_arm')!;
    const p0 = card.position.clone();
    const q0 = arm.quaternion.clone();
    play(1.8);
    expect(card.position.distanceTo(p0)).toBeGreaterThan(0.1);
    expect((arm.quaternion.angleTo(q0) * 180) / Math.PI).toBeGreaterThan(85);
    let led = 0;
    scene.traverse((o) => {
      const m = (o as { material?: { name: string; emissiveIntensity: number } }).material;
      if (m && !Array.isArray(m) && m.name === 'led_glow') led = Math.max(led, m.emissiveIntensity);
    });
    expect(led).toBeGreaterThan(3);
    play(3.4);
    expect(card.position.distanceTo(p0)).toBeLessThan(1e-6);
    expect(arm.quaternion.angleTo(q0)).toBeLessThan(1e-6);
  });
});

describe.skipIf(!has('esp32-drivers'))('ESP32', () => {
  it('кнопка нажимается и отпускается, экран включается', async () => {
    const { ex, play, scene } = await load('esp32-drivers');
    const cap = scene.getObjectByName('button_cap');
    if (!cap) return; // узла ещё нет — дорожка пропускается
    const y0 = cap.position.y;
    play(0.12);
    expect(cap.position.y).toBeLessThan(y0);
    play(0.5);
    expect(cap.position.y).toBeCloseTo(y0, 6);
    const scr = ex.actions.find((a) => a.track.kind === 'screen');
    expect(scr).toBeTruthy();
    play(1.5);
    expect(scr!.mats[0]!.m.emissiveIntensity).toBeGreaterThan(1.5);
  });
});

describe('модель без узлов действия', () => {
  it('сценарий не находит узлов — дорожки пропущены, без исключений', async () => {
    if (!has('flight-controller')) return;
    const buf = readFileSync(join(dir, 'flight-controller', 'model.glb'));
    const gltf = await new GLTFLoader().parseAsync(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), '');
    const rig = new ShowcaseRig(null, '#ff4f00', () => {});
    // подменяем slug на проект с действием — узлов нет
    const ex = rig.register('card-access', 'x', true);
    expect(() => rig.install(ex, gltf.scene)).not.toThrow();
    expect(ex.actions.length).toBe(0);
  });
});

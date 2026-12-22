/**
 * Непрерывный мир (R33) и обход плашек: высота над облаками по секциям и в витрине, дымка на стыках проектов
 * (короткая — 0,3–0,5 экрана), сторона сопровождения меняется непрерывно; пружина HUD; обход плашек дроном.
 */
import { describe, expect, it } from 'vitest';
import { curves } from '../../motion-tokens.json';
import { avoidOffset } from '../../src/scene/core/avoid.ts';
import { makeEases } from '../../src/scene/core/easing.ts';
import { showcaseJoints } from '../../src/scene/core/showcase.ts';
import { Spring } from '../../src/scene/core/spring.ts';
import { hazeAt, jointBlend, MIN_ALT, SHOWCASE_ALT, stationTransition, WORLD, worldPose } from '../../src/scene/core/world.ts';
import { SKY_PRESETS } from '../../src/scene/sky/presets.ts';

const E = makeEases(curves);
const VH = 900;

describe('мир по секциям', () => {
  it('ключ мира есть у каждой секции неба', () => {
    for (const id of Object.keys(SKY_PRESETS)) expect(WORLD[id], id).toBeDefined();
  });
  it('взлёт: спавн у кромки облаков, выше и выше к контактам', () => {
    // v3.2: снизу вверх — спавн ниже всех, контакты выше всех, по пути высота только растёт
    const climb = ['hero', 'education', 'experience', 'projects', 'contacts'].map((id) => worldPose(id, id, 0).alt);
    for (let i = 1; i < climb.length; i++) expect(climb[i]!).toBeGreaterThan(climb[i - 1]!);
    expect(worldPose('projects', 'experience', 0.5, 1).alt).toBeGreaterThan(SHOWCASE_ALT);
    expect(worldPose('contacts', 'contacts', 0).alt).toBeLessThanOrEqual(1.5);
    // у контактов — разворот к солнцу (оно слева)
    expect(worldPose('projects', 'contacts', 1).yawDeg).toBeLessThan(-8);
    for (const a of Object.keys(WORLD)) for (const b of Object.keys(WORLD)) for (const t of [0, 0.5, 1]) expect(worldPose(a, b, t, 1).alt).toBeGreaterThanOrEqual(MIN_ALT);
  });
  it('колокол перехода между станциями: 0 на стоянках, пик в середине', () => {
    expect(stationTransition(0.1, 0.2)).toBe(0);
    expect(stationTransition(0.5, 0.2)).toBeCloseTo(1, 6);
    expect(stationTransition(0.9, 0.2)).toBe(0);
  });
});

describe('стыки витрины', () => {
  // треки 180vh, наезжают на 63vh (как в разметке full-stack)
  const tracks = [0, 1, 2].map((i) => ({ top: 5000 + i * 1.17 * VH, height: 1.8 * VH }));
  const joints = showcaseJoints(tracks, VH);
  it('стык — в общей части ухода предыдущего и входа следующего', () => {
    expect(joints.length).toBe(2);
    const a = tracks[0]!;
    const b = tracks[1]!;
    expect(joints[0]!).toBeGreaterThanOrEqual(Math.max(a.top + a.height - VH, b.top - VH));
    expect(joints[0]!).toBeLessThanOrEqual(Math.min(a.top + a.height, b.top));
  });
  it('дымка: только около стыка, 0,3–0,5 экрана, без «пустого неба» между', () => {
    const j = joints[0]!;
    expect(hazeAt(j, VH, joints)).toBeGreaterThan(0.7);
    expect(hazeAt(j - 0.3 * VH, VH, joints)).toBe(0);
    expect(hazeAt(j + 0.3 * VH, VH, joints)).toBe(0);
    // ширина по уровню 0,1 пика
    let w = 0;
    for (let y = j - VH; y < j + VH; y += 5) if (hazeAt(y, VH, joints) > 0.08) w += 5;
    expect(w / VH).toBeGreaterThan(0.25);
    expect(w / VH).toBeLessThan(0.5);
  });
  it('сторона сопровождения — непрерывно от стороны проекта к стороне следующего, с колоколом перехода', () => {
    const sides = [1, -1, 1];
    let prev = jointBlend(tracks[0]!.top, VH, joints, sides, E.traverse).side;
    expect(prev).toBe(1);
    let maxStep = 0;
    let peak = 0;
    for (let y = tracks[0]!.top; y < joints[0]! + 0.5 * VH; y += 6) {
      const b = jointBlend(y, VH, joints, sides, E.traverse);
      maxStep = Math.max(maxStep, Math.abs(b.side - prev));
      peak = Math.max(peak, b.transition);
      prev = b.side;
    }
    expect(prev).toBe(-1);
    expect(maxStep).toBeLessThan(0.06);
    expect(peak).toBeGreaterThan(0.95);
  });
});

describe('пружина HUD', () => {
  it('догоняет цель с лёгким перелётом и успокаивается', () => {
    const s = new Spring();
    s.step(0, 1 / 60);
    let max = 0;
    for (let i = 0; i < 120; i++) max = Math.max(max, s.step(100, 1 / 60));
    expect(max).toBeGreaterThan(100);
    expect(max).toBeLessThan(110);
    expect(s.x).toBeCloseTo(100, 1);
  });
});

describe('обход плашек', () => {
  const view = { w: 1440, h: 900 };
  const plate = { left: 80, top: 250, right: 520, bottom: 650 };
  it('свободно — сдвига нет', () => {
    expect(avoidOffset({ x: 1100, y: 300, hw: 120, hh: 30, view, obstacles: [plate] })).toEqual({ dx: 0, dy: 0 });
  });
  it('дрон над плашкой — ближайшее свободное место, вне плашки', () => {
    const r = avoidOffset({ x: 400, y: 300, hw: 120, hh: 30, view, obstacles: [plate] })!;
    expect(r).not.toBeNull();
    const x = 400 + r.dx;
    const y = 300 + r.dy;
    const hit = x - 120 < plate.right + 12 && x + 120 > plate.left - 12 && y - 30 < plate.bottom + 12 && y + 30 > plate.top - 12;
    expect(hit).toBe(false);
    expect(Math.hypot(r.dx, r.dy)).toBeLessThan(400);
  });
  it('прежний сдвиг держится, если свободен (без дрожания)', () => {
    const r = avoidOffset({ x: 400, y: 300, hw: 120, hh: 30, view, obstacles: [plate], prev: { dx: 0, dy: -100 } });
    expect(r).toEqual({ dx: 0, dy: -100 });
  });
});

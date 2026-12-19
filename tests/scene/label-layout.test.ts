/**
 * Раскладка подписей (R34): без пересечений друг с другом, с моделью и запретными зонами, в пределах окна;
 * лишние уменьшаются и скрываются; прежнее место держится.
 */
import { describe, expect, it } from 'vitest';
import { layoutLabels, layoutValid, type LabelIn } from '../../src/scene/core/label-layout.ts';

/** Детерминированный ГПСЧ. */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

describe('layoutLabels', () => {
  it('5 подписей вокруг модели: все видны, без наложений, снаружи модели', () => {
    const model = { left: 700, top: 220, right: 1300, bottom: 700 };
    const items: LabelIn[] = [
      { id: 'a', ax: 720, ay: 300, w: 160, h: 34 },
      { id: 'b', ax: 730, ay: 320, w: 120, h: 34 },
      { id: 'c', ax: 1280, ay: 260, w: 180, h: 34 },
      { id: 'd', ax: 1000, ay: 690, w: 140, h: 34 },
      { id: 'e', ax: 1000, ay: 240, w: 150, h: 34 },
    ];
    const out = layoutLabels(items, model, { w: 1440, h: 900 }, { obstacles: [{ left: 0, top: 0, right: 1440, bottom: 72 }] });
    expect(out.every((o) => o.visible)).toBe(true);
    expect(layoutValid(out, model, { w: 1440, h: 900 }, [{ left: 0, top: 0, right: 1440, bottom: 72 }])).toBe(true);
    // ближние к левому краю якоря — слева от модели
    expect(out[0]!.side).toBe('left');
    expect(['right', 'top']).toContain(out[2]!.side);
  });

  it('случайные сцены (200): никогда не пересекаются и не залезают на модель, плашку и за окно', () => {
    const r = rng(7);
    for (let k = 0; k < 200; k++) {
      const vw = 390 + Math.round(r() * 1600);
      const vh = 700 + Math.round(r() * 500);
      const mw = vw * (0.2 + r() * 0.5);
      const mh = vh * (0.2 + r() * 0.4);
      const ml = r() * (vw - mw);
      const mt = 72 + r() * (vh - 72 - mh);
      const model = { left: ml, top: mt, right: ml + mw, bottom: mt + mh };
      const plate = r() < 0.6 ? [{ left: vw * 0.05, top: vh * 0.3, right: vw * 0.33, bottom: vh * 0.7 }] : [];
      const n = 2 + Math.floor(r() * 6);
      const items: LabelIn[] = Array.from({ length: n }, (_, i) => ({
        id: String(i),
        ax: model.left + r() * mw,
        ay: model.top + r() * mh,
        w: 90 + r() * 140,
        h: 32,
      }));
      const out = layoutLabels(items, model, { w: vw, h: vh }, { obstacles: plate });
      expect(layoutValid(out, model, { w: vw, h: vh }, plate)).toBe(true);
    }
  });

  it('нет места — подпись уменьшается, затем скрывается (а не налезает)', () => {
    const model = { left: 20, top: 20, right: 380, bottom: 380 };
    const items: LabelIn[] = Array.from({ length: 6 }, (_, i) => ({ id: String(i), ax: 200, ay: 200, w: 180, h: 40 }));
    const out = layoutLabels(items, model, { w: 400, h: 400 });
    expect(out.some((o) => !o.visible)).toBe(true);
    expect(layoutValid(out, model, { w: 400, h: 400 })).toBe(true);
  });

  it('прежнее место держится, если оно ещё свободно', () => {
    const model = { left: 600, top: 300, right: 900, bottom: 600 };
    const first = layoutLabels([{ id: 'a', ax: 610, ay: 400, w: 120, h: 30 }], model, { w: 1440, h: 900 })[0]!;
    const again = layoutLabels([{ id: 'a', ax: 640, ay: 430, w: 120, h: 30, prev: { x: first.x, y: first.y, side: first.side, scale: first.scale } }], model, { w: 1440, h: 900 })[0]!;
    expect(again.x).toBe(first.x);
    expect(again.y).toBe(first.y);
  });

  it('широкий дрон на крупном плане: выноски рядами сверху/снизу, правый нижний угол (кнопка) свободен', () => {
    const vw = 1440;
    const vh = 900;
    const drone = { left: 80, top: 300, right: 1360, bottom: 660 };
    const button = { left: vw * 0.62, top: vh - 112, right: vw, bottom: vh };
    const header = { left: 0, top: 0, right: vw, bottom: 72 };
    const anchors = [[300, 420], [500, 480], [720, 470], [940, 450], [1150, 430], [720, 620]];
    const out = layoutLabels(anchors.map(([x, y], i) => ({ id: String(i), ax: x!, ay: y!, w: 204, h: 64 })), drone, { w: vw, h: vh }, { obstacles: [header, button], gap: 14, scales: [1] });
    expect(layoutValid(out, drone, { w: vw, h: vh }, [header, button])).toBe(true);
    expect(out.filter((o) => o.visible).length).toBeGreaterThanOrEqual(5);
    for (const o of out.filter((x) => x.visible)) expect(['top', 'bottom']).toContain(o.side);
  });
});

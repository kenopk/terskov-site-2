import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CURVES, M } from '../src/client/motion/eases.ts';
import { SECTION_IDS } from '../src/content/schema.ts';
import { SECTION_LAYOUT, flowDir } from '../src/shared/layout.ts';

const tokens = JSON.parse(readFileSync(new URL('../motion-tokens.json', import.meta.url), 'utf8'));

describe('кривые и числа движения совпадают с motion-tokens.json', () => {
  it('каждая кривая — тот же gsapPath', () => {
    for (const [name, path] of Object.entries(CURVES)) expect(path, name).toBe(tokens.curves[name].gsapPath);
  });

  it('поток текста, прелоадер, Lenis', () => {
    expect(M.flow).toBe(tokens.durations.flow.value);
    expect(M.words.each).toBe(tokens.text.flowIn.stagger.each);
    expect(M.words.max).toBe(tokens.text.flowIn.stagger.maxTotal);
    expect(M.lines.each).toBe(tokens.text.paragraphFlow.stagger.each);
    expect(M.items.each).toBe(tokens.blocks.itemFlow.stagger.each);
    expect(M.rows.max).toBe(tokens.projects.rowFlow.stagger.maxTotal);
    expect(M.preloader.minVisible).toBe(tokens.preloader.minVisible.value);
    expect(M.preloader.maxUntilHandover).toBe(tokens.preloader.maxUntilHandover.value);
    expect(M.preloader.charInterval).toBe(tokens.preloader.typing.charInterval);
    expect(M.lenis.lerp).toBe(tokens.lenis.lerp);
    expect(M.lang.swapAt).toBe(tokens.langSwitch.swapAt.value);
  });
});

describe('раскладка секций (R9)', () => {
  it('у каждой секции есть сторона текста и дрона, стороны чередуются', () => {
    for (const id of SECTION_IDS) expect(SECTION_LAYOUT[id]).toBeTruthy();
    expect(SECTION_LAYOUT.fact70.droneX).toBe(1);
    expect(SECTION_LAYOUT.skills.droneX).toBe(0); // R45: дрон в центре орбит навыков
  });

  it('направление потока = направление перелёта дрона', () => {
    const order = [...SECTION_IDS];
    expect(flowDir(order, 'hero')).toBe(1);
    expect(flowDir(order, 'fact70')).toBe(1); // центр → справа
    expect(flowDir(order, 'skills')).toBe(-1); // справа → центр
    expect(flowDir(order, 'experience')).toBe(1);
    expect(flowDir(order, 'contacts')).toBe(1); // слева → центр
  });
});

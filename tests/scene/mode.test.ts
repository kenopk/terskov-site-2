// @vitest-environment happy-dom
/**
 * Выбор режима сцены и прозрачный отказ (R31): каждое условие отказа имитируется по отдельности,
 * проверяется режим, причина, качество, кнопка «Включить анимацию», window.__scene, console.warn и плашка.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { decideMode, type ModeEnv } from '../../src/scene/core/mode.ts';
import type { SceneContext } from '../../src/client/scene-contract.ts';
import { mount } from '../../src/scene/index.ts';
import { probeWebGL2, StatusBoard, type SceneStatus } from '../../src/scene/status.ts';

const desk: ModeEnv = { webgl: { ok: true }, reducedMotion: false, width: 1920, pointerFine: true, deviceMemory: 8, cores: 8, force: null, override: null };

describe('decideMode: условия', () => {
  const cases: Array<[string, Partial<ModeEnv>, { mode: string; reason: string; quality?: string; canEnableMotion?: boolean; profile?: string }]> = [
    ['десктоп с WebGL2', {}, { mode: 'full', reason: 'ok', quality: 'high' }],
    ['нет WebGL2 (API нет)', { webgl: { ok: false, details: 'no-api' } }, { mode: 'static', reason: 'no-webgl2' }],
    ['нет WebGL2 даже с ?scene=full', { webgl: { ok: false }, force: 'full' }, { mode: 'static', reason: 'no-webgl2' }],
    ['reduced motion (Windows: «Эффекты анимации» выкл.)', { reducedMotion: true }, { mode: 'static', reason: 'reduced-motion', canEnableMotion: true }],
    ['reduced motion + «Включить анимацию»', { reducedMotion: true, override: 'on' }, { mode: 'full', reason: 'user-on' }],
    ['посетитель выключил анимацию', { override: 'off' }, { mode: 'static', reason: 'user-off', canEnableMotion: false }],
    ['?scene=static', { force: 'static' }, { mode: 'static', reason: 'forced-static' }],
    ['?scene=full при reduced motion', { reducedMotion: true, force: 'full' }, { mode: 'full', reason: 'forced-full' }],
    ['телефон — полная, профиль lite (R40)', { width: 390, pointerFine: false }, { mode: 'full', reason: 'ok', profile: 'lite' }],
    ['планшет 834 в портрете — полная, lite', { width: 834, pointerFine: false, deviceMemory: 4, cores: 8 }, { mode: 'full', reason: 'ok', profile: 'lite' }],
    ['узкое окно с мышью 800 px — полная, lite', { width: 800, pointerFine: true }, { mode: 'full', reason: 'ok', profile: 'lite' }],
    ['десктоп — профиль desktop', {}, { mode: 'full', reason: 'ok', profile: 'desktop' }],
    ['телефон с reduced motion — статичный с кнопкой', { width: 390, pointerFine: false, reducedMotion: true }, { mode: 'static', reason: 'reduced-motion', canEnableMotion: true }],
    ['телефон без WebGL2 — статичный', { width: 390, pointerFine: false, webgl: { ok: false } }, { mode: 'static', reason: 'no-webgl2' }],
    ['узкое окно с мышью 900 px — полная', { width: 960, pointerFine: true }, { mode: 'full', reason: 'ok' }],
    ['слабый ноутбук (4 ГБ, 2 ядра) — полная, low', { deviceMemory: 4, cores: 2 }, { mode: 'full', reason: 'ok', quality: 'low' }],
    ['WebGL с performance caveat — полная, low', { webgl: { ok: true, caveat: true } }, { mode: 'full', reason: 'ok', quality: 'low' }],
    ['слабый планшет — полная, low, lite (статичный — только по fps)', { pointerFine: false, width: 1180, deviceMemory: 2 }, { mode: 'full', reason: 'ok', quality: 'low', profile: 'lite' }],
    ['обычный планшет — полная', { pointerFine: false, width: 1180, deviceMemory: 4, cores: 8 }, { mode: 'full', reason: 'ok', quality: 'low' }],
  ];
  for (const [name, env, want] of cases) {
    it(name, () => {
      const d = decideMode({ ...desk, ...env });
      expect(d.mode).toBe(want.mode);
      expect(d.reason).toBe(want.reason);
      if (want.quality) expect(d.quality).toBe(want.quality);
      if (want.canEnableMotion != null) expect(d.canEnableMotion).toBe(want.canEnableMotion);
      if (want.profile) expect(d.profile).toBe(want.profile);
      expect(d.details.length).toBeGreaterThan(3);
    });
  }
});

describe('прозрачный отказ: window.__scene, консоль, плашка', () => {
  afterEach(() => {
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });
  const win = () => (globalThis as unknown as { __scene?: SceneStatus }).__scene!;

  it('статус и причина пишутся в window.__scene и в console.warn', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const b = new StatusBoard();
    b.set('static', 'reduced-motion', 'prefers-reduced-motion');
    expect(win().status).toBe('static');
    expect(win().reason).toBe('reduced-motion');
    expect(win().events.at(-1)?.details).toBe('prefers-reduced-motion');
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('reduced-motion'));
    b.set('failed', 'model', 'HTTP 404');
    expect(warn).toHaveBeenLastCalledWith(expect.stringContaining('HTTP 404'));
    b.destroy();
  });

  it('три нажатия D подряд показывают плашку с причиной, ещё три — прячут', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const b = new StatusBoard();
    b.set('failed', 'shader', 'ERROR: 0:12');
    const press = (key: string) => window.dispatchEvent(new KeyboardEvent('keydown', { key }));
    press('d');
    press('d');
    expect(document.querySelector('[data-scene-status]')).toBeNull();
    press('D');
    const plate = document.querySelector<HTMLElement>('[data-scene-status]');
    expect(plate).not.toBeNull();
    expect(plate!.textContent).toContain('shader');
    expect(plate!.textContent).toContain('ERROR: 0:12');
    press('d');
    press('d');
    press('d');
    expect(document.querySelector('[data-scene-status]')).toBeNull();
    b.destroy();
  });

  it('нажатия D в поле ввода не считаются', () => {
    const b = new StatusBoard();
    const input = document.createElement('input');
    document.body.appendChild(input);
    for (let i = 0; i < 3; i++) input.dispatchEvent(new KeyboardEvent('keydown', { key: 'd', bubbles: true }));
    expect(b.plateVisible).toBe(false);
    b.destroy();
  });

  it('probeWebGL2 без WebGL (как в Node/happy-dom) — понятная причина, без исключения', () => {
    const p = probeWebGL2();
    expect(p.ok).toBe(false);
    expect(p.details).toMatch(/no-api|context-null|exception/);
  });
});

describe('mount: статичный режим отчитывается странице и в window.__scene', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });
  const fakeCtx = (motion: Partial<SceneContext['motion']>) => {
    const log = { events: [] as string[], states: [] as string[], exhibits: [] as string[] };
    const ctx = {
      motion: { reduced: false, systemReduced: false, finePointer: true, firstVisit: true, openedAtTop: true, ...motion },
      showcase: { items: [{ slug: 'ter-1' }, { slug: 'bsync-firmware' }] },
      report: {
        event: (n: string) => log.events.push(n),
        state: (s: string) => log.states.push(s),
        exhibit: (slug: string, s: string) => log.exhibits.push(`${slug}:${s}`),
        progress: () => {},
        firstFrame: () => {},
      },
    } as unknown as SceneContext;
    return { ctx, log };
  };
  const withWebGL2 = () => {
    vi.stubGlobal('WebGL2RenderingContext', class {});
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation((() => ({ getExtension: () => null })) as never);
  };

  it('Windows «Эффекты анимации» выкл. → reduced-motion, кнопка доступна, запасные кадры витрины', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    withWebGL2();
    const { ctx, log } = fakeCtx({ reduced: true, systemReduced: true });
    const api = await mount(ctx);
    expect(api).toBeUndefined();
    const s = (globalThis as unknown as { __scene: SceneStatus }).__scene;
    expect(s.status).toBe('static');
    expect(s.reason).toBe('reduced-motion');
    expect(log.events).toEqual(['reduced_motion']);
    expect(log.states).toEqual(['failed']);
    expect(log.exhibits).toEqual(['ter-1:failed', 'bsync-firmware:failed']);
  });

  it('нет WebGL2 в песочнице → no-webgl2 с подробностью', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { ctx, log } = fakeCtx({});
    await mount(ctx);
    const s = (globalThis as unknown as { __scene: SceneStatus }).__scene;
    expect(s.reason).toBe('no-webgl2');
    expect(s.details).toMatch(/WebGL2/);
    expect(log.events).toEqual(['webgl_fail']);
  });

  it('посетитель выключил анимацию (без системной настройки) → user-off', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    withWebGL2();
    const { ctx } = fakeCtx({ reduced: true, systemReduced: false });
    await mount(ctx);
    expect((globalThis as unknown as { __scene: SceneStatus }).__scene.reason).toBe('user-off');
  });
});

/**
 * Рендерер окна «Вид А»: холст живёт внутри [data-scene-view] и равен его прямоугольнику (CSS 100 %, буфер —
 * размер окна × DPR-ступень). Viewport и scissor — ровно под окно: ничего не рисуется вне него (О3).
 * Порядок кадра: мир (небо → земля → облака) → ближний проход (дрон, модель, тень) → туман облаков → огни дрона.
 * Ошибки шейдеров и потеря контекста → onFail (контроллер переводит страницу в статичный режим).
 */
import { ACESFilmicToneMapping, PMREMGenerator, SRGBColorSpace, type WebGLRenderTarget, WebGLRenderer } from 'three';
import type { ViewPalette } from '../core/sky-mode.ts';
import { LIGHTS_LAYER, type ViewPose, ViewWorld } from './view-world.ts';

export interface ViewStageOpts {
  /** окно [data-scene-view]: холст кладётся в него */
  host: HTMLElement;
  lite: boolean;
  onFail(reason: string): void;
}

/** То, что нужно контроллеру от рендерера (в тестах — заглушка с настоящим ViewWorld). */
export interface ViewStageLike {
  readonly canvas: HTMLCanvasElement;
  readonly world: ViewWorld;
  readonly isFailed: boolean;
  /** размер буфера в CSS px и DPR-ступень; возвращает фактический viewport (px буфера) */
  setSize(w: number, h: number, dpr: number): void;
  readonly viewport: { x: number; y: number; w: number; h: number };
  setPalette(p: ViewPalette, now: number): void;
  precompile(): void;
  render(pose: ViewPose): void;
  destroy(): void;
}

export class ViewStage implements ViewStageLike {
  readonly canvas: HTMLCanvasElement;
  readonly renderer: WebGLRenderer;
  readonly world: ViewWorld;
  readonly viewport = { x: 0, y: 0, w: 1, h: 1 };
  private readonly pmrem: PMREMGenerator;
  private env: WebGLRenderTarget | null = null;
  private envAt = -Infinity;
  private envKey = '';
  private failed = false;
  private readonly onFail: (r: string) => void;

  constructor(o: ViewStageOpts) {
    this.onFail = o.onFail;
    this.canvas = document.createElement('canvas');
    this.canvas.setAttribute('aria-hidden', 'true');
    this.canvas.dataset.sceneCanvas = '';
    Object.assign(this.canvas.style, {
      position: 'absolute', left: '0', top: '0', width: '100%', height: '100%', display: 'block',
      opacity: '0', transition: 'opacity 0.4s linear', pointerEvents: 'none',
    });
    this.renderer = new WebGLRenderer({ canvas: this.canvas, antialias: true, alpha: false, powerPreference: 'high-performance', stencil: false });
    this.renderer.debug.onShaderError = (gl, _p, vs, fs) => {
      const log = (s: WebGLShader) => gl.getShaderInfoLog(s) ?? '';
      this.fail(`shader: ${log(vs)} ${log(fs)}`.trim());
    };
    this.renderer.outputColorSpace = SRGBColorSpace;
    this.renderer.toneMapping = ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.autoClear = false;
    this.canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this.fail('context lost');
    });
    if (getComputedStyle(o.host).position === 'static') o.host.style.position = 'relative';
    o.host.prepend(this.canvas);
    this.world = new ViewWorld({ lite: o.lite });
    this.pmrem = new PMREMGenerator(this.renderer);
  }

  get isFailed(): boolean {
    return this.failed;
  }

  private fail(reason: string): void {
    if (this.failed) return;
    this.failed = true;
    console.warn('scene: окно «Вид А» — ошибка WebGL, запасной режим.', reason);
    this.onFail(reason);
  }

  setSize(w: number, h: number, dpr: number): void {
    const W = Math.max(1, Math.round(w));
    const H = Math.max(1, Math.round(h));
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(W, H, false);
    this.viewport.w = W;
    this.viewport.h = H;
    // viewport/scissor в CSS px (three умножает на pixelRatio): ровно окно
    this.renderer.setViewport(0, 0, W, H);
    this.renderer.setScissor(0, 0, W, H);
    this.renderer.setScissorTest(true);
  }

  setPalette(p: ViewPalette, now: number): void {
    this.world.setPalette(p);
    this.renderer.toneMappingExposure = p.exposure;
    // окружение для PBR — не чаще раза в 0,5 с (переход палитры длится 1–20 с)
    const key = [p.zenith, p.horizon, p.sunColor].map((c) => c.map((x) => Math.round(x * 30)).join(',')).join('|');
    if (key === this.envKey || now - this.envAt < 0.5) return;
    this.envKey = key;
    this.envAt = now;
    try {
      const rt = this.pmrem.fromScene(this.world.envScene, 0, 0.1, 100);
      this.env?.dispose();
      this.env = rt;
      this.world.nearScene.environment = rt.texture;
      this.world.nearScene.environmentIntensity = 0.6;
    } catch (e) {
      this.fail(String(e));
    }
  }

  precompile(): void {
    try {
      const w = this.world;
      this.renderer.compile(w.worldScene, w.worldCam);
      this.renderer.compile(w.nearScene, w.nearCam);
      this.renderer.compile(w.mistScene, w.worldCam);
    } catch (e) {
      this.fail(String(e));
    }
  }

  render(pose: ViewPose): void {
    if (this.failed) return;
    try {
      const w = this.world;
      const r = this.renderer;
      w.apply(pose);
      r.setScissorTest(true);
      r.clear(true, true, false);
      r.render(w.worldScene, w.worldCam);
      r.clearDepth();
      w.nearCam.layers.set(0);
      r.render(w.nearScene, w.nearCam);
      if (pose.mist > 0.003) r.render(w.mistScene, w.worldCam);
      if (w.lightsLevel > 0.05 && w.drone.root.visible) {
        w.nearCam.layers.set(LIGHTS_LAYER);
        r.render(w.nearScene, w.nearCam);
        w.nearCam.layers.set(0);
      }
    } catch (e) {
      this.fail(String(e));
    }
  }

  destroy(): void {
    this.env?.dispose();
    this.pmrem.dispose();
    this.world.dispose();
    this.renderer.dispose();
    this.canvas.remove();
  }
}

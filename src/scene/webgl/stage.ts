/**
 * WebGL-сцена: рендерер, камера, свет под небо, PMREM-окружение, проход неба, дрон.
 * Ошибки компиляции шейдеров и потеря контекста → onFail (контроллер переводит страницу в запасной режим).
 */
import {
  ACESFilmicToneMapping,
  Color,
  DirectionalLight,
  HemisphereLight,
  PerspectiveCamera,
  PMREMGenerator,
  Quaternion,
  Scene,
  SRGBColorSpace,
  Vector3,
  WebGLRenderer,
  type WebGLRenderTarget,
} from 'three';
import { SkyPass } from './sky-pass.ts';
import { DroneRig } from './drone.ts';
import type { SkyUniforms } from '../sky/sky-model.ts';
import { SKY_GEOMETRY } from '../sky/presets.ts';
import { cloudShadow, type SkyBasis } from '../core/cloud-shadow.ts';
import { FX_ENV_GAP, FX_STEPS, LITE } from '../core/quality.ts';

export interface StageOpts {
  host: HTMLElement;
  dprMax: number;
  vfovDeg: number;
  /** false — фон страницы фото (background.mode: image): холст прозрачный, неба нет, только дрон */
  skyEnabled: boolean;
  /** R40: облегчённый профиль (телефон/планшет): pixelRatio ≤ 1,5, цель неба ≤ 640 px, меньше шагов марша облаков */
  lite?: boolean;
  onFail(reason: string): void;
}

/** Дополнительный проход поверх основной сцены (витрина проектов: своя сцена, камера и свет). */
export interface OverlayPass {
  scene: Scene;
  camera: PerspectiveCamera;
  active(): boolean;
}

const X = new Vector3(1, 0, 0);
const Y = new Vector3(0, 1, 0);
const Z = new Vector3(0, 0, 1);

export class Stage {
  readonly renderer: WebGLRenderer;
  readonly canvas: HTMLCanvasElement;
  readonly camera: PerspectiveCamera;
  readonly scene = new Scene();
  readonly sky = new SkyPass();
  readonly drone = new DroneRig();
  private readonly sun = new DirectionalLight(0xffffff, 2.5);
  private readonly fill = new DirectionalLight(0xffffff, 0.6);
  private readonly hemi = new HemisphereLight(0xffffff, 0xffffff, 0.6);
  private readonly pmrem: PMREMGenerator;
  private env: WebGLRenderTarget | null = null;
  private envKey = '';
  private envAt = -Infinity;
  private failed = false;
  private readonly onFail: (r: string) => void;
  private readonly skyEnabled: boolean;
  dpr: number;
  readonly dprMax: number;
  /** доля разрешения холста для неба (QualityGovernor) */
  skyScale = 0.5;
  /** небо пересчитывается раз в N кадров */
  skyEvery = 1;
  /** Ф1: уровень эффектов (QualityState.fx): 0 — полные, 1 — облегчённые, 2 — минимальные */
  fx = 0;
  private baseSteps = 0;
  private envGap = 0.4;
  private frameNo = 0;
  readonly overlays: OverlayPass[] = [];
  width = 1;
  height = 1;
  readonly lite: boolean;
  /** базис лучей неба последнего кадра (R42: тень дрона на облаках) */
  private basis: SkyBasis | null = null;
  private skyAlt = 1;

  constructor(o: StageOpts) {
    this.onFail = o.onFail;
    this.skyEnabled = o.skyEnabled;
    this.canvas = document.createElement('canvas');
    this.canvas.setAttribute('aria-hidden', 'true');
    Object.assign(this.canvas.style, { display: 'block', width: '100%', height: '100%', opacity: '0', transition: 'opacity 0.6s cubic-bezier(0.3, 0.1, 0.35, 1)' });
    // WebGLRenderer в three r163+ требует WebGL2; без него конструктор бросает исключение → запасной режим
    this.renderer = new WebGLRenderer({ canvas: this.canvas, antialias: true, alpha: !o.skyEnabled, premultipliedAlpha: true, powerPreference: 'high-performance', stencil: false });
    this.renderer.debug.onShaderError = (_gl, _program, vs, fs) => {
      const log = (s: WebGLShader) => _gl.getShaderInfoLog(s) ?? '';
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
    this.lite = Boolean(o.lite);
    this.dprMax = this.lite ? Math.min(o.dprMax, LITE.dprMax) : o.dprMax;
    this.dpr = Math.min(window.devicePixelRatio || 1, this.dprMax);
    this.skyScale = this.lite ? LITE.sky : this.dpr > 1.25 ? 0.4 : 0.5;
    if (this.lite) {
      this.sky.maxW = 640;
      this.sky.setSteps(LITE.cloudSteps);
    }
    this.baseSteps = this.sky.steps;
    o.host.appendChild(this.canvas);

    this.camera = new PerspectiveCamera(o.vfovDeg, 1, 0.05, 200);
    this.camera.position.set(0, 0, 5);
    this.pmrem = new PMREMGenerator(this.renderer);
    this.scene.add(this.drone.root, this.sun, this.sun.target, this.fill, this.fill.target, this.hemi);
    this.drone.root.visible = false;
  }

  get isFailed(): boolean {
    return this.failed;
  }

  fail(reason: string): void {
    if (this.failed) return;
    this.failed = true;
    console.warn('scene: WebGL недоступен или ошибка шейдера — запасной режим.', reason);
    this.onFail(reason);
  }

  /** Скомпилировать все программы заранее: ошибка — сразу, а не посреди подлёта. */
  precompile(): void {
    try {
      this.renderer.compile(this.scene, this.camera);
      for (const p of this.overlays) this.renderer.compile(p.scene, p.camera);
      if (this.skyEnabled) {
        this.sky.render(this.renderer);
        // дымка: скомпилировать программу заранее (иначе — перекомпиляция посреди прокрутки)
        const h = this.sky.haze;
        this.sky.haze = 1;
        this.sky.renderHaze(this.renderer, this.width / this.height);
        this.sky.haze = h;
      }
      if (this.lastSky) this.updateEnv(this.lastSky, 0, true);
    } catch (e) {
      this.fail(String(e));
    }
  }

  resize(w: number, h: number, dpr = this.dpr): void {
    this.width = Math.max(1, w);
    this.height = Math.max(1, h);
    this.dpr = dpr;
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(this.width, this.height, false);
    this.camera.aspect = this.width / this.height;
    this.camera.updateProjectionMatrix();
    this.sky.scale = this.skyScale;
    this.sky.setSize(this.width * dpr, this.height * dpr);
    for (const p of this.overlays) {
      p.camera.aspect = this.width / this.height;
      p.camera.updateProjectionMatrix();
    }
  }

  /**
   * Новое качество от QualityGovernor. dpr < 1 — render scale (Ф1): буфер холста меньше окна, CSS растягивает
   * его на 100 % (setSize без updateStyle). fx — облегчение неба и эффектов (см. QualityState.fx).
   */
  setQuality(q: { dpr: number; skyScale: number; skyEvery: number; fx?: number }): void {
    this.skyScale = q.skyScale;
    this.skyEvery = Math.max(1, q.skyEvery);
    const fx = Math.max(0, Math.min(2, Math.round(q.fx ?? 0)));
    this.fx = fx;
    this.sky.maxW = this.lite || fx >= 1 ? 640 : 960;
    this.sky.setSteps(fx === 0 ? this.baseSteps : Math.min(this.baseSteps, FX_STEPS[fx as 1 | 2]));
    this.envGap = FX_ENV_GAP[fx as 0 | 1 | 2];
    this.resize(this.width, this.height, q.dpr);
  }

  private lastSky: SkyUniforms | null = null;

  /** Небо и свет на дрон по текущему пресету. */
  setSky(s: SkyUniforms, now: number): void {
    this.lastSky = s;
    this.sky.setSky(s);
    const dir = new Vector3(s.sunDir[0], s.sunDir[1], s.sunDir[2]);
    // солнце низко: свет на дрон держим не ниже 12° (иначе низ корпуса «проваливается»)
    const lightDir = dir.clone();
    lightDir.y = Math.max(lightDir.y, 0.21);
    this.sun.position.copy(lightDir.normalize().multiplyScalar(10));
    const warm = new Color().setRGB(s.sunDisc[0], s.sunDisc[1], s.sunDisc[2]).lerp(new Color().setRGB(s.sunGlow[0], s.sunGlow[1], s.sunGlow[2]), 0.35);
    this.sun.color.copy(warm);
    this.sun.intensity = s.droneSun;
    // заполняющий спереди-слева со стороны зрителя: читается форма корпуса при контровом солнце
    this.fill.position.set(-4, 3, 8);
    this.fill.color.setRGB(s.sky[0], s.sky[1], s.sky[2]).lerp(new Color(1, 1, 1), 0.6);
    this.fill.intensity = 0.9 * s.droneAmbient;
    this.hemi.color.setRGB(s.sky[0], s.sky[1], s.sky[2]);
    // рефлекс от моря облаков снизу
    this.hemi.groundColor.setRGB(s.cloudLit[0], s.cloudLit[1], s.cloudLit[2]);
    this.hemi.intensity = 0.55 * s.droneAmbient;
    this.scene.environmentIntensity = 0.75 * s.droneAmbient;
    this.updateEnv(s, now, false);
  }

  /** PMREM из сцены окружения; пересобирается, когда небо заметно изменилось (не чаще раза в 0,4 с; fx 2 — в 2 с). */
  private updateEnv(s: SkyUniforms, now: number, force: boolean): void {
    const key = [s.sky, s.horizon, s.cloudLit, s.sunGlow].map((c) => c.map((x) => Math.round(x * 40)).join(',')).join('|') + `|${Math.round(s.sunDir[1] * 40)}`;
    if (!force && (key === this.envKey || now - this.envAt < this.envGap)) return;
    this.envKey = key;
    this.envAt = now;
    const rt = this.pmrem.fromScene(this.sky.envScene, 0.02, 0.1, 100);
    this.env?.dispose();
    this.env = rt;
    this.scene.environment = rt.texture;
  }

  /**
   * Базис лучей неба из ориентации камеры (наклон вверх, горизонт ниже центра) + «мир» (R33):
   * разворот взгляда yawDeg (минус — к солнцу) и крен rollDeg на виражах.
   */
  updateSkyBasis(extraPitchDeg = 0, yawDeg = 0, rollDeg = 0): void {
    // yawDeg: минус — взгляд к солнцу (влево); поворот вокруг +Y на +θ уводит взгляд влево, отсюда знак
    const world = new Quaternion().setFromAxisAngle(Y, (-yawDeg * Math.PI) / 180);
    const q = world.multiply(this.camera.quaternion.clone())
      .multiply(new Quaternion().setFromAxisAngle(Z, (rollDeg * Math.PI) / 180))
      .multiply(new Quaternion().setFromAxisAngle(X, ((SKY_GEOMETRY.pitchUpDeg + extraPitchDeg) * Math.PI) / 180));
    const right = new Vector3(1, 0, 0).applyQuaternion(q);
    const up = new Vector3(0, 1, 0).applyQuaternion(q);
    const fwd = new Vector3(0, 0, -1).applyQuaternion(q);
    const tanY = Math.tan((this.camera.fov * Math.PI) / 360);
    this.sky.setBasis(right, up, fwd, tanY * this.camera.aspect, tanY);
    this.basis = { right: right.toArray() as SkyBasis['right'], up: up.toArray() as SkyBasis['up'], fwd: fwd.toArray() as SkyBasis['fwd'], tanX: tanY * this.camera.aspect, tanY };
  }

  /** Высота над облаками (uAlt): и шейдеру неба, и расчёту тени. */
  setAltitude(alt: number): void {
    this.skyAlt = alt;
    this.sky.setAltitude(alt);
  }

  /**
   * R42: тень дрона на облаках по его экранному габариту (px). null или k = 0 — тени нет.
   * Вызывать после updateSkyBasis в том же кадре.
   */
  setDroneShadow(rect: { left: number; top: number; right: number; bottom: number } | null, k: number): void {
    const out = rect && k > 0.004 && this.basis
      ? cloudShadow({ basis: this.basis, W: this.width, H: this.height, rect, slabTop: SKY_GEOMETRY.slabTop * Math.max(0.3, Math.min(1.5, this.skyAlt)), k })
      : null;
    if (out) this.sky.setShadow(out.x, out.z, out.r, out.rz, out.k);
    else this.sky.setShadow(0, 0, 1, 1, 0);
  }

  render(): void {
    if (this.failed) return;
    try {
      this.frameNo++;
      if (this.skyEnabled) {
        this.sky.render(this.renderer, this.frameNo % this.skyEvery === 0);
        this.renderer.clearDepth();
      } else this.renderer.clear(true, true, false);
      this.renderer.render(this.scene, this.camera);
      for (const p of this.overlays) {
        if (!p.active()) continue;
        this.renderer.clearDepth();
        this.renderer.render(p.scene, p.camera);
      }
      if (this.skyEnabled) this.sky.renderHaze(this.renderer, this.width / this.height);
    } catch (e) {
      this.fail(String(e));
    }
  }

  /** Экранные координаты (px CSS) мировой точки. */
  project(p: Vector3, out: { x: number; y: number }): { x: number; y: number } {
    const v = p.clone().project(this.camera);
    out.x = (v.x * 0.5 + 0.5) * this.width;
    out.y = (-v.y * 0.5 + 0.5) * this.height;
    return out;
  }

  destroy(): void {
    this.env?.dispose();
    this.pmrem.dispose();
    this.sky.dispose();
    this.renderer.dispose();
    this.canvas.remove();
  }
}

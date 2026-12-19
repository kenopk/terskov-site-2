/**
 * Проход неба: шейдер рисуется в цель пониженного разрешения (дёшево: облака мягкие) и
 * растягивается на экран билинейно. Плюс сцена окружения для PMREM (свет и отражения дрона).
 */
import {
  BackSide,
  BufferAttribute,
  BufferGeometry,
  DataTexture,
  GLSL3,
  LinearFilter,
  Mesh,
  NoColorSpace,
  OrthographicCamera,
  RawShaderMaterial,
  RedFormat,
  NormalBlending,
  RepeatWrapping,
  Scene,
  SphereGeometry,
  UnsignedByteType,
  Vector2,
  Vector3,
  Vector4,
  WebGLRenderTarget,
  type WebGLRenderer,
  type IUniform,
} from 'three';
import { makeNoise, NOISE_SIZE } from '../sky/noise.ts';
import { SKY_GEOMETRY } from '../sky/presets.ts';
import { BLIT_FRAG, ENV_FRAG, ENV_VERT, HAZE_FRAG, SKY_FRAG, SKY_VERT, skyDefines } from '../sky/sky-shader.ts';
import type { SkyUniforms } from '../sky/sky-model.ts';

type U = Record<string, IUniform>;

function colorUniforms(): U {
  const v = () => ({ value: new Vector3() });
  return {
    uZenith: v(), uSky: v(), uHorizon: v(), uHorizonSun: v(), uSunGlow: v(), uSunDisc: v(),
    uCloudLit: v(), uCloudShade: v(), uCloudDeep: v(), uSunDir: v(),
    uSunIntensity: { value: 1 }, uCover: { value: 0.5 }, uCirrus: { value: 0.5 }, uStars: { value: 0 },
  };
}

function applyUniforms(u: U, s: SkyUniforms): void {
  const set = (k: string, c: [number, number, number]) => (u[k]!.value as Vector3).set(c[0], c[1], c[2]);
  set('uZenith', s.zenith); set('uSky', s.sky); set('uHorizon', s.horizon); set('uHorizonSun', s.horizonSun);
  set('uSunGlow', s.sunGlow); set('uSunDisc', s.sunDisc); set('uCloudLit', s.cloudLit); set('uCloudShade', s.cloudShade);
  set('uCloudDeep', s.cloudDeep); set('uSunDir', s.sunDir);
  u.uSunIntensity!.value = s.sunIntensity; u.uCover!.value = s.cover; u.uCirrus!.value = s.cirrus; u.uStars!.value = s.stars;
}

export class SkyPass {
  readonly noise: DataTexture;
  private rt: WebGLRenderTarget;
  private readonly skyMat: RawShaderMaterial;
  private readonly blitMat: RawShaderMaterial;
  private readonly quad: Mesh;
  private readonly scene = new Scene();
  private readonly cam = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  readonly envScene = new Scene();
  private readonly envMat: RawShaderMaterial;
  private readonly hazeMat: RawShaderMaterial;
  private readonly hazeScene = new Scene();
  /** сила дымки 0…1 (R33, проход сквозь облачную гряду) */
  haze = 0;
  readonly flow = new Vector2();
  /** доля разрешения холста для неба */
  scale = 0.5;
  /** наибольшая ширина цели неба, px (профиль lite — меньше) */
  maxW = 960;

  constructor() {
    this.noise = new DataTexture(makeNoise(), NOISE_SIZE, NOISE_SIZE, RedFormat, UnsignedByteType);
    this.noise.wrapS = this.noise.wrapT = RepeatWrapping;
    this.noise.minFilter = this.noise.magFilter = LinearFilter;
    this.noise.generateMipmaps = false;
    this.noise.colorSpace = NoColorSpace;
    this.noise.needsUpdate = true;

    const tri = new BufferGeometry();
    tri.setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    const defines = skyDefines();
    this.skyMat = new RawShaderMaterial({
      glslVersion: GLSL3,
      vertexShader: SKY_VERT,
      fragmentShader: `${defines}\n${SKY_FRAG}`,
      uniforms: {
        ...colorUniforms(),
        uNoise: { value: this.noise },
        uRight: { value: new Vector3(1, 0, 0) },
        uUp: { value: new Vector3(0, 1, 0) },
        uFwd: { value: new Vector3(0, 0, -1) },
        uTan: { value: new Vector2(0.5, 0.31) },
        uFlow: { value: this.flow },
        uAlt: { value: 1 },
        uSteps: { value: SKY_GEOMETRY.steps },
        uShadow: { value: new Vector4(0, 0, 1, 1) },
        uShadowK: { value: 0 },
      },
      depthTest: false,
      depthWrite: false,
    });
    this.blitMat = new RawShaderMaterial({
      glslVersion: GLSL3,
      vertexShader: SKY_VERT,
      fragmentShader: BLIT_FRAG,
      uniforms: { uTex: { value: null }, uTexel: { value: new Vector2(1 / 4, 1 / 4) }, uBlur: { value: 0 }, uDim: { value: 0 } },
      depthTest: false,
      depthWrite: false,
    });
    this.quad = new Mesh(tri, this.skyMat);
    this.quad.frustumCulled = false;
    this.scene.add(this.quad);
    this.rt = new WebGLRenderTarget(4, 4, { depthBuffer: false, type: UnsignedByteType, minFilter: LinearFilter, magFilter: LinearFilter });
    this.rt.texture.colorSpace = NoColorSpace;
    this.rt.texture.generateMipmaps = false;

    this.envMat = new RawShaderMaterial({
      glslVersion: GLSL3,
      vertexShader: ENV_VERT,
      fragmentShader: `${defines}\n${ENV_FRAG}`,
      uniforms: { ...colorUniforms(), uNoise: { value: this.noise } },
      side: BackSide,
      depthWrite: false,
    });
    const dome = new Mesh(new SphereGeometry(10, 48, 24), this.envMat);
    this.envScene.add(dome);

    this.hazeMat = new RawShaderMaterial({
      glslVersion: GLSL3,
      vertexShader: SKY_VERT,
      fragmentShader: HAZE_FRAG,
      uniforms: {
        uNoise: { value: this.noise },
        uHaze: { value: 0 },
        uT: { value: 0 },
        uColor: { value: new Vector3(0.95, 0.95, 0.97) },
        uShade: { value: new Vector3(0.7, 0.75, 0.88) },
        uAspect: { value: 1.6 },
      },
      transparent: true,
      blending: NormalBlending,
      depthTest: false,
      depthWrite: false,
    });
    const hq = new Mesh(tri, this.hazeMat);
    hq.frustumCulled = false;
    this.hazeScene.add(hq);
  }

  /** Высота над облаками (R33): 1 — как в hero, ~0,4 — у кромки облаков. */
  setAltitude(alt: number): void {
    this.skyMat.uniforms.uAlt!.value = Math.max(0.3, Math.min(1.5, alt));
  }

  /** R40: шагов марша облаков (профиль lite — меньше; униформа — без перекомпиляции). */
  setSteps(n: number): void {
    this.skyMat.uniforms.uSteps!.value = Math.max(6, Math.min(48, Math.round(n)));
  }

  get steps(): number {
    return this.skyMat.uniforms.uSteps!.value as number;
  }

  /** R42: тень дрона на облаках — центр (x, z) на плоскости верха облаков, радиусы по x и z, сила 0…1 (0 — выкл.). */
  setShadow(x: number, z: number, rx: number, rz: number, k: number): void {
    (this.skyMat.uniforms.uShadow!.value as Vector4).set(x, z, Math.max(1e-3, rx), Math.max(1e-3, rz));
    this.skyMat.uniforms.uShadowK!.value = Math.max(0, k);
  }

  /** Дымка: сила 0…1, время (клочья бегут), цвета sRGB 0…1. */
  setHaze(h: number, t: number, color: [number, number, number], shade: [number, number, number]): void {
    this.haze = h;
    const u = this.hazeMat.uniforms;
    u.uHaze!.value = h;
    u.uT!.value = t;
    (u.uColor!.value as Vector3).set(color[0], color[1], color[2]);
    (u.uShade!.value as Vector3).set(shade[0], shade[1], shade[2]);
  }

  /** Слой дымки поверх всего (после моделей витрины). */
  renderHaze(renderer: WebGLRenderer, aspect: number): void {
    if (this.haze < 0.003) return;
    this.hazeMat.uniforms.uAspect!.value = aspect;
    renderer.render(this.hazeScene, this.cam);
  }

  /** Все программы — для проверки компиляции заранее. */
  get materials(): RawShaderMaterial[] {
    return [this.skyMat, this.blitMat, this.envMat, this.hazeMat];
  }

  setSize(canvasW: number, canvasH: number): void {
    const maxW = this.maxW;
    let w = Math.max(2, Math.round(canvasW * this.scale));
    let h = Math.max(2, Math.round(canvasH * this.scale));
    if (w > maxW) {
      h = Math.round((h * maxW) / w);
      w = maxW;
    }
    this.rt.setSize(w, h);
    (this.blitMat.uniforms.uTexel!.value as Vector2).set(1 / w, 1 / h);
  }

  /** Витрина: размытие (тексели цели неба) и затемнение 0…1. */
  setMood(blur: number, dim: number): void {
    this.blitMat.uniforms.uBlur!.value = blur;
    this.blitMat.uniforms.uDim!.value = dim;
  }

  get size(): { w: number; h: number } {
    return { w: this.rt.width, h: this.rt.height };
  }

  setSky(s: SkyUniforms): void {
    applyUniforms(this.skyMat.uniforms, s);
    applyUniforms(this.envMat.uniforms, s);
  }

  /** Базис лучей: камера сцены, наклонённая вверх (горизонт ниже центра кадра). */
  setBasis(right: Vector3, up: Vector3, fwd: Vector3, tanX: number, tanY: number): void {
    const u = this.skyMat.uniforms;
    (u.uRight!.value as Vector3).copy(right);
    (u.uUp!.value as Vector3).copy(up);
    (u.uFwd!.value as Vector3).copy(fwd);
    (u.uTan!.value as Vector2).set(tanX, tanY);
  }

  /** update=false — только растяжка прошлого кадра неба (экономия на слабом GPU). */
  render(renderer: WebGLRenderer, update = true): void {
    if (update) {
      this.quad.material = this.skyMat;
      renderer.setRenderTarget(this.rt);
      renderer.render(this.scene, this.cam);
      renderer.setRenderTarget(null);
    }
    this.blitMat.uniforms.uTex!.value = this.rt.texture;
    this.quad.material = this.blitMat;
    renderer.render(this.scene, this.cam);
  }

  dispose(): void {
    this.rt.dispose();
    this.noise.dispose();
    this.skyMat.dispose();
    this.blitMat.dispose();
    this.envMat.dispose();
    this.hazeMat.dispose();
    this.quad.geometry.dispose();
  }
}

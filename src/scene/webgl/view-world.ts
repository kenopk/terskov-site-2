/**
 * Мир окна «Вид А» без рендерера (строится и в Node — tests/scene/view-world.test.ts): небо, земля с площадкой,
 * ярусы облаков, туман, дрон с огнями и тенью, модель проекта. Позы задаёт кадр ViewPose (view-controller.ts):
 * камера на (0, alt, 0) с наклоном и разворотом; дрон — в осях камеры (всегда в своей точке окна) или над «H»
 * при загрузке; модель проекта — в осях камеры, в своей области окна (core/flight.ts → modelRegion).
 *
 * Два прохода с разными near/far: мир (0,5…60 км) и ближний (дрон, модель; 0,05…500 м) — у земли с высоты 2 км
 * и у винтов дрона хватает точности глубины без логарифмического буфера.
 */
import {
  AdditiveBlending,
  BackSide,
  Box3,
  BufferAttribute,
  BufferGeometry,
  Color,
  DataTexture,
  DirectionalLight,
  Group,
  HemisphereLight,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  LinearFilter,
  LinearMipmapLinearFilter,
  type Material,
  Matrix4,
  Mesh,
  type MeshStandardMaterial,
  NormalBlending,
  type Object3D,
  PerspectiveCamera,
  PlaneGeometry,
  Points,
  Quaternion,
  RedFormat,
  RepeatWrapping,
  Scene,
  ShaderMaterial,
  SphereGeometry,
  SRGBColorSpace,
  UnsignedByteType,
  Vector3,
} from 'three';
import { cameraToWorld, CLOUDS, DRONE_SPAN_M, VIEW_VFOV, type ScreenRect } from '../core/flight.ts';
import { fbmTexture, rng } from '../core/noise-tex.ts';
import type { ViewPalette } from '../core/sky-mode.ts';
import { DEG, type V3 } from '../core/vec.ts';
import { DroneRig } from './drone.ts';
import { loadModel } from './load-model.ts';
import {
  CLOUD_FRAG,
  CLOUD_VERT,
  ENV_FRAG,
  ENV_VERT,
  FULLSCREEN_VERT,
  GROUND_FRAG,
  GROUND_VERT,
  LIGHTS_FRAG,
  LIGHTS_VERT,
  MIST_FRAG,
  SHADOW_FRAG,
  SHADOW_VERT,
  SKY_FRAG,
} from './view-shaders.ts';

/** Слой ближней сцены для огней дрона (второй проход — после тумана, огни видны в облаке). */
export const LIGHTS_LAYER = 1;

export interface DronePose {
  visible: boolean;
  /** центр дрона в осях камеры (м) — точка висения; на высоте загрузки она ровно над «H» (площадку ставит контроллер) */
  local: V3;
  /** доля подъёма с площадки 0…1: до взлёта дрон ниже точки висения на hoverM (стоит на «H») */
  lift: number;
  /** масштаб (0,4 в углу «Пет-проектов») — к нормированному размаху DRONE_SPAN_M */
  scale: number;
  /** рыскание относительно взгляда камеры, тангаж, крен (градусы) */
  yawDeg: number;
  pitchDeg: number;
  rollDeg: number;
  /** покачивание висения, м (по вертикали) */
  bob: number;
}

export interface ModelPose {
  slug: string;
  local: V3;
  /** радиус габаритной сферы модели в мире, м */
  radius: number;
  yawDeg: number;
  opacity: number;
}

export interface ViewPose {
  W: number;
  H: number;
  time: number;
  alt: number;
  pitchDeg: number;
  yawDeg: number;
  drone: DronePose;
  model: ModelPose | null;
  mist: number;
  /** сдвиг текстуры тумана (растёт с высотой — туман «проходит» мимо камеры) */
  flow: number;
  /** уровень эффектов (QualityState.fx): 1+ — два яруса облаков, 2 — без тени на площадке */
  fx: number;
}

type U = { value: unknown };
const Y_AXIS = new Vector3(0, 1, 0);
const lin = (c: [number, number, number]) => new Color().setRGB(c[0], c[1], c[2], SRGBColorSpace);

interface LoadedProject {
  root: Group;
  radius: number;
  mats: Material[];
}

export class ViewWorld {
  readonly worldScene = new Scene();
  readonly nearScene = new Scene();
  readonly mistScene = new Scene();
  readonly envScene = new Scene();
  readonly worldCam = new PerspectiveCamera(VIEW_VFOV, 1, 0.5, 60000);
  readonly nearCam = new PerspectiveCamera(VIEW_VFOV, 1, 0.05, 500);
  readonly drone = new DroneRig();
  readonly noise: DataTexture;
  /** центр площадки «H» в мире (x, z) — ставит контроллер при загрузке */
  readonly pad = { x: 0, z: -6.6 };
  /** высота висения над площадкой */
  hoverM = 1.2;

  private readonly skyMat: ShaderMaterial;
  private readonly groundMat: ShaderMaterial;
  private readonly cloudMats: ShaderMaterial[] = [];
  private readonly cloudMeshes: Mesh[] = [];
  private readonly mistMat: ShaderMaterial;
  private readonly lightsMat: ShaderMaterial;
  private readonly lights: Points;
  private readonly shadow: Mesh<PlaneGeometry, ShaderMaterial>;
  private readonly envMat: ShaderMaterial;
  private readonly sun = new DirectionalLight(0xffffff, 2.5);
  private readonly fill = new DirectionalLight(0xffffff, 0.8);
  private readonly rim = new DirectionalLight(0xffffff, 0);
  private readonly hemi = new HemisphereLight(0xffffff, 0x888888, 0.6);
  private readonly modelHolder = new Group();
  private readonly projects = new Map<string, LoadedProject>();
  private readonly pending = new Map<string, Promise<void>>();
  private shown: string | null = null;
  /** габарит дрона в осях корня при масштабе 1 (для рамки на экране) */
  private droneBox: Box3 | null = null;
  private droneNorm = 1;
  private sunDir = new Vector3(0, 0.4, -1).normalize();
  lightsLevel = 0;
  private readonly tmp = new Vector3();
  /** модель проекта: наклон верхом к зрителю 26° (плата не видна ребром) */
  private readonly qTilt = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), 26 * DEG);
  private readonly qSpin = new Quaternion();
  private readonly invVP = new Matrix4();

  constructor(opts: { lite?: boolean } = {}) {
    const n = 128;
    this.noise = new DataTexture(fbmTexture(n, 5, 4, 7), n, n, RedFormat, UnsignedByteType);
    this.noise.wrapS = this.noise.wrapT = RepeatWrapping;
    this.noise.magFilter = LinearFilter;
    this.noise.minFilter = LinearMipmapLinearFilter;
    this.noise.generateMipmaps = true;
    this.noise.needsUpdate = true;
    for (const c of [this.worldCam, this.nearCam]) c.rotation.order = 'YXZ';

    const tri = new BufferGeometry();
    tri.setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    const mistU = (): Record<string, U> => ({ uMist: { value: 0 }, uMistColor: { value: new Color(1, 1, 1) } });

    // небо — во весь экран, на дальней плоскости
    this.skyMat = new ShaderMaterial({
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: SKY_FRAG,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
      uniforms: {
        uInvVP: { value: this.invVP }, uCam: { value: new Vector3() }, uZenith: { value: new Color() }, uHorizon: { value: new Color() },
        uHaze: { value: new Color() }, uSunDir: { value: new Vector3(0, 0.4, -1) }, uSunColor: { value: new Color() }, uSunDisc: { value: 1 },
        uStars: { value: 0 }, ...mistU(),
      },
    });
    const sky = new Mesh(tri, this.skyMat);
    sky.frustumCulled = false;
    sky.renderOrder = -10;
    this.worldScene.add(sky);

    // земля: квадрат 80 км, площадка и поля — в шейдере
    this.groundMat = new ShaderMaterial({
      vertexShader: GROUND_VERT,
      fragmentShader: GROUND_FRAG,
      toneMapped: false,
      uniforms: {
        uNoise: { value: this.noise }, uCam: { value: new Vector3() }, uPad: { value: [0, -6.6] },
        uGrass: { value: new Color() }, uGrass2: { value: new Color() }, uF0: { value: new Color() }, uF1: { value: new Color() },
        uF2: { value: new Color() }, uF3: { value: new Color() }, uConcrete: { value: new Color() }, uAsphalt: { value: new Color() },
        uMarking: { value: new Color() }, uHaze: { value: new Color() }, uHazeDens: { value: 0.0001 }, uLights: { value: 0 }, ...mistU(),
      },
    });
    const gGeo = new PlaneGeometry(80000, 80000);
    gGeo.rotateX(-Math.PI / 2);
    const ground = new Mesh(gGeo, this.groundMat);
    ground.renderOrder = -5;
    ground.frustumCulled = false;
    this.worldScene.add(ground);

    // облака: ярусы плоских спрайтов в радиусе 9 км
    const layers = opts.lite ? CLOUDS.layersLite : CLOUDS.layers;
    const count = opts.lite ? 40 : 64;
    layers.forEach((y, li) => {
      const base = new PlaneGeometry(1, 1);
      base.rotateX(-Math.PI / 2);
      const geo = new InstancedBufferGeometry();
      geo.index = base.index;
      geo.setAttribute('position', base.getAttribute('position'));
      geo.setAttribute('uv', base.getAttribute('uv'));
      const r = rng(101 + li * 17);
      const off = new Float32Array(count * 3);
      const scl = new Float32Array(count * 2);
      const rot = new Float32Array(count);
      const seed = new Float32Array(count);
      for (let i = 0; i < count; i++) {
        const a = r() * Math.PI * 2;
        const d = Math.sqrt(r()) * 9000;
        off.set([Math.cos(a) * d, y + (r() - 0.5) * 50, Math.sin(a) * d], i * 3);
        const s = 420 + r() * 900;
        scl.set([s, s * (0.6 + r() * 0.5)], i * 2);
        rot[i] = r() * Math.PI;
        seed[i] = r();
      }
      geo.setAttribute('iOffset', new InstancedBufferAttribute(off, 3));
      geo.setAttribute('iScale', new InstancedBufferAttribute(scl, 2));
      geo.setAttribute('iRot', new InstancedBufferAttribute(rot, 1));
      geo.setAttribute('iSeed', new InstancedBufferAttribute(seed, 1));
      geo.instanceCount = count;
      const mat = new ShaderMaterial({
        vertexShader: CLOUD_VERT,
        fragmentShader: CLOUD_FRAG,
        transparent: true,
        depthWrite: false,
        toneMapped: false,
        uniforms: {
          uNoise: { value: this.noise }, uCam: { value: new Vector3() }, uLit: { value: new Color() }, uShade: { value: new Color() },
          uBase: { value: new Color() }, uHaze: { value: new Color() }, uHazeDens: { value: 0.0001 }, uCoverage: { value: 0.33 },
          uOpacity: { value: 0.95 }, ...mistU(),
        },
      });
      const m = new Mesh(geo, mat);
      m.frustumCulled = false;
      m.userData.y = y;
      this.cloudMats.push(mat);
      this.cloudMeshes.push(m);
      this.worldScene.add(m);
    });

    // туман внутри облачного слоя — поверх дрона (потолок 0,6 — дрон читаем)
    this.mistMat = new ShaderMaterial({
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: MIST_FRAG,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
      blending: NormalBlending,
      uniforms: { uNoise: { value: this.noise }, uMist: { value: 0 }, uFlow: { value: 0 }, uAspect: { value: 1 }, uColor: { value: new Color(1, 1, 1) } },
    });
    const mist = new Mesh(tri, this.mistMat);
    mist.frustumCulled = false;
    this.mistScene.add(mist);

    // ближняя сцена: свет, дрон, тень на площадке, огни, модель проекта
    this.nearScene.add(this.sun, this.sun.target, this.fill, this.fill.target, this.rim, this.rim.target, this.hemi, this.drone.root, this.modelHolder);
    this.drone.root.visible = false;
    this.shadow = new Mesh(
      new PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
      new ShaderMaterial({ vertexShader: SHADOW_VERT, fragmentShader: SHADOW_FRAG, transparent: true, depthWrite: false, uniforms: { uAlpha: { value: 0 } } }),
    );
    this.shadow.renderOrder = -1;
    this.shadow.visible = false;
    this.nearScene.add(this.shadow);
    this.lightsMat = new ShaderMaterial({
      vertexShader: LIGHTS_VERT,
      fragmentShader: LIGHTS_FRAG,
      transparent: true,
      depthWrite: false,
      toneMapped: false,
      blending: AdditiveBlending,
      uniforms: { uSize: { value: 4 }, uTime: { value: 0 }, uIntensity: { value: 0 } },
    });
    const lg = new BufferGeometry();
    lg.setAttribute('position', new BufferAttribute(new Float32Array(9), 3));
    lg.setAttribute('color', new BufferAttribute(new Float32Array([1, 0.08, 0.06, 0.1, 1, 0.3, 1, 1, 1]), 3));
    lg.setAttribute('pulse', new BufferAttribute(new Float32Array([0, 0, 1]), 1));
    this.lights = new Points(lg, this.lightsMat);
    this.lights.frustumCulled = false;
    this.lights.layers.set(LIGHTS_LAYER);
    this.lights.visible = false;
    this.drone.root.add(this.lights);

    this.envMat = new ShaderMaterial({
      vertexShader: ENV_VERT,
      fragmentShader: ENV_FRAG,
      side: BackSide,
      uniforms: { uZenith: { value: new Color() }, uHorizon: { value: new Color() }, uGround: { value: new Color() }, uSunDir: { value: new Vector3() }, uSunColor: { value: new Color() } },
    });
    this.envScene.add(new Mesh(new SphereGeometry(50, 32, 16), this.envMat));
  }

  // ---------------------------------------------------------------- загрузка

  /** Дрон: модель нормируется к размаху DRONE_SPAN_M; огни — на законцовках и хвосте. */
  async loadDrone(url: string, cfg: Parameters<DroneRig['load']>[1], accent: string, onProgress: (f: number, kb: number) => void): Promise<void> {
    await this.drone.load(url, cfg, accent, onProgress);
    const root = this.drone.root;
    root.position.set(0, 0, 0);
    root.rotation.set(0, 0, 0);
    root.scale.setScalar(1);
    root.updateMatrixWorld(true);
    const box = new Box3().setFromObject(this.drone.holder);
    this.droneBox = box;
    this.droneNorm = DRONE_SPAN_M / Math.max(1e-3, this.drone.span);
    const size = box.getSize(new Vector3());
    const mid = box.getCenter(new Vector3());
    const pos = this.lights.geometry.getAttribute('position') as BufferAttribute;
    // левая законцовка (+X модели) — красный, правая (−X) — зелёный, хвост (min z) — белый проблеск
    pos.setXYZ(0, box.max.x * 0.98, mid.y, mid.z);
    pos.setXYZ(1, box.min.x * 0.98, mid.y, mid.z);
    pos.setXYZ(2, mid.x, mid.y + size.y * 0.1, box.min.z);
    pos.needsUpdate = true;
  }

  get hasDrone(): boolean {
    return this.drone.hasModel;
  }

  /** Модель проекта: нормировка к единичному радиусу, «действие» (палец) спрятано, свечения ослаблены (R48). */
  loadProject(slug: string, url: string): Promise<void> {
    if (this.projects.has(slug)) return Promise.resolve();
    const p = this.pending.get(slug);
    if (p) return p;
    const job = loadModel(url).then(({ gltf }) => {
      const scene = gltf.scene;
      const mats: Material[] = [];
      const hide: Object3D[] = [];
      scene.traverse((o) => {
        const act = (o.userData as { action?: { hidden?: unknown; fitExclude?: unknown } }).action;
        if (act && (act.hidden === true || act.fitExclude === true)) hide.push(o);
        const m = (o as Mesh).material as Material | Material[] | undefined;
        if (!m) return;
        for (const mat of Array.isArray(m) ? m : [m]) {
          const s = mat as MeshStandardMaterial;
          if (s.emissiveIntensity != null && s.emissiveIntensity > 1) s.emissiveIntensity = 1;
          mats.push(mat);
        }
      });
      for (const o of hide) o.visible = false;
      scene.updateMatrixWorld(true);
      const box = new Box3();
      scene.traverse((o) => {
        if (!(o as Mesh).isMesh || !isShown(o)) return;
        box.expandByObject(o);
      });
      if (box.isEmpty()) box.setFromObject(scene);
      const c = box.getCenter(new Vector3());
      const r = Math.max(1e-3, box.getSize(new Vector3()).length() / 2);
      scene.position.sub(c);
      const root = new Group();
      root.add(scene);
      root.visible = false;
      this.modelHolder.add(root);
      this.projects.set(slug, { root, radius: r, mats });
      this.pending.delete(slug);
      // память: не больше трёх моделей (остальные снова разберутся из кэша байт load-model.ts)
      const keep = 3;
      if (this.projects.size > keep) {
        for (const k of this.projects.keys()) {
          if (this.projects.size <= keep) break;
          if (k !== slug && k !== this.shown) this.unloadProject(k);
        }
      }
    });
    this.pending.set(slug, job);
    job.catch(() => this.pending.delete(slug));
    return job;
  }

  hasProject(slug: string): boolean {
    return this.projects.has(slug);
  }

  private unloadProject(slug: string): void {
    const p = this.projects.get(slug);
    if (!p) return;
    p.root.removeFromParent();
    p.root.traverse((o) => {
      const m = o as Mesh;
      m.geometry?.dispose();
    });
    for (const m of p.mats) m.dispose();
    this.projects.delete(slug);
  }

  // ---------------------------------------------------------------- палитра

  setPalette(p: ViewPalette): void {
    const u = this.skyMat.uniforms as Record<string, U>;
    (u.uZenith!.value as Color).copy(lin(p.zenith));
    (u.uHorizon!.value as Color).copy(lin(p.horizon));
    (u.uHaze!.value as Color).copy(lin(p.haze));
    // светило: азимут от исходного взгляда (−Z), минус — влево
    const az = p.sunAzDeg * DEG;
    const el = p.sunElDeg * DEG;
    this.sunDir.set(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el)).normalize();
    (u.uSunDir!.value as Vector3).copy(this.sunDir);
    (u.uSunColor!.value as Color).copy(lin(p.sunColor));
    u.uSunDisc!.value = p.sunDisc;
    u.uStars!.value = p.stars;

    const g = this.groundMat.uniforms as Record<string, U>;
    const setC = (k: string, c: [number, number, number]) => (g[k]!.value as Color).copy(lin(c));
    setC('uGrass', p.grass);
    setC('uGrass2', p.grass2);
    p.fields.forEach((c, i) => setC(`uF${i}`, c));
    setC('uConcrete', p.concrete);
    setC('uAsphalt', p.asphalt);
    setC('uMarking', p.marking);
    setC('uHaze', p.haze);
    g.uHazeDens!.value = p.hazeDensity;
    g.uLights!.value = p.navLights > 0.6 ? (p.navLights - 0.6) / 0.4 : 0;

    for (const m of this.cloudMats) {
      const c = m.uniforms as Record<string, U>;
      (c.uLit!.value as Color).copy(lin(p.cloudLit));
      (c.uShade!.value as Color).copy(lin(p.cloudShade));
      (c.uBase!.value as Color).copy(lin(p.cloudBase));
      (c.uHaze!.value as Color).copy(lin(p.horizon));
      c.uHazeDens!.value = p.hazeDensity;
    }
    const mistC = lin(p.cloudShade).lerp(lin(p.cloudLit), 0.6);
    (this.mistMat.uniforms.uColor!.value as Color).copy(mistC);
    for (const m of [this.skyMat, this.groundMat, ...this.cloudMats]) ((m.uniforms as Record<string, U>).uMistColor!.value as Color).copy(mistC);

    // свет на дрон и модели
    const lightDir = this.sunDir.clone();
    lightDir.y = Math.max(lightDir.y, 0.3);
    this.sun.position.copy(lightDir.normalize().multiplyScalar(10));
    this.sun.color.copy(lin(p.sunColor));
    this.sun.intensity = p.sunIntensity;
    this.fill.color.copy(lin(p.horizon)).lerp(new Color(1, 1, 1), 0.5);
    this.fill.intensity = 0.9 * p.ambient;
    this.hemi.color.copy(lin(p.zenith)).lerp(new Color(1, 1, 1), 0.3);
    this.hemi.groundColor.copy(lin(p.grass)).lerp(lin(p.cloudLit), 0.4);
    this.hemi.intensity = 0.7 * p.ambient + 0.25 * p.rim;
    this.rim.color.copy(lin(p.rimColor));
    this.rim.intensity = 1.6 * p.rim;
    this.lightsLevel = p.navLights;
    this.lightsMat.uniforms.uIntensity!.value = p.navLights;

    const e = this.envMat.uniforms as Record<string, U>;
    (e.uZenith!.value as Color).copy(lin(p.zenith));
    (e.uHorizon!.value as Color).copy(lin(p.horizon));
    (e.uGround!.value as Color).copy(lin(p.grass)).lerp(lin(p.haze), 0.5);
    (e.uSunDir!.value as Vector3).copy(this.sunDir);
    (e.uSunColor!.value as Color).copy(lin(p.sunColor)).multiplyScalar(p.sunDisc * 0.6 + 0.1);
  }

  // ---------------------------------------------------------------- кадр

  apply(f: ViewPose): void {
    const aspect = f.W / Math.max(1, f.H);
    for (const c of [this.worldCam, this.nearCam]) {
      c.aspect = aspect;
      c.position.set(0, f.alt, 0);
      c.rotation.set(f.pitchDeg * DEG, f.yawDeg * DEG, 0);
      c.updateProjectionMatrix();
      c.updateMatrixWorld(true);
    }
    // свет ближней сцены вращается с камерой: заполняющий — из-за плеча зрителя слева, контровой — из-за дрона
    const camQ = this.nearCam.quaternion;
    const o = this.nearCam.position;
    this.fill.position.copy(new Vector3(-4, 3, 6).applyQuaternion(camQ)).add(o);
    this.fill.target.position.copy(o).add(new Vector3(0, 0, -8).applyQuaternion(camQ));
    this.rim.position.copy(new Vector3(3, 4, -20).applyQuaternion(camQ)).add(o);
    this.rim.target.position.copy(o).add(new Vector3(0, 0, -6).applyQuaternion(camQ));
    this.sun.target.position.set(0, f.alt, -6);
    this.sun.position.copy(this.sun.target.position).add(this.sunDir.clone().setY(Math.max(this.sunDir.y, 0.3)).normalize().multiplyScalar(10));
    for (const l of [this.sun, this.fill, this.rim]) l.target.updateMatrixWorld();

    this.invVP.multiplyMatrices(this.worldCam.projectionMatrix, this.worldCam.matrixWorldInverse).invert();
    const cam = this.worldCam.position;
    (this.skyMat.uniforms.uCam!.value as Vector3).copy(cam);
    (this.groundMat.uniforms.uCam!.value as Vector3).copy(cam);
    this.groundMat.uniforms.uPad!.value = [this.pad.x, this.pad.z];
    const fewer = f.fx >= 1 && this.cloudMeshes.length > 2;
    this.cloudMeshes.forEach((m, i) => {
      const mat = this.cloudMats[i]!;
      (mat.uniforms.uCam!.value as Vector3).copy(cam);
      mat.uniforms.uMist!.value = f.mist;
      // fx ≥ 1 — средний ярус выключен (два яруса, как на телефоне)
      m.visible = !(fewer && i === 1);
      // порядок: дальний от камеры ярус — первым
      m.renderOrder = -Math.abs((m.userData.y as number) - f.alt) * 1e-3;
    });
    this.skyMat.uniforms.uMist!.value = f.mist * 0.9;
    this.groundMat.uniforms.uMist!.value = f.mist * 0.9;
    this.mistMat.uniforms.uMist!.value = f.mist;
    this.mistMat.uniforms.uFlow!.value = f.flow;
    this.mistMat.uniforms.uAspect!.value = aspect;

    // дрон
    const d = f.drone;
    const root = this.drone.root;
    root.visible = d.visible && this.drone.hasModel;
    // дрон поднимается вместе с камерой (всегда в своей точке окна); до взлёта — на «H», ниже точки висения
    const attached = cameraToWorld(d.local, f.alt, f.pitchDeg, f.yawDeg);
    // стоит на опорах: центр выше земли на −min.y габарита
    const stand = this.droneBox ? Math.max(0, -this.droneBox.min.y) * this.droneNorm * d.scale : 0.1;
    root.position.set(attached[0], attached[1] - (1 - Math.max(0, Math.min(1, d.lift))) * Math.max(0, this.hoverM - stand) + d.bob, attached[2]);
    root.rotation.set(d.pitchDeg * DEG, (f.yawDeg + d.yawDeg) * DEG, d.rollDeg * DEG);
    root.scale.setScalar(this.droneNorm * d.scale);
    root.updateMatrixWorld(true);
    this.lights.visible = root.visible && this.lightsLevel > 0.05;
    this.lightsMat.uniforms.uTime!.value = f.time;
    this.lightsMat.uniforms.uSize!.value = Math.max(2.5, Math.min(6, (f.H / 570) * 4 * Math.sqrt(d.scale)));
    // тень на площадке — пока дрон низко над ней
    const hAbove = root.position.y;
    const sh = root.visible && f.fx < 2 && hAbove < 12 ? (1 - hAbove / 12) * 0.38 : 0;
    this.shadow.visible = sh > 0.01;
    if (this.shadow.visible) {
      this.shadow.position.set(root.position.x, 0.01, root.position.z);
      this.shadow.rotation.set(0, (f.yawDeg + d.yawDeg) * DEG, 0);
      this.shadow.scale.setScalar(DRONE_SPAN_M * d.scale * (1.1 + hAbove * 0.08));
      this.shadow.material.uniforms.uAlpha!.value = sh;
    }

    // модель проекта
    for (const [slug, p] of this.projects) {
      const on = f.model != null && f.model.slug === slug && f.model.opacity > 0.01;
      p.root.visible = on;
      if (!on || !f.model) continue;
      const m = f.model;
      const w = cameraToWorld(m.local, f.alt, f.pitchDeg, f.yawDeg);
      p.root.position.set(w[0], w[1], w[2]);
      // поворотный стол: вращение вокруг своей вертикали, наклон верхом к зрителю — в осях камеры
      p.root.quaternion.copy(this.nearCam.quaternion).multiply(this.qTilt).multiply(this.qSpin.setFromAxisAngle(Y_AXIS, m.yawDeg * DEG));
      p.root.scale.setScalar(m.radius / p.radius);
      const op = Math.min(1, m.opacity);
      for (const mat of p.mats) {
        const t = op < 0.999;
        if (mat.transparent !== t) mat.transparent = t;
        mat.opacity = op;
      }
      p.root.updateMatrixWorld(true);
    }
    this.shown = f.model && this.projects.has(f.model.slug) ? f.model.slug : null;
  }

  /** Мировая точка → px окна (null — за камерой). */
  project(p: V3, W: number, H: number): { x: number; y: number } | null {
    const v = this.tmp.set(p[0], p[1], p[2]).applyMatrix4(this.worldCam.matrixWorldInverse);
    if (v.z > -0.01) return null;
    v.applyMatrix4(this.worldCam.projectionMatrix);
    return { x: (v.x * 0.5 + 0.5) * W, y: (-v.y * 0.5 + 0.5) * H };
  }

  /** Экранная рамка дрона по последнему apply (px окна); null — дрона нет. */
  droneRect(W: number, H: number): ScreenRect | null {
    if (!this.droneBox || !this.drone.root.visible) return null;
    return this.boxRect(this.droneBox, this.drone.root.matrixWorld, W, H);
  }

  /** Экранная рамка показанной модели проекта; null — модели нет. */
  modelRect(W: number, H: number): ScreenRect | null {
    const p = this.shown ? this.projects.get(this.shown) : null;
    if (!p || !p.root.visible) return null;
    const box = new Box3();
    p.root.traverse((o) => {
      if ((o as Mesh).isMesh && isShown(o)) box.expandByObject(o);
    });
    if (box.isEmpty()) return null;
    return this.boxRect(box, new Matrix4(), W, H);
  }

  private boxRect(b: Box3, m: Matrix4, W: number, H: number): ScreenRect | null {
    let l = Infinity;
    let t = Infinity;
    let r = -Infinity;
    let bt = -Infinity;
    for (let i = 0; i < 8; i++) {
      const c = new Vector3(i & 1 ? b.max.x : b.min.x, i & 2 ? b.max.y : b.min.y, i & 4 ? b.max.z : b.min.z).applyMatrix4(m);
      const s = this.project([c.x, c.y, c.z], W, H);
      if (!s) return null;
      l = Math.min(l, s.x);
      t = Math.min(t, s.y);
      r = Math.max(r, s.x);
      bt = Math.max(bt, s.y);
    }
    return { left: l, top: t, right: r, bottom: bt };
  }

  dispose(): void {
    for (const k of [...this.projects.keys()]) this.unloadProject(k);
    const all = [this.worldScene, this.nearScene, this.mistScene, this.envScene];
    for (const s of all) {
      s.traverse((o) => {
        const m = o as Mesh;
        m.geometry?.dispose();
        const mat = m.material as Material | Material[] | undefined;
        if (mat) for (const x of Array.isArray(mat) ? mat : [mat]) x.dispose();
      });
    }
    this.noise.dispose();
  }
}

function isShown(o: Object3D): boolean {
  for (let n: Object3D | null = o; n; n = n.parent) if (!n.visible) return false;
  return true;
}

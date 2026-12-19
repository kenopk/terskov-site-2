/**
 * Дрон: загрузка GLB по drone.config.json, винты (лопасти + диски размытия), подвес камеры,
 * якоря выносок, концевые следы с законцовок. Узлы ищутся по именам (docs/3d/README.md);
 * у чужой модели без этих узлов просто ничего не крутится — ничего не ломается.
 */
import {
  Box3,
  BufferAttribute,
  BufferGeometry,
  CircleGeometry,
  Color,
  DoubleSide,
  Group,
  Line,
  LineBasicMaterial,
  Mesh,
  type Material,
  type MeshStandardMaterial,
  Object3D,
  ShaderMaterial,
  Vector3,
} from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { clamp } from '../core/vec.ts';

export interface ModelConfig {
  src: string;
  scale: number | number[];
  rotation: number[];
  position: number[];
}

interface Rotor {
  prop: Object3D;
  disc: Mesh<CircleGeometry, ShaderMaterial> | null;
  axis: 'y' | 'z';
  dir: 1 | -1;
  /** физическая скорость, рад/с */
  omega: number;
  /** видимый угол (с ограничением шага от стробоскопа) */
  angle: number;
  base: number;
  /** угол парковки (лопасти вдоль балки), по модулю π */
  park: number;
  discAngle: number;
}

const DISC_VERT = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
`;
// Диск размытия: тёмный полупрозрачный, плотнее к концам лопастей, лёгкие кольца — видно вращение.
const DISC_FRAG = /* glsl */ `
uniform float uAlpha;
uniform float uAngle;
varying vec2 vUv;
void main() {
  vec2 p = vUv * 2.0 - 1.0;
  float r = length(p);
  if (r > 1.0) discard;
  float a = atan(p.y, p.x) + uAngle;
  float blades = 0.5 + 0.5 * cos(2.0 * a);
  float radial = smoothstep(0.12, 0.35, r) * (0.55 + 0.45 * smoothstep(0.5, 0.95, r)) * (1.0 - smoothstep(0.93, 1.0, r));
  float alpha = uAlpha * radial * (0.75 + 0.25 * blades);
  gl_FragColor = vec4(vec3(0.07, 0.075, 0.085), alpha);
}
`;

const TRAIL_POINTS = 24;

class Trail {
  readonly line: Line;
  private readonly pos: Float32Array;
  private readonly col: Float32Array;
  private readonly hist: { p: Vector3; t: number }[] = [];
  constructor(color: Color) {
    const g = new BufferGeometry();
    this.pos = new Float32Array(TRAIL_POINTS * 3);
    this.col = new Float32Array(TRAIL_POINTS * 4);
    for (let i = 0; i < TRAIL_POINTS; i++) {
      this.col[i * 4] = color.r;
      this.col[i * 4 + 1] = color.g;
      this.col[i * 4 + 2] = color.b;
    }
    g.setAttribute('position', new BufferAttribute(this.pos, 3));
    g.setAttribute('color', new BufferAttribute(this.col, 4));
    this.line = new Line(g, new LineBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, toneMapped: false }));
    this.line.frustumCulled = false;
    this.line.renderOrder = 3;
  }
  update(p: Vector3, t: number, opacity: number, lifetime: number): void {
    this.hist.unshift({ p: p.clone(), t });
    if (this.hist.length > TRAIL_POINTS) this.hist.length = TRAIL_POINTS;
    const last = this.hist[this.hist.length - 1]!;
    for (let i = 0; i < TRAIL_POINTS; i++) {
      const h = this.hist[i] ?? last;
      this.pos[i * 3] = h.p.x;
      this.pos[i * 3 + 1] = h.p.y;
      this.pos[i * 3 + 2] = h.p.z;
      const age = t - h.t;
      this.col[i * 4 + 3] = this.hist[i] ? opacity * clamp(1 - age / lifetime, 0, 1) : 0;
    }
    const g = this.line.geometry;
    (g.getAttribute('position') as BufferAttribute).needsUpdate = true;
    (g.getAttribute('color') as BufferAttribute).needsUpdate = true;
    this.line.visible = opacity > 0.002;
  }
}

export interface RotorTokens {
  lift: { hoverRadPerSec: number; maneuverRadPerSec: number; spinUpTau: number; spinDownTau: number };
  pusher: { windmillRadPerSec: number; cruiseRadPerSec: number };
  blur: { crossfade: number[]; discAbove: number };
}

export class DroneRig {
  /** поза аппарата (позиция и YXZ-углы) */
  readonly root = new Group();
  /** преобразование модели из конфига */
  readonly holder = new Group();
  readonly trails: Trail[] = [];
  private lifts: Rotor[] = [];
  private pusher: Rotor | null = null;
  private gimbal: Object3D | null = null;
  private camNode: Object3D | null = null;
  private gimbalPan = 0;
  private gimbalTilt = 0;
  private readonly anchors = new Map<string, Object3D>();
  private wingtips: Vector3[] = [];
  /** размеры модели в единицах сцены (после масштаба конфига) */
  span = 1;
  height = 0.2;

  constructor() {
    this.root.rotation.order = 'YXZ';
    this.root.add(this.holder);
  }

  async load(url: string, cfg: ModelConfig, accent: string, onProgress: (f: number, kb: number) => void): Promise<void> {
    const loader = new GLTFLoader();
    loader.setMeshoptDecoder(MeshoptDecoder);
    const gltf = await loader.loadAsync(url, (e) => {
      if (e.lengthComputable && e.total > 0) onProgress(e.loaded / e.total, Math.round(e.loaded / 1024));
      else onProgress(0, Math.round(e.loaded / 1024));
    });
    const model = gltf.scene;
    const s = cfg.scale;
    if (typeof s === 'number') this.holder.scale.setScalar(s);
    else this.holder.scale.set(s[0] ?? 1, s[1] ?? 1, s[2] ?? 1);
    this.holder.rotation.set(cfg.rotation[0] ?? 0, cfg.rotation[1] ?? 0, cfg.rotation[2] ?? 0);
    this.holder.position.set(cfg.position[0] ?? 0, cfg.position[1] ?? 0, cfg.position[2] ?? 0);
    this.holder.add(model);

    const accentColor = new Color(accent);
    model.traverse((o) => {
      const m = (o as Mesh).material as Material | Material[] | undefined;
      if (!m) return;
      for (const mat of Array.isArray(m) ? m : [m]) {
        if (mat.name === 'accent') (mat as MeshStandardMaterial).color?.copy(accentColor);
        (mat as MeshStandardMaterial).envMapIntensity = 1;
      }
    });

    this.root.updateMatrixWorld(true);
    const box = new Box3().setFromObject(model);
    const size = box.getSize(new Vector3());
    this.span = Math.max(size.x, 1e-3);
    this.height = Math.max(size.y, 1e-3);

    // винты
    for (const id of ['FL', 'FR', 'RL', 'RR']) {
      const p = model.getObjectByName(`lift_prop_${id}`);
      if (p) this.lifts.push(this.makeRotor(p, 'y'));
    }
    const pp = model.getObjectByName('pusher_prop');
    if (pp) this.pusher = this.makeRotor(pp, 'z');

    this.gimbal = model.getObjectByName('gimbal') ?? null;
    this.camNode = model.getObjectByName('camera') ?? null;
    model.traverse((o) => {
      if (o.name.startsWith('anchor_')) this.anchors.set(o.name, o);
    });

    // законцовки крыла — для следов (узлов anchor_wingtip_* у модели нет: берём габарит крыла)
    const wing = model.getObjectByName('wing');
    const wb = new Box3().setFromObject(wing ?? model);
    const inv = this.root.matrixWorld.clone().invert();
    const tipY = (wb.min.y + wb.max.y) / 2;
    const tipZ = (wb.min.z + wb.max.z) / 2;
    this.wingtips = [new Vector3(wb.max.x, tipY, tipZ).applyMatrix4(inv), new Vector3(wb.min.x, tipY, tipZ).applyMatrix4(inv)];
  }

  private makeRotor(prop: Object3D, axis: 'y' | 'z'): Rotor {
    const spin = (prop.userData as { spin?: string }).spin;
    const dir: 1 | -1 = spin === 'ccw' ? 1 : -1;
    // угол парковки: длинная ось лопасти вдоль балки (+Z модели) — для подъёмных
    const geomBox = new Box3();
    prop.traverse((o) => {
      const g = (o as Mesh).geometry as BufferGeometry | undefined;
      if (!g) return;
      g.computeBoundingBox();
      if (g.boundingBox) geomBox.union(g.boundingBox);
    });
    const ext = geomBox.getSize(new Vector3());
    const longX = ext.x >= ext.z;
    const park = axis === 'y' ? (longX ? Math.PI / 2 : 0) : 0;
    const radius = axis === 'y' ? Math.max(ext.x, ext.z) / 2 : Math.max(ext.x, ext.y) / 2;
    const base = axis === 'y' ? prop.rotation.y : prop.rotation.z;

    let disc: Rotor['disc'] = null;
    if (radius > 0 && prop.parent) {
      const g = new CircleGeometry(radius * 1.02, 48);
      if (axis === 'y') g.rotateX(-Math.PI / 2);
      const mat = new ShaderMaterial({
        vertexShader: DISC_VERT,
        fragmentShader: DISC_FRAG,
        uniforms: { uAlpha: { value: 0 }, uAngle: { value: 0 } },
        transparent: true,
        depthWrite: false,
        side: DoubleSide,
      });
      disc = new Mesh(g, mat);
      disc.position.copy(prop.position);
      disc.renderOrder = 2;
      disc.visible = false;
      prop.parent.add(disc);
    }
    return { prop, disc, axis, dir, omega: 0, angle: base, base, park, discAngle: 0 };
  }

  get hasModel(): boolean {
    return this.holder.children.length > 0;
  }

  /** Мировая позиция якоря: имя узла или координаты модели. */
  anchorWorld(anchor: string, out: Vector3): Vector3 | null {
    const node = this.anchors.get(anchor);
    if (node) return node.getWorldPosition(out);
    if (anchor.startsWith('[')) {
      try {
        const a = JSON.parse(anchor) as number[];
        return out.set(a[0] ?? 0, a[1] ?? 0, a[2] ?? 0).applyMatrix4(this.holder.matrixWorld);
      } catch {
        return null;
      }
    }
    return null;
  }

  /**
   * Винты. lift: целевая скорость или 'parked'; pusherOmega — цель толкающего.
   * Видимый шаг лопасти ограничен (≤ 0,45·π за кадр — без «обратного вращения»).
   */
  updateRotors(dt: number, liftTarget: number | 'parked', pusherOmega: number, T: RotorTokens): void {
    const [x0 = 25, x1 = 45] = T.blur.crossfade;
    const step = (r: Rotor, target: number, tau: number) => {
      r.omega += (target - r.omega) * (1 - Math.exp(-dt / tau));
      const d = r.omega * dt * r.dir;
      const lim = 0.45 * Math.PI;
      r.angle += clamp(d, -lim, lim);
      r.discAngle += 6 * dt * r.dir;
      this.applyRotor(r, x0, x1);
    };
    for (const r of this.lifts) {
      if (liftTarget === 'parked') {
        if (r.omega > 3) step(r, 0, T.lift.spinDownTau);
        else {
          // доворот к ближайшему углу «вдоль балки»
          r.omega = 0;
          const k = Math.round((r.angle - r.park) / Math.PI);
          const goal = r.park + k * Math.PI;
          r.angle += (goal - r.angle) * (1 - Math.exp(-dt / 0.2));
          this.applyRotor(r, x0, x1);
        }
      } else {
        step(r, liftTarget, liftTarget > r.omega ? T.lift.spinUpTau : T.lift.spinDownTau);
      }
    }
    if (this.pusher) step(this.pusher, pusherOmega, 0.3);
  }

  private applyRotor(r: Rotor, x0: number, x1: number): void {
    if (r.axis === 'y') r.prop.rotation.y = r.angle;
    else r.prop.rotation.z = r.angle;
    const w = Math.abs(r.omega);
    const k = clamp((w - x0) / (x1 - x0), 0, 1);
    r.prop.visible = w < x1;
    if (r.disc) {
      r.disc.visible = k > 0;
      r.disc.material.uniforms.uAlpha!.value = 0.42 * k;
      r.disc.material.uniforms.uAngle!.value = r.discAngle;
    }
  }

  /**
   * Подвес: look — 0…1 (вес «взгляда на зрителя»), target — мировая точка камеры сцены.
   * Пределы: пан ±60°, наклон −90…+20°; нейтраль — объектив на 15° вниз.
   */
  updateGimbal(dt: number, look: boolean, target: Vector3, panLimitDeg: number, tiltLimit: number[], lambda: number): void {
    if (!this.gimbal || !this.camNode || !this.gimbal.parent) return;
    let pan = 0;
    let tilt = 15; // градусы, + — вниз
    if (look) {
      const local = this.gimbal.parent.worldToLocal(target.clone()).sub(this.gimbal.position);
      pan = clamp((Math.atan2(local.x, local.z) * 180) / Math.PI, -panLimitDeg, panLimitDeg);
      const elev = (Math.atan2(local.y, Math.hypot(local.x, local.z)) * 180) / Math.PI;
      tilt = -clamp(elev, tiltLimit[0] ?? -90, tiltLimit[1] ?? 20);
    }
    const k = 1 - Math.exp(-lambda * dt);
    this.gimbalPan += (pan - this.gimbalPan) * k;
    this.gimbalTilt += (tilt - this.gimbalTilt) * k;
    this.gimbal.rotation.set(0, (this.gimbalPan * Math.PI) / 180, 0);
    this.camNode.rotation.set((this.gimbalTilt * Math.PI) / 180, 0, 0);
  }

  ensureTrails(parent: Object3D, color: Color): void {
    if (this.trails.length || !this.wingtips.length) return;
    for (let i = 0; i < this.wingtips.length; i++) {
      const t = new Trail(color);
      this.trails.push(t);
      parent.add(t.line);
    }
  }

  updateTrails(t: number, opacity: number, lifetime: number): void {
    const v = new Vector3();
    this.wingtips.forEach((tip, i) => {
      v.copy(tip).applyMatrix4(this.root.matrixWorld);
      this.trails[i]?.update(v, t, opacity, lifetime);
    });
  }
}

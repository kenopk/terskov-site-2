/**
 * Витрина проектов в той же WebGL-сцене (один рендерер, один цикл кадров): своя сцена и камера,
 * студийный свет (ключевой, контровой, заполняющий + окружение RoomEnvironment), модели проектов
 * с разнесённым видом. Рисуется проходом поверх неба и дрона (Stage.overlays).
 *
 * Модель проекта (docs/scene/showcase.md, раздел «Модель»):
 *  - узлы с extras.explode = [dx, dy, dz] — части; смещение в разнесённом виде в координатах КОРНЯ модели
 *    (единицы модели; так пишет scripts 3D-дизайнера); extras.order — очередь разлёта (меньше — раньше, 0 — стоит).
 *    Нет ни одного — разлёт автоматический: дочерние узлы корня раздвигаются от центра и по высоте;
 *  - узлы anchor_* — точки подписей; extras.label = { ru, en } (или строка), extras.order — порядок появления,
 *    extras.follows = имя части — подпись едет вместе с этой частью (иначе — с ближайшей частью-предком);
 *  - у корня: extras.temporary — «модель временная», extras.view = { yaw, elev } — лучший ракурс (градусы).
 */
import {
  Box3,
  Color,
  Matrix3,
  Matrix4,
  DirectionalLight,
  DoubleSide,
  Group,
  type Material,
  Mesh,
  type MeshStandardMaterial,
  type Object3D,
  PerspectiveCamera,
  PMREMGenerator,
  RingGeometry,
  Scene,
  ShaderMaterial,
  Sphere,
  Vector3,
  type WebGLRenderer,
  type WebGLRenderTarget,
} from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type { Eases } from '../core/easing.ts';
import { partProgress, ranks, SHOWCASE, type ShowcaseState } from '../core/showcase.ts';
import { DEG } from '../core/vec.ts';
import { loadModel, ModelLoadError } from './load-model.ts';

export const SHOWCASE_FOV = 28;
/** доля меньшей стороны области stage, которую занимает разнесённая модель */
const FIT = 0.9;

export type ExhibitLoadState = 'idle' | 'loading' | 'ready' | 'missing' | 'failed';

interface Part {
  node: Object3D;
  base: Vector3;
  dir: Vector3;
  rank: number;
}

export interface PartAnchor {
  node: Object3D;
  /** часть, с которой подпись едет при разлёте (индекс в parts), или -1 */
  follow: number;
  base: Vector3;
  /** смещение части в системе родителя якоря */
  dir: Vector3;
  label: string | { ru?: string; en?: string };
  order: number;
  id: string;
}

export interface Exhibit {
  slug: string;
  url: string | null;
  temporary: boolean;
  state: ExhibitLoadState;
  error?: string;
  /** поза (позиция, поворот, масштаб) */
  pivot: Group;
  /** модель, отцентрованная и приведённая к радиусу 1 */
  holder: Group;
  parts: Part[];
  nParts: number;
  anchors: PartAnchor[];
  /** радиус описанной сферы в разнесённом виде (в единицах после нормализации) */
  fitRadius: number;
  /** поправка ракурса из extras.view (градусы) */
  yawOffset: number;
  pitchOffset: number;
  materials: Material[];
  opacity: number;
  ring: Mesh<RingGeometry, ShaderMaterial>;
}

const RING_VERT = /* glsl */ `
varying vec2 vUv;
varying vec3 vPos;
void main() { vPos = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
`;
// Кольцо-«орбита»: прорисовывается дугой (uSweep), с рисками по кругу; цвет — сигнальный.
const RING_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uOpacity;
uniform float uSweep;
uniform float uSpin;
varying vec3 vPos;
void main() {
  float a = atan(vPos.y, vPos.x) / 6.2831853 + 0.5;
  float arc = step(fract(a - uSpin), uSweep);
  float r = length(vPos.xy);
  float ticks = step(0.82, fract(a * 72.0)) * step(1.03, r);
  float body = step(r, 1.012);
  float alpha = uOpacity * arc * max(body * 0.9, ticks * 0.55);
  if (alpha < 0.003) discard;
  gl_FragColor = vec4(uColor, alpha);
}
`;

export class ShowcaseRig {
  readonly scene = new Scene();
  readonly camera = new PerspectiveCamera(SHOWCASE_FOV, 1, 0.05, 400);
  private readonly key = new DirectionalLight(0xfff3e6, 2.4);
  private readonly rim = new DirectionalLight(0xa9c8ff, 2.8);
  private readonly fill = new DirectionalLight(0xffffff, 0.55);
  private env: WebGLRenderTarget | null = null;
  private readonly exhibits = new Map<string, Exhibit>();
  private readonly signal: Color;
  private visibleCount = 0;
  private queue: Promise<void> = Promise.resolve();

  private readonly renderer: WebGLRenderer | null;
  private readonly onState: (slug: string, s: ExhibitLoadState, e?: Exhibit) => void;

  constructor(renderer: WebGLRenderer | null, signal: string, onState: (slug: string, s: ExhibitLoadState, e?: Exhibit) => void) {
    this.renderer = renderer;
    this.onState = onState;
    this.signal = new Color(signal);
    // студийный свет: ключ сверху-слева спереди, контровой сзади-справа (холодный, обводит силуэт), мягкий заполняющий снизу-справа
    this.key.position.set(-3.2, 4.2, 3.4);
    this.rim.position.set(3.6, 2.2, -4.5);
    this.fill.position.set(4, -1.2, 3);
    this.scene.add(this.key, this.rim, this.fill);
    this.camera.position.set(0, 0, 0);
  }

  /** Есть что рисовать в этом кадре (иначе проход пропускается). */
  get active(): boolean {
    return this.visibleCount > 0;
  }

  get(slug: string): Exhibit | undefined {
    return this.exhibits.get(slug);
  }

  register(slug: string, url: string | null, temporary: boolean): Exhibit {
    let ex = this.exhibits.get(slug);
    if (ex) return ex;
    const ringMat = new ShaderMaterial({
      vertexShader: RING_VERT,
      fragmentShader: RING_FRAG,
      uniforms: { uColor: { value: this.signal.clone() }, uOpacity: { value: 0 }, uSweep: { value: 0 }, uSpin: { value: 0 } },
      transparent: true,
      depthWrite: false,
      side: DoubleSide,
      toneMapped: false,
    });
    const ring = new Mesh(new RingGeometry(0.985, 1.05, 160, 1), ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.renderOrder = 5;
    ring.visible = false;
    const pivot = new Group();
    const holder = new Group();
    pivot.add(holder, ring);
    pivot.visible = false;
    this.scene.add(pivot);
    ex = { slug, url, temporary, state: url ? 'idle' : 'missing', pivot, holder, parts: [], nParts: 0, anchors: [], fitRadius: 1, yawOffset: 0, pitchOffset: 0, materials: [], opacity: 0, ring };
    this.exhibits.set(slug, ex);
    if (!url) this.onState(slug, 'missing', ex);
    return ex;
  }

  /** Загрузить (очередь по одной, чтобы не душить сеть и главный поток). */
  ensure(slug: string): void {
    const ex = this.exhibits.get(slug);
    if (!ex || ex.state !== 'idle' || !ex.url) return;
    ex.state = 'loading';
    this.onState(slug, 'loading', ex);
    const url = ex.url;
    this.queue = this.queue.then(async () => {
      if (ex.state !== 'loading') return;
      try {
        const { gltf } = await loadModel(url);
        if (ex.state !== 'loading') return; // успели выгрузить
        this.install(ex, gltf.scene);
        this.ensureEnv();
        if (this.renderer) this.renderer.compile(this.scene, this.camera);
        ex.state = 'ready';
        this.onState(slug, 'ready', ex);
      } catch (e) {
        ex.state = e instanceof ModelLoadError && e.kind === 'missing' ? 'missing' : 'failed';
        ex.error = e instanceof Error ? e.message : String(e);
        this.onState(slug, ex.state, ex);
      }
    });
  }

  /** Выгрузить далёкую модель (геометрия, материалы, текстуры). Загрузится снова при приближении. */
  unload(slug: string): void {
    const ex = this.exhibits.get(slug);
    if (!ex || (ex.state !== 'ready' && ex.state !== 'loading')) return;
    disposeTree(ex.holder);
    ex.holder.clear();
    ex.parts = [];
    ex.anchors = [];
    ex.materials = [];
    ex.pivot.visible = false;
    ex.state = 'idle';
    this.onState(slug, 'idle', ex);
  }

  /** Встроить загруженную модель: центр, радиус 1, части, якоря, радиус разнесённого вида. */
  install(ex: Exhibit, model: Object3D): void {
    const box = new Box3().setFromObject(model);
    const sphere = box.getBoundingSphere(new Sphere());
    const r = sphere.radius > 1e-6 ? sphere.radius : 1;
    model.position.sub(sphere.center);
    const norm = new Group();
    norm.scale.setScalar(1 / r);
    norm.add(model);
    // всё меряем, пока norm не прикреплён к позе: мировые единицы = нормализованные (радиус 1)
    norm.updateMatrixWorld(true);
    // корень модели — сама сцена glTF или её единственный ребёнок (extras корня GLTFLoader кладёт в userData узла)
    const top = model.children.length === 1 ? model.children[0]! : model;
    const extras = { ...(model.userData ?? {}), ...(top.userData ?? {}) } as { temporary?: boolean; view?: { yaw?: number; elev?: number } };
    if (typeof extras.temporary === 'boolean') ex.temporary = extras.temporary || ex.temporary;
    ex.yawOffset = typeof extras.view?.yaw === 'number' ? extras.view.yaw - SHOWCASE.yaw[1]! : 0;
    ex.pitchOffset = typeof extras.view?.elev === 'number' ? extras.view.elev - SHOWCASE.pitch[1]! : 0;
    // смещения extras.explode заданы в координатах корня → в систему родителя каждого узла
    top.updateMatrixWorld(true);
    const rootW = top.matrixWorld.clone();
    const toParent = (node: Object3D, v: Vector3) => {
      if (!node.parent) return v;
      const m = new Matrix4().copy(node.parent.matrixWorld).invert().multiply(rootW);
      return v.applyMatrix3(new Matrix3().setFromMatrix4(m));
    };

    // части
    const parts: { node: Object3D; dir: Vector3; order: number }[] = [];
    model.traverse((o) => {
      const ud = o.userData as { explode?: unknown; order?: unknown };
      if (Array.isArray(ud.explode) && ud.explode.length === 3 && ud.explode.every((x) => typeof x === 'number')) {
        parts.push({ node: o, dir: toParent(o, new Vector3(...(ud.explode as [number, number, number]))), order: typeof ud.order === 'number' ? ud.order : parts.length });
      }
    });
    if (!parts.length) parts.push(...autoExplode(model, 1));
    const { rank, n } = ranks(parts.map((p) => p.order));
    ex.parts = parts.map((p, i) => ({ node: p.node, base: p.node.position.clone(), dir: p.dir, rank: rank[i]! }));
    ex.nParts = n;

    // якоря подписей
    const anchors: PartAnchor[] = [];
    model.traverse((o) => {
      if (!o.name.startsWith('anchor_')) return;
      const ud = o.userData as { label?: unknown; order?: unknown; follows?: unknown };
      const label = typeof ud.label === 'string' || (ud.label && typeof ud.label === 'object') ? (ud.label as PartAnchor['label']) : o.name.slice(7).replace(/_/g, ' ');
      // с какой частью едет подпись: extras.follows или ближайший предок-часть (тогда смещение даёт сам предок)
      let follow = -1;
      if (typeof ud.follows === 'string') follow = ex.parts.findIndex((p) => p.node.name === ud.follows);
      let ancestor = false;
      for (let a = o.parent; a; a = a.parent) if (ex.parts.some((p) => p.node === a)) ancestor = true;
      if (ancestor) follow = -1;
      const dir = follow >= 0 ? toParentDir(ex.parts[follow]!, o) : new Vector3();
      anchors.push({ node: o, label, order: typeof ud.order === 'number' ? ud.order : anchors.length, id: o.name, follow, base: o.position.clone(), dir });
    });
    anchors.sort((a, b) => a.order - b.order);
    ex.anchors = anchors;

    // материалы (для проявления) и цвет акцента
    const mats = new Set<Material>();
    model.traverse((o) => {
      const m = (o as Mesh).material as Material | Material[] | undefined;
      if (!m) return;
      for (const mat of Array.isArray(m) ? m : [m]) {
        mats.add(mat);
        if (mat.name === 'accent') (mat as MeshStandardMaterial).color?.copy(this.signal);
        mat.userData.baseOpacity = mat.opacity;
        // всегда в прозрачном проходе (с записью глубины): проявление без перекомпиляции шейдеров на лету
        mat.transparent = true;
        mat.depthWrite = true;
      }
    });
    ex.materials = [...mats];

    // радиус разнесённого вида: раздвинуть полностью, померить, вернуть
    this.applyExplode(ex, 1, null);
    model.updateMatrixWorld(true);
    const eb = new Box3().setFromObject(norm);
    const es = eb.getBoundingSphere(new Sphere());
    ex.fitRadius = Math.max(1, es.radius + es.center.length() * 0.5);
    this.applyExplode(ex, 0, null);
    ex.holder.add(norm);
    ex.ring.scale.setScalar(Math.max(1.05, ex.fitRadius * 0.92));
    ex.ring.position.y = -0.62;
  }

  private ensureEnv(): void {
    if (this.env || !this.renderer) return;
    const pm = new PMREMGenerator(this.renderer);
    const room = new RoomEnvironment();
    this.env = pm.fromScene(room, 0.04);
    this.scene.environment = this.env.texture;
    this.scene.environmentIntensity = 0.55;
    room.dispose();
    pm.dispose();
  }

  private applyExplode(ex: Exhibit, e: number, traverse: ((t: number) => number) | null): void {
    const ease = traverse ?? ((t: number) => t);
    const ks = ex.parts.map((p) => partProgress(e, p.rank, ex.nParts, ease));
    ex.parts.forEach((p, i) => p.node.position.copy(p.base).addScaledVector(p.dir, ks[i]!));
    for (const a of ex.anchors) if (a.follow >= 0) a.node.position.copy(a.base).addScaledVector(a.dir, ks[a.follow]!);
  }

  /** Начало кадра: обнулить счётчик видимых. */
  beginFrame(): void {
    this.visibleCount = 0;
  }

  /**
   * Поставить модель по состоянию витрины в прямоугольник stage (px окна).
   * side: 1 — модель справа (текст слева) → поворот «к тексту».
   */
  apply(slug: string, st: ShowcaseState, stage: { left: number; top: number; width: number; height: number }, vw: number, vh: number, eases: Eases, time: number, paused: boolean): void {
    const ex = this.exhibits.get(slug);
    if (!ex) return;
    const show = ex.state === 'ready' && st.visible && stage.width > 8 && stage.height > 8;
    ex.pivot.visible = show;
    ex.opacity = show ? st.opacity : 0;
    if (!show) return;
    this.visibleCount++;

    const tan = Math.tan((SHOWCASE_FOV * DEG) / 2);
    const aspect = vw / vh;
    const radiusPx = (FIT * Math.min(stage.width, stage.height)) / 2;
    const R = ex.fitRadius;
    const d0 = (R * vh) / (2 * tan * Math.max(40, radiusPx));
    const d = d0 * (1 + st.depth * 0.18);
    const cx = stage.left + stage.width / 2;
    const cy = stage.top + stage.height / 2;
    const nx = (cx / vw) * 2 - 1;
    const ny = 1 - (cy / vh) * 2 + st.rise * 2;
    ex.pivot.position.set(nx * tan * aspect * d, ny * tan * d, -d);
    ex.pivot.scale.setScalar(st.scale);
    ex.pivot.rotation.order = 'YXZ';
    // повернуть объект к камере (камера в начале координат): лёгкий доворот к центру кадра
    const face = Math.atan2(ex.pivot.position.x, d);
    const pitch = Math.max(-10, Math.min(60, st.pitchDeg + ex.pitchOffset));
    ex.pivot.rotation.set(pitch * DEG, (st.yawDeg + ex.yawOffset) * DEG + face, 0);
    this.applyExplode(ex, st.explode, eases.traverse);

    // проявление (материалы с install() в прозрачном проходе, глубина пишется — перекрытия верные)
    const op = st.opacity;
    for (const m of ex.materials) m.opacity = ((m.userData.baseOpacity as number) ?? 1) * op;
    const ru = ex.ring.material.uniforms;
    ex.ring.visible = st.ring > 0.003;
    ru.uOpacity!.value = st.ring * op * 0.9;
    ru.uSweep!.value = Math.min(1, st.ring * 1.15);
    if (!paused) ru.uSpin!.value = (time * 0.03) % 1;
    ex.pivot.updateMatrixWorld(true);
  }

  /** Экранные точки якорей подписей (px окна) и признак «якорь на обратной стороне». */
  anchorScreen(ex: Exhibit, vw: number, vh: number): Array<{ a: PartAnchor; x: number; y: number; back: boolean }> {
    const v = new Vector3();
    const c = new Vector3();
    ex.pivot.getWorldPosition(c);
    const out: Array<{ a: PartAnchor; x: number; y: number; back: boolean }> = [];
    for (const a of ex.anchors) {
      a.node.getWorldPosition(v);
      const back = v.z < c.z - 0.02 * ex.fitRadius;
      v.project(this.camera);
      out.push({ a, x: (v.x * 0.5 + 0.5) * vw, y: (-v.y * 0.5 + 0.5) * vh, back });
    }
    return out;
  }

  /** Экранный центр модели (px). */
  centerScreen(ex: Exhibit, vw: number, vh: number): { x: number; y: number } {
    const v = new Vector3();
    ex.pivot.getWorldPosition(v).project(this.camera);
    return { x: (v.x * 0.5 + 0.5) * vw, y: (-v.y * 0.5 + 0.5) * vh };
  }

  resize(vw: number, vh: number): void {
    this.camera.aspect = vw / Math.max(1, vh);
    this.camera.updateProjectionMatrix();
  }

  dispose(): void {
    for (const ex of this.exhibits.values()) {
      disposeTree(ex.holder);
      ex.ring.geometry.dispose();
      ex.ring.material.dispose();
    }
    this.exhibits.clear();
    this.env?.dispose();
  }
}

/** Разлёт без разметки: дочерние узлы корня — от центра наружу и слоями по высоте (снизу вверх). */
export function autoExplode(model: Object3D, radius: number): { node: Object3D; dir: Vector3; order: number }[] {
  let root: Object3D = model;
  // спуститься через цепочку единственных детей (часто glTF кладёт всё в один узел)
  while (root.children.length === 1 && root.children[0]!.children.length > 0) root = root.children[0]!;
  const kids = root.children.filter((k) => !k.name.startsWith('anchor_'));
  if (kids.length < 2) return [];
  model.updateMatrixWorld(true);
  const all = new Box3().setFromObject(root);
  const center = all.getCenter(new Vector3());
  const items = kids.map((k) => {
    const b = new Box3().setFromObject(k);
    return { k, c: b.isEmpty() ? k.getWorldPosition(new Vector3()) : b.getCenter(new Vector3()) };
  });
  items.sort((a, b) => a.c.y - b.c.y);
  const n = items.length;
  const inv = root.matrixWorld.clone().invert();
  return items.map(({ k, c }, i) => {
    const out = c.clone().sub(center);
    out.y = 0;
    const len = out.length();
    if (len > 1e-6) out.multiplyScalar((0.25 * radius) / len);
    out.y = (i - (n - 1) / 2) * (0.5 * radius) / Math.max(1, n - 1);
    // направление из мировых осей — в систему родителя узла
    const p0 = new Vector3().applyMatrix4(inv);
    const p1 = out.clone().applyMatrix4(inv);
    return { node: k, dir: p1.sub(p0), order: i };
  });
}

function disposeTree(o: Object3D): void {
  o.traverse((n) => {
    const m = n as Mesh;
    m.geometry?.dispose();
    const mat = m.material as Material | Material[] | undefined;
    for (const x of mat ? (Array.isArray(mat) ? mat : [mat]) : []) {
      for (const v of Object.values(x)) if (v && typeof v === 'object' && 'isTexture' in v) (v as { dispose(): void }).dispose();
      x.dispose();
    }
  });
}

/** Смещение части (в системе её родителя) → в систему родителя подписи (через мировые матрицы). */
function toParentDir(part: { node: Object3D; dir: Vector3 }, anchor: Object3D): Vector3 {
  const pp = part.node.parent;
  const ap = anchor.parent;
  if (!pp || !ap || pp === ap) return part.dir.clone();
  const m = new Matrix4().copy(ap.matrixWorld).invert().multiply(pp.matrixWorld);
  return part.dir.clone().applyMatrix3(new Matrix3().setFromMatrix4(m));
}

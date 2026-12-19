/**
 * Витрина проектов в той же WebGL-сцене (один рендерер, один цикл кадров): своя сцена и камера,
 * студийный свет (ключевой, контровой, заполняющий + окружение RoomEnvironment), модели проектов
 * с разнесённым видом и «действием устройства». Рисуется проходом поверх неба и дрона (Stage.overlays).
 *
 * Модель проекта (docs/scene/showcase.md, раздел «Модель»):
 *  - узлы с extras.explode = [dx, dy, dz] — части; смещение в разнесённом виде в координатах КОРНЯ модели
 *    (единицы модели); extras.order — очередь разлёта (меньше — раньше, 0 — стоит).
 *    Нет ни одного — разлёт автоматический: дочерние узлы корня раздвигаются от центра и по высоте;
 *  - узлы anchor_* — точки подписей; extras.label = { ru, en } (или строка), extras.order — порядок появления,
 *    extras.follows = имя части — подпись едет вместе с этой частью (иначе — с ближайшей частью-предком);
 *  - у корня: extras.temporary — «модель временная», extras.view = { yaw, elev } — лучший ракурс (градусы);
 *  - «действие» (R36, core/actions.ts; договор — docs/3d/projects.md): у узла extras.action — approach {target, hidden,
 *    fitExclude}, rotate {axis, angle}, press {axis, depth}; свечение — материалы по имени (sensor_glow, lock_led, led_glow,
 *    oled_screen_mat) с extras.glow = {color, intensity}. fitExclude/hidden — узел не входит в габарит и кадрирование.
 *
 * Кадрирование (R35): расстояние до модели — по экранной проекции её габарита (core/framing.ts): собранная модель
 * занимает до 55 % ширины окна в области между краем окна и плашкой, разнесённая — с запасом под подписи.
 */
import {
  Box3,
  BufferAttribute,
  type BufferGeometry,
  CanvasTexture,
  Color,
  DataTexture,
  DirectionalLight,
  Group,
  type Material,
  Matrix3,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  type MeshStandardMaterial,
  type Object3D,
  PerspectiveCamera,
  PlaneGeometry,
  PMREMGenerator,
  Quaternion,
  Scene,
  Sphere,
  SRGBColorSpace,
  Vector3,
  type WebGLRenderer,
  type WebGLRenderTarget,
} from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { ACTIONS, approachVisible, keysAt, sineSample, type ActionTrack } from '../core/actions.ts';
import type { Eases } from '../core/easing.ts';
import { boxCorners, fitDistanceAll, rotateYXZ, type FitSpec } from '../core/framing.ts';
import { boundsOf, type Rect } from '../core/rect.ts';
import { partProgress, ranks, SHOWCASE, type ShowcaseState } from '../core/showcase.ts';
import { DEG, type V3 } from '../core/vec.ts';
import { loadModel, ModelLoadError } from './load-model.ts';

export const SHOWCASE_FOV = 28;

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

interface ActionBind {
  track: ActionTrack;
  nodes: Object3D[];
  /** узел — часть разнесённого вида (позицию каждый кадр ставит разлёт; действие добавляет смещение) */
  isPart: boolean[];
  base: Vector3[];
  /** approach: target − покой; press: ось × ход — в системе родителя узла */
  off: Vector3[];
  hidden: boolean[];
  /** материалы узла (свои копии) — плавное проявление пальца в начале подхода и гашение в конце */
  fade: Material[][];
  baseQ: Quaternion[];
  axis: Vector3[];
  angle: number[];
  mats: Array<{ m: MeshStandardMaterial; intensity: number; base: number }>;
  screen: { ctx: CanvasRenderingContext2D; tex: CanvasTexture; w: number; h: number; color: string } | null;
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
  /** габарит собранной и разнесённой модели в осях опоры (после нормализации) */
  boxA: [V3, V3];
  boxE: [V3, V3];
  /** вершины габаритов отдельных сеток (собранная / разнесённая) — точное кадрирование без «огибающей» коробки */
  ptsA: V3[];
  ptsE: V3[];
  /** узлы действия вне габарита (палец): не входят в кадрирование и рамку HUD */
  excluded: Object3D[];
  /** поправка ракурса из extras.view (градусы) */
  yawOffset: number;
  pitchOffset: number;
  materials: Material[];
  opacity: number;
  actions: ActionBind[];
  /** R42: мягкая тень-подложка под собранной моделью (плоскость с радиальным градиентом, вне габарита и HUD) */
  shadow: Mesh | null;
  /** кэш кадрирования: ключ — размеры области и окна */
  fit: { key: string; dA: number; dE: number; offA: [number, number]; offE: [number, number] } | null;
}

/** Образцы ракурса для кадрирования: поворот модели в пине меняется, рамка не должна «дышать». */
const FIT_SAMPLES: Array<[number, number]> = [
  [24, -26], [28, -10], [32, 4], [31, 12], [30, 20], [27, 30], [24, 40],
];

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
    const pivot = new Group();
    const holder = new Group();
    pivot.add(holder);
    pivot.visible = false;
    pivot.rotation.order = 'YXZ';
    this.scene.add(pivot);
    ex = {
      slug, url, temporary, state: url ? 'idle' : 'missing', pivot, holder, parts: [], nParts: 0, anchors: [], fitRadius: 1,
      boxA: [[-1, -1, -1], [1, 1, 1]], boxE: [[-1, -1, -1], [1, 1, 1]], ptsA: [], ptsE: [], excluded: [], yawOffset: 0, pitchOffset: 0, materials: [], opacity: 0,
      actions: [], fit: null, shadow: null,
    };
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
    for (const a of ex.actions) a.screen?.tex.dispose();
    ex.holder.clear();
    ex.parts = [];
    ex.anchors = [];
    ex.materials = [];
    ex.actions = [];
    ex.ptsA = [];
    ex.ptsE = [];
    ex.excluded = [];
    ex.fit = null;
    if (ex.shadow) ex.shadow.visible = false;
    ex.pivot.visible = false;
    ex.state = 'idle';
    this.onState(slug, 'idle', ex);
  }

  /** Встроить загруженную модель: центр, радиус 1, части, якоря, действие, габариты для кадрирования. */
  install(ex: Exhibit, model: Object3D): void {
    // узлы действия вне габарита (палец: fitExclude / hidden) — не раздувают нормировку и кадрирование
    const excluded: Object3D[] = [];
    model.traverse((o) => {
      const act = (o.userData as { action?: { fitExclude?: unknown; hidden?: unknown } }).action;
      if (act && (act.fitExclude === true || act.hidden === true)) excluded.push(o);
    });
    for (const o of excluded) o.visible = false;
    model.updateMatrixWorld(true);
    let box = visibleBox(model);
    if (box.isEmpty()) box = new Box3().setFromObject(model);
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
    // смещения extras.* заданы в координатах корня → в систему родителя каждого узла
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
    const prep = (mat: Material) => {
      if (mat.name === 'accent') (mat as MeshStandardMaterial).color?.copy(this.signal);
      mat.userData.baseOpacity = mat.opacity;
      // всегда в прозрачном проходе (с записью глубины): проявление без перекомпиляции шейдеров на лету
      mat.transparent = true;
      mat.depthWrite = true;
    };
    // действие (R36): узлы и материалы до сбора списка материалов — клоны материалов узлов действия тоже проявляются
    ex.actions = this.bindActions(ex.slug, model, toParent, prep);
    const mats = new Set<Material>();
    model.traverse((o) => {
      const m = (o as Mesh).material as Material | Material[] | undefined;
      if (!m) return;
      for (const mat of Array.isArray(m) ? m : [m]) {
        if (!mats.has(mat)) prep(mat);
        mats.add(mat);
      }
    });
    ex.materials = [...mats];

    // габариты для кадрирования (в осях опоры: norm ещё не в позе) — собранная и разнесённая
    const bA = visibleBox(norm);
    ex.boxA = [bA.min.toArray() as V3, bA.max.toArray() as V3];
    ex.ptsA = meshCorners(norm);
    this.applyExplode(ex, 1, null);
    model.updateMatrixWorld(true);
    const bE = visibleBox(norm);
    ex.boxE = [bE.min.toArray() as V3, bE.max.toArray() as V3];
    ex.ptsE = meshCorners(norm);
    const es = bE.getBoundingSphere(new Sphere());
    ex.fitRadius = Math.max(1, es.radius + es.center.length() * 0.5);
    this.applyExplode(ex, 0, null);
    for (const o of excluded) o.visible = true;
    ex.excluded = excluded;
    // N1: палец (узел подхода вне габарита) — соразмерно датчику и внутри рамки собранной модели
    for (const a of ex.actions) if (a.track.kind === 'approach') a.nodes.forEach((_, i) => (a.hidden[i] || excluded.includes(a.nodes[i]!)) && fitApproach(ex, a, i, norm));
    for (const a of ex.actions) this.applyAction(a, 0, 0);
    ex.holder.add(norm);
    ex.fit = null;
    this.placeShadow(ex);
  }

  /** R42: тень-подложка — эллипс под низом собранной модели, по её габариту в плане (в осях опоры). */
  private placeShadow(ex: Exhibit): void {
    if (!ex.shadow) {
      const mat = new MeshBasicMaterial({ map: shadowTexture(), color: SHADOW.color, transparent: true, depthWrite: false, opacity: 0, toneMapped: false });
      ex.shadow = new Mesh(new PlaneGeometry(1, 1), mat);
      ex.shadow.rotation.x = -Math.PI / 2;
      ex.shadow.renderOrder = -1;
      ex.shadow.name = 'contact_shadow';
      ex.pivot.add(ex.shadow);
    }
    const [mn, mx] = ex.boxA;
    const w = Math.max(0.5, (mx[0] - mn[0]) * SHADOW.spread);
    const d = Math.max(0.5, (mx[2] - mn[2]) * SHADOW.spread);
    ex.shadow.scale.set(w, d, 1);
    ex.shadow.position.set((mn[0] + mx[0]) / 2 + SHADOW.shift * w, mn[1] - SHADOW.gap, (mn[2] + mx[2]) / 2);
    ex.shadow.visible = true;
  }

  /** Связать дорожки действия с узлами и материалами модели (нет — дорожка пропускается). */
  private bindActions(slug: string, model: Object3D, toParent: (n: Object3D, v: Vector3) => Vector3, prep: (m: Material) => void): ActionBind[] {
    const spec = ACTIONS[slug];
    if (!spec) return [];
    const out: ActionBind[] = [];
    const partNodes = new Set<Object3D>();
    model.traverse((o) => {
      if (Array.isArray((o.userData as { explode?: unknown }).explode)) partNodes.add(o);
    });
    const vec = (v: unknown) => (Array.isArray(v) && v.length === 3 && v.every((x) => typeof x === 'number') ? new Vector3(...(v as [number, number, number])) : null);
    for (const track of spec.tracks) {
      const nodes: Object3D[] = [];
      for (const name of track.nodes ?? []) {
        const n = model.getObjectByName(name);
        if (n) nodes.push(n);
      }
      const bind: ActionBind = { track, nodes: [], isPart: [], base: [], off: [], hidden: [], fade: [], baseQ: [], axis: [], angle: [], mats: [], screen: null };
      if (track.kind === 'glow' || track.kind === 'screen') {
        // материалы по имени; нет — свои копии материалов узла (общий материал не загорится целиком)
        const found: MeshStandardMaterial[] = [];
        const names = new Set(track.materials);
        model.traverse((o) => {
          const m = (o as Mesh).material as Material | Material[] | undefined;
          for (const mat of m ? (Array.isArray(m) ? m : [m]) : []) if (names.has(mat.name) && 'emissive' in mat && !found.includes(mat as MeshStandardMaterial)) found.push(mat as MeshStandardMaterial);
        });
        if (!found.length) {
          for (const n of nodes) {
            n.traverse((o) => {
              const mesh = o as Mesh;
              if (!mesh.isMesh) return;
              const list = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
              const cl = list.map((m) => {
                const c = (m as Material).clone();
                prep(c);
                return c;
              });
              mesh.material = Array.isArray(mesh.material) ? cl : cl[0]!;
              for (const c of cl) if ('emissive' in c) found.push(c as MeshStandardMaterial);
            });
          }
        }
        for (const m of found) {
          const glow = (m.userData as { glow?: { color?: unknown; intensity?: unknown } }).glow;
          const intensity = typeof glow?.intensity === 'number' ? glow.intensity : track.fallback.intensity;
          // цвет — emissiveFactor файла; чёрный (чужая модель) — из extras.glow.color или сценария
          if (m.emissive.r + m.emissive.g + m.emissive.b < 1e-4) m.emissive.set(typeof glow?.color === 'string' ? glow.color : track.fallback.color);
          bind.mats.push({ m, intensity, base: m.emissiveIntensity ?? 0 });
        }
        if (track.kind === 'screen' && found.length) bind.screen = makeScreen(found, nodes, track.fallback.color);
        if (!bind.mats.length) continue;
        out.push(bind);
        continue;
      }
      for (const n of nodes) {
        const act = ((n.userData as { action?: Record<string, unknown> }).action ?? {}) as Record<string, unknown>;
        let off: Vector3 | null = null;
        if (track.kind === 'approach') {
          const target = vec(act.target);
          if (!target) continue; // некуда вести
          const from = vec(act.from) ?? n.position.clone();
          off = toParent(n, target.sub(from));
        } else if (track.kind === 'press') {
          const axis = (vec(act.axis) ?? new Vector3(0, -1, 0)).normalize();
          const depth = typeof act.depth === 'number' ? act.depth : 0.01;
          off = toParent(n, axis.multiplyScalar(depth));
        } else off = new Vector3();
        bind.nodes.push(n);
        bind.isPart.push(partNodes.has(n));
        bind.base.push(n.position.clone());
        bind.off.push(off);
        bind.hidden.push(act.hidden === true);
        // скрытый узел подхода (палец) проявляется и гаснет плавно: свои копии материалов
        const fade: Material[] = [];
        if (track.kind === 'approach' && act.hidden === true) {
          n.traverse((o) => {
            const mesh = o as Mesh;
            if (!mesh.isMesh) return;
            const list = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
            const cl = list.map((m) => {
              const c = (m as Material).clone();
              prep(c);
              return c;
            });
            mesh.material = Array.isArray(mesh.material) ? cl : cl[0]!;
            fade.push(...cl);
          });
        }
        bind.fade.push(fade);
        bind.baseQ.push(n.quaternion.clone());
        bind.axis.push((vec(act.axis) ?? new Vector3(0, 1, 0)).normalize());
        bind.angle.push((typeof act.angle === 'number' ? act.angle : 90) * DEG);
      }
      if (bind.nodes.length) out.push(bind);
    }
    return out;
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

  private readonly tmpQ = new Quaternion();

  /** Одна дорожка действия во время ts (с от начала); time — секунды (бегущая волна экрана). */
  private applyAction(b: ActionBind, ts: number, time: number): void {
    const tr = b.track;
    const v = keysAt(tr.keys, ts);
    b.nodes.forEach((n, i) => {
      if (tr.kind === 'approach' || tr.kind === 'press') {
        if (!b.isPart[i]) n.position.copy(b.base[i]!);
        n.position.addScaledVector(b.off[i]!, v);
        if (tr.kind === 'approach') {
          n.visible = approachVisible(v, b.hidden[i]!);
          // плавно: первые 40 % подхода — проявление (не «выскакивает» у края рамки), так же — гаснет на уходе
          const f = b.hidden[i] ? Math.min(1, v / 0.4) : 1;
          for (const m of b.fade[i] ?? []) m.userData.fade = f * f * (3 - 2 * f);
        }
      } else if (tr.kind === 'rotate') {
        n.quaternion.copy(b.baseQ[i]!).multiply(this.tmpQ.setFromAxisAngle(b.axis[i]!, b.angle[i]! * v));
      }
    });
    for (const g of b.mats) g.m.emissiveIntensity = g.base + (g.intensity - g.base) * v;
    if (b.screen && v > 0.002) drawScreen(b.screen, time, v);
  }

  /** Начало кадра: обнулить счётчик видимых. */
  beginFrame(): void {
    this.visibleCount = 0;
  }

  /** Кадрирование для области (кэш по размеру области и окна). */
  private fitFor(ex: Exhibit, spec: FitSpec): NonNullable<Exhibit['fit']> {
    const bw = Math.round((spec.box.right - spec.box.left) / 4);
    const bh = Math.round((spec.box.bottom - spec.box.top) / 4);
    const key = `${bw}|${bh}|${spec.vw}|${spec.vh}|${Math.round(spec.maxW ?? 0)}|${Math.round(spec.maxH ?? 0)}`;
    if (ex.fit && ex.fit.key === key) return ex.fit;
    // каждый ракурс пина — отдельный набор точек (вершины габаритов сеток): рамка не «дышит» при повороте,
    // и модель не мельчит из-за огибающей всех ракурсов
    const sets = (p: V3[], b: [V3, V3]) => {
      const c = p.length ? p : boxCorners(b[0], b[1]);
      return FIT_SAMPLES.map(([pitch, yaw]) => rotateYXZ(c, (pitch + ex.pitchOffset) * DEG, (yaw + ex.yawOffset) * DEG, 0));
    };
    const center = { x: (spec.box.left + spec.box.right) / 2, y: (spec.box.top + spec.box.bottom) / 2 };
    const a = fitDistanceAll(sets(ex.ptsA, ex.boxA), { ...spec, center });
    // разнесённый вид — с запасом под подписи: EXPLODED_FIT ширины и высоты области (подписи — за рамкой)
    const bwPx = spec.box.right - spec.box.left;
    const bhPx = spec.box.bottom - spec.box.top;
    const e = fitDistanceAll(sets(ex.ptsE, ex.boxE), { ...spec, center, maxW: Math.min(spec.maxW ?? bwPx, bwPx * EXPLODED_FIT.w), maxH: Math.min(spec.maxH ?? bhPx, bhPx * EXPLODED_FIT.h) });
    ex.fit = {
      key,
      dA: a.distance,
      dE: Math.max(a.distance, e.distance),
      offA: [a.pivotPx.x - center.x, a.pivotPx.y - center.y],
      offE: [e.pivotPx.x - center.x, e.pivotPx.y - center.y],
    };
    return ex.fit;
  }

  /**
   * Поставить модель по состоянию витрины в область spec (core/framing.ts → exhibitSpec) и проиграть действие.
   * actionT — часы действия 0…1 (core/actions.ts → actionClock).
   */
  apply(slug: string, st: ShowcaseState, spec: FitSpec | null, eases: Eases, time: number, paused: boolean, actionT = 0): void {
    const ex = this.exhibits.get(slug);
    if (!ex) return;
    const box = spec?.box;
    const show = ex.state === 'ready' && st.visible && !!box && box.right - box.left > 8 && box.bottom - box.top > 8;
    ex.pivot.visible = show;
    ex.opacity = show ? st.opacity : 0;
    if (!show || !spec) return;
    this.visibleCount++;
    const { vw, vh } = spec;
    const tan = Math.tan((SHOWCASE_FOV * DEG) / 2);
    const aspect = vw / vh;
    const fit = this.fitFor(ex, spec);
    const ke = eases.traverse(Math.min(1, st.explode * 1.6));
    const d0 = fit.dA + (fit.dE - fit.dA) * ke;
    const d = d0 * (1 + st.depth * 0.18);
    const cx = (spec.box.left + spec.box.right) / 2 + fit.offA[0] + (fit.offE[0] - fit.offA[0]) * ke;
    const cy = (spec.box.top + spec.box.bottom) / 2 + fit.offA[1] + (fit.offE[1] - fit.offA[1]) * ke;
    const nx = (cx / vw) * 2 - 1;
    const ny = 1 - (cy / vh) * 2 + st.rise * 2;
    ex.pivot.position.set(nx * tan * aspect * d, ny * tan * d, -d);
    ex.pivot.scale.setScalar(st.scale);
    // повернуть объект к камере (камера в начале координат): лёгкий доворот к центру кадра
    const face = Math.atan2(ex.pivot.position.x, d);
    const pitch = Math.max(-10, Math.min(60, st.pitchDeg + ex.pitchOffset));
    ex.pivot.rotation.set(pitch * DEG, (st.yawDeg + ex.yawOffset) * DEG + face, 0);
    this.applyExplode(ex, st.explode, eases.traverse);
    const ts = actionT * (ACTIONS[ex.slug]?.duration ?? 3);
    for (const a of ex.actions) this.applyAction(a, ts, paused ? 0 : time);

    // проявление (материалы с install() в прозрачном проходе, глубина пишется — перекрытия верные)
    const op = st.opacity;
    for (const m of ex.materials) m.opacity = ((m.userData.baseOpacity as number) ?? 1) * op * ((m.userData.fade as number | undefined) ?? 1);
    // R42: тень-подложка слабеет на разлёте (части поднимаются) и при взгляде сверху
    if (ex.shadow) (ex.shadow.material as MeshBasicMaterial).opacity = shadowOpacity(op, ke, pitch);
    ex.pivot.updateMatrixWorld(true);
  }

  /** Экранный габарит модели сейчас (px окна): проекция габарита видимых частей. */
  screenRect(ex: Exhibit, vw: number, vh: number): Rect {
    // палец и прочие узлы вне габарита не раздувают рамку HUD (они сами держатся внутри неё — fitApproach);
    // вершины габаритов отдельных сеток — рамка по силуэту, а не по общей коробке (на повороте не «пухнет»)
    const corners = meshCorners(ex.holder, ex.excluded);
    if (!corners.length) return { left: 0, top: 0, right: 0, bottom: 0 };
    const v = new Vector3();
    const pts = corners.map((p) => {
      v.set(p[0], p[1], p[2]).project(this.camera);
      return { x: (v.x * 0.5 + 0.5) * vw, y: (-v.y * 0.5 + 0.5) * vh };
    });
    return boundsOf(pts);
  }

  /** Точки «орбиты» (эллипс на плоскости под моделью) на экране, px. */
  orbitPoints(ex: Exhibit, vw: number, vh: number, n = 56): Array<{ x: number; y: number }> {
    const y = ex.boxA[0][1] - 0.04;
    const r = Math.max(0.9, ex.fitRadius * 0.78);
    const out: Array<{ x: number; y: number }> = [];
    const v = new Vector3();
    for (let i = 0; i <= n; i++) {
      const a = (i / n) * Math.PI * 2;
      v.set(Math.cos(a) * r, y, Math.sin(a) * r).applyMatrix4(ex.pivot.matrixWorld).project(this.camera);
      out.push({ x: (v.x * 0.5 + 0.5) * vw, y: (-v.y * 0.5 + 0.5) * vh });
    }
    return out;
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
    for (const ex of this.exhibits.values()) ex.fit = null;
  }

  dispose(): void {
    for (const ex of this.exhibits.values()) {
      disposeTree(ex.holder);
      for (const a of ex.actions) a.screen?.tex.dispose();
      if (ex.shadow) {
        ex.shadow.geometry.dispose();
        (ex.shadow.material as MeshBasicMaterial).dispose();
      }
    }
    shadowTex?.dispose();
    shadowTex = null;
    this.exhibits.clear();
    this.env?.dispose();
  }
}

/** Обход видимых узлов без поддеревьев skip. */
function walkVisible(o: Object3D, skip: readonly Object3D[], fn: (o: Object3D) => void): void {
  if (!o.visible || skip.includes(o)) return;
  fn(o);
  for (const c of o.children) walkVisible(c, skip, fn);
}

/** Габарит видимых сеток (невидимые — например, палец до «действия» — не раздувают рамку HUD); skip — исключить поддеревья. */
export function visibleBox(root: Object3D, skip: readonly Object3D[] = []): Box3 {
  root.updateWorldMatrix(true, true);
  const out = new Box3();
  const tmp = new Box3();
  walkVisible(root, skip, (o) => {
    const g = (o as Mesh).geometry as BufferGeometry | undefined;
    if (!(o as Mesh).isMesh || !g) return;
    if (!g.boundingBox) g.computeBoundingBox();
    if (!g.boundingBox) return;
    tmp.copy(g.boundingBox).applyMatrix4(o.matrixWorld);
    out.union(tmp);
  });
  return out;
}

/** Вершины габаритов видимых сеток (в мировых осях root) — плотная оболочка модели для кадрирования (≤ 8·сеток точек). */
export function meshCorners(root: Object3D, skip: readonly Object3D[] = []): V3[] {
  root.updateWorldMatrix(true, true);
  const out: V3[] = [];
  const v = new Vector3();
  walkVisible(root, skip, (o) => {
    const g = (o as Mesh).geometry as BufferGeometry | undefined;
    if (!(o as Mesh).isMesh || !g) return;
    if (!g.boundingBox) g.computeBoundingBox();
    const bb = g.boundingBox;
    if (!bb || bb.isEmpty()) return;
    for (const c of boxCorners(bb.min.toArray() as V3, bb.max.toArray() as V3)) out.push(v.set(...c).applyMatrix4(o.matrixWorld).toArray() as V3);
  });
  return out;
}

/** R42: тень-подложка моделей витрины. */
export const SHADOW = {
  /** цвет — ink дизайн-токенов (#0B1E6B): тень «в палитре», не серая */
  color: 0x0b1e6b,
  /** сила в собранном виде */
  opacity: 0.34,
  /** эллипс шире габарита в плане */
  spread: 1.35,
  /** ниже низа модели (доля радиуса) */
  gap: 0.015,
  /** сдвиг вправо (свет слева), доля ширины */
  shift: 0.06,
};

/** Сила тени-подложки: видимость модели op, разлёт ke 0…1, наклон pitch° (сверху тень под моделью не видна). */
export function shadowOpacity(op: number, ke: number, pitchDeg: number): number {
  const top = Math.max(0, Math.min(1, (pitchDeg - 35) / 25));
  return SHADOW.opacity * Math.max(0, Math.min(1, op)) * (1 - 0.55 * Math.max(0, Math.min(1, ke))) * (1 - 0.6 * top);
}

let shadowTex: DataTexture | null = null;
/** Радиальный градиент (гаусс) 64×64 — альфа; цвет задаёт материал. Одна текстура на все модели. */
function shadowTexture(): DataTexture {
  if (shadowTex) return shadowTex;
  const N = 64;
  const px = new Uint8Array(N * N * 4);
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const u = (x + 0.5) / N * 2 - 1;
      const v = (y + 0.5) / N * 2 - 1;
      const r2 = u * u + v * v;
      const a = r2 >= 1 ? 0 : Math.exp(-r2 * 3.2) * (1 - r2) ** 1.5;
      const i = (y * N + x) * 4;
      px[i] = px[i + 1] = px[i + 2] = 255;
      px[i + 3] = Math.round(a * 255);
    }
  }
  shadowTex = new DataTexture(px, N, N);
  shadowTex.needsUpdate = true;
  return shadowTex;
}

/** Запас разнесённого вида под подписи (доли области модели): подписи выносятся за рамку. */
export const EXPLODED_FIT = { w: 0.9, h: 0.88 };

/** Палец (узел подхода вне габарита): не больше 1,3 диаметра датчика, внутри рамки HUD собранной модели (N1). */
export const APPROACH_FIT = {
  /** наибольший размер узла — доля диаметра датчика (части под точкой касания) */
  sizeOfSensor: 1.3,
  /** запасной размер, если датчик не найден, — доля наибольшего размера собранной модели */
  sizeOfModel: 0.4,
  /** рамка: экранный габарит собранной модели + поле (доля большей стороны рамки) — как уголки HUD с отступом */
  margin: 0.1,
  /** раунд 3 (R3-3): над моделью поля нет — там HUD-таб «название · модель временная»; палец его не закрывает */
  marginTop: 0,
  /** ракурсы действия (наклон, поворот °; к ним — extras.view модели): действие идёт в конце пина (q ≥ 0,6) */
  views: [[30, 20], [27, 30], [24, 40]] as Array<[number, number]>,
  /** путь подхода не короче этой доли исходного */
  minTravel: 0.2,
};

/**
 * N1: узел подхода (палец) соразмерен датчику и в ракурсах действия не выходит за рамку HUD собранной модели —
 * ни в точке касания, ни в начале пути. Масштаб — вокруг начала координат узла (подушечка пальца касается стекла),
 * разворот вокруг вертикали — если так палец помещается заметно крупнее (тело пальца над платой, а не за краем),
 * путь — исходный или только его горизонтальная часть («вход сбоку по оси модели»), укорочен от точки касания.
 * Проверка — проекция (без перспективы) в осях камеры для ракурсов APPROACH_FIT.views. Оси — нормализованные (norm не в позе).
 */
export function fitApproach(ex: Exhibit, b: ActionBind, i: number, norm: Object3D): void {
  const n = b.nodes[i]!;
  const parent = n.parent;
  if (!parent) return;
  const F = APPROACH_FIT;
  const big = Math.max(...[0, 1, 2].map((k) => ex.boxA[1][k]! - ex.boxA[0][k]!));
  const views = F.views.map(([p, y]) => [(p + ex.pitchOffset) * DEG, (y + ex.yawOffset) * DEG] as const);
  const frames = views.map(([p, y]) => {
    const r = boundsOf(rotateYXZ(boxCorners(ex.boxA[0], ex.boxA[1]), p, y, 0).map(([x, yy]) => ({ x, y: yy })));
    const m = F.margin * Math.max(r.right - r.left, r.bottom - r.top);
    // оси Y вверх: bottom (max y) — визуальный верх модели
    return { left: r.left - m, right: r.right + m, top: r.top - m, bottom: r.bottom + F.marginTop * Math.max(r.right - r.left, r.bottom - r.top) };
  });
  const wasVisible = n.visible;
  n.visible = true;
  const target = b.base[i]!.clone().add(b.off[i]!);
  const boxAt = (pos: Vector3): Box3 => {
    n.position.copy(pos);
    n.updateMatrixWorld(true);
    return new Box3().setFromObject(n);
  };
  const inside = (bx: Box3): boolean => {
    if (bx.isEmpty()) return true;
    const c = boxCorners(bx.min.toArray() as V3, bx.max.toArray() as V3);
    return views.every(([p, y], k) => {
      const r = boundsOf(rotateYXZ(c, p, y, 0).map(([x, yy]) => ({ x, y: yy })));
      const f = frames[k]!;
      return r.left >= f.left && r.right <= f.right && r.top >= f.top && r.bottom <= f.bottom;
    });
  };
  // точка касания и датчик под ней: наибольшая часть, чей габарит в плане содержит точку, но не вся модель
  const tip = new Vector3();
  n.position.copy(target);
  norm.updateMatrixWorld(true);
  n.getWorldPosition(tip);
  let sensor = 0;
  for (const p of ex.parts) {
    if (p.node === n) continue;
    const pb = new Box3().setFromObject(p.node);
    if (pb.isEmpty() || tip.x < pb.min.x || tip.x > pb.max.x || tip.z < pb.min.z || tip.z > pb.max.z) continue;
    const d = Math.max(pb.max.x - pb.min.x, pb.max.z - pb.min.z);
    if (d <= 0.7 * big && d > sensor) sensor = d;
  }
  const limit = sensor > 0 ? F.sizeOfSensor * sensor : F.sizeOfModel * big;
  const s0 = n.scale.clone();
  const q0 = n.quaternion.clone();
  // ось «вверх» модели в осях родителя узла
  const upLocal = new Vector3(0, 1, 0).applyQuaternion(parent.getWorldQuaternion(new Quaternion()).invert()).normalize();
  const sizeOf = (bx: Box3) => {
    const v = bx.getSize(new Vector3());
    return Math.max(v.x, v.y, v.z);
  };
  const largestInside = (hiIn: number, test: (k: number) => boolean, floor = 0): number => {
    if (test(hiIn)) return hiIn;
    let lo = floor;
    let hi = hiIn;
    for (let k = 0; k < 24; k++) {
      const mid = (lo + hi) / 2;
      if (test(mid)) lo = mid;
      else hi = mid;
    }
    return lo;
  };
  let best = { s: -1, yaw: 0 };
  for (const yaw of [0, Math.PI, Math.PI / 2, -Math.PI / 2]) {
    n.quaternion.copy(q0).premultiply(new Quaternion().setFromAxisAngle(upLocal, yaw));
    n.scale.copy(s0);
    const full = sizeOf(boxAt(target));
    const cap = full > 1e-6 ? Math.min(1, limit / full) : 1;
    const sc = largestInside(cap, (k) => {
      n.scale.copy(s0).multiplyScalar(k);
      return inside(boxAt(target));
    });
    // разворот — только если заметно крупнее (иначе — как задумал 3D-дизайнер)
    if (best.s < 0 || sc > best.s * 1.15) best = { s: sc, yaw };
  }
  const turn = new Quaternion().setFromAxisAngle(upLocal, best.yaw);
  n.quaternion.copy(q0).premultiply(turn);
  // совсем не помещается — всё равно соразмерно датчику (вне рамки, но не на пол-экрана)
  const s = best.s > 1e-3 ? best.s : Math.min(1, limit / Math.max(1e-6, sizeOf(boxAt(target))));
  n.scale.copy(s0).multiplyScalar(s);
  // путь подхода: исходный (развёрнутый вместе с пальцем) или его горизонтальная часть — что длиннее помещается
  const offFull = b.off[i]!.clone().applyQuaternion(turn);
  const offFlat = offFull.clone().addScaledVector(upLocal, -offFull.dot(upLocal));
  let off = offFull.clone().multiplyScalar(F.minTravel);
  for (const cand of [offFull, offFlat]) {
    if (cand.lengthSq() < 1e-10) continue;
    const k = largestInside(1, (kk) => inside(boxAt(target.clone().sub(cand.clone().multiplyScalar(kk)))), 0);
    const len = cand.length() * Math.max(k, F.minTravel * (cand === offFull ? 1 : 0));
    if (len > off.length() + 1e-9) off = cand.clone().multiplyScalar(Math.max(k, 1e-3));
  }
  b.off[i] = off;
  b.base[i] = target.clone().sub(off);
  b.baseQ[i] = n.quaternion.clone();
  n.position.copy(b.base[i]!);
  n.visible = wasVisible;
  n.updateMatrixWorld(true);
  n.userData.fit = { scale: s, yawDeg: Math.round((best.yaw * 180) / Math.PI), travel: off.length() / Math.max(1e-9, offFull.length()), sensor, limit };
}


/** Экран OLED: холст с бегущей синусоидой как emissiveMap (назначается до компиляции — без перекомпиляции на лету). */
function makeScreen(mats: MeshStandardMaterial[], nodes: Object3D[], color: string): ActionBind['screen'] {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 96;
  let ctx: CanvasRenderingContext2D | null = null;
  try {
    ctx = canvas.getContext('2d');
  } catch {
    ctx = null;
  }
  if (!ctx || typeof ctx.fillRect !== 'function') return null;
  const tex = new CanvasTexture(canvas);
  tex.colorSpace = SRGBColorSpace;
  for (const m of mats) {
    m.emissiveMap = tex;
    m.emissive.setRGB(1, 1, 1);
    m.needsUpdate = true;
  }
  // у сетки экрана может не быть UV — плоская развёртка по двум большим осям габарита
  for (const n of nodes) {
    n.traverse((o) => {
      const g = (o as Mesh).geometry as BufferGeometry | undefined;
      if (!(o as Mesh).isMesh || !g || g.getAttribute('uv')) return;
      const pos = g.getAttribute('position');
      if (!pos) return;
      g.computeBoundingBox();
      const bb = g.boundingBox!;
      const size = bb.getSize(new Vector3());
      const axes = [0, 1, 2].sort((a, b) => size.getComponent(b) - size.getComponent(a));
      const [ua, va] = [axes[0]!, axes[1]!];
      const uv = new Float32Array(pos.count * 2);
      for (let i = 0; i < pos.count; i++) {
        const p = [pos.getX(i), pos.getY(i), pos.getZ(i)];
        uv[i * 2] = (p[ua]! - bb.min.getComponent(ua)) / Math.max(1e-6, size.getComponent(ua));
        uv[i * 2 + 1] = (p[va]! - bb.min.getComponent(va)) / Math.max(1e-6, size.getComponent(va));
      }
      g.setAttribute('uv', new BufferAttribute(uv, 2));
    });
  }
  const s = { ctx, tex, w: canvas.width, h: canvas.height, color };
  drawScreen(s, 0, 0);
  return s;
}

function drawScreen(s: NonNullable<ActionBind['screen']>, time: number, on: number): void {
  const { ctx, w, h } = s;
  ctx.fillStyle = '#02070c';
  ctx.fillRect(0, 0, w, h);
  if (on <= 0.002) {
    s.tex.needsUpdate = true;
    return;
  }
  // сетка осциллографа
  ctx.globalAlpha = 0.22 * on;
  ctx.strokeStyle = s.color;
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let x = 0; x <= w; x += w / 8) {
    ctx.moveTo(x, 0);
    ctx.lineTo(x, h);
  }
  for (let y = 0; y <= h; y += h / 4) {
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
  }
  ctx.stroke();
  // бегущая синусоида
  ctx.globalAlpha = on;
  ctx.lineWidth = 3;
  ctx.beginPath();
  const phase = time * 5;
  for (let i = 0; i <= 64; i++) {
    const x = i / 64;
    const y = sineSample(x, phase) * h;
    if (i === 0) ctx.moveTo(x * w, y);
    else ctx.lineTo(x * w, y);
  }
  ctx.stroke();
  ctx.globalAlpha = 1;
  s.tex.needsUpdate = true;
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

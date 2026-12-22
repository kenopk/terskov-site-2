/**
 * Окно «Вид А» (концепт v3.1 §2.3, §7) — что страница отдаёт сцене сверх src/client/scene-contract.ts.
 * Файл контракта — зона сцены, поэтому новые поля описаны здесь и в docs/requests/scene.md (заявки ФС-С31…);
 * в ctx они приходят дополнительными необязательными полями (version по-прежнему 4).
 *
 * Разметка (src/render/pages.ts → viewWindow):
 *   <aside class="view">                          колонка 7–12 (ПК) / полоса под шапкой (телефон, sticky)
 *     <figure data-scene-view>                    ОКНО: сцена рисует всё 3D внутри его getBoundingClientRect()
 *       [data-scene-mount]                        ctx.canvasHost — position: absolute; inset: 0 внутри окна
 *       [data-scene-layer]                        ctx.layer — слой выносок, absolute; inset: 0 внутри окна
 *       [data-drone-slot]                         ctx.layout.droneSlot — центр окна
 *   Окно — `contain: layout paint`: fixed-потомки позиционируются от окна и обрезаются им.
 *   На окне: data-sheet-now="<лист>", data-project="<slug выбранного проекта>" (лист «Пет-проекты»).
 */
import type { SheetId } from '../../shared/flight.ts';

export interface FlightApi {
  /** Прогресс полёта 0…1 по ключам концепта (каждый лист — ровно свой отрезок, см. src/shared/flight.ts) */
  progress(): number;
  /** Текущий лист: id, индекс 0…4, доля пройденного 0…1 */
  sheet(): { id: SheetId; index: number; p: number };
}

export interface ProjectsApi {
  /** slug выбранной строки перечня (управляет моделью в окне) */
  selected(): string | null;
  /** Лист «Пет-проекты» сейчас текущий */
  active(): boolean;
}

/** Дополнительные поля ctx для сцены v3.1 (все необязательны для сцены). */
export interface SceneContextV31 {
  layout: {
    /** Окно «Вид А» ([data-scene-view]) — прямоугольник, внутри которого рисуется 3D */
    view: HTMLElement;
    /** Листы по порядку: hero, education, experience, projects, contacts ([data-sheet-block]) */
    sheets: Partial<Record<SheetId, HTMLElement>>;
  };
  flight: FlightApi;
  projects: ProjectsApi;
}

/** DOM-события страницы (document), detail — см. тип */
export const PROJECT_SELECT_EVENT = 'sheet:projectselect';
export const SHEET_CHANGE_EVENT = 'sheet:change';
export interface ProjectSelectDetail { slug: string | null }
export interface SheetChangeDetail { id: SheetId; index: number }

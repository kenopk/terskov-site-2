/** Отладочный оверлей сцены: ?debug в адресе. fps, время кадра (CPU), фаза хореографии, секция, режим. */
export interface DebugInfo {
  fps: number;
  cpuMs: number;
  phase: string;
  section: string;
  wP: number;
  speed: number;
  dpr: number;
  sky: string;
  /** доп. строка (витрина) */
  extra?: string;
}

export class DebugOverlay {
  private readonly el: HTMLPreElement;
  private acc = { n: 0, fps: 0, cpu: 0, cpuMax: 0 };
  private last = 0;

  constructor() {
    this.el = document.createElement('pre');
    this.el.setAttribute('aria-hidden', 'true');
    Object.assign(this.el.style, {
      position: 'fixed', left: '8px', bottom: '8px', zIndex: '1000', margin: '0', padding: '8px 10px',
      font: '12px/1.4 ui-monospace, monospace', color: '#e9f0ff', background: 'rgba(8, 16, 48, 0.72)',
      borderRadius: '6px', pointerEvents: 'none', whiteSpace: 'pre',
    });
    document.body.appendChild(this.el);
  }

  update(d: DebugInfo): void {
    const a = this.acc;
    a.n++;
    a.fps += d.fps;
    a.cpu += d.cpuMs;
    a.cpuMax = Math.max(a.cpuMax, d.cpuMs);
    const now = performance.now();
    if (now - this.last < 250) return;
    this.last = now;
    this.el.textContent = [
      `fps ${(a.fps / a.n).toFixed(0)}  кадр CPU ${(a.cpu / a.n).toFixed(2)} мс (макс ${a.cpuMax.toFixed(1)})`,
      `фаза ${d.phase}  wP ${d.wP.toFixed(2)}  v ${d.speed.toFixed(2)} ед./с`,
      `секция ${d.section}`,
      `dpr ${d.dpr}  небо ${d.sky}`,
      d.extra ?? '',
    ].filter(Boolean).join('\n');
    this.acc = { n: 0, fps: 0, cpu: 0, cpuMax: 0 };
  }

  destroy(): void {
    this.el.remove();
  }
}

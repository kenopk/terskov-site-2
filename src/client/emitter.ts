/** Маленький типизированный эмиттер (события страницы для сцены). */
export class Emitter<E> {
  private map = new Map<keyof E, Set<(d: never) => void>>();

  on<K extends keyof E>(type: K, fn: (detail: E[K]) => void): () => void {
    let set = this.map.get(type);
    if (!set) this.map.set(type, (set = new Set()));
    set.add(fn as (d: never) => void);
    return () => set.delete(fn as (d: never) => void);
  }

  emit<K extends keyof E>(type: K, detail: E[K]): void {
    this.map.get(type)?.forEach((fn) => {
      try {
        (fn as (d: E[K]) => void)(detail);
      } catch (e) {
        console.error(`emitter ${String(type)}:`, e);
      }
    });
  }
}

const SETTLED_MS = 250;

type Sight = { isClear: boolean; at: number };

function isClear(entry: IntersectionObserverEntry | undefined): boolean {
  if (!entry || !('isVisible' in entry) || entry.isVisible !== true) return false;
  const { width, height } = entry.boundingClientRect;
  const shown = entry.intersectionRect;
  return shown.width >= Math.min(width, innerWidth) - 1 && shown.height >= Math.min(height, innerHeight) - 1;
}

const watching = { threshold: [0, 0.25, 0.5, 0.75, 0.9, 1], trackVisibility: true, delay: 100 };

/**
 * Lets a person's choice through only when they could see what they chose: Chrome itself says that nothing covers,
 * fades or clips this page, and it has not just appeared or moved under the pointer.
 */
export class Guard {
  readonly #target: Element;
  #sight: Sight = { isClear: false, at: performance.now() };
  #movedAt = performance.now();
  #offset: { x: number; y: number } | null = null;

  constructor(target: Element) {
    this.#target = target;
    new IntersectionObserver((entries) => this.#see(isClear(entries.at(-1))), watching).observe(target);
    for (const type of ['pointermove', 'pointerdown'] as const) window.addEventListener(type, (event) => this.#follow(event), { capture: true });
  }

  moved(): void {
    this.#movedAt = performance.now();
  }

  #see(clear: boolean): void {
    if (clear !== this.#sight.isClear) this.#sight = { isClear: clear, at: performance.now() };
  }

  #follow(event: PointerEvent): void {
    const offset = { x: event.screenX - event.clientX, y: event.screenY - event.clientY };
    if (this.#offset && Math.abs(offset.x - this.#offset.x) + Math.abs(offset.y - this.#offset.y) > 2) this.moved();
    this.#offset = offset;
  }

  async allows(event?: Event): Promise<boolean> {
    if (event && !event.isTrusted) return false;
    const now = performance.now();
    const isSettled = this.#sight.isClear && now - this.#sight.at >= SETTLED_MS && now - this.#movedAt >= SETTLED_MS;
    return isSettled && this.#looksClearNow();
  }

  #looksClearNow(): Promise<boolean> {
    const { promise, resolve } = Promise.withResolvers<boolean>();
    const observer = new IntersectionObserver((entries) => {
      observer.disconnect();
      resolve(isClear(entries.at(-1)));
    }, watching);
    observer.observe(this.#target);
    return promise;
  }
}

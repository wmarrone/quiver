/** Gives Recharts a content rect so scale-based marks (M, U, CNT) paint in jsdom. */
export function installAudiogramResizeObserver(): void {
  const rect = {
    width: 480,
    height: 520,
    top: 0,
    left: 0,
    bottom: 520,
    right: 480,
    x: 0,
    y: 0,
    toJSON() {
      return {}
    },
  }
  HTMLElement.prototype.getBoundingClientRect = () => rect
  globalThis.ResizeObserver = class {
    private readonly callback: ResizeObserverCallback
    constructor(callback: ResizeObserverCallback) {
      this.callback = callback
    }
    observe(target: Element) {
      this.callback(
        [{ target, contentRect: rect } as ResizeObserverEntry],
        this as unknown as ResizeObserver,
      )
    }
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver
}

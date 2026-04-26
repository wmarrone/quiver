import '@testing-library/jest-dom/vitest'

class ResizeObserverStub {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
}

globalThis.ResizeObserver = ResizeObserverStub as unknown as typeof ResizeObserver

if (typeof Element !== 'undefined') {
  const proto = Element.prototype as unknown as {
    hasPointerCapture?: (id: number) => boolean
    setPointerCapture?: (id: number) => void
    releasePointerCapture?: (id: number) => void
    scrollIntoView?: () => void
  }
  if (proto.hasPointerCapture == null) {
    proto.hasPointerCapture = () => false
  }
  if (proto.setPointerCapture == null) {
    proto.setPointerCapture = () => {}
  }
  if (proto.releasePointerCapture == null) {
    proto.releasePointerCapture = () => {}
  }
  if (proto.scrollIntoView == null) {
    proto.scrollIntoView = () => {}
  }
}

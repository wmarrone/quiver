import { configure } from '@testing-library/react'
import '@testing-library/jest-dom/vitest'

// findBy* stops at 1s. The shared pnpm test runner can starve this worker
// longer than that, so the timer wins before React Query paints. Vitest allows
// 30s here; keep the query under that, and under the 15s cap some files set.
const ci = process.env.CI
if (ci != null && ci !== '' && ci !== 'false' && ci !== '0') {
  configure({ asyncUtilTimeout: 10_000 })
}

Object.defineProperty(window, 'matchMedia', {
  writable: true,
  configurable: true,
  value: (query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  }),
})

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

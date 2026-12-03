import { beforeEach, describe, expect, it } from 'vitest'
import { APP_ORIGIN } from '../src/classify.js'
import { DOCK_PREFERENCE_KEY } from '../src/dockPreference.js'
import {
  clearSidecarPanel,
  mountSidecarPanel,
  resetSidecarDock,
  SIDECAR_DOCK_DEFAULT_PX,
  SIDECAR_DOCK_MAX_PX,
  SIDECAR_DOCK_MIN_PX,
  SIDECAR_HOST_ID,
  SIDECAR_RESERVE_STYLE_ID,
} from '../src/panel.js'
import { createSpaHrefWatcher, syncSidecar, watchDocumentMarkup } from '../src/sync.js'
import { CHART_NOTES } from './fixtures/unconfirmed-urls.js'

const LOGIN = `${APP_ORIGIN}/login`
const OTHER_IN_ORIGIN = `${APP_ORIGIN}/some-other-path`
const PATIENT_NAME = 'Ada Testpatient'
const PATIENT_DOB = '1901-02-03'
const PATIENT_NOTE = 'synthetic chart note xyz'

beforeEach(() => {
  localStorage.removeItem(DOCK_PREFERENCE_KEY)
  resetSidecarDock()
  clearSidecarPanel(document)
  document.documentElement.innerHTML = '<head></head><body></body>'
})

describe('mountSidecarPanel', () => {
  it('uses the named host id and open shadow with CSS inside the shadow', () => {
    const host = mountSidecarPanel(document, { kind: 'loading' })
    expect(host.id).toBe(SIDECAR_HOST_ID)
    expect(host.shadowRoot).not.toBeNull()
    expect(host.querySelector('style')).toBeNull()
    expect(host.shadowRoot?.querySelector('style')).not.toBeNull()
  })

  it('shows plain-language loading and error states without creating a second host', () => {
    const loading = mountSidecarPanel(document, { kind: 'loading' })
    expect(loading.shadowRoot?.textContent).toContain('Checking Quiver…')

    const errored = mountSidecarPanel(document, { kind: 'error' })
    expect(errored.shadowRoot?.textContent).toContain('Checking Quiver…')
    expect(document.querySelectorAll(`#${SIDECAR_HOST_ID}`).length).toBe(1)
  })

  it('shows Suno signed-out guidance on the login fixture without form controls', () => {
    const host = mountSidecarPanel(document, {
      kind: 'ready',
      originOk: true,
      session: 'signed_out',
      route: '/login',
      params: {},
      identity: { kind: 'not_observed' },
    })
    const text = host.shadowRoot?.textContent ?? ''
    expect(text).toContain('Sign in to Suno to see patient context.')
    expect(host.shadowRoot?.querySelectorAll('input, textarea, select').length).toBe(0)
  })
})

describe('dock', () => {
  function installPointerEvent(): void {
    if (typeof globalThis.PointerEvent === 'function') return
    class PointerEventPolyfill extends MouseEvent {
      readonly pointerId: number
      constructor(type: string, init: MouseEventInit & { pointerId?: number } = {}) {
        super(type, init)
        this.pointerId = init.pointerId ?? 0
      }
    }
    globalThis.PointerEvent = PointerEventPolyfill as unknown as typeof PointerEvent
  }

  function dragDock(host: HTMLElement, sizePx: number, axis: 'x' | 'y' = 'x'): void {
    installPointerEvent()
    const handle = host.shadowRoot?.querySelector('.quiver-dock-resize')
    if (!(handle instanceof HTMLElement)) throw new Error('missing dock handle')
    const clientX = axis === 'x' ? window.innerWidth - sizePx : 20
    const clientY = axis === 'y' ? window.innerHeight - sizePx : 20
    const pointer = { button: 0, clientX, clientY, pointerId: 1, bubbles: true, cancelable: true }
    handle.dispatchEvent(new PointerEvent('pointerdown', pointer))
    document.dispatchEvent(new PointerEvent('pointermove', pointer))
    document.dispatchEvent(new PointerEvent('pointerup', pointer))
  }

  function chooseEdge(host: HTMLElement, edge: 'right' | 'bottom' | 'min'): void {
    const button = host.shadowRoot?.querySelector(`[data-quiver-dock-edge="${edge}"]`)
    if (!(button instanceof HTMLElement)) throw new Error(`missing ${edge} dock button`)
    button.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
  }

  it('docks full height on the right and narrows .app-layout by the pane width', () => {
    const host = mountSidecarPanel(document, { kind: 'loading' })
    const css = host.shadowRoot?.querySelector('style')?.textContent ?? ''
    expect(css).toContain('position: fixed')
    expect(host.style.width).toBe(`${SIDECAR_DOCK_DEFAULT_PX}px`)
    const labels = [...(host.shadowRoot?.querySelectorAll('.quiver-dock-edges button') ?? [])].map(
      (button) => button.getAttribute('aria-label'),
    )
    expect(labels).toEqual(['Dock to side', 'Dock to bottom', 'Minimize'])
    expect(host.shadowRoot?.querySelector('[role="tab"]')).toBeNull()
    expect(document.documentElement.getAttribute('data-quiver-sidecar-dock')).toBe('right')
    const reserve = document.getElementById(SIDECAR_RESERVE_STYLE_ID)?.textContent ?? ''
    expect(reserve).toContain('.app-layout { width: calc(100vw - var(--quiver-sidecar-dock')
    expect(reserve).toContain('.app-layout { height: calc(100vh - var(--quiver-sidecar-dock')
    expect(reserve).toContain(
      '[data-testid="layout-side-menu"] { height: calc(100vh - var(--quiver-sidecar-dock',
    )
    expect(localStorage.getItem(DOCK_PREFERENCE_KEY)).toBeNull()
  })

  it('resizes from the inner edge and stays within min and max', () => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1200 })
    const host = mountSidecarPanel(document, { kind: 'loading' })
    dragDock(host, 480)
    expect(host.style.width).toBe('480px')
    dragDock(host, 10)
    expect(host.style.width).toBe(`${SIDECAR_DOCK_MIN_PX}px`)
    dragDock(host, 5000)
    expect(host.style.width).toBe(`${SIDECAR_DOCK_MAX_PX}px`)
  })

  it('docks to the bottom, saves preference, minimizes, and restores', () => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1200 })
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 900 })
    const host = mountSidecarPanel(document, { kind: 'loading' })
    dragDock(host, 480)
    chooseEdge(host, 'bottom')
    expect(host.style.height).toBe('480px')
    expect(JSON.parse(localStorage.getItem(DOCK_PREFERENCE_KEY) ?? '')).toEqual({
      edge: 'bottom',
      size: 480,
      minimized: false,
    })

    chooseEdge(host, 'min')
    expect(host.getAttribute('data-quiver-dock')).toBe('min')
    expect(host.style.width).toBe('44px')
    expect(host.style.height).toBe('44px')

    resetSidecarDock()
    const restored = mountSidecarPanel(document, { kind: 'loading' })
    expect(restored.getAttribute('data-quiver-dock')).toBe('min')
    restored.shadowRoot
      ?.querySelector('.quiver-launcher')
      ?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
    expect(restored.getAttribute('data-quiver-dock')).toBe('bottom')
    expect(restored.style.height).toBe('480px')
  })

  it('ignores malformed dock preference, non-left clicks, wrong pointer ids, and own dock mutations', async () => {
    localStorage.setItem(DOCK_PREFERENCE_KEY, '{not-json')
    resetSidecarDock()
    mountSidecarPanel(document, { kind: 'loading' })

    localStorage.setItem(DOCK_PREFERENCE_KEY, JSON.stringify({ edge: 'left', size: 480 }))
    resetSidecarDock()
    const host = mountSidecarPanel(document, { kind: 'loading' })
    expect(host.style.width).toBe(`${SIDECAR_DOCK_DEFAULT_PX}px`)

    // Non-left button and mismatched pointerId are ignored; bottom-dock drag resizes height
    installPointerEvent()
    const handle = host.shadowRoot?.querySelector('.quiver-dock-resize') as HTMLElement
    handle.dispatchEvent(
      new PointerEvent('pointerdown', { button: 2, pointerId: 9, bubbles: true }),
    )
    handle.dispatchEvent(
      new PointerEvent('pointerdown', {
        button: 0,
        clientX: 800,
        clientY: 500,
        pointerId: 5,
        bubbles: true,
      }),
    )
    document.dispatchEvent(
      new PointerEvent('pointermove', {
        button: 0,
        clientX: 700,
        clientY: 400,
        pointerId: 99,
        bubbles: true,
      }),
    )
    document.dispatchEvent(
      new PointerEvent('pointerup', {
        button: 0,
        clientX: 700,
        clientY: 400,
        pointerId: 99,
        bubbles: true,
      }),
    )
    document.dispatchEvent(
      new PointerEvent('pointerup', {
        button: 0,
        clientX: 800,
        clientY: 500,
        pointerId: 5,
        bubbles: true,
      }),
    )

    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 900 })
    chooseEdge(host, 'bottom')
    dragDock(host, 360, 'y')
    expect(host.style.height).toBe('360px')

    let calls = 0
    const stop = watchDocumentMarkup(document, () => {
      calls += 1
    })
    syncSidecar(document, LOGIN)
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(calls).toBe(0)

    // Real page markup addition triggers the observer
    const marker = document.createElement('div')
    document.body.append(marker)
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(calls).toBeGreaterThan(0)
    stop()
  })
})

describe('PHI non-echo and SPA href watcher', () => {
  it('never copies Suno page patient text or raw numeric patient IDs into the panel', () => {
    document.body.innerHTML = `
      <main>
        <h1>${PATIENT_NAME}</h1>
        <p>DOB ${PATIENT_DOB}</p>
        <article>${PATIENT_NOTE}</article>
      </main>
    `
    syncSidecar(document, CHART_NOTES)
    const host = document.getElementById(SIDECAR_HOST_ID)
    host?.shadowRoot
      ?.querySelector('[data-quiver-diag-toggle]')
      ?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
    const text = host?.shadowRoot?.textContent ?? ''
    expect(text).toContain('/patients/:patientId/chart-notes')
    expect(text).not.toContain('9000001')
    expect(text).not.toContain(PATIENT_NAME)
    expect(text).not.toContain(PATIENT_DOB)
    expect(text).not.toContain(PATIENT_NOTE)
  })

  it('updates route template on SPA pathname changes without creating duplicate hosts', () => {
    let href = LOGIN
    const watcher = createSpaHrefWatcher(
      () => href,
      (next) => {
        syncSidecar(document, next)
      },
    )
    syncSidecar(document, href)
    const host = document.getElementById(SIDECAR_HOST_ID)
    expect(host?.shadowRoot?.querySelector('[data-quiver-diag-route]')?.textContent).toBe('/login')

    href = OTHER_IN_ORIGIN
    watcher.notify()
    expect(document.querySelectorAll(`#${SIDECAR_HOST_ID}`).length).toBe(1)
    expect(host?.shadowRoot?.querySelector('[data-quiver-diag-route]')?.textContent).toBe(
      '/some-other-path',
    )

    document.body.innerHTML = '<nav><a href="/scheduling">Schedule</a></nav>'
    href = `${APP_ORIGIN}/scheduling`
    watcher.notify()
    expect(document.querySelectorAll(`#${SIDECAR_HOST_ID}`).length).toBe(1)
    expect(host?.shadowRoot?.querySelector('[data-quiver-diag-route]')?.textContent).toBe(
      '/scheduling',
    )
  })
})

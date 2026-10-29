import { readFileSync } from 'node:fs'
import path from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import { DOCK_PREFERENCE_KEY } from '../src/dockPreference.js'
import {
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

const LOGIN = 'https://app.suno.tech/login'
const OTHER_IN_ORIGIN = 'https://app.suno.tech/some-other-path'

const PATIENT_NAME = 'Ada Testpatient'
const PATIENT_DOB = '1901-02-03'
const PATIENT_NOTE = 'synthetic chart note xyz'

function panelSource(): string {
  return readFileSync(path.join(process.cwd(), 'src/panel.ts'), 'utf8')
}

beforeEach(() => {
  localStorage.removeItem(DOCK_PREFERENCE_KEY)
  resetSidecarDock()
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

  it('shows loading and error', () => {
    const loading = mountSidecarPanel(document, { kind: 'loading' })
    expect(loading.shadowRoot?.textContent).toContain('"kind": "loading"')

    const errored = mountSidecarPanel(document, { kind: 'error' })
    expect(errored.shadowRoot?.textContent).toContain('"kind": "error"')
    expect(document.querySelectorAll(`#${SIDECAR_HOST_ID}`).length).toBe(1)
  })

  it('shows signed_out and login on the login fixture without form controls', () => {
    const host = mountSidecarPanel(document, {
      kind: 'ready',
      originOk: true,
      session: 'signed_out',
      route: '/login',
      params: {},
      extras: {},
      identity: { kind: 'not_observed' },
    })
    const text = host.shadowRoot?.textContent ?? ''
    expect(text).toContain('signed_out')
    expect(text).toContain('login')
    expect(host.shadowRoot?.querySelectorAll('input, textarea, select').length).toBe(0)
  })

  it('does not create a second host on update', () => {
    mountSidecarPanel(document, { kind: 'loading' })
    mountSidecarPanel(document, { kind: 'error' })
    expect(document.querySelectorAll(`#${SIDECAR_HOST_ID}`).length).toBe(1)
  })

  it('does not call HTMLElement focus helpers', () => {
    expect(panelSource()).not.toContain('.foc' + 'us(')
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
    const pointer = {
      button: 0,
      clientX,
      clientY,
      pointerId: 1,
      bubbles: true,
      cancelable: true,
    }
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
    expect(css).toContain('top: 0')
    expect(css).toContain('right: 0')
    expect(css).toContain('height: 100vh')
    expect(host.style.width).toBe(`${SIDECAR_DOCK_DEFAULT_PX}px`)
    const labels = [...(host.shadowRoot?.querySelectorAll('.quiver-dock-edges button') ?? [])].map(
      (button) => button.getAttribute('aria-label'),
    )
    expect(labels).toEqual(['Dock to side', 'Dock to bottom', 'Minimize'])
    expect(host.shadowRoot?.querySelector('[role="tab"]')?.textContent).toBe('Data')
    expect(document.documentElement.getAttribute('data-quiver-sidecar-dock')).toBe('right')
    const reserve = document.getElementById(SIDECAR_RESERVE_STYLE_ID)?.textContent ?? ''
    expect(reserve).toContain('.app-layout { width: calc(100vw - var(--quiver-sidecar-dock')
    expect(reserve).toContain('.app-layout { height: calc(100vh - var(--quiver-sidecar-dock')
    expect(reserve).toContain(
      '[data-testid="layout-side-menu"] { height: calc(100vh - var(--quiver-sidecar-dock',
    )
    expect(document.documentElement.style.getPropertyValue('--quiver-sidecar-dock').trim()).toBe(
      `${SIDECAR_DOCK_DEFAULT_PX}px`,
    )
    expect(localStorage.getItem(DOCK_PREFERENCE_KEY)).toBeNull()
  })

  it('resizes from the inner edge and stays within min and max', () => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1200 })
    const host = mountSidecarPanel(document, { kind: 'loading' })

    dragDock(host, 480)
    expect(host.style.width).toBe('480px')
    expect(document.documentElement.style.getPropertyValue('--quiver-sidecar-dock').trim()).toBe(
      '480px',
    )

    const again = mountSidecarPanel(document, { kind: 'error' })
    expect(again.style.width).toBe('480px')

    dragDock(again, 10)
    expect(again.style.width).toBe(`${SIDECAR_DOCK_MIN_PX}px`)

    dragDock(again, 5000)
    expect(again.style.width).toBe(`${SIDECAR_DOCK_MAX_PX}px`)
  })

  it('docks to the bottom and shortens .app-layout by the pane height', () => {
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 900 })
    const host = mountSidecarPanel(document, { kind: 'loading' })
    chooseEdge(host, 'bottom')
    expect(document.documentElement.getAttribute('data-quiver-sidecar-dock')).toBe('bottom')
    expect(host.getAttribute('data-quiver-dock')).toBe('bottom')
    expect(host.style.height).toBe(`${SIDECAR_DOCK_DEFAULT_PX}px`)
    expect(host.style.width).toBe('')

    dragDock(host, 400, 'y')
    expect(host.style.height).toBe('400px')
    expect(document.documentElement.style.getPropertyValue('--quiver-sidecar-dock').trim()).toBe(
      '400px',
    )

    dragDock(host, 10, 'y')
    expect(host.style.height).toBe(`${SIDECAR_DOCK_MIN_PX}px`)
    dragDock(host, 5000, 'y')
    expect(host.style.height).toBe(`${SIDECAR_DOCK_MAX_PX}px`)
  })

  it('saves and restores the dock edge and size from the named localStorage key', () => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1200 })
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 900 })
    const host = mountSidecarPanel(document, { kind: 'loading' })
    dragDock(host, 480)
    chooseEdge(host, 'bottom')
    expect(JSON.parse(localStorage.getItem(DOCK_PREFERENCE_KEY) ?? '')).toEqual({
      edge: 'bottom',
      size: 480,
      minimized: false,
    })

    resetSidecarDock()
    const restored = mountSidecarPanel(document, { kind: 'loading' })
    expect(restored.style.height).toBe('480px')
    expect(document.documentElement.getAttribute('data-quiver-sidecar-dock')).toBe('bottom')
  })

  it('minimizes to an Arrow launcher and restores the previous dock', () => {
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 900 })
    const host = mountSidecarPanel(document, { kind: 'loading' })
    chooseEdge(host, 'bottom')
    chooseEdge(host, 'min')
    expect(host.getAttribute('data-quiver-dock')).toBe('min')
    expect(host.style.width).toBe('44px')
    expect(host.style.height).toBe('44px')
    expect(document.documentElement.getAttribute('data-quiver-sidecar-dock')).toBe('min')
    const launcher = host.shadowRoot?.querySelector('.quiver-launcher')
    expect(launcher).toBeInstanceOf(HTMLButtonElement)
    expect(launcher?.querySelector('svg')?.getAttribute('viewBox')).toBe('0 0 64 64')
    expect(JSON.parse(localStorage.getItem(DOCK_PREFERENCE_KEY) ?? '')).toMatchObject({
      edge: 'bottom',
      minimized: true,
    })

    resetSidecarDock()
    const minimized = mountSidecarPanel(document, { kind: 'loading' })
    expect(minimized.getAttribute('data-quiver-dock')).toBe('min')
    minimized.shadowRoot
      ?.querySelector('.quiver-launcher')
      ?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
    expect(minimized.getAttribute('data-quiver-dock')).toBe('bottom')
    expect(minimized.style.height).toBe(`${SIDECAR_DOCK_DEFAULT_PX}px`)
    expect(document.documentElement.getAttribute('data-quiver-sidecar-dock')).toBe('bottom')
  })

  it('ignores a dock preference that is not an edge and a size', () => {
    localStorage.setItem(DOCK_PREFERENCE_KEY, JSON.stringify({ edge: 'left', size: 480 }))
    resetSidecarDock()
    const host = mountSidecarPanel(document, { kind: 'loading' })
    expect(host.style.width).toBe(`${SIDECAR_DOCK_DEFAULT_PX}px`)
    expect(document.documentElement.getAttribute('data-quiver-sidecar-dock')).toBe('right')
  })

  it('does not treat the dock as page markup', async () => {
    let calls = 0
    const stop = watchDocumentMarkup(document, () => {
      calls += 1
    })
    syncSidecar(document, LOGIN)
    await new Promise((resolve) => setTimeout(resolve, 0))
    stop()
    expect(calls).toBe(0)
    expect(document.getElementById(SIDECAR_HOST_ID)).not.toBeNull()
    expect(document.getElementById(SIDECAR_RESERVE_STYLE_ID)).not.toBeNull()
  })
})

describe('PHI non-echo', () => {
  it('does not copy synthetic patient name, DOB, or note into the panel', () => {
    document.body.innerHTML = `
      <main>
        <h1>${PATIENT_NAME}</h1>
        <p>DOB ${PATIENT_DOB}</p>
        <article>${PATIENT_NOTE}</article>
      </main>
    `
    syncSidecar(document, LOGIN)
    const host = document.getElementById(SIDECAR_HOST_ID)
    const text = host?.shadowRoot?.textContent ?? ''
    expect(text).toContain('signed_out')
    expect(text).not.toContain(PATIENT_NAME)
    expect(text).not.toContain(PATIENT_DOB)
    expect(text).not.toContain(PATIENT_NOTE)
  })
})

describe('route template on the rail', () => {
  it('prints the path template and the named id', () => {
    syncSidecar(document, CHART_NOTES)
    const text = document.getElementById(SIDECAR_HOST_ID)?.shadowRoot?.textContent ?? ''
    expect(text).toContain('"/patients/:patientId/chart-notes"')
    expect(text).toContain('"patientId": "9000001"')
  })
})

describe('SPA href watcher', () => {
  it('updates panel fields on pathname change and keeps one host', () => {
    let href = LOGIN
    const watcher = createSpaHrefWatcher(
      () => href,
      (next) => {
        syncSidecar(document, next)
      },
    )
    syncSidecar(document, href)
    const first = document.getElementById(SIDECAR_HOST_ID)
    expect(first?.shadowRoot?.textContent).toContain('login')

    href = OTHER_IN_ORIGIN
    watcher.notify()
    expect(document.querySelectorAll(`#${SIDECAR_HOST_ID}`).length).toBe(1)
    const otherText = document.getElementById(SIDECAR_HOST_ID)?.shadowRoot?.textContent ?? ''
    expect(otherText).toContain('"/some-other-path"')
    expect(otherText).not.toContain('session: signed_out')

    document.body.innerHTML = '<nav><a href="/scheduling">Schedule</a></nav>'
    href = 'https://app.suno.tech/scheduling'
    watcher.notify()
    expect(document.querySelectorAll(`#${SIDECAR_HOST_ID}`).length).toBe(1)
    const schedulingText = document.getElementById(SIDECAR_HOST_ID)?.shadowRoot?.textContent ?? ''
    expect(schedulingText).toContain('"/scheduling"')
    expect(schedulingText).toContain('signed_in')
    expect(schedulingText).toContain('not_observed')
  })
})

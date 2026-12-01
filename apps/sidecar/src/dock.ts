import { ARROW_MARK_SVG } from './arrowMark.js'
import { readDockPreference, writeDockPreference } from './dockPreference.js'

export const SIDECAR_HOST_ID = 'quiver-sidecar-host'
export const SIDECAR_RESERVE_STYLE_ID = 'quiver-sidecar-reserve'
export const SIDECAR_DOCK_DEFAULT_PX = 360
export const SIDECAR_DOCK_MIN_PX = 280
export const SIDECAR_DOCK_MAX_PX = 720
export const LAUNCHER_PX = 44
export const DOCK_Z = 2147483646

const PAGE_GUTTER_PX = 160
const DOCK_VAR = '--quiver-sidecar-dock'

type DockEdge = 'right' | 'bottom'

const SIDE_ICON =
  '<svg viewBox="0 0 16 16" aria-hidden="true"><rect x="1.5" y="2" width="13" height="12" rx="1" fill="none" stroke="currentColor" stroke-width="1.25"/><rect x="9.25" y="2" width="5.25" height="12" fill="currentColor"/></svg>'
const BOTTOM_ICON =
  '<svg viewBox="0 0 16 16" aria-hidden="true"><rect x="1.5" y="2" width="13" height="12" rx="1" fill="none" stroke="currentColor" stroke-width="1.25"/><rect x="1.5" y="9.25" width="13" height="4.75" fill="currentColor"/></svg>'
const MINIMIZE_ICON =
  '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 8.5h10" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>'

let dockEdge: DockEdge = 'right'
let dockSizePx = SIDECAR_DOCK_DEFAULT_PX
let dockMinimized = false
let dockHydrated = false
let stopDrag: ((save: boolean) => void) | null = null

export function resetSidecarDock(): void {
  dockEdge = 'right'
  dockSizePx = SIDECAR_DOCK_DEFAULT_PX
  dockMinimized = false
  dockHydrated = false
  stopDrag?.(false)
}

function clampDockWidth(px: number, viewport: number): number {
  const fittedMax = Math.min(SIDECAR_DOCK_MAX_PX, viewport - PAGE_GUTTER_PX)
  const max = Math.max(SIDECAR_DOCK_MIN_PX, fittedMax)
  const min = Math.min(SIDECAR_DOCK_MIN_PX, max)
  return Math.round(Math.min(max, Math.max(min, px)))
}

function viewportAxis(doc: Document, edge: DockEdge = dockEdge): number {
  const view = doc.defaultView
  if (edge === 'bottom') return view?.innerHeight ?? 0
  return view?.innerWidth ?? 0
}

export function hydrateDock(doc: Document): void {
  if (dockHydrated) return
  dockHydrated = true
  const saved = readDockPreference()
  if (!saved) return
  dockEdge = saved.edge
  dockMinimized = saved.minimized
  dockSizePx = clampDockWidth(saved.size, viewportAxis(doc, saved.edge))
}

function persistDock(): void {
  writeDockPreference({ edge: dockEdge, size: dockSizePx, minimized: dockMinimized })
}

function reserveCss(): string {
  const size = `var(${DOCK_VAR}, ${SIDECAR_DOCK_DEFAULT_PX}px)`
  return [
    `html[data-quiver-sidecar-dock="right"] .app-layout { width: calc(100vw - ${size}) !important; }`,
    `html[data-quiver-sidecar-dock="bottom"] .app-layout { height: calc(100vh - ${size}) !important; }`,
    `html[data-quiver-sidecar-dock="bottom"] [data-testid="layout-side-menu"] { height: calc(100vh - ${size}) !important; }`,
  ].join('\n')
}

/** Pane size on the docked edge. .app-layout keeps the rest of that axis. */
export function applyDockSize(doc: Document, px: number): void {
  dockSizePx = px
  doc.documentElement.style.setProperty(DOCK_VAR, `${px}px`)
  const mode = dockMinimized ? 'min' : dockEdge
  doc.documentElement.dataset.quiverSidecarDock = mode
  const host = doc.getElementById(SIDECAR_HOST_ID)
  if (!host) return
  host.dataset.quiverDock = mode
  if (dockMinimized) {
    host.style.width = `${LAUNCHER_PX}px`
    host.style.height = `${LAUNCHER_PX}px`
  } else if (dockEdge === 'right') {
    host.style.width = `${px}px`
    host.style.removeProperty('height')
  } else {
    host.style.height = `${px}px`
    host.style.removeProperty('width')
  }
  const shadow = host.shadowRoot
  shadow
    ?.querySelector('.quiver-dock-resize')
    ?.setAttribute('aria-orientation', dockEdge === 'right' ? 'vertical' : 'horizontal')
  for (const node of shadow?.querySelectorAll('[data-quiver-dock-edge]') ?? []) {
    if (!(node instanceof HTMLElement)) continue
    node.setAttribute(
      'aria-pressed',
      !dockMinimized && node.dataset.quiverDockEdge === dockEdge ? 'true' : 'false',
    )
  }
}

export function ensurePageReserve(doc: Document): void {
  applyDockSize(doc, dockSizePx)
  if (doc.getElementById(SIDECAR_RESERVE_STYLE_ID)) return
  const style = doc.createElement('style')
  style.id = SIDECAR_RESERVE_STYLE_ID
  style.textContent = reserveCss()
  ;(doc.head ?? doc.documentElement).append(style)
}

function setDockEdge(doc: Document, edge: DockEdge): void {
  dockEdge = edge
  dockMinimized = false
  applyDockSize(doc, dockSizePx)
  persistDock()
}

function setMinimized(doc: Document, minimized: boolean): void {
  dockMinimized = minimized
  applyDockSize(doc, dockSizePx)
  persistDock()
}

function startResize(doc: Document, event: PointerEvent): void {
  if (event.button !== 0) return
  event.preventDefault()
  event.stopPropagation()
  stopDrag?.(false)

  const pointerId = event.pointerId
  const rootStyle = doc.documentElement.style
  const previousCursor = rootStyle.cursor
  const previousUserSelect = rootStyle.userSelect
  rootStyle.cursor = dockEdge === 'bottom' ? 'row-resize' : 'col-resize'
  rootStyle.userSelect = 'none'

  const resizeTo = (clientX: number, clientY: number) => {
    const along = dockEdge === 'bottom' ? clientY : clientX
    const viewport = viewportAxis(doc)
    applyDockSize(doc, clampDockWidth(viewport - along, viewport))
  }

  const onMove = (ev: PointerEvent) => {
    if (ev.pointerId !== pointerId) return
    ev.preventDefault()
    resizeTo(ev.clientX, ev.clientY)
  }
  const stop = (save: boolean) => {
    rootStyle.cursor = previousCursor
    rootStyle.userSelect = previousUserSelect
    doc.removeEventListener('pointermove', onMove, true)
    doc.removeEventListener('pointerup', onUp, true)
    doc.removeEventListener('pointercancel', onUp, true)
    if (stopDrag === stop) stopDrag = null
    if (save) persistDock()
  }
  const onUp = (ev: PointerEvent) => {
    if (ev.pointerId !== pointerId) return
    stop(true)
  }
  stopDrag = stop
  doc.addEventListener('pointermove', onMove, true)
  doc.addEventListener('pointerup', onUp, true)
  doc.addEventListener('pointercancel', onUp, true)
  resizeTo(event.clientX, event.clientY)
}

export function createResizeHandle(doc: Document): HTMLDivElement {
  const handle = doc.createElement('div')
  handle.className = 'quiver-dock-resize'
  handle.setAttribute('role', 'separator')
  handle.setAttribute('aria-orientation', dockEdge === 'right' ? 'vertical' : 'horizontal')
  handle.setAttribute('aria-label', 'Resize sidecar')
  handle.addEventListener('pointerdown', (pointerEvent) => {
    startResize(doc, pointerEvent)
  })
  return handle
}

function dockEdgeButton(
  doc: Document,
  edge: DockEdge,
  label: string,
  icon: string,
): HTMLButtonElement {
  const button = doc.createElement('button')
  button.type = 'button'
  button.dataset.quiverDockEdge = edge
  button.setAttribute('aria-label', label)
  button.innerHTML = icon
  button.setAttribute('aria-pressed', edge === dockEdge && !dockMinimized ? 'true' : 'false')
  button.addEventListener('click', (event) => {
    event.preventDefault()
    event.stopPropagation()
    setDockEdge(doc, edge)
  })
  return button
}

function minimizeButton(doc: Document): HTMLButtonElement {
  const button = doc.createElement('button')
  button.type = 'button'
  button.dataset.quiverDockEdge = 'min'
  button.setAttribute('aria-label', 'Minimize')
  button.innerHTML = MINIMIZE_ICON
  button.addEventListener('click', (event) => {
    event.preventDefault()
    event.stopPropagation()
    setMinimized(doc, true)
  })
  return button
}

export function createDockEdgeControls(doc: Document): HTMLDivElement {
  const edges = doc.createElement('div')
  edges.className = 'quiver-dock-edges'
  edges.append(
    dockEdgeButton(doc, 'right', 'Dock to side', SIDE_ICON),
    dockEdgeButton(doc, 'bottom', 'Dock to bottom', BOTTOM_ICON),
    minimizeButton(doc),
  )
  return edges
}

export function createLauncherButton(doc: Document): HTMLButtonElement {
  const button = doc.createElement('button')
  button.type = 'button'
  button.className = 'quiver-launcher'
  button.setAttribute('aria-label', 'Show sidecar')
  button.innerHTML = ARROW_MARK_SVG
  button.addEventListener('click', (event) => {
    event.preventDefault()
    event.stopPropagation()
    setMinimized(doc, false)
  })
  return button
}

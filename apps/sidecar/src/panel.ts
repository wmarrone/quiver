import type { PanelState } from './types.js'

export const SIDECAR_HOST_ID = 'quiver-sidecar-host'
export const SIDECAR_RESERVE_STYLE_ID = 'quiver-sidecar-reserve'
export const SIDECAR_DOCK_DEFAULT_PX = 360
export const SIDECAR_DOCK_MIN_PX = 280
export const SIDECAR_DOCK_MAX_PX = 720

const PAGE_GUTTER_PX = 160
const DOCK_VAR = '--quiver-sidecar-dock'
const DOCK_Z = 2147483646

export const SPIKE_BANNER_TEXT =
  'SPIKE · FEAT-54 Increment-001 · not-for-PHI-sharing · not for sharing PHI · not a production overlay · does not call Quiver'

type DockEdge = 'right' | 'bottom'

const PANEL_CSS = `
  :host {
    all: initial;
    position: fixed;
    z-index: ${DOCK_Z};
    display: block;
    box-sizing: border-box;
    pointer-events: auto;
    font-family: ui-sans-serif, system-ui, sans-serif;
    font-size: 13px;
    line-height: 1.4;
    color: #111;
  }
  :host([data-dock='right']) {
    top: 0;
    right: 0;
    height: 100vh;
  }
  :host([data-dock='bottom']) {
    left: 0;
    bottom: 0;
    width: 100vw;
  }
  .rail {
    position: relative;
    box-sizing: border-box;
    display: flex;
    flex-direction: column;
    height: 100%;
    background: #fff8e1;
    overflow: hidden;
  }
  :host([data-dock='right']) .rail {
    border-left: 2px solid #b45309;
  }
  :host([data-dock='bottom']) .rail {
    border-top: 2px solid #b45309;
  }
  .dock-resize {
    position: absolute;
    z-index: 2;
    touch-action: none;
  }
  :host([data-dock='right']) .dock-resize {
    top: 0;
    left: 0;
    width: 8px;
    height: 100%;
    cursor: col-resize;
  }
  :host([data-dock='bottom']) .dock-resize {
    top: 0;
    left: 0;
    width: 100%;
    height: 8px;
    cursor: row-resize;
  }
  .banner {
    flex: none;
    display: flex;
    align-items: flex-start;
    gap: 8px;
    background: #b45309;
    color: #fff;
    font-weight: 700;
    padding: 8px 10px 8px 14px;
    letter-spacing: 0.01em;
  }
  :host([data-dock='bottom']) .banner {
    padding-top: 14px;
  }
  .banner-text {
    flex: 1;
  }
  .dock-edges {
    display: flex;
    flex: none;
    gap: 4px;
  }
  .dock-edges button {
    font: inherit;
    font-weight: 700;
    color: #fff;
    background: transparent;
    border: 1px solid rgba(255, 255, 255, 0.75);
    border-radius: 4px;
    padding: 1px 6px;
    cursor: pointer;
  }
  .dock-edges button[aria-pressed='true'] {
    background: #fff;
    color: #b45309;
  }
  pre {
    flex: 1;
    min-height: 0;
    margin: 0;
    padding: 10px 10px 10px 14px;
    overflow: auto;
    white-space: pre-wrap;
    word-break: break-word;
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    font-size: 12px;
    line-height: 1.45;
  }
`

let dockEdge: DockEdge = 'right'
let dockSizePx = SIDECAR_DOCK_DEFAULT_PX
let stopDrag: (() => void) | null = null

export function resetSidecarDock(): void {
  dockEdge = 'right'
  dockSizePx = SIDECAR_DOCK_DEFAULT_PX
  stopDrag?.()
}

function clampDockWidth(px: number, viewport: number): number {
  const fittedMax = Math.min(SIDECAR_DOCK_MAX_PX, viewport - PAGE_GUTTER_PX)
  const max = Math.max(SIDECAR_DOCK_MIN_PX, fittedMax)
  const min = Math.min(SIDECAR_DOCK_MIN_PX, max)
  return Math.round(Math.min(max, Math.max(min, px)))
}

function viewportAxis(doc: Document): number {
  const view = doc.defaultView
  if (dockEdge === 'bottom') return view?.innerHeight ?? 0
  return view?.innerWidth ?? 0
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
function applyDockSize(doc: Document, px: number): void {
  dockSizePx = px
  doc.documentElement.style.setProperty(DOCK_VAR, `${px}px`)
  doc.documentElement.dataset.quiverSidecarDock = dockEdge
  const host = doc.getElementById(SIDECAR_HOST_ID)
  if (!host) return
  host.dataset.dock = dockEdge
  if (dockEdge === 'right') {
    host.style.width = `${px}px`
    host.style.removeProperty('height')
  } else {
    host.style.height = `${px}px`
    host.style.removeProperty('width')
  }
  const shadow = host.shadowRoot
  shadow
    ?.querySelector('.dock-resize')
    ?.setAttribute('aria-orientation', dockEdge === 'right' ? 'vertical' : 'horizontal')
  for (const node of shadow?.querySelectorAll('[data-dock-edge]') ?? []) {
    if (!(node instanceof HTMLElement)) continue
    node.setAttribute('aria-pressed', node.dataset.dockEdge === dockEdge ? 'true' : 'false')
  }
}

function ensurePageReserve(doc: Document): void {
  applyDockSize(doc, dockSizePx)
  if (doc.getElementById(SIDECAR_RESERVE_STYLE_ID)) return
  const style = doc.createElement('style')
  style.id = SIDECAR_RESERVE_STYLE_ID
  style.textContent = reserveCss()
  ;(doc.head ?? doc.documentElement).append(style)
}

function setDockEdge(doc: Document, edge: DockEdge): void {
  dockEdge = edge
  applyDockSize(doc, dockSizePx)
}

function startResize(doc: Document, event: PointerEvent): void {
  if (event.button !== 0) return
  event.preventDefault()
  event.stopPropagation()
  stopDrag?.()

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
  const stop = () => {
    rootStyle.cursor = previousCursor
    rootStyle.userSelect = previousUserSelect
    doc.removeEventListener('pointermove', onMove, true)
    doc.removeEventListener('pointerup', onUp, true)
    doc.removeEventListener('pointercancel', onUp, true)
    if (stopDrag === stop) stopDrag = null
  }
  const onUp = (ev: PointerEvent) => {
    if (ev.pointerId !== pointerId) return
    stop()
  }
  stopDrag = stop
  doc.addEventListener('pointermove', onMove, true)
  doc.addEventListener('pointerup', onUp, true)
  doc.addEventListener('pointercancel', onUp, true)
  resizeTo(event.clientX, event.clientY)
}

function panelJson(state: PanelState): string {
  if (state.kind !== 'ready') return JSON.stringify({ kind: state.kind }, null, 2)
  return JSON.stringify(
    {
      originOk: state.originOk,
      session: state.session,
      route: state.route,
      params: state.params,
      extras: state.extras,
      identity: state.identity,
    },
    null,
    2,
  )
}

function renderBody(doc: Document, state: PanelState): HTMLElement {
  const pre = doc.createElement('pre')
  pre.textContent = panelJson(state)
  return pre
}

function dockEdgeButton(doc: Document, edge: DockEdge, label: string): HTMLButtonElement {
  const button = doc.createElement('button')
  button.type = 'button'
  button.dataset.dockEdge = edge
  button.textContent = label
  button.setAttribute('aria-pressed', edge === dockEdge ? 'true' : 'false')
  button.addEventListener('click', (event) => {
    event.preventDefault()
    event.stopPropagation()
    setDockEdge(doc, edge)
  })
  return button
}

export function mountSpikePanel(doc: Document, state: PanelState): HTMLElement {
  let host = doc.getElementById(SIDECAR_HOST_ID)
  if (!host) {
    host = doc.createElement('div')
    host.id = SIDECAR_HOST_ID
    doc.documentElement.append(host)
  }
  ensurePageReserve(doc)
  const shadow = host.shadowRoot ?? host.attachShadow({ mode: 'open' })
  shadow.replaceChildren()
  const style = doc.createElement('style')
  style.textContent = PANEL_CSS
  const rail = doc.createElement('div')
  rail.className = 'rail'
  const handle = doc.createElement('div')
  handle.className = 'dock-resize'
  handle.setAttribute('role', 'separator')
  handle.setAttribute('aria-orientation', dockEdge === 'right' ? 'vertical' : 'horizontal')
  handle.setAttribute('aria-label', 'Resize sidecar')
  handle.addEventListener('pointerdown', (pointerEvent) => {
    startResize(doc, pointerEvent)
  })
  const banner = doc.createElement('div')
  banner.className = 'banner'
  const bannerText = doc.createElement('span')
  bannerText.className = 'banner-text'
  bannerText.textContent = SPIKE_BANNER_TEXT
  const edges = doc.createElement('div')
  edges.className = 'dock-edges'
  edges.append(dockEdgeButton(doc, 'right', 'Right'), dockEdgeButton(doc, 'bottom', 'Bottom'))
  banner.append(bannerText, edges)
  rail.append(handle, banner, renderBody(doc, state))
  shadow.append(style, rail)
  return host
}

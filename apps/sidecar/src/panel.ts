import { ARROW_SIGN_IN_URL, type ArrowView } from './arrowConfig.js'
import { ARROW_MARK_SVG } from './arrowMark.js'
import { readDockPreference, writeDockPreference } from './dockPreference.js'
import type { PanelState } from './types.js'

export const SIDECAR_HOST_ID = 'quiver-sidecar-host'
export const SIDECAR_RESERVE_STYLE_ID = 'quiver-sidecar-reserve'
export const SIDECAR_DOCK_DEFAULT_PX = 360
export const SIDECAR_DOCK_MIN_PX = 280
export const SIDECAR_DOCK_MAX_PX = 720

const PAGE_GUTTER_PX = 160
const DOCK_VAR = '--quiver-sidecar-dock'
const DOCK_Z = 2147483646
const LAUNCHER_PX = 44

type DockEdge = 'right' | 'bottom'

const SIDE_ICON =
  '<svg viewBox="0 0 16 16" aria-hidden="true"><rect x="1.5" y="2" width="13" height="12" rx="1" fill="none" stroke="currentColor" stroke-width="1.25"/><rect x="9.25" y="2" width="5.25" height="12" fill="currentColor"/></svg>'
const BOTTOM_ICON =
  '<svg viewBox="0 0 16 16" aria-hidden="true"><rect x="1.5" y="2" width="13" height="12" rx="1" fill="none" stroke="currentColor" stroke-width="1.25"/><rect x="1.5" y="9.25" width="13" height="4.75" fill="currentColor"/></svg>'
const MINIMIZE_ICON =
  '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 8.5h10" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>'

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
    color: #2a364e;
  }
  :host([data-quiver-dock='right']) {
    top: 0;
    right: 0;
    height: 100vh;
  }
  :host([data-quiver-dock='bottom']) {
    left: 0;
    bottom: 0;
    width: 100vw;
  }
  :host([data-quiver-dock='min']) {
    right: 16px;
    bottom: 16px;
    width: ${LAUNCHER_PX}px;
    height: ${LAUNCHER_PX}px;
  }
  .quiver-rail {
    position: relative;
    box-sizing: border-box;
    display: flex;
    flex-direction: column;
    height: 100%;
    background: #faf9f5;
    color: #2a364e;
    overflow: hidden;
  }
  :host([data-quiver-dock='min']) .quiver-rail {
    display: none;
  }
  :host([data-quiver-dock='right']) .quiver-rail {
    border-left: 1px solid #2a364e;
  }
  :host([data-quiver-dock='bottom']) .quiver-rail {
    border-top: 1px solid #2a364e;
  }
  .quiver-dock-resize {
    position: absolute;
    z-index: 2;
    touch-action: none;
  }
  :host([data-quiver-dock='right']) .quiver-dock-resize {
    top: 0;
    left: 0;
    width: 8px;
    height: 100%;
    cursor: col-resize;
  }
  :host([data-quiver-dock='bottom']) .quiver-dock-resize {
    top: 0;
    left: 0;
    width: 100%;
    height: 8px;
    cursor: row-resize;
  }
  .quiver-tabbar {
    flex: none;
    display: flex;
    align-items: stretch;
    height: 28px;
    background: #2a364e;
    color: #e8ecf4;
  }
  :host([data-quiver-dock='right']) .quiver-tabbar {
    padding-left: 8px;
  }
  :host([data-quiver-dock='bottom']) .quiver-tabbar {
    margin-top: 8px;
  }
  .quiver-tabs {
    display: flex;
    align-items: stretch;
    min-width: 0;
  }
  .quiver-tab {
    margin: 0;
    padding: 0 12px;
    border: 0;
    background: #faf9f5;
    color: #2a364e;
    font: inherit;
    font-size: 12px;
    font-weight: 600;
    line-height: 28px;
    cursor: pointer;
  }
  .quiver-tab[aria-selected='false'] {
    background: transparent;
    color: #e8ecf4;
  }
  .quiver-tabpanel[hidden] {
    display: none;
  }
  .quiver-arrow-body {
    padding: 10px 14px;
    font-size: 13px;
  }
  .quiver-arrow-sign-in {
    display: inline-block;
    margin-top: 8px;
    font: inherit;
    font-weight: 600;
    color: #2a364e;
    background: #ffbd27;
    border: 0;
    border-radius: 4px;
    padding: 4px 8px;
    cursor: pointer;
  }
  .quiver-dock-edges {
    margin-left: auto;
    display: flex;
    align-items: center;
    gap: 2px;
    padding-right: 4px;
  }
  .quiver-dock-edges button {
    width: 22px;
    height: 22px;
    padding: 3px;
    border: 0;
    border-radius: 4px;
    background: transparent;
    color: #e8ecf4;
    cursor: pointer;
  }
  .quiver-dock-edges button[aria-pressed='true'] {
    background: #ffbd27;
    color: #2a364e;
  }
  .quiver-dock-edges svg {
    display: block;
    width: 100%;
    height: 100%;
  }
  .quiver-launcher {
    display: none;
    width: ${LAUNCHER_PX}px;
    height: ${LAUNCHER_PX}px;
    padding: 8px;
    border: 0;
    border-radius: 50%;
    background: #2a364e;
    color: #fff;
    box-shadow: 0 4px 16px rgba(0, 0, 0, 0.28);
    cursor: pointer;
  }
  :host([data-quiver-dock='min']) .quiver-launcher {
    display: block;
  }
  .quiver-launcher svg {
    display: block;
    width: 100%;
    height: 100%;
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
    color: #2a364e;
  }
  .quiver-tabpanel {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
  }
`

let arrowTabListener: (() => void) | null = null
let arrowView: ArrowView = { kind: 'loading' }
let arrowTab: 'data' | 'arrow' = 'data'

export function setArrowTabListener(listener: () => void): void {
  arrowTabListener = listener
}

export function applyArrowView(doc: Document, view: ArrowView): void {
  arrowView = view
  const slot = doc
    .getElementById(SIDECAR_HOST_ID)
    ?.shadowRoot?.querySelector('[data-quiver-arrow-slot]')
  if (!(slot instanceof HTMLElement)) return
  slot.replaceChildren(renderArrowBody(doc, view))
}

function selectTab(doc: Document, tab: 'data' | 'arrow'): void {
  arrowTab = tab
  const root = doc.getElementById(SIDECAR_HOST_ID)?.shadowRoot
  if (root == null) return
  for (const node of root.querySelectorAll('[data-quiver-tab]')) {
    if (!(node instanceof HTMLElement)) continue
    const selected = node.dataset.quiverTab === tab
    node.setAttribute('aria-selected', selected ? 'true' : 'false')
  }
  for (const node of root.querySelectorAll('[data-quiver-panel]')) {
    if (!(node instanceof HTMLElement)) continue
    node.hidden = node.dataset.quiverPanel !== tab
  }
  if (tab === 'arrow') arrowTabListener?.()
}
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

function hydrateDock(doc: Document): void {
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
function applyDockSize(doc: Document, px: number): void {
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

function renderArrowBody(doc: Document, view: ArrowView): HTMLElement {
  const body = doc.createElement('div')
  body.className = 'quiver-arrow-body'
  const line = (text: string) => {
    const p = doc.createElement('p')
    p.textContent = text
    body.append(p)
    return p
  }
  if (view.kind === 'loading') {
    line('Checking Arrow session…')
    return body
  }
  if (view.kind === 'unavailable') {
    line('Arrow is unavailable in this tab.')
    return body
  }
  if (view.kind === 'error') {
    line('Arrow could not be reached.')
    return body
  }
  if (view.kind === 'signed_out') {
    line('Sign in to Arrow to look up this clinic.')
    const button = doc.createElement('button')
    button.type = 'button'
    button.className = 'quiver-arrow-sign-in'
    button.textContent = 'Sign in to Arrow'
    button.addEventListener('click', (event) => {
      event.preventDefault()
      event.stopPropagation()
      window.open(ARROW_SIGN_IN_URL, '_blank', 'noopener')
    })
    body.append(button)
    return body
  }
  line(view.viewer.displayName)
  if (view.kind === 'missing_clinic') {
    line('No clinic id on this page.')
    return body
  }
  if (view.kind === 'not_linked') {
    line('No Arrow location is linked to this clinic.')
    return body
  }
  if (view.kind === 'no_access') {
    line("You can't open the org linked to this clinic.")
    return body
  }
  for (const match of view.matches) {
    line(`${match.locationName} · ${match.orgName}`)
  }
  if (view.patient.kind === 'absent') return body
  if (view.patient.kind === 'not_found') {
    line('No Quiver patient with this Suno id.')
    return body
  }
  if (view.patient.kind === 'forbidden') {
    line('This session cannot read patients in the linked org.')
    return body
  }
  for (const patient of view.patient.patients) {
    line(patient.displayName)
    if (patient.dateOfBirth) line(`DOB ${patient.dateOfBirth}`)
    line(`Suno id ${patient.ehrId}`)
  }
  return body
}

function tabButton(doc: Document, tab: 'data' | 'arrow', label: string): HTMLButtonElement {
  const button = doc.createElement('button')
  button.type = 'button'
  button.className = 'quiver-tab'
  button.dataset.quiverTab = tab
  button.setAttribute('role', 'tab')
  button.setAttribute('aria-selected', arrowTab === tab ? 'true' : 'false')
  button.textContent = label
  button.addEventListener('click', (event) => {
    event.preventDefault()
    event.stopPropagation()
    selectTab(doc, tab)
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

function launcherButton(doc: Document): HTMLButtonElement {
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

export function mountSidecarPanel(doc: Document, state: PanelState): HTMLElement {
  hydrateDock(doc)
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
  rail.className = 'quiver-rail'
  const handle = doc.createElement('div')
  handle.className = 'quiver-dock-resize'
  handle.setAttribute('role', 'separator')
  handle.setAttribute('aria-orientation', dockEdge === 'right' ? 'vertical' : 'horizontal')
  handle.setAttribute('aria-label', 'Resize sidecar')
  handle.addEventListener('pointerdown', (pointerEvent) => {
    startResize(doc, pointerEvent)
  })
  const tabbar = doc.createElement('div')
  tabbar.className = 'quiver-tabbar'
  const tabs = doc.createElement('div')
  tabs.className = 'quiver-tabs'
  tabs.setAttribute('role', 'tablist')
  tabs.append(tabButton(doc, 'data', 'Data'), tabButton(doc, 'arrow', 'Arrow'))
  const edges = doc.createElement('div')
  edges.className = 'quiver-dock-edges'
  edges.append(
    dockEdgeButton(doc, 'right', 'Dock to side', SIDE_ICON),
    dockEdgeButton(doc, 'bottom', 'Dock to bottom', BOTTOM_ICON),
    minimizeButton(doc),
  )
  tabbar.append(tabs, edges)
  const dataPanel = doc.createElement('div')
  dataPanel.className = 'quiver-tabpanel'
  dataPanel.dataset.quiverPanel = 'data'
  dataPanel.setAttribute('role', 'tabpanel')
  dataPanel.hidden = arrowTab !== 'data'
  dataPanel.append(renderBody(doc, state))
  const arrowPanel = doc.createElement('div')
  arrowPanel.className = 'quiver-tabpanel'
  arrowPanel.dataset.quiverPanel = 'arrow'
  arrowPanel.setAttribute('role', 'tabpanel')
  arrowPanel.hidden = arrowTab !== 'arrow'
  const slot = doc.createElement('div')
  slot.dataset.quiverArrowSlot = ''
  slot.append(renderArrowBody(doc, arrowView))
  arrowPanel.append(slot)
  rail.append(handle, tabbar, dataPanel, arrowPanel)
  shadow.append(style, rail, launcherButton(doc))
  return host
}

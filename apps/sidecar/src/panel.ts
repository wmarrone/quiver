import type { ArrowView } from './arrowContract.js'
import {
  createDockEdgeControls,
  createLauncherButton,
  createResizeHandle,
  ensurePageReserve,
  hydrateDock,
  resetSidecarDock,
  SIDECAR_DOCK_DEFAULT_PX,
  SIDECAR_DOCK_MAX_PX,
  SIDECAR_DOCK_MIN_PX,
  SIDECAR_HOST_ID,
  SIDECAR_RESERVE_STYLE_ID,
} from './dock.js'
import { resetLaunchClickGuard } from './launchSlot.js'
import { renderShellBody, resolveShellState } from './panelShell.js'
import { PANEL_CSS } from './panelStyles.js'
import type { PanelState } from './types.js'

export {
  resetSidecarDock,
  SIDECAR_DOCK_DEFAULT_PX,
  SIDECAR_DOCK_MAX_PX,
  SIDECAR_DOCK_MIN_PX,
  SIDECAR_HOST_ID,
  SIDECAR_RESERVE_STYLE_ID,
}

let refreshListener: (() => void) | null = null
let currentPageState: PanelState = { kind: 'loading' }
let currentArrowView: ArrowView = { kind: 'loading' }
let diagnosticsOpen = false

export function setRefreshListener(listener: (() => void) | null): void {
  refreshListener = listener
}

function renderSlot(doc: Document): void {
  const slot = doc
    .getElementById(SIDECAR_HOST_ID)
    ?.shadowRoot?.querySelector('[data-quiver-shell-slot]')
  if (!(slot instanceof HTMLElement)) return
  const resolved = resolveShellState(currentPageState, currentArrowView)
  slot.replaceChildren(
    renderShellBody(doc, resolved, {
      onRefresh: () => {
        refreshListener?.()
      },
      diagnosticsOpen,
      onToggleDiagnostics: () => {
        diagnosticsOpen = !diagnosticsOpen
        renderSlot(doc)
      },
    }),
  )
}

export function applyArrowView(doc: Document, view: ArrowView): void {
  currentArrowView = view
  renderSlot(doc)
}

export function clearSidecarPanel(doc: Document): void {
  currentPageState = { kind: 'loading' }
  currentArrowView = { kind: 'loading' }
  diagnosticsOpen = false
  resetLaunchClickGuard()
  renderSlot(doc)
}

function buildTopbar(doc: Document): HTMLDivElement {
  const topbar = doc.createElement('div')
  topbar.className = 'quiver-topbar'
  const brand = doc.createElement('span')
  brand.className = 'quiver-brand'
  brand.textContent = 'Arrow Care Bolt'
  topbar.append(brand, createDockEdgeControls(doc))
  return topbar
}

function ensureHostStructure(doc: Document, host: HTMLElement): void {
  const shadow = host.shadowRoot ?? host.attachShadow({ mode: 'open' })
  if (shadow.querySelector('[data-quiver-shell-slot]') instanceof HTMLElement) return
  shadow.replaceChildren()
  const style = doc.createElement('style')
  style.textContent = PANEL_CSS
  const rail = doc.createElement('div')
  rail.className = 'quiver-rail'
  const slot = doc.createElement('div')
  slot.className = 'quiver-shell-slot'
  slot.dataset.quiverShellSlot = ''
  rail.append(createResizeHandle(doc), buildTopbar(doc), slot)
  shadow.append(style, rail, createLauncherButton(doc))
}

export function mountSidecarPanel(doc: Document, state: PanelState): HTMLElement {
  currentPageState = state
  hydrateDock(doc)
  let host = doc.getElementById(SIDECAR_HOST_ID)
  if (!host) {
    host = doc.createElement('div')
    host.id = SIDECAR_HOST_ID
    doc.documentElement.append(host)
  }
  ensureHostStructure(doc, host)
  ensurePageReserve(doc)
  renderSlot(doc)
  return host
}

import { mapIdentitySignals, mapSessionSignals } from './adapter.js'
import { classifyOrigin, classifyRoute, classifySession, extractIdentity } from './classify.js'
import { collectExtras } from './extras.js'
import { mountSidecarPanel, SIDECAR_HOST_ID, SIDECAR_RESERVE_STYLE_ID } from './panel.js'
import { selectedClinicStorage } from './selectedClinic.js'
import type { IdentitySignals } from './types.js'

export type SidecarIds = {
  clinicId: string
  patientId: string
}

const NO_IDS: SidecarIds = { clinicId: '', patientId: '' }

export function syncSidecar(
  doc: Document,
  href: string,
  staffFromMain: IdentitySignals = {},
): SidecarIds {
  const origin = classifyOrigin(href)
  const classified = classifyRoute(href)
  if (!origin.ok || !classified) return NO_IDS
  const identity = extractIdentity(mapIdentitySignals(doc, selectedClinicStorage(), staffFromMain))
  mountSidecarPanel(doc, {
    kind: 'ready',
    originOk: true,
    session: classifySession(href, mapSessionSignals(doc)),
    route: classified.route,
    params: classified.params,
    extras: collectExtras(doc, classified.route),
    identity,
  })
  return {
    clinicId: identity.kind === 'not_observed' ? '' : (identity.clinicId ?? ''),
    patientId: classified.params.patientId ?? '',
  }
}

function isSidecarChrome(node: Node): boolean {
  return (
    node instanceof Element && (node.id === SIDECAR_HOST_ID || node.id === SIDECAR_RESERVE_STYLE_ID)
  )
}

function sidecarChromeRoot(node: Node): Element | null {
  const el = node instanceof Element ? node : node.parentElement
  if (!el) return null
  if (el.id === SIDECAR_HOST_ID || el.id === SIDECAR_RESERVE_STYLE_ID) return el
  return el.closest(`#${SIDECAR_HOST_ID}, #${SIDECAR_RESERVE_STYLE_ID}`)
}

function recordIsPageMarkup(record: MutationRecord): boolean {
  if (sidecarChromeRoot(record.target)) return false
  const pageNodes = [...record.addedNodes, ...record.removedNodes].filter(
    (node) => !isSidecarChrome(node) && !sidecarChromeRoot(node),
  )
  const removedChrome = [...record.removedNodes].some(isSidecarChrome)
  return removedChrome || pageNodes.length > 0
}

/** Re-read the page when nodes are added or removed, including when the URL is unchanged. */
export function watchDocumentMarkup(doc: Document, onMarkup: () => void): () => void {
  const observer = new MutationObserver((records) => {
    if (records.some(recordIsPageMarkup)) onMarkup()
  })
  observer.observe(doc.documentElement, { subtree: true, childList: true })
  return () => {
    observer.disconnect()
  }
}

export function createSpaHrefWatcher(
  getHref: () => string,
  onHref: (href: string) => void,
): { notify: () => void } {
  let last = getHref()
  return {
    notify() {
      const href = getHref()
      if (href === last) return
      last = href
      onHref(href)
    },
  }
}

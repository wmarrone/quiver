import { mapIdentitySignals, mapSessionSignals } from './adapter.js'
import { classifyOrigin, classifyRoute, classifySession, extractIdentity } from './classify.js'
import { mountSidecarPanel, SIDECAR_HOST_ID, SIDECAR_RESERVE_STYLE_ID } from './panel.js'
import { selectedClinicStorage } from './selectedClinic.js'
import type { IdentitySignals, SessionClass } from './types.js'

export type SidecarPageContext = {
  mounted: boolean
  session: SessionClass
  clinicId: string
  patientId: string
  appointmentId: string | null
  sunoStaffEmail: string | null
}

const UNMOUNTED: SidecarPageContext = {
  mounted: false,
  session: 'unknown',
  clinicId: '',
  patientId: '',
  appointmentId: null,
  sunoStaffEmail: null,
}

const APPOINTMENT_ROUTE = '/patients/:patientId/appointments/:appointmentId'
const APPOINTMENT_ID_RE = /^\d{1,20}$/

export function syncSidecar(
  doc: Document,
  href: string,
  staffFromMain: IdentitySignals = {},
): SidecarPageContext {
  const origin = classifyOrigin(href)
  const classified = classifyRoute(href)
  if (!origin.ok || !classified) return UNMOUNTED
  const signals = mapIdentitySignals(doc, selectedClinicStorage(), staffFromMain)
  const identity = extractIdentity(signals)
  const session = classifySession(href, mapSessionSignals(doc))
  mountSidecarPanel(doc, {
    kind: 'ready',
    originOk: true,
    session,
    route: classified.route,
    params: classified.params,
    identity,
  })
  const staffEmail = signals.staffEmail?.trim() || null
  const rawAppointmentId =
    classified.route === APPOINTMENT_ROUTE ? (classified.params.appointmentId ?? '') : ''
  const appointmentId = APPOINTMENT_ID_RE.test(rawAppointmentId) ? rawAppointmentId : null
  return {
    mounted: true,
    session,
    clinicId: identity.kind === 'not_observed' ? '' : (identity.clinicId ?? ''),
    patientId: classified.params.patientId ?? '',
    appointmentId,
    sunoStaffEmail: staffEmail,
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

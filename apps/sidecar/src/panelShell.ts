import {
  ARROW_SIGN_IN_URL,
  formatLinkedClinicLabel,
  type ArrowLaunchLookup,
  type ArrowPatient,
  type ArrowView,
} from './arrowContract.js'
import { formatLastSyncLine } from './lastSyncFormat.js'
import {
  patientNotFoundActionRenderer,
  renderLaunchSlot,
  type LaunchSlotModel,
} from './launchSlot.js'
import type { PanelState } from './types.js'

export type ShellStateKind =
  | 'suno_signed_out'
  | 'unavailable'
  | 'loading'
  | 'quiver_signed_out'
  | 'error'
  | 'impersonating'
  | 'identity_mismatch'
  | 'missing_clinic'
  | 'clinic_not_linked'
  | 'no_access'
  | 'patient_absent'
  | 'patient_not_in_quiver'
  | 'patient_multiple_matches'
  | 'patient_matched'

export type DiagnosticClinicLinkState =
  | 'suno_signed_out'
  | 'loading'
  | 'quiver_signed_out'
  | 'identity_mismatch'
  | 'impersonating'
  | 'missing_clinic'
  | 'clinic_not_linked'
  | 'no_access'
  | 'linked'
  | 'error'

export type PatientBadge = {
  displayName: string
  dobLine: string
}

export type ResolvedShellState = {
  kind: ShellStateKind
  viewerName: string | null
  showNotYouPrompt: boolean
  clinicLabel: string | null
  message: string | null
  showSignInButton: boolean
  showRefreshButton: boolean
  refreshDisabled: boolean
  patientBadge: PatientBadge | null
  lastSyncLine: string | null
  showLaunchSlot: boolean
  launchSlot: LaunchSlotModel | null
  diagnosticRoute: string
  diagnosticClinicLinkState: DiagnosticClinicLinkState
}

const ISO_DATE_PREFIX = /^(\d{4})-(\d{2})-(\d{2})(?:$|[T\s])/
const MISSING_DOB_COPY = 'DOB not on file. Confirm the patient in Suno.'
const NOT_YOU_COPY = 'Not you? Sign out of Quiver.'
const APPOINTMENT_ROUTE = '/patients/:patientId/appointments/:appointmentId'

/**
 * Format ISO date string as US short date (MM/DD/YYYY), date only, timezone-invariant.
 * Returns null on missing, malformed, or non-existent calendar dates (FLO243P-6).
 */
export function formatDobUsShort(dateOfBirth: string | null): string | null {
  if (typeof dateOfBirth !== 'string') return null
  const match = ISO_DATE_PREFIX.exec(dateOfBirth.trim())
  if (!match) return null
  const year = Number.parseInt(match[1] ?? '', 10)
  const month = Number.parseInt(match[2] ?? '', 10)
  const day = Number.parseInt(match[3] ?? '', 10)
  const probe = new Date(Date.UTC(year, month - 1, day))
  if (
    probe.getUTCFullYear() !== year ||
    probe.getUTCMonth() !== month - 1 ||
    probe.getUTCDate() !== day
  ) {
    return null
  }
  const mm = String(month).padStart(2, '0')
  const dd = String(day).padStart(2, '0')
  const yyyy = String(year).padStart(4, '0')
  return `${mm}/${dd}/${yyyy}`
}

function diagnosticRouteFor(page: PanelState): string {
  return page.kind === 'ready' ? page.route : page.kind
}

function baseState(
  diagnosticRoute: string,
  overrides: Partial<ResolvedShellState> & {
    kind: ShellStateKind
    diagnosticClinicLinkState: DiagnosticClinicLinkState
  },
): ResolvedShellState {
  return {
    viewerName: null,
    showNotYouPrompt: false,
    clinicLabel: null,
    message: null,
    showSignInButton: false,
    showRefreshButton: true,
    refreshDisabled: false,
    patientBadge: null,
    lastSyncLine: null,
    showLaunchSlot: false,
    launchSlot: null,
    diagnosticRoute,
    ...overrides,
  }
}

function resolveMatchedPatient(
  patient: ArrowPatient,
  launch: ArrowLaunchLookup | undefined,
  lastSyncLine: string,
  viewerName: string,
  showNotYouPrompt: boolean,
  clinicLabel: string,
  route: string,
): ResolvedShellState {
  const formattedDob = formatDobUsShort(patient.dateOfBirth)
  return baseState(route, {
    kind: 'patient_matched',
    viewerName,
    showNotYouPrompt,
    clinicLabel,
    patientBadge: {
      displayName: patient.displayName,
      dobLine: formattedDob ? `DOB ${formattedDob}` : MISSING_DOB_COPY,
    },
    showLaunchSlot: true,
    launchSlot: {
      patient,
      launch,
      isAppointmentRoute: route === APPOINTMENT_ROUTE,
      viewerName,
      lastSyncLine,
    },
    diagnosticClinicLinkState: 'linked',
  })
}

function resolveLinkedState(
  arrow: Extract<ArrowView, { kind: 'linked' }>,
  route: string,
): ResolvedShellState {
  const viewerName = arrow.viewer.displayName
  const showNotYouPrompt = arrow.staffMatch === 'not_observed'
  const clinicLabel = formatLinkedClinicLabel(arrow.matches)

  if (arrow.patient.kind === 'forbidden') {
    return baseState(route, {
      kind: 'no_access',
      viewerName,
      showNotYouPrompt,
      clinicLabel,
      message: "You don't have Arrow Care access for this clinic. Ask your manager.",
      diagnosticClinicLinkState: 'no_access',
    })
  }
  if (arrow.patient.kind === 'absent') {
    return baseState(route, {
      kind: 'patient_absent',
      viewerName,
      showNotYouPrompt,
      clinicLabel,
      message: 'Open a patient in Suno to see them here.',
      diagnosticClinicLinkState: 'linked',
    })
  }
  if (arrow.patient.kind === 'not_found' || arrow.patient.patients.length === 0) {
    return baseState(route, {
      kind: 'patient_not_in_quiver',
      viewerName,
      showNotYouPrompt,
      clinicLabel,
      message: "This patient isn't in Quiver yet. New bookings usually appear after the next sync.",
      lastSyncLine: formatLastSyncLine(arrow.matches),
      diagnosticClinicLinkState: 'linked',
    })
  }
  if (arrow.patient.patients.length > 1) {
    return baseState(route, {
      kind: 'patient_multiple_matches',
      viewerName,
      showNotYouPrompt,
      clinicLabel,
      message: 'More than one Quiver record matches. Ask your manager to check.',
      diagnosticClinicLinkState: 'linked',
    })
  }
  const single = arrow.patient.patients[0]
  return resolveMatchedPatient(
    single,
    arrow.patient.launch,
    formatLastSyncLine(arrow.matches),
    viewerName,
    showNotYouPrompt,
    clinicLabel,
    route,
  )
}

function resolveSignedInArrow(
  arrow: Extract<ArrowView, { kind: 'missing_clinic' | 'not_linked' | 'no_access' | 'linked' }>,
  route: string,
): ResolvedShellState {
  const showNotYouPrompt = arrow.staffMatch === 'not_observed'
  if (arrow.kind === 'missing_clinic') {
    return baseState(route, {
      kind: 'missing_clinic',
      viewerName: arrow.viewer.displayName,
      showNotYouPrompt,
      clinicLabel: 'No clinic selected',
      message: 'Choose a clinic in Suno to see patient context.',
      diagnosticClinicLinkState: 'missing_clinic',
    })
  }
  if (arrow.kind === 'not_linked') {
    return baseState(route, {
      kind: 'clinic_not_linked',
      viewerName: arrow.viewer.displayName,
      showNotYouPrompt,
      clinicLabel: 'Clinic not connected',
      message: "This clinic isn't connected to Arrow Care yet.",
      diagnosticClinicLinkState: 'clinic_not_linked',
    })
  }
  if (arrow.kind === 'no_access') {
    return baseState(route, {
      kind: 'no_access',
      viewerName: arrow.viewer.displayName,
      showNotYouPrompt,
      clinicLabel: 'No access',
      message: "You don't have Arrow Care access for this clinic. Ask your manager.",
      diagnosticClinicLinkState: 'no_access',
    })
  }
  return resolveLinkedState(arrow, route)
}

/** Deterministic 14-state precedence resolver for the clinic staff shell. */
export function resolveShellState(page: PanelState, arrow: ArrowView): ResolvedShellState {
  const route = diagnosticRouteFor(page)
  if (page.kind === 'ready' && page.session === 'signed_out') {
    return baseState(route, {
      kind: 'suno_signed_out',
      message: 'Sign in to Suno to see patient context.',
      diagnosticClinicLinkState: 'suno_signed_out',
    })
  }
  if (arrow.kind === 'unavailable') {
    return baseState(route, {
      kind: 'unavailable',
      message: "Can't reach Quiver right now. Try Refresh.",
      showRefreshButton: false,
      diagnosticClinicLinkState: 'error',
    })
  }
  if (arrow.kind === 'loading') {
    return baseState(route, {
      kind: 'loading',
      viewerName: arrow.retainedViewer?.displayName ?? null,
      clinicLabel: arrow.retainedClinicLabel ?? null,
      message: 'Checking Quiver…',
      refreshDisabled: true,
      diagnosticClinicLinkState: 'loading',
    })
  }
  if (arrow.kind === 'signed_out') {
    return baseState(route, {
      kind: 'quiver_signed_out',
      message: 'Sign in to Quiver to see patient context.',
      showSignInButton: true,
      diagnosticClinicLinkState: 'quiver_signed_out',
    })
  }
  if (page.kind === 'error' || arrow.kind === 'error') {
    return baseState(route, {
      kind: 'error',
      message: "Can't reach Quiver right now. Try Refresh.",
      diagnosticClinicLinkState: 'error',
    })
  }
  if (arrow.kind === 'impersonating') {
    return baseState(route, {
      kind: 'impersonating',
      message:
        'Quiver is in an acting-as session, so patient lookup is off. Exit impersonation in Quiver, then sign in as yourself.',
      diagnosticClinicLinkState: 'impersonating',
    })
  }
  if (arrow.kind === 'identity_mismatch') {
    return baseState(route, {
      kind: 'identity_mismatch',
      viewerName: arrow.viewer.displayName,
      message: `Quiver is signed in as ${arrow.viewer.displayName}, which doesn't match the Suno user. Sign out of Quiver and sign in as yourself.`,
      diagnosticClinicLinkState: 'identity_mismatch',
    })
  }
  return resolveSignedInArrow(arrow, route)
}

export type ShellRenderHandlers = {
  onRefresh: () => void
  diagnosticsOpen: boolean
  onToggleDiagnostics: () => void
}

function renderHeaderMeta(
  doc: Document,
  state: ResolvedShellState,
  onRefresh: () => void,
): HTMLDivElement | null {
  if (!state.viewerName && !state.clinicLabel && !state.showRefreshButton) return null
  const header = doc.createElement('div')
  header.className = 'quiver-header-meta'

  const viewerBlock = doc.createElement('div')
  viewerBlock.className = 'quiver-viewer-block'
  if (state.viewerName) {
    const nameEl = doc.createElement('p')
    nameEl.className = 'quiver-viewer-name'
    nameEl.dataset.quiverViewerName = ''
    nameEl.textContent = state.viewerName
    viewerBlock.append(nameEl)
    if (state.showNotYouPrompt) {
      const sub = doc.createElement('p')
      sub.className = 'quiver-viewer-subline'
      sub.dataset.quiverNotYou = ''
      sub.textContent = NOT_YOU_COPY
      viewerBlock.append(sub)
    }
  }
  if (state.clinicLabel) {
    const pill = doc.createElement('span')
    pill.className = 'quiver-clinic-pill'
    pill.dataset.quiverClinicLabel = ''
    pill.textContent = state.clinicLabel
    viewerBlock.append(pill)
  }
  header.append(viewerBlock)

  if (state.showRefreshButton) {
    const btn = doc.createElement('button')
    btn.type = 'button'
    btn.className = 'quiver-refresh-btn'
    btn.dataset.quiverRefresh = ''
    btn.disabled = state.refreshDisabled
    btn.textContent = 'Refresh'
    btn.addEventListener('click', (event) => {
      event.preventDefault()
      event.stopPropagation()
      onRefresh()
    })
    header.append(btn)
  }
  return header
}

function renderMainCard(doc: Document, state: ResolvedShellState): HTMLDivElement {
  const card = doc.createElement('div')
  card.className = 'quiver-card'
  card.dataset.quiverShellState = state.kind

  if (state.patientBadge) {
    const nameEl = doc.createElement('p')
    nameEl.className = 'quiver-patient-name'
    nameEl.dataset.quiverPatientName = ''
    nameEl.textContent = state.patientBadge.displayName

    const dobEl = doc.createElement('p')
    dobEl.className = 'quiver-patient-dob'
    dobEl.dataset.quiverPatientDob = ''
    dobEl.textContent = state.patientBadge.dobLine
    card.append(nameEl, dobEl)
  } else if (state.message) {
    const msgEl = doc.createElement('p')
    msgEl.className = 'quiver-card-message'
    msgEl.dataset.quiverMessage = ''
    msgEl.textContent = state.message
    card.append(msgEl)
    if (state.lastSyncLine !== null) {
      const syncEl = doc.createElement('p')
      syncEl.className = 'quiver-last-sync'
      syncEl.dataset.quiverLastSync = ''
      syncEl.textContent = state.lastSyncLine
      card.append(syncEl)
    }
    if (state.kind === 'patient_not_in_quiver') {
      const extra = patientNotFoundActionRenderer?.(doc)
      if (extra) card.append(extra)
    }
  }

  if (state.showSignInButton) {
    const signIn = doc.createElement('button')
    signIn.type = 'button'
    signIn.className = 'quiver-arrow-sign-in'
    signIn.dataset.quiverSignIn = ''
    signIn.textContent = 'Sign in to Quiver'
    signIn.addEventListener('click', (event) => {
      event.preventDefault()
      event.stopPropagation()
      window.open(ARROW_SIGN_IN_URL, '_blank', 'noopener,noreferrer')
    })
    card.append(signIn)
  }

  if (state.showLaunchSlot && state.launchSlot) {
    card.append(renderLaunchSlot(doc, state.launchSlot))
  }
  return card
}

function renderDiagnosticsFooter(
  doc: Document,
  state: ResolvedShellState,
  open: boolean,
  onToggle: () => void,
): HTMLDivElement {
  const footer = doc.createElement('div')
  footer.className = 'quiver-diag-footer'

  const toggle = doc.createElement('button')
  toggle.type = 'button'
  toggle.className = 'quiver-diag-toggle'
  toggle.dataset.quiverDiagToggle = ''
  toggle.setAttribute('aria-expanded', open ? 'true' : 'false')
  toggle.textContent = 'Diagnostics'
  toggle.addEventListener('click', (event) => {
    event.preventDefault()
    event.stopPropagation()
    onToggle()
  })

  const list = doc.createElement('dl')
  list.className = 'quiver-diag-list'
  list.dataset.quiverDiagPanel = ''
  list.hidden = !open

  const routeDt = doc.createElement('dt')
  routeDt.textContent = 'Route'
  const routeDd = doc.createElement('dd')
  routeDd.dataset.quiverDiagRoute = ''
  routeDd.textContent = state.diagnosticRoute

  const linkDt = doc.createElement('dt')
  linkDt.textContent = 'Clinic link'
  const linkDd = doc.createElement('dd')
  linkDd.dataset.quiverDiagClinicState = ''
  linkDd.textContent = state.diagnosticClinicLinkState

  list.append(routeDt, routeDd, linkDt, linkDd)
  footer.append(toggle, list)
  return footer
}

export function renderShellBody(
  doc: Document,
  state: ResolvedShellState,
  handlers: ShellRenderHandlers,
): HTMLDivElement {
  const body = doc.createElement('div')
  body.className = 'quiver-shell-body'
  const header = renderHeaderMeta(doc, state, handlers.onRefresh)
  if (header) body.append(header)
  body.append(
    renderMainCard(doc, state),
    renderDiagnosticsFooter(doc, state, handlers.diagnosticsOpen, handlers.onToggleDiagnostics),
  )
  return body
}

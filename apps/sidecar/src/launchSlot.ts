import type { ArrowLaunchLookup, ArrowLaunchVisitItem, ArrowPatient } from './arrowContract.js'
import { buildPatientChartLaunchUrl, buildVisitWorkspaceLaunchUrl } from './launchUrl.js'

export const LAUNCH_CLICK_DEDUP_MS = 1_500

const WORKSPACE_OFF_COPY =
  "The visit workspace isn't turned on yet. You can open the patient chart."
const APPOINTMENT_NOT_IN_QUIVER_COPY =
  "This appointment isn't in Quiver yet. Pick today's visit below or open the chart."
const NO_VISITS_TODAY_COPY = 'No visits today in Quiver.'

export type PatientNotFoundActionRenderer = (doc: Document) => HTMLElement | null

/** J3 extension seam for patient_not_in_quiver; intentionally null in J2 (AC 14). */
export const patientNotFoundActionRenderer: PatientNotFoundActionRenderer | null = null

export type LaunchSlotModel = {
  patient: ArrowPatient
  launch: ArrowLaunchLookup | undefined
  isAppointmentRoute: boolean
  viewerName: string
  lastSyncLine: string
  webOrigin?: string
}

export type LaunchGuardOptions = {
  now?: () => number
  isTrustedEvent?: (event: MouseEvent) => boolean
}

let sharedLastAcceptedClickAt: number | null = null

export function resetLaunchClickGuard(): void {
  sharedLastAcceptedClickAt = null
}

function createClickHandler(options?: LaunchGuardOptions): (event: MouseEvent) => void {
  let localLastAccepted: number | null = null
  const useLocal = options !== undefined
  const getNow = options?.now ?? Date.now
  const checkTrusted = options?.isTrustedEvent ?? ((ev: MouseEvent) => ev.isTrusted)

  return (event: MouseEvent) => {
    if (!checkTrusted(event)) {
      event.preventDefault()
      event.stopPropagation()
      return
    }
    const ts = getNow()
    const prev = useLocal ? localLastAccepted : sharedLastAcceptedClickAt
    if (prev !== null && ts - prev < LAUNCH_CLICK_DEDUP_MS) {
      event.preventDefault()
      event.stopPropagation()
      return
    }
    if (useLocal) {
      localLastAccepted = ts
    } else {
      sharedLastAcceptedClickAt = ts
    }
  }
}

export function formatVisitTimeInZone(scheduledAt: string | null, timeZone: string): string | null {
  if (scheduledAt === null) return null
  const ms = Date.parse(scheduledAt)
  if (Number.isNaN(ms)) return null
  try {
    return new Intl.DateTimeFormat('en-US', {
      timeZone,
      hour: 'numeric',
      minute: '2-digit',
    }).format(new Date(ms))
  } catch {
    return null
  }
}

function formatVisitRowLabel(visit: ArrowLaunchVisitItem): string {
  const timeText = formatVisitTimeInZone(visit.scheduledAt, visit.timeZone)
  const typeText = visit.appointmentTypeName?.trim() || null
  if (timeText !== null && typeText !== null) return `${timeText} · ${typeText}`
  if (timeText !== null) return timeText
  if (typeText !== null) return typeText
  return 'Open visit'
}

function createLaunchAnchor(
  doc: Document,
  href: string,
  label: string,
  className: string,
  onClick: (event: MouseEvent) => void,
): HTMLAnchorElement {
  const anchor = doc.createElement('a')
  anchor.href = href
  anchor.target = '_blank'
  anchor.rel = 'noopener noreferrer'
  anchor.className = className
  anchor.textContent = label
  anchor.addEventListener('click', onClick)
  return anchor
}

function appendTodaysVisitsAndChart(
  doc: Document,
  slot: HTMLDivElement,
  model: LaunchSlotModel,
  todaysVisits: readonly ArrowLaunchVisitItem[],
  onClick: (event: MouseEvent) => void,
): void {
  if (todaysVisits.length > 0) {
    const list = doc.createElement('ul')
    list.className = 'quiver-visit-list'
    list.dataset.quiverTodaysVisits = ''
    for (const visit of todaysVisits) {
      const href = buildVisitWorkspaceLaunchUrl({
        patientSlug: model.patient.slug,
        visitSlug: visit.slug,
        orgSlug: model.patient.orgSlug,
        webOrigin: model.webOrigin,
      })
      if (href === null) continue
      const li = doc.createElement('li')
      const link = createLaunchAnchor(
        doc,
        href,
        formatVisitRowLabel(visit),
        'quiver-visit-link',
        onClick,
      )
      link.dataset.quiverVisitLink = ''
      li.append(link)
      list.append(li)
    }
    if (list.childElementCount > 0) slot.append(list)
  } else {
    const empty = doc.createElement('p')
    empty.className = 'quiver-launch-note'
    empty.dataset.quiverNoVisits = ''
    empty.textContent = NO_VISITS_TODAY_COPY
    slot.append(empty)
  }

  const chartHref = buildPatientChartLaunchUrl({
    patientSlug: model.patient.slug,
    orgSlug: model.patient.orgSlug,
    webOrigin: model.webOrigin,
  })
  if (chartHref !== null) {
    const chartLink = createLaunchAnchor(
      doc,
      chartHref,
      'Open Patient Chart',
      'quiver-launch-secondary',
      onClick,
    )
    chartLink.dataset.quiverLaunchChart = ''
    slot.append(chartLink)
  }
}

export function renderLaunchSlot(
  doc: Document,
  model: LaunchSlotModel,
  guardOptions?: LaunchGuardOptions,
): HTMLDivElement {
  const slot = doc.createElement('div')
  slot.className = 'quiver-launch-slot'
  slot.dataset.quiverLaunchSlot = ''

  const launch = model.launch
  if (launch === undefined) return slot

  const onClick = createClickHandler(guardOptions)

  if (!launch.workspaceAvailable) {
    const note = doc.createElement('p')
    note.className = 'quiver-launch-note'
    note.dataset.quiverLaunchMessage = ''
    note.textContent = WORKSPACE_OFF_COPY
    slot.append(note)

    const chartHref = buildPatientChartLaunchUrl({
      patientSlug: model.patient.slug,
      orgSlug: model.patient.orgSlug,
      webOrigin: model.webOrigin,
    })
    if (chartHref !== null) {
      const chartLink = createLaunchAnchor(
        doc,
        chartHref,
        'Open Patient Chart',
        'quiver-launch-primary',
        onClick,
      )
      chartLink.dataset.quiverLaunchChart = ''
      slot.append(chartLink)
    }
  } else if (model.isAppointmentRoute && launch.visit !== null) {
    const visitHref = buildVisitWorkspaceLaunchUrl({
      patientSlug: model.patient.slug,
      visitSlug: launch.visit.slug,
      orgSlug: model.patient.orgSlug,
      webOrigin: model.webOrigin,
    })
    if (visitHref !== null) {
      const primary = createLaunchAnchor(
        doc,
        visitHref,
        'Open in Arrow Care',
        'quiver-launch-primary',
        onClick,
      )
      primary.dataset.quiverLaunchPrimary = ''
      slot.append(primary)
    }
  } else {
    if (model.isAppointmentRoute) {
      const note = doc.createElement('p')
      note.className = 'quiver-launch-note'
      note.dataset.quiverLaunchMessage = ''
      note.textContent = APPOINTMENT_NOT_IN_QUIVER_COPY
      slot.append(note)

      const syncEl = doc.createElement('p')
      syncEl.className = 'quiver-last-sync'
      syncEl.dataset.quiverLastSync = ''
      syncEl.textContent = model.lastSyncLine
      slot.append(syncEl)
    }
    appendTodaysVisitsAndChart(doc, slot, model, launch.todaysVisits, onClick)
  }

  const cue = doc.createElement('p')
  cue.className = 'quiver-opens-as'
  cue.dataset.quiverOpensAs = ''
  cue.textContent = `Opens as ${model.viewerName}`
  slot.append(cue)

  return slot
}

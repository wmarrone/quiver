import type {
  CdrLaunchLookupResponse,
  CdrLaunchLookupVisitItem,
  CdrPatientListItem,
  CdrPatientListResponse,
  SessionResponse,
  SunoSidecarClinicMatch,
  SunoSidecarClinicResponse,
  SunoSidecarLastSyncStatus,
} from '@quiver/types'
import { isValidLaunchSlug } from './launchUrl.js'
import { ARROW_API_ORIGIN, ARROW_SIGN_IN_URL, ARROW_WEB_ORIGIN } from './runtimeConfig.js'
import { normalizeEmail } from './staffIdentity.js'
import type { StaffIdentityMatch } from './types.js'

export { ARROW_API_ORIGIN, ARROW_SIGN_IN_URL, ARROW_WEB_ORIGIN }

export const ARROW_REFRESH_TYPE = 'quiver-arrow-refresh'

export type ArrowViewer = {
  slug: string
  displayName: string
  email: string | null
  isImpersonating: boolean
}

export type ArrowLastSyncStatus = SunoSidecarLastSyncStatus

export type ArrowMatch = SunoSidecarClinicMatch

export type ArrowPatient = {
  slug: string
  displayName: string
  dateOfBirth: string | null
  orgSlug: string
  orgName: string
  locationName: string
}

export type ArrowLaunchVisitItem = CdrLaunchLookupVisitItem
export type ArrowLaunchLookup = CdrLaunchLookupResponse

export type ArrowPatientLookup =
  | { kind: 'absent' }
  | { kind: 'not_found' }
  | { kind: 'forbidden' }
  | { kind: 'found'; patients: ArrowPatient[]; launch?: ArrowLaunchLookup }

export type ActiveStaffMatch = Exclude<StaffIdentityMatch, 'mismatch'>

export type ArrowView =
  | { kind: 'loading'; retainedViewer?: ArrowViewer; retainedClinicLabel?: string }
  | { kind: 'unavailable' }
  | { kind: 'signed_out' }
  | { kind: 'error' }
  | { kind: 'impersonating' }
  | { kind: 'identity_mismatch'; viewer: ArrowViewer }
  | { kind: 'missing_clinic'; viewer: ArrowViewer; staffMatch: ActiveStaffMatch }
  | { kind: 'not_linked'; viewer: ArrowViewer; staffMatch: ActiveStaffMatch }
  | { kind: 'no_access'; viewer: ArrowViewer; staffMatch: ActiveStaffMatch }
  | {
      kind: 'linked'
      viewer: ArrowViewer
      staffMatch: ActiveStaffMatch
      matches: ArrowMatch[]
      patient: ArrowPatientLookup
    }

export type ArrowRefreshRequest = {
  type: typeof ARROW_REFRESH_TYPE
  requestId: number
  clinicId: string
  patientId: string
  appointmentId: string | null
  sunoStaffEmail: string | null
}

export type ArrowRefreshResponse = {
  requestId: number
  view: ArrowView
}

function asRecord(input: unknown): Record<string, unknown> | null {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) return null
  return input as Record<string, unknown>
}

function readProp<T extends object, K extends keyof T>(
  record: Record<string, unknown>,
  key: K,
): unknown {
  return record[key as string]
}

type SessionPrincipalContract = SessionResponse['principal']

export function parseArrowViewer(body: unknown): ArrowViewer | null {
  const root = asRecord(body)
  if (!root) return null
  const principal = asRecord(readProp<SessionResponse, 'principal'>(root, 'principal'))
  if (!principal) return null
  const slug = readProp<SessionPrincipalContract, 'slug'>(principal, 'slug')
  if (typeof slug !== 'string' || slug.length === 0) return null

  const rawFirst = readProp<SessionPrincipalContract, 'firstName'>(principal, 'firstName')
  const rawLast = readProp<SessionPrincipalContract, 'lastName'>(principal, 'lastName')
  const first = typeof rawFirst === 'string' ? rawFirst.trim() : ''
  const last = typeof rawLast === 'string' ? rawLast.trim() : ''
  const displayName = `${first} ${last}`.trim()

  const email = normalizeEmail(readProp<SessionPrincipalContract, 'email'>(principal, 'email'))
  const impersonation = readProp<SessionResponse, 'impersonation'>(root, 'impersonation')
  const isImpersonating = impersonation !== null && impersonation !== undefined

  return {
    slug,
    displayName: displayName.length > 0 ? displayName : slug,
    email,
    isImpersonating,
  }
}

type LinkedClinicContract = Extract<SunoSidecarClinicResponse, { kind: 'linked' }>

export function parseArrowMatches(body: unknown): ArrowMatch[] | null {
  const root = asRecord(body)
  if (!root) return null
  const kind = readProp<SunoSidecarClinicResponse, 'kind'>(root, 'kind')
  if (kind === 'not_linked') return []
  if (kind !== 'linked') return null

  const matches = readProp<LinkedClinicContract, 'matches'>(root, 'matches')
  if (!Array.isArray(matches)) return null

  const out: ArrowMatch[] = []
  for (const item of matches) {
    const row = asRecord(item)
    if (!row) return null
    const orgSlug = readProp<SunoSidecarClinicMatch, 'orgSlug'>(row, 'orgSlug')
    const orgName = readProp<SunoSidecarClinicMatch, 'orgName'>(row, 'orgName')
    const locationSlug = readProp<SunoSidecarClinicMatch, 'locationSlug'>(row, 'locationSlug')
    const locationName = readProp<SunoSidecarClinicMatch, 'locationName'>(row, 'locationName')
    if (
      typeof orgSlug !== 'string' ||
      typeof orgName !== 'string' ||
      typeof locationSlug !== 'string' ||
      typeof locationName !== 'string'
    ) {
      return null
    }
    const rawLastSyncStatus = readProp<SunoSidecarClinicMatch, 'lastSyncStatus'>(
      row,
      'lastSyncStatus',
    )
    const rawLastSyncAt = readProp<SunoSidecarClinicMatch, 'lastSyncAt'>(row, 'lastSyncAt')
    if (
      rawLastSyncStatus !== undefined &&
      rawLastSyncStatus !== null &&
      typeof rawLastSyncStatus !== 'string'
    ) {
      return null
    }
    if (
      rawLastSyncAt !== undefined &&
      rawLastSyncAt !== null &&
      typeof rawLastSyncAt !== 'string'
    ) {
      return null
    }

    let lastSyncStatus: ArrowLastSyncStatus
    let lastSyncAt: string | null
    if (rawLastSyncStatus === undefined || rawLastSyncStatus === null) {
      lastSyncStatus = null
      lastSyncAt = null
    } else if (rawLastSyncStatus === 'succeeded') {
      lastSyncStatus = 'succeeded'
      lastSyncAt =
        typeof rawLastSyncAt === 'string' && rawLastSyncAt.length > 0 ? rawLastSyncAt : null
    } else if (rawLastSyncStatus === 'partial' || rawLastSyncStatus === 'failed') {
      lastSyncStatus = rawLastSyncStatus
      lastSyncAt = null
    } else {
      lastSyncStatus = 'failed'
      lastSyncAt = null
    }

    out.push({ orgSlug, orgName, locationSlug, locationName, lastSyncAt, lastSyncStatus })
  }
  return out
}

function isValidTimeZone(timeZone: string): boolean {
  if (timeZone.length === 0) return false
  try {
    new Intl.DateTimeFormat('en-US', { timeZone })
    return true
  } catch {
    return false
  }
}

function parseLaunchVisitItem(raw: unknown): ArrowLaunchVisitItem | null {
  const row = asRecord(raw)
  if (!row) return null
  const slug = readProp<CdrLaunchLookupVisitItem, 'slug'>(row, 'slug')
  if (!isValidLaunchSlug(slug)) return null

  const scheduledAt = readProp<CdrLaunchLookupVisitItem, 'scheduledAt'>(row, 'scheduledAt')
  if (scheduledAt !== null) {
    if (typeof scheduledAt !== 'string' || scheduledAt.length === 0) return null
    if (Number.isNaN(Date.parse(scheduledAt))) return null
  }

  const timeZone = readProp<CdrLaunchLookupVisitItem, 'timeZone'>(row, 'timeZone')
  if (typeof timeZone !== 'string' || !isValidTimeZone(timeZone)) return null

  const appointmentTypeName = readProp<CdrLaunchLookupVisitItem, 'appointmentTypeName'>(
    row,
    'appointmentTypeName',
  )
  if (appointmentTypeName !== null && typeof appointmentTypeName !== 'string') return null

  const status = readProp<CdrLaunchLookupVisitItem, 'status'>(row, 'status')
  if (status !== undefined && status !== null && typeof status !== 'string') return null

  return {
    slug,
    scheduledAt,
    timeZone,
    appointmentTypeName,
    status: status ?? null,
  }
}

export function parseLaunchLookup(body: unknown): ArrowLaunchLookup | null {
  const root = asRecord(body)
  if (!root) return null
  const workspaceAvailable = readProp<CdrLaunchLookupResponse, 'workspaceAvailable'>(
    root,
    'workspaceAvailable',
  )
  if (typeof workspaceAvailable !== 'boolean') return null

  const rawVisit = readProp<CdrLaunchLookupResponse, 'visit'>(root, 'visit')
  let visit: ArrowLaunchVisitItem | null = null
  if (rawVisit !== null) {
    visit = parseLaunchVisitItem(rawVisit)
    if (visit === null) return null
  }

  const rawTodaysVisits = readProp<CdrLaunchLookupResponse, 'todaysVisits'>(root, 'todaysVisits')
  if (!Array.isArray(rawTodaysVisits)) return null
  const todaysVisits: ArrowLaunchVisitItem[] = []
  for (const item of rawTodaysVisits) {
    const parsed = parseLaunchVisitItem(item)
    if (parsed === null) return null
    todaysVisits.push(parsed)
  }

  return { workspaceAvailable, visit, todaysVisits }
}

export function parseExactEhrPatients(
  body: unknown,
  ehrId: string,
  orgSlug = '',
  orgName = '',
  locationName = '',
): ArrowPatient[] | null {
  const root = asRecord(body)
  if (!root) return null
  const items = readProp<CdrPatientListResponse, 'items'>(root, 'items')
  if (!Array.isArray(items)) return null

  const out: ArrowPatient[] = []
  for (const item of items) {
    const row = asRecord(item)
    if (!row) return null
    if (readProp<CdrPatientListItem, 'ehrId'>(row, 'ehrId') !== ehrId) continue
    const slug = readProp<CdrPatientListItem, 'slug'>(row, 'slug')
    if (typeof slug !== 'string' || slug.length === 0) return null

    const rawDisplay = readProp<CdrPatientListItem, 'displayFullName'>(row, 'displayFullName')
    const rawGiven = readProp<CdrPatientListItem, 'givenName'>(row, 'givenName')
    const rawFamily = readProp<CdrPatientListItem, 'familyName'>(row, 'familyName')
    const display =
      typeof rawDisplay === 'string' && rawDisplay.trim().length > 0
        ? rawDisplay.trim()
        : [rawGiven, rawFamily]
            .filter((part): part is string => typeof part === 'string' && part.trim().length > 0)
            .map((part) => part.trim())
            .join(' ')

    const dob = readProp<CdrPatientListItem, 'dateOfBirth'>(row, 'dateOfBirth')
    out.push({
      slug,
      displayName: display.length > 0 ? display : slug,
      dateOfBirth: typeof dob === 'string' ? dob : null,
      orgSlug,
      orgName,
      locationName,
    })
  }
  return out
}

const VALID_ARROW_KINDS = new Set<ArrowView['kind']>([
  'loading',
  'unavailable',
  'signed_out',
  'error',
  'impersonating',
  'identity_mismatch',
  'missing_clinic',
  'not_linked',
  'no_access',
  'linked',
])

export function isArrowView(input: unknown): input is ArrowView {
  const row = asRecord(input)
  if (!row) return false
  return typeof row.kind === 'string' && VALID_ARROW_KINDS.has(row.kind as ArrowView['kind'])
}

export function formatLinkedClinicLabel(matches: readonly ArrowMatch[]): string {
  if (matches.length === 0) return 'Clinic not connected'
  if (matches.length === 1) {
    const first = matches[0]
    return first ? `${first.locationName} · ${first.orgName}` : 'Clinic not connected'
  }
  return `${matches.length} linked clinics`
}

export function isArrowRefreshResponse(input: unknown): input is ArrowRefreshResponse {
  const row = asRecord(input)
  if (!row) return false
  return (
    typeof row.requestId === 'number' &&
    Number.isInteger(row.requestId) &&
    row.requestId >= 1 &&
    isArrowView(row.view)
  )
}

import {
  ARROW_API_ORIGIN,
  ARROW_REFRESH_TYPE,
  parseArrowMatches,
  parseArrowViewer,
  parseExactEhrPatients,
  type ArrowMatch,
  type ArrowPatient,
  type ArrowPatientLookup,
  type ArrowView,
  type ArrowViewer,
} from './arrowConfig.js'

type RefreshMessage = {
  type: typeof ARROW_REFRESH_TYPE
  clinicId?: unknown
  patientId?: unknown
}

function isRefresh(message: unknown): message is RefreshMessage {
  return (
    message != null &&
    typeof message === 'object' &&
    (message as { type?: unknown }).type === ARROW_REFRESH_TYPE
  )
}

async function readJson(response: Response): Promise<unknown | null> {
  try {
    return await response.json()
  } catch {
    return null
  }
}

async function sessionViewer(): Promise<
  { kind: 'signed_out' } | { kind: 'error' } | { kind: 'ok'; viewer: ArrowViewer }
> {
  let sessionResponse: Response
  try {
    sessionResponse = await fetch(`${ARROW_API_ORIGIN}/auth/session`, { credentials: 'include' })
  } catch {
    return { kind: 'error' }
  }
  if (sessionResponse.status === 401) return { kind: 'signed_out' }
  if (!sessionResponse.ok) return { kind: 'error' }
  const viewer = parseArrowViewer(await readJson(sessionResponse))
  if (viewer == null) return { kind: 'error' }
  return { kind: 'ok', viewer }
}

async function clinicMatches(
  clinicId: string,
): Promise<
  | { kind: 'signed_out' }
  | { kind: 'error' }
  | { kind: 'no_access' }
  | { kind: 'not_linked' }
  | { kind: 'linked'; matches: ArrowMatch[] }
> {
  let clinicResponse: Response
  try {
    const url = new URL('/api/suno/sidecar/clinic', ARROW_API_ORIGIN)
    url.searchParams.set('ehrClinicId', clinicId)
    clinicResponse = await fetch(url, { credentials: 'include' })
  } catch {
    return { kind: 'error' }
  }
  if (clinicResponse.status === 401) return { kind: 'signed_out' }
  if (clinicResponse.status === 403) return { kind: 'no_access' }
  if (!clinicResponse.ok) return { kind: 'error' }
  const matches = parseArrowMatches(await readJson(clinicResponse))
  if (matches == null) return { kind: 'error' }
  if (matches.length === 0) return { kind: 'not_linked' }
  return { kind: 'linked', matches }
}

async function patientsInOrg(
  orgSlug: string,
  orgName: string,
  ehrPatientId: string,
): Promise<
  | { kind: 'signed_out' }
  | { kind: 'forbidden' }
  | { kind: 'error' }
  | { kind: 'ok'; patients: ArrowPatient[] }
> {
  let response: Response
  try {
    const url = new URL('/api/cdr/patients', ARROW_API_ORIGIN)
    url.searchParams.set('ehrId', ehrPatientId)
    response = await fetch(url, {
      credentials: 'include',
      headers: { 'X-Org-Context': orgSlug },
    })
  } catch {
    return { kind: 'error' }
  }
  if (response.status === 401) return { kind: 'signed_out' }
  if (response.status === 403) return { kind: 'forbidden' }
  if (!response.ok) return { kind: 'error' }
  const parsed = parseExactEhrPatients(await readJson(response), ehrPatientId)
  if (parsed == null) return { kind: 'error' }
  return {
    kind: 'ok',
    patients: parsed.map((patient) => ({ ...patient, orgName })),
  }
}

async function lookupPatient(
  matches: readonly ArrowMatch[],
  ehrPatientId: string,
): Promise<
  { kind: 'signed_out' } | { kind: 'error' } | { kind: 'ok'; patient: ArrowPatientLookup }
> {
  if (ehrPatientId.length === 0) return { kind: 'ok', patient: { kind: 'absent' } }
  const orgs = new Map<string, string>()
  for (const match of matches) {
    if (!orgs.has(match.orgSlug)) orgs.set(match.orgSlug, match.orgName)
  }
  const found: ArrowPatient[] = []
  let sawForbidden = false
  for (const [orgSlug, orgName] of orgs) {
    const result = await patientsInOrg(orgSlug, orgName, ehrPatientId)
    if (result.kind === 'signed_out' || result.kind === 'error') return result
    if (result.kind === 'forbidden') {
      sawForbidden = true
      continue
    }
    found.push(...result.patients)
  }
  if (found.length > 0) return { kind: 'ok', patient: { kind: 'found', patients: found } }
  if (sawForbidden) return { kind: 'ok', patient: { kind: 'forbidden' } }
  return { kind: 'ok', patient: { kind: 'not_found' } }
}

async function arrowViewFor(clinicId: string, patientId: string): Promise<ArrowView> {
  const session = await sessionViewer()
  if (session.kind !== 'ok') return session
  if (clinicId.length === 0) return { kind: 'missing_clinic', viewer: session.viewer }
  const clinic = await clinicMatches(clinicId)
  if (clinic.kind === 'signed_out' || clinic.kind === 'error') return clinic
  if (clinic.kind === 'no_access') return { kind: 'no_access', viewer: session.viewer }
  if (clinic.kind === 'not_linked') return { kind: 'not_linked', viewer: session.viewer }
  const patient = await lookupPatient(clinic.matches, patientId)
  if (patient.kind !== 'ok') return patient
  return {
    kind: 'linked',
    viewer: session.viewer,
    matches: clinic.matches,
    patient: patient.patient,
  }
}

declare const chrome: {
  runtime: {
    onMessage: {
      addListener: (
        callback: (
          message: unknown,
          sender: unknown,
          sendResponse: (response: unknown) => void,
        ) => boolean | void,
      ) => void
    }
  }
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!isRefresh(message)) return
  const clinicId = typeof message.clinicId === 'string' ? message.clinicId : ''
  const patientId = typeof message.patientId === 'string' ? message.patientId : ''
  void arrowViewFor(clinicId, patientId).then(sendResponse)
  return true
})

import {
  ARROW_API_ORIGIN,
  ARROW_REFRESH_TYPE,
  parseArrowMatches,
  parseArrowViewer,
  parseExactEhrPatients,
  parseLaunchLookup,
  type ArrowLaunchLookup,
  type ArrowMatch,
  type ArrowPatient,
  type ArrowPatientLookup,
  type ArrowRefreshRequest,
  type ArrowRefreshResponse,
  type ArrowView,
  type ArrowViewer,
} from './arrowContract.js'
import { classifyOrigin } from './classify.js'
import { isValidLaunchSlug } from './launchUrl.js'
import { SUNO_APP_ORIGIN, SUNO_PATH_PREFIX } from './runtimeConfig.js'
import { evaluateStaffIdentityMatch } from './staffIdentity.js'

export const WORKER_FETCH_TIMEOUT_MS = 15_000
const APPOINTMENT_ID_RE = /^\d{1,20}$/

export type RuntimeSender = {
  id?: unknown
  frameId?: unknown
  url?: unknown
  tab?: { id?: unknown; url?: unknown } | null
}

export type WorkerHandlerDeps = {
  ownExtensionId: string | undefined
  fetchImpl?: typeof fetch
  apiOrigin?: string
  sunoOrigin?: string
  sunoPathPrefix?: string
  timeoutMs?: number
}

export function isTrustedRefreshSender(
  sender: unknown,
  ownExtensionId: string | undefined,
  expectedSunoOrigin = SUNO_APP_ORIGIN,
  expectedPathPrefix = SUNO_PATH_PREFIX,
): boolean {
  if (typeof ownExtensionId !== 'string' || ownExtensionId.length === 0) return false
  if (sender === null || typeof sender !== 'object') return false
  const info = sender as RuntimeSender
  if (info.id !== ownExtensionId) return false
  if (info.frameId !== 0) return false
  if (info.tab === null || typeof info.tab !== 'object' || typeof info.tab.id !== 'number') {
    return false
  }
  if (typeof info.url !== 'string') return false
  if (!classifyOrigin(info.url, expectedSunoOrigin, expectedPathPrefix).ok) return false
  if (info.tab.url !== undefined) {
    if (typeof info.tab.url !== 'string') return false
    if (!classifyOrigin(info.tab.url, expectedSunoOrigin, expectedPathPrefix).ok) return false
  }
  return true
}

export function isRefreshRequest(message: unknown): message is ArrowRefreshRequest {
  if (message === null || typeof message !== 'object') return false
  const msg = message as Record<string, unknown>
  if (msg.type !== ARROW_REFRESH_TYPE) return false
  if (typeof msg.requestId !== 'number' || !Number.isInteger(msg.requestId) || msg.requestId < 1) {
    return false
  }
  if (typeof msg.clinicId !== 'string' || typeof msg.patientId !== 'string') return false
  if (
    msg.appointmentId !== null &&
    (typeof msg.appointmentId !== 'string' || !APPOINTMENT_ID_RE.test(msg.appointmentId))
  ) {
    return false
  }
  return msg.sunoStaffEmail === null || typeof msg.sunoStaffEmail === 'string'
}

async function readJson(response: Response): Promise<unknown | null> {
  try {
    return await response.json()
  } catch {
    return null
  }
}

type FetchContext = {
  fetchImpl: typeof fetch
  apiOrigin: string
  signal: AbortSignal
}

type ArrowJsonResult<T> =
  | { kind: 'ok'; data: T }
  | { kind: 'signed_out' }
  | { kind: 'forbidden' }
  | { kind: 'error' }

async function getArrowJson<T>(
  ctx: FetchContext,
  url: string | URL,
  parse: (raw: unknown) => T | null,
  headers?: Record<string, string>,
): Promise<ArrowJsonResult<T>> {
  let response: Response
  try {
    response = await ctx.fetchImpl(url, {
      method: 'GET',
      credentials: 'include',
      ...(headers !== undefined ? { headers } : {}),
      signal: ctx.signal,
    })
  } catch {
    return { kind: 'error' }
  }
  if (response.status === 401) return { kind: 'signed_out' }
  if (response.status === 403) return { kind: 'forbidden' }
  if (!response.ok) return { kind: 'error' }
  const data = parse(await readJson(response))
  if (data === null) return { kind: 'error' }
  return { kind: 'ok', data }
}

async function fetchSessionViewer(
  ctx: FetchContext,
): Promise<{ kind: 'signed_out' } | { kind: 'error' } | { kind: 'ok'; viewer: ArrowViewer }> {
  const result = await getArrowJson(ctx, `${ctx.apiOrigin}/auth/session`, parseArrowViewer)
  if (result.kind === 'signed_out') return result
  if (result.kind !== 'ok') return { kind: 'error' }
  return { kind: 'ok', viewer: result.data }
}

async function fetchClinicMatches(
  ctx: FetchContext,
  clinicId: string,
): Promise<
  | { kind: 'signed_out' }
  | { kind: 'error' }
  | { kind: 'no_access' }
  | { kind: 'not_linked' }
  | { kind: 'linked'; matches: ArrowMatch[] }
> {
  let url: URL
  try {
    url = new URL('/api/suno/sidecar/clinic', ctx.apiOrigin)
    url.searchParams.set('ehrClinicId', clinicId)
  } catch {
    return { kind: 'error' }
  }
  const result = await getArrowJson(ctx, url, parseArrowMatches)
  if (result.kind === 'signed_out' || result.kind === 'error') return result
  if (result.kind === 'forbidden') return { kind: 'no_access' }
  if (result.data.length === 0) return { kind: 'not_linked' }
  return { kind: 'linked', matches: result.data }
}

async function fetchPatientsInOrg(
  ctx: FetchContext,
  orgSlug: string,
  orgName: string,
  locationName: string,
  ehrPatientId: string,
): Promise<
  | { kind: 'signed_out' }
  | { kind: 'forbidden' }
  | { kind: 'error' }
  | { kind: 'ok'; patients: ArrowPatient[] }
> {
  let url: URL
  try {
    url = new URL('/api/cdr/patients', ctx.apiOrigin)
    url.searchParams.set('ehrId', ehrPatientId)
    url.searchParams.set('client', 'sidecar')
  } catch {
    return { kind: 'error' }
  }
  const result = await getArrowJson(
    ctx,
    url,
    (raw) => parseExactEhrPatients(raw, ehrPatientId, orgSlug, orgName, locationName),
    { 'X-Org-Context': orgSlug },
  )
  if (result.kind !== 'ok') return result
  return { kind: 'ok', patients: result.data }
}

async function lookupPatient(
  ctx: FetchContext,
  matches: readonly ArrowMatch[],
  ehrPatientId: string,
): Promise<
  { kind: 'signed_out' } | { kind: 'error' } | { kind: 'ok'; patient: ArrowPatientLookup }
> {
  if (ehrPatientId.length === 0) return { kind: 'ok', patient: { kind: 'absent' } }
  const orgs = new Map<string, { orgName: string; locationName: string }>()
  for (const match of matches) {
    if (!orgs.has(match.orgSlug)) {
      orgs.set(match.orgSlug, { orgName: match.orgName, locationName: match.locationName })
    }
  }
  const found: ArrowPatient[] = []
  let sawForbidden = false
  for (const [orgSlug, meta] of orgs) {
    const result = await fetchPatientsInOrg(
      ctx,
      orgSlug,
      meta.orgName,
      meta.locationName,
      ehrPatientId,
    )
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

async function fetchLaunchLookup(
  ctx: FetchContext,
  patientSlug: string,
  orgSlug: string,
  appointmentId: string | null,
): Promise<ArrowJsonResult<ArrowLaunchLookup>> {
  // BH245P-3: validate both slugs before constructing the path segment or header.
  if (!isValidLaunchSlug(patientSlug) || !isValidLaunchSlug(orgSlug)) {
    return { kind: 'error' }
  }
  let url: URL
  try {
    url = new URL(
      `/api/cdr/patients/${encodeURIComponent(patientSlug)}/launch-lookup`,
      ctx.apiOrigin,
    )
    url.searchParams.set('client', 'sidecar')
    if (appointmentId !== null) {
      url.searchParams.set('appointmentId', appointmentId)
    }
  } catch {
    return { kind: 'error' }
  }
  return getArrowJson(ctx, url, parseLaunchLookup, { 'X-Org-Context': orgSlug })
}

async function resolveArrowView(
  req: Pick<ArrowRefreshRequest, 'clinicId' | 'patientId' | 'appointmentId' | 'sunoStaffEmail'>,
  ctx: FetchContext,
): Promise<ArrowView> {
  const session = await fetchSessionViewer(ctx)
  if (session.kind !== 'ok') return session

  // Fail closed before any clinic or patient GET (OQ-3 Option A, BH243R2-1).
  if (session.viewer.isImpersonating) return { kind: 'impersonating' }
  const staffMatch = evaluateStaffIdentityMatch(req.sunoStaffEmail, session.viewer.email)
  if (staffMatch === 'mismatch') return { kind: 'identity_mismatch', viewer: session.viewer }

  if (req.clinicId.length === 0) {
    return { kind: 'missing_clinic', viewer: session.viewer, staffMatch }
  }
  const clinic = await fetchClinicMatches(ctx, req.clinicId)
  if (clinic.kind === 'signed_out' || clinic.kind === 'error') return clinic
  if (clinic.kind === 'no_access') {
    return { kind: 'no_access', viewer: session.viewer, staffMatch }
  }
  if (clinic.kind === 'not_linked') {
    return { kind: 'not_linked', viewer: session.viewer, staffMatch }
  }
  const patient = await lookupPatient(ctx, clinic.matches, req.patientId)
  if (patient.kind !== 'ok') return patient

  if (patient.patient.kind === 'found' && patient.patient.patients.length === 1) {
    const single = patient.patient.patients[0]!
    const launch = await fetchLaunchLookup(ctx, single.slug, single.orgSlug, req.appointmentId)
    if (launch.kind === 'signed_out') return { kind: 'signed_out' }
    if (launch.kind === 'forbidden') {
      return { kind: 'no_access', viewer: session.viewer, staffMatch }
    }
    if (launch.kind !== 'ok') return { kind: 'error' }
    return {
      kind: 'linked',
      viewer: session.viewer,
      staffMatch,
      matches: clinic.matches,
      patient: {
        kind: 'found',
        patients: patient.patient.patients,
        launch: launch.data,
      },
    }
  }

  return {
    kind: 'linked',
    viewer: session.viewer,
    staffMatch,
    matches: clinic.matches,
    patient: patient.patient,
  }
}

export async function handleArrowRefresh(
  message: unknown,
  sender: unknown,
  deps: WorkerHandlerDeps,
): Promise<ArrowRefreshResponse | null> {
  if (
    !isTrustedRefreshSender(
      sender,
      deps.ownExtensionId,
      deps.sunoOrigin ?? SUNO_APP_ORIGIN,
      deps.sunoPathPrefix ?? SUNO_PATH_PREFIX,
    )
  ) {
    return null
  }
  if (!isRefreshRequest(message)) return null

  const controller = new AbortController()
  const timeoutMs = deps.timeoutMs ?? WORKER_FETCH_TIMEOUT_MS
  const timer = setTimeout(() => {
    controller.abort()
  }, timeoutMs)

  try {
    const view = await resolveArrowView(message, {
      fetchImpl: deps.fetchImpl ?? fetch,
      apiOrigin: deps.apiOrigin ?? ARROW_API_ORIGIN,
      signal: controller.signal,
    })
    return { requestId: message.requestId, view }
  } finally {
    clearTimeout(timer)
  }
}

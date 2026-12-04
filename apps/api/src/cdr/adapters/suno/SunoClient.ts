import {
  extractSunoNextLink,
  resolveSunoPaginationUrl,
  type SunoPaginatedResponse,
} from './sunoPagination.js'
import {
  buildSunoIntakeFormDetailsPath,
  buildSunoIntakeSubmissionsPath,
  buildSunoIntakeSubmissionsQuery,
} from './sunoIntakeEndpoints.js'
import { sunoRequestContextFromUrl, type SunoRequestContext } from './sunoRequestContext.js'
import { parseRetryAfterMs, rateLimitBackoffMs, serverBackoffMs } from './sunoRetry.js'

export type { SunoRequestContext } from './sunoRequestContext.js'

export type SunoClientOptions = {
  baseUrl: string
  token: string
  fetchImpl?: typeof fetch
  logger?: Pick<Console, 'warn' | 'error'>
  /** Retries for 5xx / transient errors (default 5). */
  maxRetries?: number
  /** Retries for 429 rate limits (default 12). */
  maxRateLimitRetries?: number
  /** Delay after each successful list page before the next request (default 1000ms). */
  pageDelayMs?: number
  /** Optional abort signal (e.g. visit-window 240 s time budget); cancels fetch and retry/page sleeps. */
  signal?: AbortSignal
}

export class SunoError extends Error {
  constructor(
    message: string,
    readonly status?: number,
    readonly code?: string,
    readonly request?: SunoRequestContext,
  ) {
    super(message)
    this.name = 'SunoError'
  }
}

export class SunoAuthError extends SunoError {
  constructor(
    message = 'Suno authentication failed',
    request?: SunoRequestContext,
    status: 401 | 403 = 401,
  ) {
    super(message, status, 'auth', request)
    this.name = 'SunoAuthError'
  }
}

export class SunoRateLimitError extends SunoError {
  constructor(
    message = 'Suno rate limit exceeded',
    request?: SunoRequestContext,
    readonly retryAfterMs?: number,
  ) {
    super(message, 429, 'rate_limit', request)
    this.name = 'SunoRateLimitError'
  }
}

export class SunoServerError extends SunoError {
  constructor(message = 'Suno server error', status = 500, request?: SunoRequestContext) {
    super(message, status, 'server', request)
    this.name = 'SunoServerError'
  }
}

export class SunoClientError extends SunoError {
  constructor(message: string, status = 400, request?: SunoRequestContext) {
    super(message, status, 'client', request)
    this.name = 'SunoClientError'
  }
}

function attachCause(target: Error, source: unknown): Error {
  if (source instanceof Error && source.cause !== undefined) {
    target.cause = source.cause
  }
  return target
}

function attachSunoRequest(url: string, e: unknown): Error {
  const request = sunoRequestContextFromUrl(url)
  if (e instanceof SunoRateLimitError) {
    if (e.request != null) return e
    return attachCause(new SunoRateLimitError(e.message, request, e.retryAfterMs), e)
  }
  if (e instanceof SunoError) {
    if (e.request != null) return e
    if (e instanceof SunoAuthError)
      return attachCause(new SunoAuthError(e.message, request, (e.status as 401 | 403) ?? 401), e)
    if (e instanceof SunoServerError)
      return attachCause(new SunoServerError(e.message, e.status ?? 500, request), e)
    if (e instanceof SunoClientError)
      return attachCause(new SunoClientError(e.message, e.status ?? 400, request), e)
    return attachCause(new SunoError(e.message, e.status, e.code, request), e)
  }
  const message = e instanceof Error ? e.message : String(e)
  return attachCause(new SunoError(message, undefined, undefined, request), e)
}

function errorCauseCode(e: unknown): string | undefined {
  const readCode = (v: unknown): string | undefined => {
    if (v != null && typeof v === 'object' && 'code' in v) {
      const code = (v as { code: unknown }).code
      if (typeof code === 'string' && code.length > 0) return code
    }
    return undefined
  }
  if (e instanceof Error) {
    return readCode(e.cause) ?? readCode(e)
  }
  return readCode(e)
}

function formatRequestLoc(req?: SunoRequestContext): string {
  if (req == null) return ''
  const qs = Object.entries(req.params)
    .map(([k, v]) => `${k}=${v}`)
    .join('&')
  return qs.length > 0 ? ` GET ${req.url} (${qs})` : ` GET ${req.url}`
}

/** Operator-safe one-line probe error (no response bodies). */
export function formatSunoProbeError(e: unknown, fallbackRequest?: SunoRequestContext): string {
  if (e instanceof SunoError) {
    const loc = formatRequestLoc(e.request ?? fallbackRequest)
    if (e.status != null) {
      return `Suno returned ${e.status}${loc}`
    }
    const code = errorCauseCode(e)
    return `Network error${loc}: ${e.message}${code != null ? ` (${code})` : ''}`
  }
  const message = e instanceof Error ? e.message : String(e)
  const code = errorCauseCode(e)
  const loc = formatRequestLoc(fallbackRequest)
  return `Network error${loc}: ${message}${code != null ? ` (${code})` : ''}`
}

export type SunoProbeOutcome = {
  ok: boolean
  error?: string
}

export type SunoConnectionProbes = {
  clinic: SunoProbeOutcome
  staff: SunoProbeOutcome
  patient: SunoProbeOutcome
}

export type SunoObservedPractice = {
  id: string
  name?: string
  timezone?: string
}

export type SunoConnectionProbeResult = {
  probes: SunoConnectionProbes
  practice: SunoObservedPractice | null
}

function extractPracticeBlock(row: unknown): SunoObservedPractice | null {
  if (row == null || typeof row !== 'object') return null
  const practice = (row as Record<string, unknown>).practice
  if (practice == null || typeof practice !== 'object') return null
  const p = practice as Record<string, unknown>
  if (p.id == null) return null
  const id = String(p.id).trim()
  if (id.length === 0) return null
  return {
    id,
    ...(typeof p.name === 'string' && p.name.trim().length > 0 ? { name: p.name.trim() } : {}),
    ...(typeof p.timezone === 'string' && p.timezone.trim().length > 0
      ? { timezone: p.timezone.trim() }
      : {}),
  }
}

function createAbortError(signal?: AbortSignal): Error {
  const reason = signal?.reason
  if (reason instanceof Error) return reason
  const err = new Error('The operation was aborted')
  err.name = 'AbortError'
  return err
}

function isAbortError(err: unknown): boolean {
  return err instanceof Error && err.name === 'AbortError'
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) return Promise.reject(createAbortError(signal))
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer)
      reject(createAbortError(signal))
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

function catalogRowId(row: unknown): string | null {
  if (row == null || typeof row !== 'object') return null
  const id = (row as Record<string, unknown>).id
  if (typeof id === 'number' && Number.isFinite(id)) return String(id)
  if (typeof id === 'string' && id.trim().length > 0) return id.trim()
  return null
}

/** Suno sale-items date params expect `YYYY-MM-DD`. */
function formatSunoServiceDateParam(d: Date): string {
  return d.toISOString().slice(0, 10)
}

export class SunoClient {
  private readonly fetchImpl: typeof fetch
  private readonly logger: Pick<Console, 'warn' | 'error'>
  private readonly maxRetries: number
  private readonly maxRateLimitRetries: number
  private readonly pageDelayMs: number

  constructor(private readonly options: SunoClientOptions) {
    this.fetchImpl = options.fetchImpl ?? fetch
    this.logger = options.logger ?? console
    this.maxRetries = options.maxRetries ?? 5
    this.maxRateLimitRetries = options.maxRateLimitRetries ?? 12
    this.pageDelayMs = options.pageDelayMs ?? 1000
  }

  /**
   * Parallel `limit=1` probes of clinics, staff, and patients. Staff/patient
   * failures are isolated — they never throw. Clinics must return `results[0]`
   * with a nested `practice.id` for `practice` to be set.
   */
  async probeConnection(): Promise<SunoConnectionProbeResult> {
    const [clinicSettled, staffSettled, patientSettled] = await Promise.allSettled([
      this.probeListPage('/v1/clinics/'),
      this.probeListPage('/v1/staff/'),
      this.probeListPage('/v1/patients/'),
    ])

    const staff = this.listProbeOutcome(staffSettled, '/v1/staff/')
    const patient = this.listProbeOutcome(patientSettled, '/v1/patients/')

    if (clinicSettled.status === 'rejected') {
      return {
        probes: {
          clinic: {
            ok: false,
            error: formatSunoProbeError(
              clinicSettled.reason,
              sunoRequestContextFromUrl(this.buildUrl('/v1/clinics/', { limit: '1' })),
            ),
          },
          staff,
          patient,
        },
        practice: null,
      }
    }

    const clinicPage = clinicSettled.value
    const clinicRequest = sunoRequestContextFromUrl(this.buildUrl('/v1/clinics/', { limit: '1' }))
    const first = clinicPage.results?.[0]
    if (first == null) {
      return {
        probes: {
          clinic: {
            ok: false,
            error: `No clinics returned; cannot verify practice scope${formatRequestLoc(clinicRequest)}`,
          },
          staff,
          patient,
        },
        practice: null,
      }
    }
    const practice = extractPracticeBlock(first)
    if (practice == null) {
      return {
        probes: {
          clinic: {
            ok: false,
            error: `Clinic response missing practice id${formatRequestLoc(clinicRequest)}`,
          },
          staff,
          patient,
        },
        practice: null,
      }
    }
    return {
      probes: { clinic: { ok: true }, staff, patient },
      practice,
    }
  }

  private async probeListPage(
    path: string,
  ): Promise<SunoPaginatedResponse<Record<string, unknown>>> {
    return this.requestJson<SunoPaginatedResponse<Record<string, unknown>>>(
      this.buildUrl(path, { limit: '1' }),
    )
  }

  private listProbeOutcome(
    settled: PromiseSettledResult<SunoPaginatedResponse<Record<string, unknown>>>,
    path: string,
  ): SunoProbeOutcome {
    if (settled.status === 'fulfilled') {
      return { ok: true }
    }
    return {
      ok: false,
      error: formatSunoProbeError(
        settled.reason,
        sunoRequestContextFromUrl(this.buildUrl(path, { limit: '1' })),
      ),
    }
  }

  async *listClinics(options?: { pageSize?: number; updatedSince?: Date }): AsyncIterable<unknown> {
    yield* this.listCatalogUnionById(
      '/v1/clinics/',
      options?.pageSize,
      this.buildIncrementalQuery(options?.updatedSince),
    )
  }

  async *listTags(options?: { pageSize?: number }): AsyncIterable<unknown> {
    // Same two-pass union as clinics/plans: vendor copy says `is_active=false`
    // includes inactive, but live Suno is Django-style only-inactive. The omit
    // pass is what returns live tags.
    yield* this.listCatalogUnionById('/v1/tags/', options?.pageSize)
  }

  async *listManagedCarePlans(options?: { pageSize?: number }): AsyncIterable<unknown> {
    yield* this.listCatalogUnionById('/v1/managed-care-plans/', options?.pageSize)
  }

  async *listReferralSources(options?: { pageSize?: number }): AsyncIterable<unknown> {
    yield* this.listCatalogUnionById('/v1/referral-sources/', options?.pageSize)
  }

  async *listUsers(options?: { pageSize?: number; updatedSince?: Date }): AsyncIterable<unknown> {
    yield* this.paginate(
      '/v1/staff/',
      options?.pageSize,
      this.buildIncrementalQuery(options?.updatedSince),
    )
  }

  async *listPatients(options?: {
    pageSize?: number
    updatedSince?: Date
    hasNoahData?: boolean
  }): AsyncIterable<unknown> {
    const extra: Record<string, string> = {
      ...this.buildIncrementalQuery(options?.updatedSince),
    }
    if (options?.hasNoahData === true) {
      extra.has_noah_data = 'true'
    }
    yield* this.paginate('/v1/patients/', options?.pageSize, extra)
  }

  async getPatient(patientEhrId: string): Promise<unknown> {
    const path = `/v1/patients/${encodeURIComponent(patientEhrId)}/`
    return this.requestJson<unknown>(this.buildUrl(path))
  }

  async *listInsurancePolicies(options?: {
    pageSize?: number
    patientEhrId?: string
    updatedSince?: Date
  }): AsyncIterable<unknown> {
    const extra: Record<string, string> = {
      ...this.buildIncrementalQuery(options?.updatedSince),
    }
    if (options?.patientEhrId != null) {
      extra.patient = options.patientEhrId
    }
    yield* this.paginate('/v1/insurance-policies/', options?.pageSize, extra)
  }

  async *listAppointments(params: {
    fromMoment?: Date
    toMoment?: Date
    updatedSince?: Date
    pageSize?: number
  }): AsyncIterable<unknown> {
    const extra: Record<string, string> = {}
    if (params.updatedSince != null) {
      extra.updated_at__gte = params.updatedSince.toISOString()
      extra.ordering = 'updated_at'
    } else {
      if (params.fromMoment == null) {
        throw new SunoClientError(
          'listAppointments requires fromMoment or updatedSince',
          400,
          sunoRequestContextFromUrl(this.buildUrl('/v1/appointments/')),
        )
      }
      extra.from_moment = params.fromMoment.toISOString()
      if (params.toMoment != null) {
        extra.to_moment = params.toMoment.toISOString()
      }
    }
    yield* this.paginate('/v1/appointments/', params.pageSize, extra)
  }

  async listAppointmentTypesForClinic(clinicEhrId: string): Promise<unknown[]> {
    const url = this.buildUrl(`/v1/clinics/${encodeURIComponent(clinicEhrId)}/appointment-types/`)
    const data = await this.requestJson<unknown>(url)
    if (!Array.isArray(data)) {
      throw new SunoClientError(
        `Expected appointment-types array, got ${typeof data}`,
        400,
        sunoRequestContextFromUrl(url),
      )
    }
    return data
  }

  async *listDevices(options?: {
    pageSize?: number
    patientEhrId?: string
    updatedSince?: Date
  }): AsyncIterable<unknown> {
    const extra: Record<string, string> = {
      ...this.buildIncrementalQuery(options?.updatedSince),
    }
    if (options?.patientEhrId != null) {
      extra.patient = options.patientEhrId
    }
    yield* this.paginate('/v1/devices/', options?.pageSize, extra)
  }

  async *listSaleItems(params: {
    afterServiceDate: Date
    beforeServiceDate: Date
    updatedSince?: Date
    pageSize?: number
  }): AsyncIterable<unknown> {
    const extra: Record<string, string> = {
      after_service_date: formatSunoServiceDateParam(params.afterServiceDate),
      before_service_date: formatSunoServiceDateParam(params.beforeServiceDate),
    }
    if (params.updatedSince != null) {
      extra.updated_at__gte = params.updatedSince.toISOString()
      extra.ordering = 'updated_at'
    } else {
      extra.ordering = 'service_date'
    }
    yield* this.paginate('/v1/sale-items/', params.pageSize, extra)
  }

  async *listNoahSessionsForPatient(
    patientEhrId: string,
    options?: { pageSize?: number },
  ): AsyncIterable<unknown> {
    const path = `/v1/patients/${encodeURIComponent(patientEhrId)}/noah-sessions/`
    yield* this.paginate(path, options?.pageSize)
  }

  /** GET-only Suno intake form metadata (BH221P-1, Q221-M1). */
  async getIntakeFormDetails(formId: string): Promise<unknown> {
    const path = buildSunoIntakeFormDetailsPath(formId)
    return this.requestJson<unknown>(this.buildUrl(path))
  }

  /** GET-only paginated completed Suno intake form submissions (BH221P-1, Q221-F5, Q221-M1). */
  async *listIntakeFormSubmissions(
    formId: string,
    options?: { pageSize?: number; updatedSince?: Date },
  ): AsyncIterable<unknown> {
    const path = buildSunoIntakeSubmissionsPath(formId)
    const query = buildSunoIntakeSubmissionsQuery({ updatedSince: options?.updatedSince })
    yield* this.paginate(path, options?.pageSize, query)
  }

  private buildIncrementalQuery(updatedSince?: Date): Record<string, string> {
    if (updatedSince == null) return {}
    return {
      updated_at__gte: updatedSince.toISOString(),
      ordering: 'updated_at',
    }
  }

  /**
   * Union omit + `is_active=false` by record id. Suno is Django BooleanFilter:
   * omit = active only, `is_active=false` = inactive only. Vendor copy that
   * `false` “includes inactive” is wrong (clinics, tags). The omit pass is
   * what returns live rows.
   */
  private async *listCatalogUnionById(
    path: string,
    pageSize?: number,
    extraQuery?: Record<string, string>,
  ): AsyncIterable<unknown> {
    const seen = new Set<string>()
    for await (const row of this.paginate(path, pageSize, extraQuery)) {
      const id = catalogRowId(row)
      if (id != null) seen.add(id)
      yield row
    }
    for await (const row of this.paginate(path, pageSize, {
      ...(extraQuery ?? {}),
      is_active: 'false',
    })) {
      const id = catalogRowId(row)
      if (id != null && seen.has(id)) continue
      if (id != null) seen.add(id)
      yield row
    }
  }

  private async *paginate(
    path: string,
    pageSize = 100,
    extraQuery?: Record<string, string>,
  ): AsyncIterable<unknown> {
    let nextUrl: string | null = this.buildUrl(path, {
      limit: String(pageSize),
      ...(extraQuery ?? {}),
    })
    while (nextUrl) {
      if (this.options.signal?.aborted) throw createAbortError(this.options.signal)
      const currentUrl: string = nextUrl
      const page = await this.requestJson<SunoPaginatedResponse<unknown>>(currentUrl)
      if (!Array.isArray(page.results)) {
        throw new SunoClientError(
          `Expected results array, got ${page.results === undefined ? 'undefined' : typeof page.results}`,
          400,
          sunoRequestContextFromUrl(currentUrl),
        )
      }
      for (const item of page.results) {
        yield item
      }
      const rawNext = extractSunoNextLink(page)
      nextUrl = rawNext != null ? resolveSunoPaginationUrl(this.options.baseUrl, rawNext) : null
      if (nextUrl != null && this.pageDelayMs > 0) {
        await sleep(this.pageDelayMs, this.options.signal)
      }
    }
  }

  private buildUrl(path: string, query?: Record<string, string>): string {
    const base = this.options.baseUrl.replace(/\/$/, '')
    const normalizedPath = path.startsWith('/') ? path : `/${path}`
    const url = new URL(`${base}${normalizedPath}`)
    if (query != null) {
      for (const [k, v] of Object.entries(query)) {
        url.searchParams.set(k, v)
      }
    }
    return url.toString()
  }

  private retryDelayMs(error: SunoError, attempt: number): number {
    if (error instanceof SunoRateLimitError) {
      return error.retryAfterMs ?? rateLimitBackoffMs(attempt)
    }
    return serverBackoffMs(attempt)
  }

  private maxAttemptsFor(error: SunoError): number {
    if (error instanceof SunoRateLimitError) return this.maxRateLimitRetries
    return this.maxRetries
  }

  private async requestJson<T>(url: string): Promise<T> {
    const request = sunoRequestContextFromUrl(url)
    let lastError: unknown
    let rateLimitAttempt = 0
    let serverAttempt = 0

    for (let attempt = 0; attempt <= this.maxRateLimitRetries + this.maxRetries; attempt++) {
      if (this.options.signal?.aborted) throw createAbortError(this.options.signal)
      try {
        const res = await this.fetchImpl(url, {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${this.options.token}`,
            Accept: 'application/json',
          },
          ...(this.options.signal != null ? { signal: this.options.signal } : {}),
        })
        if (res.status === 401 || res.status === 403) {
          throw new SunoAuthError(`Suno returned ${res.status}`, request, res.status)
        }
        if (res.status === 429) {
          const retryAfterMs = parseRetryAfterMs(res.headers)
          throw new SunoRateLimitError(
            'Suno rate limit exceeded',
            request,
            retryAfterMs ?? undefined,
          )
        }
        if (res.status === 503) {
          throw new SunoServerError(`Suno returned ${res.status}`, res.status, request)
        }
        if (res.status >= 500) {
          throw new SunoServerError(`Suno returned ${res.status}`, res.status, request)
        }
        if (!res.ok) {
          throw new SunoClientError(`Suno returned ${res.status}`, res.status, request)
        }
        return (await res.json()) as T
      } catch (e) {
        if (this.options.signal?.aborted || isAbortError(e)) {
          throw isAbortError(e) ? e : createAbortError(this.options.signal)
        }
        lastError = attachSunoRequest(url, e)
        if (!(lastError instanceof SunoError)) {
          throw lastError
        }
        if (lastError instanceof SunoServerError && lastError.status === 503) {
          throw lastError
        }
        const retryable =
          lastError instanceof SunoRateLimitError ||
          lastError instanceof SunoServerError ||
          (lastError.status != null && lastError.status >= 500)

        const kindAttempt =
          lastError instanceof SunoRateLimitError ? rateLimitAttempt : serverAttempt
        const maxAttempts = this.maxAttemptsFor(lastError)

        if (!retryable || kindAttempt >= maxAttempts) {
          throw lastError
        }

        const delay = this.retryDelayMs(lastError, kindAttempt)
        if (lastError instanceof SunoRateLimitError) {
          rateLimitAttempt++
          this.logger.warn(
            `Suno rate limit retry ${rateLimitAttempt}/${maxAttempts} after ${delay}ms url=${request.url} params=${JSON.stringify(request.params)}`,
          )
        } else {
          serverAttempt++
          this.logger.warn(
            `Suno request retry ${serverAttempt}/${maxAttempts} after ${delay}ms url=${request.url} params=${JSON.stringify(request.params)}`,
          )
        }
        await sleep(delay, this.options.signal)
      }
    }
    throw attachSunoRequest(url, lastError)
  }
}

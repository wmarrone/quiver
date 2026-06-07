import {
  extractSunoNextLink,
  resolveSunoPaginationUrl,
  type SunoPaginatedResponse,
} from './sunoPagination.js'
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
  constructor(message = 'Suno authentication failed', request?: SunoRequestContext) {
    super(message, 401, 'auth', request)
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

function attachSunoRequest(url: string, e: unknown): Error {
  const request = sunoRequestContextFromUrl(url)
  if (e instanceof SunoRateLimitError) {
    if (e.request != null) return e
    return new SunoRateLimitError(e.message, request, e.retryAfterMs)
  }
  if (e instanceof SunoError) {
    if (e.request != null) return e
    if (e instanceof SunoAuthError) return new SunoAuthError(e.message, request)
    if (e instanceof SunoServerError)
      return new SunoServerError(e.message, e.status ?? 500, request)
    if (e instanceof SunoClientError)
      return new SunoClientError(e.message, e.status ?? 400, request)
    return new SunoError(e.message, e.status, e.code, request)
  }
  const message = e instanceof Error ? e.message : String(e)
  return new SunoError(message, undefined, undefined, request)
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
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

  async verifyCredentials(): Promise<{ practice: { id: string; name?: string } }> {
    const url = this.buildUrl('/v1/patients/', { limit: '1' })
    const request = sunoRequestContextFromUrl(url)
    const data = await this.requestJson<SunoPaginatedResponse<Record<string, unknown>>>(url)
    const first = data.results?.[0]
    if (first == null) {
      throw new SunoClientError('No patients returned; cannot verify practice scope', 400, request)
    }
    const practice = first.practice
    if (practice == null || typeof practice !== 'object') {
      throw new SunoClientError('Patient response missing practice block', 400, request)
    }
    const p = practice as Record<string, unknown>
    const id = p.id != null ? String(p.id) : null
    if (id == null) {
      throw new SunoClientError('Practice block missing id', 400, request)
    }
    return {
      practice: {
        id,
        name: typeof p.name === 'string' ? p.name : undefined,
      },
    }
  }

  async *listClinics(options?: { pageSize?: number; updatedSince?: Date }): AsyncIterable<unknown> {
    yield* this.paginate(
      '/v1/clinics/',
      options?.pageSize,
      this.buildIncrementalQuery(options?.updatedSince),
    )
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
  }): AsyncIterable<unknown> {
    yield* this.paginate(
      '/v1/patients/',
      options?.pageSize,
      this.buildIncrementalQuery(options?.updatedSince),
    )
  }

  async getPatient(patientEhrId: string): Promise<unknown> {
    const path = `/v1/patients/${encodeURIComponent(patientEhrId)}/`
    return this.requestJson<unknown>(this.buildUrl(path))
  }

  async *listInsurancePolicies(options?: {
    pageSize?: number
    updatedSince?: Date
  }): AsyncIterable<unknown> {
    yield* this.paginate(
      '/v1/insurance-policies/',
      options?.pageSize,
      this.buildIncrementalQuery(options?.updatedSince),
    )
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

  private buildIncrementalQuery(updatedSince?: Date): Record<string, string> {
    if (updatedSince == null) return {}
    return {
      updated_at__gte: updatedSince.toISOString(),
      ordering: 'updated_at',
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
      const currentUrl: string = nextUrl
      const page = await this.requestJson<SunoPaginatedResponse<unknown>>(currentUrl)
      for (const item of page.results ?? []) {
        yield item
      }
      const rawNext = extractSunoNextLink(page)
      nextUrl = rawNext != null ? resolveSunoPaginationUrl(this.options.baseUrl, rawNext) : null
      if (nextUrl != null && this.pageDelayMs > 0) {
        await sleep(this.pageDelayMs)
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
      try {
        const res = await this.fetchImpl(url, {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${this.options.token}`,
            Accept: 'application/json',
          },
        })
        if (res.status === 401 || res.status === 403) {
          throw new SunoAuthError(`Suno returned ${res.status}`, request)
        }
        if (res.status === 429) {
          const retryAfterMs = parseRetryAfterMs(res.headers)
          throw new SunoRateLimitError(
            'Suno rate limit exceeded',
            request,
            retryAfterMs ?? undefined,
          )
        }
        if (res.status >= 500) {
          throw new SunoServerError(`Suno returned ${res.status}`, res.status, request)
        }
        if (!res.ok) {
          throw new SunoClientError(`Suno returned ${res.status}`, res.status, request)
        }
        return (await res.json()) as T
      } catch (e) {
        lastError = attachSunoRequest(url, e)
        if (!(lastError instanceof SunoError)) {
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
        await sleep(delay)
      }
    }
    throw attachSunoRequest(url, lastError)
  }
}

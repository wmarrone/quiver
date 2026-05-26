export type SunoClientOptions = {
  baseUrl: string
  token: string
  fetchImpl?: typeof fetch
  logger?: Pick<Console, 'warn' | 'error'>
  maxRetries?: number
}

export class SunoError extends Error {
  constructor(
    message: string,
    readonly status?: number,
    readonly code?: string,
  ) {
    super(message)
    this.name = 'SunoError'
  }
}

export class SunoAuthError extends SunoError {
  constructor(message = 'Suno authentication failed') {
    super(message, 401, 'auth')
    this.name = 'SunoAuthError'
  }
}

export class SunoRateLimitError extends SunoError {
  constructor(message = 'Suno rate limit exceeded') {
    super(message, 429, 'rate_limit')
    this.name = 'SunoRateLimitError'
  }
}

export class SunoServerError extends SunoError {
  constructor(message = 'Suno server error', status = 500) {
    super(message, status, 'server')
    this.name = 'SunoServerError'
  }
}

export class SunoClientError extends SunoError {
  constructor(message: string, status = 400) {
    super(message, status, 'client')
    this.name = 'SunoClientError'
  }
}

type SunoPaginatedResponse<T> = {
  results?: T[]
  next?: string | null
  count?: number
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function jitteredBackoff(attempt: number): number {
  const base = Math.min(1000 * 2 ** attempt, 8000)
  return base + Math.floor(Math.random() * 250)
}

export class SunoClient {
  private readonly fetchImpl: typeof fetch
  private readonly logger: Pick<Console, 'warn' | 'error'>
  private readonly maxRetries: number

  constructor(private readonly options: SunoClientOptions) {
    this.fetchImpl = options.fetchImpl ?? fetch
    this.logger = options.logger ?? console
    this.maxRetries = options.maxRetries ?? 3
  }

  async verifyCredentials(): Promise<{ practice: { id: string; name?: string } }> {
    const url = this.buildUrl('/v1/patients/', { page_size: '1' })
    const data = await this.requestJson<SunoPaginatedResponse<Record<string, unknown>>>(url)
    const first = data.results?.[0]
    if (first == null) {
      throw new SunoClientError('No patients returned; cannot verify practice scope')
    }
    const practice = first.practice
    if (practice == null || typeof practice !== 'object') {
      throw new SunoClientError('Patient response missing practice block')
    }
    const p = practice as Record<string, unknown>
    const id = p.id != null ? String(p.id) : null
    if (id == null) {
      throw new SunoClientError('Practice block missing id')
    }
    return {
      practice: {
        id,
        name: typeof p.name === 'string' ? p.name : undefined,
      },
    }
  }

  async *listClinics(options?: { pageSize?: number }): AsyncIterable<unknown> {
    yield* this.paginate('/v1/clinics/', options?.pageSize)
  }

  async *listUsers(options?: { pageSize?: number }): AsyncIterable<unknown> {
    yield* this.paginate('/v1/users/', options?.pageSize)
  }

  async *listPatients(options?: { pageSize?: number }): AsyncIterable<unknown> {
    yield* this.paginate('/v1/patients/', options?.pageSize)
  }

  async *listInsurancePolicies(options?: { pageSize?: number }): AsyncIterable<unknown> {
    yield* this.paginate('/v1/insurance-policies/', options?.pageSize)
  }

  private async *paginate(path: string, pageSize = 100): AsyncIterable<unknown> {
    let nextUrl: string | null = this.buildUrl(path, { page_size: String(pageSize) })
    while (nextUrl) {
      const currentUrl: string = nextUrl
      const page: SunoPaginatedResponse<unknown> = await this.requestJson(currentUrl)
      for (const item of page.results ?? []) {
        yield item
      }
      nextUrl = page.next ?? null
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

  private async requestJson<T>(url: string): Promise<T> {
    let lastError: unknown
    for (let attempt = 0; attempt <= this.maxRetries; attempt++) {
      try {
        const res = await this.fetchImpl(url, {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${this.options.token}`,
            Accept: 'application/json',
          },
        })
        if (res.status === 401 || res.status === 403) {
          throw new SunoAuthError(`Suno returned ${res.status}`)
        }
        if (res.status === 429) {
          throw new SunoRateLimitError()
        }
        if (res.status >= 500) {
          throw new SunoServerError(`Suno returned ${res.status}`, res.status)
        }
        if (!res.ok) {
          throw new SunoClientError(`Suno returned ${res.status}`, res.status)
        }
        return (await res.json()) as T
      } catch (e) {
        lastError = e
        const retryable =
          e instanceof SunoRateLimitError ||
          e instanceof SunoServerError ||
          (e instanceof SunoError && e.status != null && e.status >= 500)
        if (!retryable || attempt >= this.maxRetries) {
          throw e
        }
        const delay = jitteredBackoff(attempt)
        this.logger.warn(`Suno request retry ${attempt + 1} after ${delay}ms`)
        await sleep(delay)
      }
    }
    throw lastError
  }
}

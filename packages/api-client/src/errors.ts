/** RFC 7807 problem details plus optional `cause` for non-problem failures. */
export class ApiError extends Error {
  readonly type: string
  readonly title: string
  readonly status: number
  readonly detail?: string
  readonly instance?: string
  /** Stable problem extension. Display titles are not a contract. */
  readonly code?: string

  constructor(init: {
    type: string
    title: string
    status: number
    detail?: string
    instance?: string
    code?: string
    cause?: unknown
  }) {
    super(init.title, init.cause !== undefined ? { cause: init.cause } : undefined)
    this.name = 'ApiError'
    this.type = init.type
    this.title = init.title
    this.status = init.status
    this.detail = init.detail
    this.instance = init.instance
    this.code = init.code
  }
}

export function isProblemJsonContentType(ct: string | null): boolean {
  if (ct == null) {
    return false
  }
  const base = ct.split(';')[0]?.trim().toLowerCase() ?? ''
  return base === 'application/problem+json'
}

export function parseProblemBody(
  body: unknown,
): Omit<ConstructorParameters<typeof ApiError>[0], 'cause'> | null {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    return null
  }
  const o = body as Record<string, unknown>
  const type = o.type
  const title = o.title
  const status = o.status
  if (typeof type !== 'string' || typeof title !== 'string' || typeof status !== 'number') {
    return null
  }
  const detail = o.detail
  const instance = o.instance
  const code = o.code
  return {
    type,
    title,
    status,
    ...(typeof detail === 'string' ? { detail } : {}),
    ...(typeof instance === 'string' ? { instance } : {}),
    ...(typeof code === 'string' ? { code } : {}),
  }
}

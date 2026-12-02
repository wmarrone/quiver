import {
  careVisitWorkspaceVersionConflictSchema,
  type CareVisitWorkspaceVersionConflict,
} from '@quiver/types'

const STANDARD_PROBLEM_KEYS = new Set(['type', 'title', 'status', 'detail', 'instance', 'code'])

/** RFC 7807 problem details plus optional `cause` for non-problem failures. */
export class ApiError extends Error {
  readonly type: string
  readonly title: string
  readonly status: number
  readonly detail?: string
  readonly instance?: string
  /** Stable problem extension. Display titles are not a contract. */
  readonly code?: string
  /** Additional RFC 7807 extension fields beyond the standard keys and `code`. */
  readonly extensions?: Record<string, unknown>

  constructor(init: {
    type: string
    title: string
    status: number
    detail?: string
    instance?: string
    code?: string
    extensions?: Record<string, unknown>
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
    this.extensions = init.extensions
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
  const extensions: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(o)) {
    if (!STANDARD_PROBLEM_KEYS.has(k)) {
      extensions[k] = v
    }
  }
  return {
    type,
    title,
    status,
    ...(typeof detail === 'string' ? { detail } : {}),
    ...(typeof instance === 'string' ? { instance } : {}),
    ...(typeof code === 'string' ? { code } : {}),
    ...(Object.keys(extensions).length > 0 ? { extensions } : {}),
  }
}

/** Parses a 409 optimistic-version conflict returned by `PATCH .../workspace` (QVR-268). */
export function parseCareVisitWorkspaceConflict(
  err: unknown,
): CareVisitWorkspaceVersionConflict | null {
  if (!(err instanceof ApiError) || err.status !== 409) return null
  const parsed = careVisitWorkspaceVersionConflictSchema.safeParse({
    code: err.code,
    ...err.extensions,
  })
  return parsed.success ? parsed.data : null
}

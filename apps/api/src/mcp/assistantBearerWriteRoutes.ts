import type { Request } from 'express'
import { assistantBearerRouteKey } from './assistantBearerRoutes'

export type AssistantBearerWriteRoute = {
  method: 'POST' | 'PATCH'
  path: string
  /** True when the route is `<path>/<slug>` with the QVR-123 slug rule. */
  slug: boolean
}

/** Deny-by-default. Exact method and `baseUrl + path`. Composed requests only. */
export const ASSISTANT_BEARER_WRITE_ROUTES: readonly AssistantBearerWriteRoute[] = [
  { method: 'POST', path: '/api/location-tags', slug: false },
  { method: 'PATCH', path: '/api/location-tags', slug: true },
]

/**
 * Paths an agent may never reach, with any method, even with write scope.
 * Every entry is a segment prefix; a `:name` segment matches any one segment.
 * None may overlap the write allowlist.
 */
export const ASSISTANT_NEVER_AGENT_ROUTES = [
  '/api/users',
  '/api/org-relationships',
  '/api/me/impersonate',
  '/api/me/assistant-grant',
  '/api/external-credentials',
  '/api/operational/import',
  '/api/internal/platform-settings',
  '/api/auth-domains/:slug/memberships',
] as const

const SLUG = /^[A-Za-z0-9]{1,24}$/

function matchesPrefix(prefix: string, path: string): boolean {
  const want = prefix.split('/')
  const got = path.split('/')
  if (got.length < want.length) return false
  return want.every((segment, i) =>
    segment.startsWith(':') ? got[i]!.length > 0 : segment === got[i],
  )
}

export function isNeverAgentPath(path: string): boolean {
  return ASSISTANT_NEVER_AGENT_ROUTES.some((prefix) => matchesPrefix(prefix, path))
}

function matchesRoute(route: AssistantBearerWriteRoute, key: string): boolean {
  const head = `${route.method} ${route.path}`
  if (!route.slug) return key === head
  if (!key.startsWith(`${head}/`)) return false
  return SLUG.test(key.slice(head.length + 1))
}

/** False whenever `composed` is false. `PUT` and `DELETE` match nothing. */
export function isAssistantBearerWriteRoute(
  req: Pick<Request, 'method' | 'baseUrl' | 'path'>,
  composed: boolean,
): boolean {
  if (!composed) return false
  if (isNeverAgentPath(`${req.baseUrl}${req.path}`)) return false
  const key = assistantBearerRouteKey(req)
  return ASSISTANT_BEARER_WRITE_ROUTES.some((route) => matchesRoute(route, key))
}

import type { Request } from 'express'
import { assistantBearerRouteKey } from './assistantBearerRoutes'

export type AssistantBearerWriteRoute = {
  method: 'POST' | 'PATCH' | 'PUT' | 'DELETE'
  path: string
  /**
   * True when the route is `<path>/<slug>` with the QVR-123 slug rule.
   * With `suffix`, the route is `<path>/<slug>/<suffix>` and the suffix is required.
   */
  slug: boolean
  suffix?: 'members' | 'confirm'
}

/**
 * Deny-by-default. Exact method and `baseUrl + path`. Composed requests only.
 * Order matches `catalogWriteRoutes`. The catalog test requires the two sets to be equal.
 */
export const ASSISTANT_BEARER_WRITE_ROUTES: readonly AssistantBearerWriteRoute[] = [
  { method: 'POST', path: '/api/location-tags', slug: false },
  { method: 'PATCH', path: '/api/location-tags', slug: true },
  { method: 'POST', path: '/api/locations', slug: false },
  { method: 'PATCH', path: '/api/locations', slug: true },
  { method: 'POST', path: '/api/operating-units', slug: false },
  { method: 'PATCH', path: '/api/operating-units', slug: true },
  { method: 'POST', path: '/api/contacts', slug: false },
  { method: 'PATCH', path: '/api/contacts', slug: true },
  { method: 'POST', path: '/api/vendors', slug: false },
  { method: 'PATCH', path: '/api/vendors', slug: true },
  { method: 'POST', path: '/api/equipment', slug: false },
  { method: 'PATCH', path: '/api/equipment', slug: true },
  { method: 'POST', path: '/api/vendor-contracts', slug: false },
  { method: 'PATCH', path: '/api/vendor-contracts', slug: true },
  { method: 'POST', path: '/api/ops-licenses', slug: false },
  { method: 'PATCH', path: '/api/ops-licenses', slug: true },
  { method: 'PATCH', path: '/api/org-profile', slug: false },
  { method: 'PUT', path: '/api/operating-units', slug: true, suffix: 'members' },
  { method: 'DELETE', path: '/api/location-tags', slug: true },
  { method: 'DELETE', path: '/api/contacts', slug: true },
  { method: 'DELETE', path: '/api/vendors', slug: true },
  { method: 'DELETE', path: '/api/equipment', slug: true },
  { method: 'DELETE', path: '/api/vendor-contracts', slug: true },
  { method: 'DELETE', path: '/api/ops-licenses', slug: true },
  { method: 'POST', path: '/api/documents', slug: false },
  { method: 'POST', path: '/api/documents', slug: true, suffix: 'confirm' },
  { method: 'PATCH', path: '/api/documents', slug: true },
  { method: 'DELETE', path: '/api/documents', slug: true },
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
  '/api/locations/import',
  '/api/equipment/import',
  '/api/internal/platform-settings',
  '/api/auth-domains/:slug/memberships',
  '/api/documents/:slug/content',
] as const

const SLUG = /^[A-Za-z0-9]{1,24}$/
const FEATURE_ASSIGNMENT_CREATE_KEY =
  /^POST \/api\/users\/([A-Za-z0-9]{1,24})\/memberships\/([A-Za-z0-9]{1,24})\/feature-assignments$/
const FEATURE_ASSIGNMENT_PATCH_KEY = /^PATCH \/api\/feature-assignments\/([A-Za-z0-9]{1,24})$/
const FEATURE_ASSIGNMENT_REVOKE_KEY =
  /^POST \/api\/feature-assignments\/([A-Za-z0-9]{1,24})\/revoke$/

export function isFeatureAssignmentBearerWriteKey(key: string): boolean {
  return (
    FEATURE_ASSIGNMENT_CREATE_KEY.test(key) ||
    FEATURE_ASSIGNMENT_PATCH_KEY.test(key) ||
    FEATURE_ASSIGNMENT_REVOKE_KEY.test(key)
  )
}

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
  if (route.suffix != null) {
    const prefix = `${head}/`
    if (!key.startsWith(prefix)) return false
    const rest = key.slice(prefix.length)
    const slash = rest.indexOf('/')
    if (slash < 0) return false
    return SLUG.test(rest.slice(0, slash)) && rest.slice(slash + 1) === route.suffix
  }
  if (!route.slug) return key === head
  if (!key.startsWith(`${head}/`)) return false
  return SLUG.test(key.slice(head.length + 1))
}

/** False whenever `composed` is false, before the method match. The only `PUT` is the members suffix. */
export function isAssistantBearerWriteRoute(
  req: Pick<Request, 'method' | 'baseUrl' | 'path'>,
  composed: boolean,
): boolean {
  if (!composed) return false
  const key = assistantBearerRouteKey(req)
  // QVR-176 / QVR-171: explicit carve-out for per-person feature assignments only.
  // All other `/api/users` paths remain blocked by `ASSISTANT_NEVER_AGENT_ROUTES`.
  if (isFeatureAssignmentBearerWriteKey(key)) return true
  if (isNeverAgentPath(`${req.baseUrl}${req.path}`)) return false
  return ASSISTANT_BEARER_WRITE_ROUTES.some((route) => matchesRoute(route, key))
}

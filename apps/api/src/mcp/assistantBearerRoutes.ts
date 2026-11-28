import type { Request } from 'express'
import { iwmsComposedListKeys, iwmsSlugSegments } from './iwmsRecordCatalog'

/** Deny-by-default. Exact method and `baseUrl + path`. No slash folding and no case folding. */
export const GET_ORG_PROFILE_ROUTE = 'GET /api/org-profile' as const
export const GET_LOCATIONS_ROUTE = 'GET /api/locations' as const
export const GET_OPERATING_UNITS_ROUTE = 'GET /api/operating-units' as const
export const GET_OPS_SCOPE_PRACTICES_ROUTE = 'GET /api/ops-scope/practices' as const
export const GET_DEFINITIONS_ROUTE = 'GET /api/definitions' as const
export const GET_KPI_HISTORY_ROUTE = 'GET /api/vcp/kpi-history' as const
export const GET_KPI_HISTORY_TREE_ROUTE = 'GET /api/vcp/kpi-history/tree' as const

export const ASSISTANT_BEARER_READ_ROUTES = [
  GET_ORG_PROFILE_ROUTE,
  GET_LOCATIONS_ROUTE,
  GET_OPERATING_UNITS_ROUTE,
  GET_OPS_SCOPE_PRACTICES_ROUTE,
  GET_DEFINITIONS_ROUTE,
] as const

export type AssistantBearerReadRoute = (typeof ASSISTANT_BEARER_READ_ROUTES)[number]

const SLUG_ROUTE = /^GET \/api\/([a-z0-9-]+)\/([A-Za-z0-9]{1,24})$/
const DOCUMENT_DOWNLOAD_URL = /^GET \/api\/documents\/([A-Za-z0-9]{1,24})\/download-url$/
const MEMBERSHIP_FEATURE_ASSIGNMENTS_GET =
  /^GET \/api\/users\/([A-Za-z0-9]{1,24})\/memberships\/([A-Za-z0-9]{1,24})\/feature-assignments$/
const USER_ACCESS_GET = /^GET \/api\/users\/([A-Za-z0-9]{1,24})\/access$/
const USER_ACCESS_HISTORY_GET = /^GET \/api\/users\/([A-Za-z0-9]{1,24})\/access-history$/
const ORG_FEATURE_HOLDERS_GET = /^GET \/api\/orgs\/([A-Za-z0-9]{1,24})\/feature-holders$/

export function isDocumentDownloadUrlKey(key: string): boolean {
  return DOCUMENT_DOWNLOAD_URL.test(key)
}

export function isAccessVisibilityComposedReadKey(key: string): boolean {
  return (
    MEMBERSHIP_FEATURE_ASSIGNMENTS_GET.test(key) ||
    USER_ACCESS_GET.test(key) ||
    USER_ACCESS_HISTORY_GET.test(key) ||
    ORG_FEATURE_HOLDERS_GET.test(key)
  )
}

export function assistantBearerRouteKey(req: Pick<Request, 'method' | 'baseUrl' | 'path'>): string {
  return `${req.method} ${req.baseUrl}${req.path}`
}

/**
 * Direct routes match for either value of `composed`. New IWMS list and
 * `/:slug` routes match only when `composed` is true. This is a transport
 * rule about which requests may carry an assistant token, not a permission.
 */
export function isAssistantBearerReadRoute(
  req: Pick<Request, 'method' | 'baseUrl' | 'path'>,
  composed: boolean,
): boolean {
  const key = assistantBearerRouteKey(req)
  if ((ASSISTANT_BEARER_READ_ROUTES as readonly string[]).includes(key)) return true
  if (!composed) return false
  if (key === GET_KPI_HISTORY_ROUTE || key === GET_KPI_HISTORY_TREE_ROUTE) return true
  if (key === 'GET /api/me/orgs') return true
  if (isAccessVisibilityComposedReadKey(key)) return true
  if (iwmsComposedListKeys().includes(key)) return true
  if (isDocumentDownloadUrlKey(key)) return true
  return isComposedIwmsSlugKey(key)
}

/** Two segments, exact lowercase resource, slug rule. No trailing slash or extra segment. */
export function isComposedIwmsSlugKey(key: string): boolean {
  const match = SLUG_ROUTE.exec(key)
  if (match == null) return false
  return iwmsSlugSegments().has(match[1]!)
}

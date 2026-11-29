import type { Request } from 'express'
import { iwmsComposedListKeys, iwmsSlugSegments } from './iwmsRecordCatalog'
import { matchRouteTemplate } from './mcpWriteCatalog'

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

/**
 * Exact composed-only GET route templates. NO wildcards and NO prefix entries.
 * Zero entries here may mount `requirePhiAccess()`.
 */
export const ASSISTANT_BEARER_COMPOSED_READ_TEMPLATES = [
  // KPI history & account
  '/api/vcp/kpi-history',
  '/api/vcp/kpi-history/tree',
  '/api/me/orgs',
  '/api/me/feature-access',

  // Document download URL
  '/api/documents/:slug/download-url',

  // QVR-176 access visibility & feature assignments
  '/api/users/:slug/memberships/:orgSlug/feature-assignments',
  '/api/users/:slug/access',
  '/api/users/:slug/access-history',
  '/api/orgs/:slug/feature-holders',

  // Operator monitoring, security events & directory (R5–R8)
  '/api/operator/status',
  '/api/operator/orgs',
  '/api/operator/orgs/:slug/status',
  '/api/operator/users',
  '/api/operator/security-events/summary',
  '/api/operator/security-events',

  // Operator docs (R8)
  '/api/operator-docs',
  '/api/operator-docs/search',
  '/api/operator-docs/:docSlug',

  // Orgs, relationships, feature overrides, location EHR links (PHI-free)
  '/api/orgs/network',
  '/api/orgs/:slug',
  '/api/orgs/:slug/network',
  '/api/orgs/:slug/relationships',
  '/api/orgs/:slug/feature-access/overrides',
  '/api/orgs/:orgSlug/auth-domains',
  '/api/orgs/:slug/location-ehr-links',
  '/api/org-relationships',
  '/api/org-relationships/:slug',

  // Users & invite helpers
  '/api/users',
  '/api/users/invite-eligible-orgs',
  '/api/users/invite-domains',
  '/api/users/location-options',
  '/api/users/:slug',
  '/api/users/:slug/memberships',

  // Auth domains & internal feature-access reads
  '/api/auth-domains/:slug',
  '/api/auth-domains/:slug/memberships',
  '/api/internal/feature-access/defaults',
  '/api/internal/feature-access/apply-template',

  // CDR mapping & EHR staff reads (zero PHI)
  '/api/cdr/adjustment-type-mappings',
  '/api/cdr/fee-mappings',
  '/api/cdr/appointment-types',
  '/api/cdr/ehr-users',
  '/api/cdr/mapping-impact',

  // Reporting hours reads (zero PHI)
  '/api/rpt/provider-assignments',
  '/api/rpt/provider-assignments/suggestions',
] as const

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
 * Direct routes match for either value of `composed`. Composed-only routes
 * match only when `composed` is true and the HTTP method is `GET`.
 * This is a transport rule about which requests may carry an assistant token, not a permission.
 */
export function isAssistantBearerReadRoute(
  req: Pick<Request, 'method' | 'baseUrl' | 'path'>,
  composed: boolean,
): boolean {
  const key = assistantBearerRouteKey(req)
  if ((ASSISTANT_BEARER_READ_ROUTES as readonly string[]).includes(key)) return true
  if (!composed || req.method !== 'GET') return false
  if (iwmsComposedListKeys().includes(key)) return true
  if (isComposedIwmsSlugKey(key)) return true
  const fullPath = `${req.baseUrl}${req.path}`
  return ASSISTANT_BEARER_COMPOSED_READ_TEMPLATES.some(
    (template) => matchRouteTemplate(template, fullPath) != null,
  )
}

/** Two segments, exact lowercase resource, slug rule. No trailing slash or extra segment. */
export function isComposedIwmsSlugKey(key: string): boolean {
  const match = SLUG_ROUTE.exec(key)
  if (match == null) return false
  return iwmsSlugSegments().has(match[1]!)
}

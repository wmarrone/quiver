import type { Request } from 'express'
import {
  MCP_WRITE_CATALOG,
  findWriteCatalogMatch,
  type McpWriteCatalogEntry,
} from './mcpWriteCatalog'

export type AssistantBearerWriteRoute = {
  method: McpWriteCatalogEntry['method']
  template: string
  family: McpWriteCatalogEntry['family']
  tier: McpWriteCatalogEntry['tier']
}

/**
 * Deny-by-default. Generated directly from `MCP_WRITE_CATALOG`. Composed requests only.
 */
export const ASSISTANT_BEARER_WRITE_ROUTES: readonly AssistantBearerWriteRoute[] =
  MCP_WRITE_CATALOG.map((entry) => ({
    method: entry.method,
    template: entry.template,
    family: entry.family,
    tier: entry.tier,
  }))

/**
 * Paths an agent may never reach, with any method, even with write scope (R12).
 * Every entry is a segment prefix; a `:name` segment matches any one non-empty segment.
 * None may overlap `ASSISTANT_BEARER_WRITE_ROUTES`.
 *
 * Routes sharing a prefix with an allowed write (`DELETE /api/internal/feature-access/defaults`,
 * `PUT`/`DELETE /api/orgs/:slug/ehr-connection`, `DELETE /api/auth-domains/:slug`) are refused
 * at the allowlist gate by being omitted from `MCP_WRITE_CATALOG`.
 */
export const ASSISTANT_NEVER_AGENT_ROUTES = [
  '/api/me/impersonate',
  '/api/me/assistant-grant',
  '/api/external-credentials',
  '/api/operational/import',
  '/api/locations/import',
  '/api/equipment/import',
  '/api/internal/platform-settings',
  '/api/documents/:slug/content',
  '/api/orgs/:slug/ehr-connection/import-billing-csv',
  '/api/orgs/:slug/ehr-connection/import-payments-csv',
  '/api/orgs/:slug/ehr-connection/import-noah-kb-xml',
  '/api/orgs/:slug/ehr-connection/sync-clinical-measures',
  '/api/orgs/:slug/locations/:sourceSlug/merge',
  '/api/orgs/:slug/noah-es-connection',
  '/api/orgs/:slug/intake-assignment',
  '/api/rpt/patient-cohorts/recompute',
  '/api/cdr/sage-export-allowlist',
  '/api/questionnaires',
  '/api/staff',
] as const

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

/** False whenever `composed` is false, before the method match. */
export function isAssistantBearerWriteRoute(
  req: Pick<Request, 'method' | 'baseUrl' | 'path'>,
  composed: boolean,
): boolean {
  if (!composed) return false
  const fullPath = `${req.baseUrl}${req.path}`
  if (isNeverAgentPath(fullPath)) return false
  return findWriteCatalogMatch(req.method, fullPath) != null
}

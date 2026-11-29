export type McpWriteFamily =
  | 'iwms'
  | 'directory'
  | 'access'
  | 'mappings'
  | 'reporting_hours'
  | 'integrations'
  | 'auth_domains'

export type McpWriteTier = 'routine' | 'confirm'

export type McpHttpMethod = 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE'

export type McpWriteCatalogEntry = {
  readonly method: Exclude<McpHttpMethod, 'GET'>
  readonly template: string
  readonly family: McpWriteFamily
  readonly tier: McpWriteTier
  /**
   * Optional confirm-tier field names on an otherwise routine route
   * (e.g. `PATCH /api/orgs/:slug`).
   */
  readonly confirmFields?: readonly string[]
  /** Optional body predicate allowing preview dry-run without confirmation (e.g. `vcp-precompute`). */
  readonly allowDryRunWithoutConfirm?: boolean
  /** True when the route is handled by existing `deactivate_iwms_record` rather than `apply_admin_change`. */
  readonly iwmsDeactivate?: boolean
  readonly supportsIdempotency?: boolean
}

const SLUG_SEGMENT = /^[A-Za-z0-9]{1,24}$/
const DOC_SLUG_SEGMENT = /^[a-z0-9][a-z0-9-]{0,127}$/
const YEAR_SEGMENT = /^\d{4}$/
const MONTH_SEGMENT = /^(0?[1-9]|1[0-2])$/
const LITERAL_SEGMENT = /^[a-z0-9-]+$/

/**
 * Validates that a route template contains no wildcards, empty segments, or unknown placeholders.
 * Accepted placeholders: `:slug`, `:orgSlug`, `:locationSlug`, `:linkSlug`, `:docSlug`, `:year`, `:month`.
 */
export function isValidRouteTemplate(template: string): boolean {
  if (!template.startsWith('/api/') && template !== '/api') return false
  if (template.endsWith('/') || template.includes('*') || template.includes('//')) return false
  const parts = template.slice(1).split('/')
  return parts.every((seg) => {
    if (
      seg === ':slug' ||
      seg === ':orgSlug' ||
      seg === ':locationSlug' ||
      seg === ':linkSlug' ||
      seg === ':docSlug' ||
      seg === ':year' ||
      seg === ':month'
    ) {
      return true
    }
    return LITERAL_SEGMENT.test(seg)
  })
}

function segmentMatches(templateSeg: string, actualSeg: string): boolean {
  if (actualSeg.length === 0) return false
  if (
    templateSeg === ':slug' ||
    templateSeg === ':orgSlug' ||
    templateSeg === ':locationSlug' ||
    templateSeg === ':linkSlug'
  ) {
    return SLUG_SEGMENT.test(actualSeg)
  }
  if (templateSeg === ':docSlug') {
    return DOC_SLUG_SEGMENT.test(actualSeg)
  }
  if (templateSeg === ':year') {
    return YEAR_SEGMENT.test(actualSeg)
  }
  if (templateSeg === ':month') {
    return MONTH_SEGMENT.test(actualSeg)
  }
  return templateSeg === actualSeg
}

/**
 * Strict segment-by-segment template match for `baseUrl + path`.
 * Rejects trailing slashes, double slashes, encoded slashes (`%2F`), mixed-case literals,
 * and extra segments. Returns extracted params on match, or null.
 */
export function matchRouteTemplate(
  template: string,
  actualPath: string,
): Record<string, string> | null {
  if (actualPath.includes('%') || actualPath.endsWith('/') || actualPath.includes('//')) {
    return null
  }
  const want = template.split('/')
  const got = actualPath.split('/')
  if (want.length !== got.length) return null
  const params: Record<string, string> = {}
  for (let i = 0; i < want.length; i += 1) {
    const tSeg = want[i]!
    const aSeg = got[i]!
    if (i === 0) {
      if (tSeg !== '' || aSeg !== '') return null
      continue
    }
    if (!segmentMatches(tSeg, aSeg)) return null
    if (tSeg.startsWith(':')) {
      params[tSeg.slice(1)] = aSeg
    }
  }
  return params
}

/** Concrete valid example path for a route template (used in invariant tests). */
export function examplePathForTemplate(template: string): string {
  return template
    .replaceAll(':slug', 'Ab12')
    .replaceAll(':orgSlug', 'Org1')
    .replaceAll(':locationSlug', 'Loc1')
    .replaceAll(':linkSlug', 'Lnk1')
    .replaceAll(':docSlug', 'assistant-mcp-operations')
    .replaceAll(':year', '2026')
    .replaceAll(':month', '11')
}

/**
 * Unified MCP write route catalog (R9, R12, R14).
 * Every composed non-GET route admitted on assistant bearer tokens MUST appear here.
 * Order for IWMS entries preserves `iwmsWriteCatalog` parity tests.
 */
export const MCP_WRITE_CATALOG: readonly McpWriteCatalogEntry[] = [
  // ---- IWMS family ----
  {
    method: 'POST',
    template: '/api/location-tags',
    family: 'iwms',
    tier: 'routine',
    supportsIdempotency: true,
  },
  { method: 'PATCH', template: '/api/location-tags/:slug', family: 'iwms', tier: 'routine' },
  {
    method: 'POST',
    template: '/api/locations',
    family: 'iwms',
    tier: 'routine',
    supportsIdempotency: true,
  },
  { method: 'PATCH', template: '/api/locations/:slug', family: 'iwms', tier: 'routine' },
  { method: 'DELETE', template: '/api/locations/:slug', family: 'iwms', tier: 'confirm' },
  {
    method: 'POST',
    template: '/api/operating-units',
    family: 'iwms',
    tier: 'routine',
    supportsIdempotency: true,
  },
  { method: 'PATCH', template: '/api/operating-units/:slug', family: 'iwms', tier: 'routine' },
  { method: 'DELETE', template: '/api/operating-units/:slug', family: 'iwms', tier: 'confirm' },
  {
    method: 'POST',
    template: '/api/contacts',
    family: 'iwms',
    tier: 'routine',
    supportsIdempotency: true,
  },
  { method: 'PATCH', template: '/api/contacts/:slug', family: 'iwms', tier: 'routine' },
  {
    method: 'POST',
    template: '/api/vendors',
    family: 'iwms',
    tier: 'routine',
    supportsIdempotency: true,
  },
  { method: 'PATCH', template: '/api/vendors/:slug', family: 'iwms', tier: 'routine' },
  {
    method: 'POST',
    template: '/api/equipment',
    family: 'iwms',
    tier: 'routine',
    supportsIdempotency: true,
  },
  { method: 'PATCH', template: '/api/equipment/:slug', family: 'iwms', tier: 'routine' },
  {
    method: 'POST',
    template: '/api/vendor-contracts',
    family: 'iwms',
    tier: 'routine',
    supportsIdempotency: true,
  },
  { method: 'PATCH', template: '/api/vendor-contracts/:slug', family: 'iwms', tier: 'routine' },
  {
    method: 'POST',
    template: '/api/ops-licenses',
    family: 'iwms',
    tier: 'routine',
    supportsIdempotency: true,
  },
  { method: 'PATCH', template: '/api/ops-licenses/:slug', family: 'iwms', tier: 'routine' },
  { method: 'PATCH', template: '/api/org-profile', family: 'iwms', tier: 'routine' },
  {
    method: 'PUT',
    template: '/api/operating-units/:slug/members',
    family: 'iwms',
    tier: 'routine',
  },
  {
    method: 'DELETE',
    template: '/api/location-tags/:slug',
    family: 'iwms',
    tier: 'confirm',
    iwmsDeactivate: true,
  },
  {
    method: 'DELETE',
    template: '/api/contacts/:slug',
    family: 'iwms',
    tier: 'confirm',
    iwmsDeactivate: true,
  },
  {
    method: 'DELETE',
    template: '/api/vendors/:slug',
    family: 'iwms',
    tier: 'confirm',
    iwmsDeactivate: true,
  },
  {
    method: 'DELETE',
    template: '/api/equipment/:slug',
    family: 'iwms',
    tier: 'confirm',
    iwmsDeactivate: true,
  },
  {
    method: 'DELETE',
    template: '/api/vendor-contracts/:slug',
    family: 'iwms',
    tier: 'confirm',
    iwmsDeactivate: true,
  },
  {
    method: 'DELETE',
    template: '/api/ops-licenses/:slug',
    family: 'iwms',
    tier: 'confirm',
    iwmsDeactivate: true,
  },
  {
    method: 'POST',
    template: '/api/documents',
    family: 'iwms',
    tier: 'routine',
    supportsIdempotency: true,
  },
  { method: 'POST', template: '/api/documents/:slug/confirm', family: 'iwms', tier: 'routine' },
  { method: 'PATCH', template: '/api/documents/:slug', family: 'iwms', tier: 'routine' },
  {
    method: 'DELETE',
    template: '/api/documents/:slug',
    family: 'iwms',
    tier: 'confirm',
    iwmsDeactivate: true,
  },

  // ---- Directory family (orgs, relationships, users, memberships) ----
  {
    method: 'POST',
    template: '/api/orgs',
    family: 'directory',
    tier: 'routine',
    supportsIdempotency: true,
  },
  {
    method: 'POST',
    template: '/api/orgs/from-scenario',
    family: 'directory',
    tier: 'routine',
    supportsIdempotency: true,
  },
  {
    method: 'PATCH',
    template: '/api/orgs/:slug',
    family: 'directory',
    tier: 'routine',
    confirmFields: ['type', 'isPracticeGroup', 'ehrSystem', 'ehrPracticeId'],
  },
  { method: 'DELETE', template: '/api/orgs/:slug', family: 'directory', tier: 'confirm' },
  {
    method: 'POST',
    template: '/api/org-relationships',
    family: 'directory',
    tier: 'routine',
    supportsIdempotency: true,
  },
  {
    method: 'PATCH',
    template: '/api/org-relationships/:slug',
    family: 'directory',
    tier: 'routine',
  },
  {
    method: 'DELETE',
    template: '/api/org-relationships/:slug',
    family: 'directory',
    tier: 'confirm',
  },
  {
    method: 'POST',
    template: '/api/users',
    family: 'directory',
    tier: 'routine',
    supportsIdempotency: true,
  },
  {
    method: 'POST',
    template: '/api/users/invite-from-ehr',
    family: 'directory',
    tier: 'routine',
    supportsIdempotency: true,
  },
  {
    method: 'POST',
    template: '/api/users/from-ehr-user',
    family: 'directory',
    tier: 'routine',
    supportsIdempotency: true,
  },
  { method: 'PATCH', template: '/api/users/:slug', family: 'directory', tier: 'routine' },
  { method: 'DELETE', template: '/api/users/:slug', family: 'directory', tier: 'confirm' },
  { method: 'PUT', template: '/api/users/:slug/home-org', family: 'directory', tier: 'confirm' },
  {
    method: 'POST',
    template: '/api/users/grant-practice-wide',
    family: 'directory',
    tier: 'confirm',
  },
  {
    method: 'POST',
    template: '/api/users/:slug/memberships',
    family: 'directory',
    tier: 'routine',
    supportsIdempotency: true,
  },
  {
    method: 'PATCH',
    template: '/api/users/:slug/memberships/:orgSlug',
    family: 'directory',
    tier: 'routine',
  },
  {
    method: 'DELETE',
    template: '/api/users/:slug/memberships/:orgSlug',
    family: 'directory',
    tier: 'confirm',
  },

  // ---- Access family (feature overrides, defaults, apply template, QVR-176 assignments) ----
  {
    method: 'PUT',
    template: '/api/orgs/:slug/feature-access/overrides',
    family: 'access',
    tier: 'routine',
  },
  {
    method: 'PUT',
    template: '/api/internal/feature-access/defaults',
    family: 'access',
    tier: 'confirm',
  },
  {
    method: 'POST',
    template: '/api/internal/feature-access/apply-template',
    family: 'access',
    tier: 'confirm',
  },
  {
    method: 'POST',
    template: '/api/users/:slug/memberships/:orgSlug/feature-assignments',
    family: 'access',
    tier: 'routine',
    supportsIdempotency: true,
  },
  {
    method: 'PATCH',
    template: '/api/feature-assignments/:slug',
    family: 'access',
    tier: 'routine',
  },
  {
    method: 'POST',
    template: '/api/feature-assignments/:slug/revoke',
    family: 'access',
    tier: 'routine',
  },

  // ---- Mappings family ----
  {
    method: 'PUT',
    template: '/api/cdr/adjustment-type-mappings',
    family: 'mappings',
    tier: 'routine',
  },
  {
    method: 'DELETE',
    template: '/api/cdr/adjustment-type-mappings/:slug',
    family: 'mappings',
    tier: 'routine',
  },
  { method: 'PUT', template: '/api/cdr/fee-mappings', family: 'mappings', tier: 'routine' },
  {
    method: 'PATCH',
    template: '/api/cdr/appointment-types/:slug',
    family: 'mappings',
    tier: 'routine',
  },
  { method: 'PATCH', template: '/api/cdr/ehr-users/:slug', family: 'mappings', tier: 'routine' },

  // ---- Reporting hours family ----
  {
    method: 'POST',
    template: '/api/rpt/provider-assignments',
    family: 'reporting_hours',
    tier: 'routine',
    supportsIdempotency: true,
  },
  {
    method: 'PATCH',
    template: '/api/rpt/provider-assignments/:slug',
    family: 'reporting_hours',
    tier: 'routine',
  },
  {
    method: 'DELETE',
    template: '/api/rpt/provider-assignments/:slug',
    family: 'reporting_hours',
    tier: 'routine',
  },
  {
    method: 'POST',
    template: '/api/rpt/provider-assignments/suggestions/apply',
    family: 'reporting_hours',
    tier: 'confirm',
  },
  {
    method: 'PUT',
    template: '/api/rpt/location-monthly-hours/:locationSlug/:year/:month',
    family: 'reporting_hours',
    tier: 'routine',
  },
  {
    method: 'POST',
    template: '/api/rpt/location-monthly-hours/recompute',
    family: 'reporting_hours',
    tier: 'confirm',
  },

  // ---- Integrations family ----
  {
    method: 'POST',
    template: '/api/orgs/:slug/ehr-connection/test',
    family: 'integrations',
    tier: 'routine',
  },
  {
    method: 'POST',
    template: '/api/orgs/:slug/ehr-connection/hydrate-metadata',
    family: 'integrations',
    tier: 'routine',
  },
  {
    method: 'POST',
    template: '/api/orgs/:slug/ehr-connection/sync',
    family: 'integrations',
    tier: 'routine',
  },
  {
    method: 'POST',
    template: '/api/orgs/:slug/ehr-connection/sync-appointments',
    family: 'integrations',
    tier: 'routine',
  },
  {
    method: 'PATCH',
    template: '/api/orgs/:slug/ehr-connection/auto-sync',
    family: 'integrations',
    tier: 'routine',
  },
  {
    method: 'PATCH',
    template: '/api/orgs/:slug/ehr-connection/pending-file-import',
    family: 'integrations',
    tier: 'routine',
  },
  {
    method: 'PATCH',
    template: '/api/orgs/:slug/ehr-connection/full-resync',
    family: 'integrations',
    tier: 'confirm',
  },
  {
    method: 'POST',
    template: '/api/operator/background-work/vcp-recompute-visit-dates',
    family: 'integrations',
    tier: 'routine',
  },
  {
    method: 'POST',
    template: '/api/operator/background-work/vcp-precompute',
    family: 'integrations',
    tier: 'confirm',
    allowDryRunWithoutConfirm: true,
  },
  {
    method: 'POST',
    template: '/api/orgs/:slug/locations/:locationSlug/ehr-links',
    family: 'integrations',
    tier: 'confirm',
  },
  {
    method: 'PATCH',
    template: '/api/orgs/:slug/locations/:locationSlug/ehr-links/:linkSlug/cdr-primary',
    family: 'integrations',
    tier: 'confirm',
  },

  // ---- Auth domains family ----
  {
    method: 'POST',
    template: '/api/orgs/:orgSlug/auth-domains',
    family: 'auth_domains',
    tier: 'routine',
    supportsIdempotency: true,
  },
  { method: 'PATCH', template: '/api/auth-domains/:slug', family: 'auth_domains', tier: 'routine' },
  {
    method: 'POST',
    template: '/api/auth-domains/:slug/verify',
    family: 'auth_domains',
    tier: 'routine',
  },
  {
    method: 'POST',
    template: '/api/auth-domains/:slug/memberships',
    family: 'auth_domains',
    tier: 'routine',
    supportsIdempotency: true,
  },
  {
    method: 'PATCH',
    template: '/api/auth-domains/:slug/memberships/:orgSlug',
    family: 'auth_domains',
    tier: 'routine',
  },
  {
    method: 'DELETE',
    template: '/api/auth-domains/:slug/memberships/:orgSlug',
    family: 'auth_domains',
    tier: 'confirm',
  },
  {
    method: 'POST',
    template: '/api/internal/auth-domains/reconcile',
    family: 'auth_domains',
    tier: 'routine',
  },
] as const

export function findWriteCatalogMatch(
  method: string,
  fullPath: string,
): { entry: McpWriteCatalogEntry; params: Record<string, string> } | null {
  for (const entry of MCP_WRITE_CATALOG) {
    if (entry.method !== method) continue
    const params = matchRouteTemplate(entry.template, fullPath)
    if (params != null) return { entry, params }
  }
  return null
}

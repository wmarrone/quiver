import { describe, expect, it } from 'vitest'
import { catalogWriteRoutes } from '../iwmsWriteCatalog'
import {
  ASSISTANT_BEARER_WRITE_ROUTES,
  ASSISTANT_NEVER_AGENT_ROUTES,
  isAssistantBearerWriteRoute,
  isNeverAgentPath,
} from '../assistantBearerWriteRoutes'
import { MCP_WRITE_CATALOG, examplePathForTemplate, isValidRouteTemplate } from '../mcpWriteCatalog'

function req(method: string, full: string) {
  return { method, baseUrl: '/api', path: full.slice('/api'.length) }
}

function iwmsCatalogTemplate(route: ReturnType<typeof catalogWriteRoutes>[number]): string {
  if (!route.slug) return route.path
  return route.suffix != null ? `${route.path}/:slug/${route.suffix}` : `${route.path}/:slug`
}

describe('assistant write allowlist', () => {
  it('includes every IWMS catalog write route and validates every template', () => {
    const allowedSet = new Set(
      ASSISTANT_BEARER_WRITE_ROUTES.map((r) => `${r.method} ${r.template}`),
    )
    for (const route of catalogWriteRoutes()) {
      const key = `${route.method} ${iwmsCatalogTemplate(route)}`
      expect(allowedSet.has(key), key).toBe(true)
    }
    for (const entry of MCP_WRITE_CATALOG) {
      expect(isValidRouteTemplate(entry.template), entry.template).toBe(true)
    }
  })

  it('matches only composed requests, exact paths and strict segment rules', () => {
    for (const route of ASSISTANT_BEARER_WRITE_ROUTES) {
      const path = examplePathForTemplate(route.template)
      expect(isAssistantBearerWriteRoute(req(route.method, path), true), path).toBe(true)
      expect(isAssistantBearerWriteRoute(req(route.method, path), false), path).toBe(false)
    }
    for (const [method, path] of [
      ['PUT', '/api/operating-units/Ab12'],
      ['PUT', '/api/operating-units/Ab12/members/extra'],
      ['PUT', '/api/operating-units/Ab12/members/'],
      ['PUT', '/api/operating-units/Ab12%2Fmembers'],
      ['PUT', '/api/operating-units//members'],
      ['PUT', '/api/Operating-units/Ab12/members'],
      ['put', '/api/operating-units/Ab12/members'],
      ['PATCH', '/api/operating-units/Ab12/members'],
      ['DELETE', '/api/operating-units/Ab12/members'],
      ['PUT', '/api/location-tags/Ab12'],
      ['PUT', '/api/org-profile'],
      ['PATCH', '/api/locations/Ab12/members'],
      ['POST', '/api/contacts/Ab12/members'],
      ['PUT', '/api/contacts'],
      ['DELETE', '/api/org-profile'],
      ['GET', '/api/documents/Ab12/content'],
      ['PATCH', '/api/documents/Ab12/confirm'],
      ['DELETE', '/api/documents/Ab12/content'],
      ['GET', '/api/location-tags'],
      ['POST', '/api/location-tags/'],
      ['POST', '/api/Location-tags'],
      ['PATCH', '/api/location-tags'],
      ['PATCH', '/api/location-tags/'],
      ['PATCH', '/api/location-tags/bad-slug'],
      ['PATCH', `/api/location-tags/${'a'.repeat(25)}`],
      ['PATCH', '/api/location-tags/Ab12/extra'],
      ['POST', '/api/location-tags/Ab12'],
      // R12 routes sharing a prefix with an allowed write — omitted from catalog
      ['DELETE', '/api/internal/feature-access/defaults'],
      ['PUT', '/api/orgs/Ab12/ehr-connection'],
      ['DELETE', '/api/orgs/Ab12/ehr-connection'],
      ['DELETE', '/api/auth-domains/Ab12'],
      // Monthly hours year/month validation
      ['PUT', '/api/rpt/location-monthly-hours/Loc1/2026/13'],
      ['PUT', '/api/rpt/location-monthly-hours/Loc1/26/01'],
      ['PUT', '/api/rpt/location-monthly-hours/Loc1/2026/0'],
    ] as const) {
      expect(isAssistantBearerWriteRoute(req(method, path), true), `${method} ${path}`).toBe(false)
    }
  })

  it('keeps the never-agent list off the write allowlist', () => {
    for (const prefix of ASSISTANT_NEVER_AGENT_ROUTES) {
      const concrete = examplePathForTemplate(prefix)
      for (const method of ['POST', 'PATCH', 'PUT', 'DELETE']) {
        expect(
          isAssistantBearerWriteRoute(req(method, concrete), true),
          `${method} ${concrete}`,
        ).toBe(false)
        expect(isAssistantBearerWriteRoute(req(method, `${concrete}/x1`), true)).toBe(false)
      }
    }
    for (const route of ASSISTANT_BEARER_WRITE_ROUTES) {
      const concrete = examplePathForTemplate(route.template)
      expect(isNeverAgentPath(concrete), concrete).toBe(false)
    }
    expect(isNeverAgentPath('/api/operating-units/Ab12/members')).toBe(false)
    expect(isNeverAgentPath('/api/locations/import')).toBe(true)
    expect(isNeverAgentPath('/api/equipment/import')).toBe(true)
    expect(isNeverAgentPath('/api/operational/import')).toBe(true)
  })

  it('blocks all R12 web-only never-agent prefixes', () => {
    for (const path of [
      '/api/me/impersonate',
      '/api/me/assistant-grant/scope',
      '/api/external-credentials',
      '/api/internal/platform-settings',
      '/api/documents/Ab12/content',
      '/api/orgs/Ab12/ehr-connection/import-billing-csv',
      '/api/orgs/Ab12/ehr-connection/import-payments-csv',
      '/api/orgs/Ab12/ehr-connection/import-noah-kb-xml',
      '/api/orgs/Ab12/ehr-connection/sync-clinical-measures',
      '/api/orgs/Ab12/locations/Loc1/merge',
      '/api/orgs/Ab12/noah-es-connection/app-connection',
      '/api/orgs/Ab12/noah-es-connection/harvest',
      '/api/rpt/patient-cohorts/recompute',
      '/api/cdr/sage-export-allowlist',
      '/api/questionnaires/q1/publish',
      '/api/staff',
      '/api/staff/uAb12/profile',
      '/api/staff/uAb12/licenses',
      '/api/staff/uAb12/licenses/lic1',
    ]) {
      expect(isNeverAgentPath(path), path).toBe(true)
      for (const method of ['POST', 'PATCH', 'PUT', 'DELETE']) {
        expect(isAssistantBearerWriteRoute(req(method, path), true), `${method} ${path}`).toBe(
          false,
        )
      }
    }
    // VCP precompute stays allowed while patient-cohorts/recompute is blocked
    expect(isNeverAgentPath('/api/operator/background-work/vcp-precompute')).toBe(false)
    expect(
      isAssistantBearerWriteRoute(
        req('POST', '/api/operator/background-work/vcp-precompute'),
        true,
      ),
    ).toBe(true)
  })

  it('admits composed document create and confirm and keeps content off', () => {
    expect(isNeverAgentPath('/api/documents/Ab12/content')).toBe(true)
    expect(isNeverAgentPath('/api/documents/Ab12/confirm')).toBe(false)
    expect(isAssistantBearerWriteRoute(req('POST', '/api/documents'), true)).toBe(true)
    expect(isAssistantBearerWriteRoute(req('POST', '/api/documents'), false)).toBe(false)
    expect(isAssistantBearerWriteRoute(req('POST', '/api/documents/Ab12/confirm'), true)).toBe(true)
    expect(isAssistantBearerWriteRoute(req('POST', '/api/documents/Ab12/confirm'), false)).toBe(
      false,
    )
    expect(isAssistantBearerWriteRoute(req('DELETE', '/api/locations/Ab12'), true)).toBe(true)
    expect(isAssistantBearerWriteRoute(req('DELETE', '/api/operating-units/Ab12'), true)).toBe(true)
  })

  it('admits R9 directory, access, mapping, reporting-hours, integration, and auth-domain writes (composed only)', () => {
    for (const [method, path] of [
      ['POST', '/api/orgs'],
      ['POST', '/api/orgs/from-scenario'],
      ['PATCH', '/api/orgs/Ab12'],
      ['DELETE', '/api/orgs/Ab12'],
      ['POST', '/api/org-relationships'],
      ['PATCH', '/api/org-relationships/Rel1'],
      ['DELETE', '/api/org-relationships/Rel1'],
      ['POST', '/api/users'],
      ['PATCH', '/api/users/uAb12'],
      ['DELETE', '/api/users/uAb12'],
      ['PUT', '/api/users/uAb12/home-org'],
      ['POST', '/api/users/grant-practice-wide'],
      ['POST', '/api/users/uAb12/memberships'],
      ['PATCH', '/api/users/uAb12/memberships/oAb12'],
      ['DELETE', '/api/users/uAb12/memberships/oAb12'],
      ['POST', '/api/users/uAb12/memberships/oAb12/feature-assignments'],
      ['PATCH', '/api/feature-assignments/fa12'],
      ['POST', '/api/feature-assignments/fa12/revoke'],
      ['PUT', '/api/orgs/oAb12/feature-access/overrides'],
      ['PUT', '/api/internal/feature-access/defaults'],
      ['POST', '/api/internal/feature-access/apply-template'],
      ['PUT', '/api/cdr/adjustment-type-mappings'],
      ['DELETE', '/api/cdr/adjustment-type-mappings/m1'],
      ['PUT', '/api/cdr/fee-mappings'],
      ['PATCH', '/api/cdr/appointment-types/at1'],
      ['PATCH', '/api/cdr/ehr-users/eu1'],
      ['POST', '/api/rpt/provider-assignments'],
      ['PATCH', '/api/rpt/provider-assignments/pa1'],
      ['DELETE', '/api/rpt/provider-assignments/pa1'],
      ['POST', '/api/rpt/provider-assignments/suggestions/apply'],
      ['PUT', '/api/rpt/location-monthly-hours/Loc1/2026/11'],
      ['POST', '/api/rpt/location-monthly-hours/recompute'],
      ['POST', '/api/orgs/oAb12/auth-domains'],
      ['PATCH', '/api/auth-domains/ad1'],
      ['POST', '/api/auth-domains/ad1/verify'],
      ['POST', '/api/auth-domains/ad1/memberships'],
      ['PATCH', '/api/auth-domains/ad1/memberships/oAb12'],
      ['DELETE', '/api/auth-domains/ad1/memberships/oAb12'],
      ['POST', '/api/internal/auth-domains/reconcile'],
    ] as const) {
      expect(isAssistantBearerWriteRoute(req(method, path), true), `${method} ${path}`).toBe(true)
      expect(isAssistantBearerWriteRoute(req(method, path), false), `${method} ${path}`).toBe(false)
    }
  })
})

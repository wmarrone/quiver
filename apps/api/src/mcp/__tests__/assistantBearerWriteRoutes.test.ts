import { describe, expect, it } from 'vitest'
import { catalogWriteRoutes } from '../iwmsWriteCatalog'
import {
  ASSISTANT_BEARER_WRITE_ROUTES,
  ASSISTANT_NEVER_AGENT_ROUTES,
  isAssistantBearerWriteRoute,
  isNeverAgentPath,
} from '../assistantBearerWriteRoutes'

function req(method: string, full: string) {
  return { method, baseUrl: '/api', path: full.slice('/api'.length) }
}

function allowlistPath(route: (typeof ASSISTANT_BEARER_WRITE_ROUTES)[number]): string {
  if (!route.slug) return route.path
  const suffix = route.suffix != null ? `/${route.suffix}` : ''
  return `${route.path}/Ab12${suffix}`
}

describe('assistant write allowlist', () => {
  it('matches the catalog method, path and suffix set in both directions', () => {
    expect(catalogWriteRoutes()).toEqual([...ASSISTANT_BEARER_WRITE_ROUTES])
    expect(ASSISTANT_BEARER_WRITE_ROUTES.filter((route) => route.suffix != null)).toEqual([
      { method: 'PUT', path: '/api/operating-units', slug: true, suffix: 'members' },
      { method: 'POST', path: '/api/documents', slug: true, suffix: 'confirm' },
    ])
  })

  it('matches only composed requests, exact paths and the slug rule', () => {
    for (const route of ASSISTANT_BEARER_WRITE_ROUTES) {
      const path = allowlistPath(route)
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
      ['DELETE', '/api/locations/Ab12'],
      ['DELETE', '/api/operating-units/Ab12'],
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
    ] as const) {
      expect(isAssistantBearerWriteRoute(req(method, path), true), `${method} ${path}`).toBe(false)
    }
  })

  it('keeps the never-agent list off the write allowlist', () => {
    for (const prefix of ASSISTANT_NEVER_AGENT_ROUTES) {
      for (const method of ['POST', 'PATCH', 'PUT', 'DELETE']) {
        expect(isAssistantBearerWriteRoute(req(method, prefix), true)).toBe(false)
        expect(isAssistantBearerWriteRoute(req(method, `${prefix}/x1`), true)).toBe(false)
      }
      for (const route of ASSISTANT_BEARER_WRITE_ROUTES) {
        expect(route.path === prefix || route.path.startsWith(`${prefix}/`), prefix).toBe(false)
      }
    }
    for (const route of ASSISTANT_BEARER_WRITE_ROUTES) {
      expect(isNeverAgentPath(route.path), route.path).toBe(false)
      if (route.slug) expect(isNeverAgentPath(`${route.path}/Ab12`)).toBe(false)
      if (route.suffix != null) {
        expect(isNeverAgentPath(`${route.path}/Ab12/${route.suffix}`)).toBe(false)
      }
    }
    expect(isNeverAgentPath('/api/operating-units/Ab12/members')).toBe(false)
    expect(isNeverAgentPath('/api/locations/import')).toBe(true)
    expect(isNeverAgentPath('/api/equipment/import')).toBe(true)
    expect(isNeverAgentPath('/api/operational/import')).toBe(true)
  })

  it('treats never-agent entries as whole-segment prefixes', () => {
    expect(isNeverAgentPath('/api/me/assistant-grant/scope')).toBe(true)
    expect(isNeverAgentPath('/api/me/assistant-grant')).toBe(true)
    expect(isNeverAgentPath('/api/users/u1/memberships/o1')).toBe(true)
    expect(isNeverAgentPath('/api/usersx')).toBe(false)
    expect(isNeverAgentPath('/api/me')).toBe(false)
  })

  it('blocks the auth-domain membership routes for any domain slug, and no other auth-domain path', () => {
    expect(isNeverAgentPath('/api/auth-domains/Ab12/memberships')).toBe(true)
    expect(isNeverAgentPath('/api/auth-domains/Ab12/memberships/Org9')).toBe(true)
    expect(isNeverAgentPath('/api/auth-domains/Ab12/memberships/')).toBe(true)
    for (const method of ['GET', 'POST', 'PATCH', 'DELETE']) {
      expect(
        isAssistantBearerWriteRoute(req(method, '/api/auth-domains/Ab12/memberships/Org9'), true),
      ).toBe(false)
    }
    expect(isNeverAgentPath('/api/auth-domains//memberships')).toBe(false)
    expect(isNeverAgentPath('/api/auth-domains/Ab12')).toBe(false)
    expect(isNeverAgentPath('/api/auth-domains/Ab12/verify')).toBe(false)
    expect(isNeverAgentPath('/api/auth-domains/Ab12/membershipsx')).toBe(false)
    expect(isNeverAgentPath('/api/auth-domains')).toBe(false)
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
    for (const method of ['GET', 'POST', 'PATCH', 'PUT', 'DELETE']) {
      expect(isAssistantBearerWriteRoute(req(method, '/api/documents/Ab12/content'), true)).toBe(
        false,
      )
      expect(isAssistantBearerWriteRoute(req(method, '/api/documents/Ab12/content'), false)).toBe(
        false,
      )
    }
    for (const method of ['GET', 'PATCH', 'PUT', 'DELETE']) {
      expect(isAssistantBearerWriteRoute(req(method, '/api/documents/Ab12/confirm'), true)).toBe(
        false,
      )
    }
    expect(isAssistantBearerWriteRoute(req('PATCH', '/api/documents/Ab12'), true)).toBe(true)
    expect(isAssistantBearerWriteRoute(req('DELETE', '/api/documents/Ab12'), true)).toBe(true)
    expect(isAssistantBearerWriteRoute(req('PATCH', '/api/documents/Ab12'), false)).toBe(false)
    expect(isAssistantBearerWriteRoute(req('DELETE', '/api/documents/Ab12'), false)).toBe(false)
  })

  it('admits composed-only QVR-176 feature assignment writes while keeping all other /api/users paths blocked', () => {
    expect(
      isAssistantBearerWriteRoute(
        req('POST', '/api/users/uAb12/memberships/oAb12/feature-assignments'),
        true,
      ),
    ).toBe(true)
    expect(
      isAssistantBearerWriteRoute(
        req('POST', '/api/users/uAb12/memberships/oAb12/feature-assignments'),
        false,
      ),
    ).toBe(false)
    expect(isAssistantBearerWriteRoute(req('PATCH', '/api/feature-assignments/fa12'), true)).toBe(
      true,
    )
    expect(isAssistantBearerWriteRoute(req('PATCH', '/api/feature-assignments/fa12'), false)).toBe(
      false,
    )
    expect(
      isAssistantBearerWriteRoute(req('POST', '/api/feature-assignments/fa12/revoke'), true),
    ).toBe(true)
    expect(
      isAssistantBearerWriteRoute(req('POST', '/api/feature-assignments/fa12/revoke'), false),
    ).toBe(false)
    // Other /api/users/* writes remain strictly blocked by never-agent
    expect(isAssistantBearerWriteRoute(req('POST', '/api/users'), true)).toBe(false)
    expect(isAssistantBearerWriteRoute(req('PATCH', '/api/users/uAb12'), true)).toBe(false)
    expect(isAssistantBearerWriteRoute(req('DELETE', '/api/users/uAb12'), true)).toBe(false)
    expect(isAssistantBearerWriteRoute(req('POST', '/api/users/uAb12/memberships'), true)).toBe(
      false,
    )
    expect(
      isAssistantBearerWriteRoute(req('PATCH', '/api/users/uAb12/memberships/oAb12'), true),
    ).toBe(false)
    expect(
      isAssistantBearerWriteRoute(
        req('DELETE', '/api/users/uAb12/memberships/oAb12/feature-assignments'),
        true,
      ),
    ).toBe(false)
    expect(isAssistantBearerWriteRoute(req('DELETE', '/api/feature-assignments/fa12'), true)).toBe(
      false,
    )
  })
})

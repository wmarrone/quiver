import { describe, expect, it } from 'vitest'
import {
  ASSISTANT_BEARER_WRITE_ROUTES,
  ASSISTANT_NEVER_AGENT_ROUTES,
  isAssistantBearerWriteRoute,
  isNeverAgentPath,
} from '../assistantBearerWriteRoutes'

function req(method: string, full: string) {
  return { method, baseUrl: '/api', path: full.slice('/api'.length) }
}

describe('assistant write allowlist', () => {
  it('holds exactly POST and PATCH for location tags', () => {
    expect(ASSISTANT_BEARER_WRITE_ROUTES).toEqual([
      { method: 'POST', path: '/api/location-tags', slug: false },
      { method: 'PATCH', path: '/api/location-tags', slug: true },
    ])
  })

  it('matches only composed requests, exact paths and the slug rule', () => {
    expect(isAssistantBearerWriteRoute(req('POST', '/api/location-tags'), true)).toBe(true)
    expect(isAssistantBearerWriteRoute(req('PATCH', '/api/location-tags/Ab12'), true)).toBe(true)
    expect(isAssistantBearerWriteRoute(req('POST', '/api/location-tags'), false)).toBe(false)
    expect(isAssistantBearerWriteRoute(req('PATCH', '/api/location-tags/Ab12'), false)).toBe(false)
    for (const [method, path] of [
      ['PUT', '/api/location-tags/Ab12'],
      ['DELETE', '/api/location-tags/Ab12'],
      ['GET', '/api/location-tags'],
      ['POST', '/api/location-tags/'],
      ['POST', '/api/Location-tags'],
      ['PATCH', '/api/location-tags'],
      ['PATCH', '/api/location-tags/'],
      ['PATCH', '/api/location-tags/bad-slug'],
      ['PATCH', `/api/location-tags/${'a'.repeat(25)}`],
      ['PATCH', '/api/location-tags/Ab12/extra'],
      ['POST', '/api/location-tags/Ab12'],
      ['POST', '/api/locations'],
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
    }
    for (const route of ASSISTANT_BEARER_WRITE_ROUTES) {
      expect(isNeverAgentPath(route.path)).toBe(false)
    }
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
})

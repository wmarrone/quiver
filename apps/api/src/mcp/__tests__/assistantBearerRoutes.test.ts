import { describe, expect, it } from 'vitest'
import {
  GET_DEFINITIONS_ROUTE,
  GET_LOCATIONS_ROUTE,
  GET_OPERATING_UNITS_ROUTE,
  GET_OPS_SCOPE_PRACTICES_ROUTE,
  GET_ORG_PROFILE_ROUTE,
  assistantBearerRouteKey,
  isAssistantBearerReadRoute,
  isComposedIwmsSlugKey,
} from '../assistantBearerRoutes'
import { IWMS_RECORDS } from '../iwmsRecordCatalog'
import { bearerRoutePath } from '../mcpToolContract'

function req(path: string, method = 'GET') {
  return { method, baseUrl: '/api', path }
}

describe('isAssistantBearerReadRoute', () => {
  it('allows an existing direct key for both composed values', () => {
    const locations = req('/locations')
    expect(isAssistantBearerReadRoute(locations, false)).toBe(true)
    expect(isAssistantBearerReadRoute(locations, true)).toBe(true)
    expect(assistantBearerRouteKey(locations)).toBe(GET_LOCATIONS_ROUTE)
  })

  it('allows a composed-only list only when composed is true', () => {
    const contacts = req('/contacts')
    expect(isAssistantBearerReadRoute(contacts, false)).toBe(false)
    expect(isAssistantBearerReadRoute(contacts, true)).toBe(true)
  })

  it('allows a slug route only when composed is true', () => {
    const slug = req('/contacts/ab12')
    expect(isAssistantBearerReadRoute(slug, false)).toBe(false)
    expect(isAssistantBearerReadRoute(slug, true)).toBe(true)
  })

  it('rejects document content, a trailing slash, an encoded slash, a double slash, and a mixed-case prefix', () => {
    expect(isComposedIwmsSlugKey('GET /api/documents/abc/content')).toBe(false)
    expect(isComposedIwmsSlugKey('GET /api/locations/abc/')).toBe(false)
    expect(isComposedIwmsSlugKey('GET /api/documents/foo%2Fbar')).toBe(false)
    expect(isComposedIwmsSlugKey('GET /api/locations//abc')).toBe(false)
    expect(isComposedIwmsSlugKey('GET /api/Locations/abc')).toBe(false)
    expect(isComposedIwmsSlugKey('Get /api/locations/abc')).toBe(false)
    expect(isComposedIwmsSlugKey('GET /api/widgets/abc')).toBe(false)
    expect(isAssistantBearerReadRoute(req('/documents/abc/content'), true)).toBe(false)
    expect(isAssistantBearerReadRoute(req('/documents/Ab12/download-url'), true)).toBe(true)
    expect(isAssistantBearerReadRoute(req('/documents/Ab12/download-url'), false)).toBe(false)
    expect(isAssistantBearerReadRoute(req('/documents/Ab12/download-url/extra'), true)).toBe(false)
    expect(isAssistantBearerReadRoute(req('/documents/Ab12/download-url', 'POST'), true)).toBe(
      false,
    )
    expect(isAssistantBearerReadRoute(req('/locations/abc/'), true)).toBe(false)
  })

  it('keeps the direct list paths aligned with the catalog', () => {
    expect(bearerRoutePath(GET_ORG_PROFILE_ROUTE)).toBe(IWMS_RECORDS.org_profile.listPath)
    expect(bearerRoutePath(GET_LOCATIONS_ROUTE)).toBe(IWMS_RECORDS.location.listPath)
    expect(bearerRoutePath(GET_OPERATING_UNITS_ROUTE)).toBe(IWMS_RECORDS.operating_unit.listPath)
    expect(GET_OPS_SCOPE_PRACTICES_ROUTE).toBe('GET /api/ops-scope/practices')
    expect(GET_DEFINITIONS_ROUTE).toBe('GET /api/definitions')
  })
})

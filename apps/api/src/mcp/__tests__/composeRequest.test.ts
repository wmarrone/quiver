import { describe, expect, it } from 'vitest'
import { composedActingOrgId, createComposedRequest } from '../composeRequest'

describe('composed acting org', () => {
  it('is stored by createComposedRequest and is not read from a header', () => {
    const omitted = createComposedRequest({
      url: '/api/org-profile',
      authorization: 'Bearer token',
      remoteAddress: '127.0.0.1',
    })
    omitted.req.headers['x-acting-org-id'] = '9'
    omitted.req.headers['x-org-context'] = 'practice'
    expect(composedActingOrgId(omitted.req)).toBeNull()

    const chosen = createComposedRequest({
      url: '/api/org-profile',
      authorization: 'Bearer token',
      remoteAddress: '127.0.0.1',
      actingOrgId: 9,
    })
    chosen.req.headers['x-acting-org-id'] = '4'
    expect(composedActingOrgId(chosen.req)).toBe(9)
  })
})

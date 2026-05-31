import type { SessionPrincipal } from '@quiver/types'
import { describe, expect, it } from 'vitest'
import { buildFeatureNavGroups } from './buildFeatureNavGroups'

function principal(partial: Partial<SessionPrincipal>): SessionPrincipal {
  return {
    id: 1,
    slug: 'u-1',
    email: 'u@example.com',
    firstName: 'Test',
    lastName: 'User',
    orgId: 1,
    orgSlug: 'org',
    orgType: 0,
    isAdmin: false,
    isProvider: false,
    cognitoSub: null,
    canAccessPhi: true,
    homeUserId: 1,
    homeOrgId: 1,
    homeOrgType: 0,
    homeIsAdmin: false,
    ...partial,
  }
}

describe('buildFeatureNavGroups', () => {
  it('omits sections with no enabled features', () => {
    const groups = buildFeatureNavGroups({
      shell: 'practice',
      principal: principal({}),
      features: { features: ['vcp.calculator'] },
      includeLocations: true,
    })
    expect(groups.map((g) => g.label)).toEqual(['Financial'])
  })

  it('omits operator-only sections on practice shell', () => {
    const groups = buildFeatureNavGroups({
      shell: 'practice',
      principal: principal({ homeIsAdmin: true }),
      features: { features: [] },
      includeLocations: false,
    })
    expect(groups).toEqual([])
  })
})

import { describe, expect, it } from 'vitest'
import { sessionCanAccessPhi } from '@/lib/phiAccess'
import type { SessionPrincipal } from '@quiver/types'

function principal(canAccessPhi: boolean | undefined): SessionPrincipal {
  return {
    id: 1,
    slug: 'u',
    email: 'u@example.com',
    firstName: 'U',
    lastName: 'Ser',
    orgId: 1,
    orgSlug: 'org',
    orgType: 2,
    isAdmin: false,
    isProvider: false,
    cognitoSub: null,
    canAccessPhi: canAccessPhi as boolean,
    homeUserId: 1,
    homeOrgId: 1,
    homeOrgType: 2,
    homeIsAdmin: false,
  }
}

describe('sessionCanAccessPhi', () => {
  it('returns true when canAccessPhi is true', () => {
    expect(sessionCanAccessPhi(principal(true))).toBe(true)
  })

  it('returns false when canAccessPhi is false', () => {
    expect(sessionCanAccessPhi(principal(false))).toBe(false)
  })

  it('returns true for null/undefined principal (fail open only before hydration)', () => {
    expect(sessionCanAccessPhi(null)).toBe(true)
    expect(sessionCanAccessPhi(undefined)).toBe(true)
  })
})

import { ORG_TYPES } from '@quiver/types'
import type { SessionImpersonation, SessionPrincipal } from '@quiver/types'
import { describe, expect, it } from 'vitest'
import { pickShell } from './pickShell'

const PLATFORM = ORG_TYPES.find((t) => t.key === 'platform')!.code
const AUD = ORG_TYPES.find((t) => t.key === 'aud_practice')!.code
const NETWORK = ORG_TYPES.find((t) => t.key === 'network')!.code

function principal(partial: Partial<SessionPrincipal>): SessionPrincipal {
  return {
    id: 1,
    slug: 'u-1',
    email: 'u@example.com',
    firstName: 'Test',
    lastName: 'User',
    orgId: 1,
    orgSlug: 'org',
    orgType: NETWORK,
    isAdmin: false,
    isProvider: false,
    cognitoSub: null,
    canAccessPhi: true,
    homeUserId: 1,
    homeOrgId: 1,
    homeOrgType: NETWORK,
    homeIsAdmin: false,
    ...partial,
  }
}

const impersonating: SessionImpersonation = {
  actorUserId: 1,
  actorEmail: 'admin@platform.com',
  actingAsUserId: 2,
  actingAsEmail: 'user@practice.com',
}

describe('pickShell', () => {
  it('returns operator for platform home admin when not impersonating', () => {
    expect(
      pickShell(principal({ homeOrgType: PLATFORM, homeIsAdmin: true, orgType: PLATFORM }), null),
    ).toBe('operator')
  })

  it('returns operator for platform home non-admin when not impersonating', () => {
    expect(
      pickShell(principal({ homeOrgType: PLATFORM, homeIsAdmin: false, orgType: PLATFORM }), null),
    ).toBe('operator')
  })

  it('returns practice when impersonating into an audiology practice', () => {
    expect(
      pickShell(
        principal({
          homeOrgType: PLATFORM,
          homeIsAdmin: true,
          orgType: AUD,
        }),
        impersonating,
      ),
    ).toBe('practice')
  })

  it('returns portfolio for network effective org type', () => {
    expect(pickShell(principal({ orgType: NETWORK, homeOrgType: NETWORK }), null)).toBe('portfolio')
  })
})

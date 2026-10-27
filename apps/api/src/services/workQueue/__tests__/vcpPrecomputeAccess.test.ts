import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { DataSource } from 'typeorm'
import { PLATFORM_ORG_TYPE_CODE } from '@quiver/types'
import { buildPrincipalForUser } from '../../auth/buildPrincipalForUser'
import type { Principal } from '../../../types/principal'
import { recheckVcpPrecomputeRequester } from '../vcpPrecomputeAccess'

vi.mock('../../auth/buildPrincipalForUser', () => ({
  buildPrincipalForUser: vi.fn(),
}))

const build = vi.mocked(buildPrincipalForUser)

function principal(overrides: Partial<Principal> = {}): Principal {
  return {
    userId: 8,
    orgId: 4,
    orgSlug: 'river',
    isAdmin: true,
    isProvider: false,
    roleKeys: ['platform_admin'],
    orgType: PLATFORM_ORG_TYPE_CODE,
    effectiveOrgId: 4,
    effectiveOrgSlug: 'river',
    effectiveOrgType: PLATFORM_ORG_TYPE_CODE,
    isCrossOrg: false,
    canAccessPhi: true,
    homeUserId: 8,
    homeOrgId: 1,
    homeOrgSlug: 'platform',
    homeOrgType: PLATFORM_ORG_TYPE_CODE,
    homeIsAdmin: true,
    homeIsProvider: false,
    homeRoleKeys: ['platform_admin'],
    actingAsUserId: null,
    nonclinicalScope: { kind: 'unrestricted' },
    authn: { method: 'session' },
    ...overrides,
  }
}

function source(user: { id: number } | null): DataSource {
  return {
    getRepository: () => ({
      findOne: vi.fn().mockResolvedValue(user),
    }),
  } as unknown as DataSource
}

describe('recheckVcpPrecomputeRequester', () => {
  beforeEach(() => {
    build.mockReset()
  })

  it('allows an active non-impersonating operator', async () => {
    build.mockResolvedValue(principal())
    const access = await recheckVcpPrecomputeRequester(source({ id: 8 }), {
      origin: 'operator',
      userId: 8,
      orgId: 4,
      actingAsUserId: null,
    })
    expect(access).toEqual({ ok: true, actingAsUserId: null })
  })

  it.each(['operator', 'operator-follow-on'] as const)(
    'refuses origin %s while impersonating',
    async (origin) => {
      build.mockResolvedValue(principal())
      const access = await recheckVcpPrecomputeRequester(source({ id: 8 }), {
        origin,
        userId: 8,
        orgId: 4,
        actingAsUserId: 3,
      })
      expect(access).toEqual({ ok: false, reason: 'impersonating' })
    },
  )

  it('refuses a requester who is no longer an operator', async () => {
    build.mockResolvedValue(principal({ homeIsAdmin: false, homeOrgType: 2 }))
    const access = await recheckVcpPrecomputeRequester(source({ id: 8 }), {
      origin: 'operator-follow-on',
      userId: 8,
      orgId: 4,
      actingAsUserId: null,
    })
    expect(access).toEqual({ ok: false, reason: 'not_operator' })
  })

  it('allows a time-zone save by a member with full nonclinical access and keeps acting-as', async () => {
    build.mockResolvedValue(principal({ homeIsAdmin: false, homeOrgType: 2 }))
    const access = await recheckVcpPrecomputeRequester(source({ id: 8 }), {
      origin: 'timezone-save',
      userId: 8,
      orgId: 4,
      actingAsUserId: 3,
    })
    expect(access).toEqual({ ok: true, actingAsUserId: 3 })
  })

  it('refuses a time-zone save when access is limited to some locations', async () => {
    build.mockResolvedValue(
      principal({
        nonclinicalScope: {
          kind: 'units',
          operatingUnitIds: [1],
          operatingUnitSlugs: ['north'],
          locationIds: [9],
        },
      }),
    )
    const access = await recheckVcpPrecomputeRequester(source({ id: 8 }), {
      origin: 'timezone-save',
      userId: 8,
      orgId: 4,
      actingAsUserId: null,
    })
    expect(access).toEqual({ ok: false, reason: 'not_unrestricted' })
  })

  it('refuses a time-zone save for a different org', async () => {
    build.mockResolvedValue(principal({ effectiveOrgId: 9 }))
    const access = await recheckVcpPrecomputeRequester(source({ id: 8 }), {
      origin: 'timezone-save',
      userId: 8,
      orgId: 4,
      actingAsUserId: null,
    })
    expect(access).toEqual({ ok: false, reason: 'requester_not_member' })
  })

  it('refuses a deactivated requester', async () => {
    const access = await recheckVcpPrecomputeRequester(source(null), {
      origin: 'operator',
      userId: 8,
      orgId: 4,
      actingAsUserId: null,
    })
    expect(access).toEqual({ ok: false, reason: 'requester_inactive' })
    expect(build).not.toHaveBeenCalled()
  })
})

import type { Request, Response } from 'express'
import type { DataSource } from 'typeorm'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { PLATFORM_ORG_TYPE_CODE } from '@quiver/types'
import {
  requireAnyFeatureOrOperator,
  requireFeature,
  requireFeatureOrOperator,
} from '../../../services/authz/featureGuards'
import type { Principal } from '../../../types/principal'
import { testPrincipal } from '../../testPrincipal'

const mockIsFeatureEnabled = vi.fn()

vi.mock('../../../services/featureAccess/FeatureAccessResolver', () => ({
  FeatureAccessResolver: vi.fn().mockImplementation(() => ({
    isFeatureEnabled: (...args: unknown[]) => mockIsFeatureEnabled(...args),
    getAccess: vi.fn(),
  })),
}))

function makeReq(principal: Principal | undefined): Request {
  return { principal } as Request
}

function makeRes(): { res: Response; state: { statusCode: number; body: unknown } } {
  const state = { statusCode: 200, body: null as unknown }
  const res = {
    status(code: number) {
      state.statusCode = code
      return this
    },
    type(_ct: string) {
      return this
    },
    json(b: unknown) {
      state.body = b
      return this
    },
  } as unknown as Response
  return { res, state }
}

describe('featureGuards', () => {
  const ds = {} as DataSource

  beforeEach(() => {
    mockIsFeatureEnabled.mockReset()
  })

  it('requireFeature: 401 when unauthenticated', async () => {
    const m = requireFeature(ds, 'org-admin.users.manage')
    const { res, state } = makeRes()
    const next = vi.fn()
    await m(makeReq(undefined), res, next)
    expect(state.statusCode).toBe(401)
    expect(next).not.toHaveBeenCalled()
    expect(state.body).toMatchObject({ type: '/problems/auth-required' })
  })

  it('requireFeature: 403 when resolver denies', async () => {
    mockIsFeatureEnabled.mockResolvedValue(false)
    const m = requireFeature(ds, 'org-admin.users.manage')
    const { res, state } = makeRes()
    const next = vi.fn()
    const p = testPrincipal({
      userId: 1,
      orgId: 1,
      orgSlug: 'o',
      isAdmin: false,
      isProvider: false,
      roleKeys: ['org_user'],
      orgType: 1,
      effectiveOrgId: 1,
      effectiveOrgSlug: 'o',
      effectiveOrgType: 1,
      isCrossOrg: false,
      canAccessPhi: true,
    })
    await m(makeReq(p), res, next)
    expect(state.statusCode).toBe(403)
    expect(next).not.toHaveBeenCalled()
    expect(state.body).toMatchObject({ type: '/problems/forbidden' })
  })

  it('requireFeature: calls next when resolver allows', async () => {
    mockIsFeatureEnabled.mockResolvedValue(true)
    const m = requireFeature(ds, 'org-admin.users.manage')
    const { res } = makeRes()
    const next = vi.fn()
    const p = testPrincipal({
      userId: 1,
      orgId: 1,
      orgSlug: 'o',
      isAdmin: true,
      isProvider: false,
      roleKeys: ['org_admin'],
      orgType: 1,
      effectiveOrgId: 1,
      effectiveOrgSlug: 'o',
      effectiveOrgType: 1,
      isCrossOrg: false,
      canAccessPhi: true,
    })
    await m(makeReq(p), res, next)
    expect(next).toHaveBeenCalledTimes(1)
  })

  it('requireFeatureOrOperator: platform operator passes without resolver', async () => {
    const m = requireFeatureOrOperator(ds, 'org-admin.users.manage')
    const { res } = makeRes()
    const next = vi.fn()
    const p = testPrincipal({
      userId: 1,
      orgId: 1,
      orgSlug: 'plat',
      isAdmin: true,
      isProvider: false,
      roleKeys: ['platform_admin'],
      orgType: PLATFORM_ORG_TYPE_CODE,
      effectiveOrgId: 1,
      effectiveOrgSlug: 'plat',
      effectiveOrgType: PLATFORM_ORG_TYPE_CODE,
      homeOrgType: PLATFORM_ORG_TYPE_CODE,
      homeIsAdmin: true,
      actingAsUserId: null,
    })
    await m(makeReq(p), res, next)
    expect(next).toHaveBeenCalledTimes(1)
    expect(mockIsFeatureEnabled).not.toHaveBeenCalled()
  })

  it('requireFeatureOrOperator: operator denied standalone feature when resolver denies', async () => {
    mockIsFeatureEnabled.mockResolvedValue(false)
    const m = requireFeatureOrOperator(ds, 'bullseye.simulator')
    const { res, state } = makeRes()
    const next = vi.fn()
    const p = testPrincipal({
      userId: 1,
      orgId: 1,
      orgSlug: 'plat',
      isAdmin: true,
      isProvider: false,
      roleKeys: ['platform_admin'],
      orgType: PLATFORM_ORG_TYPE_CODE,
      effectiveOrgId: 1,
      effectiveOrgSlug: 'plat',
      effectiveOrgType: PLATFORM_ORG_TYPE_CODE,
      homeOrgType: PLATFORM_ORG_TYPE_CODE,
      homeIsAdmin: true,
      actingAsUserId: null,
    })
    await m(makeReq(p), res, next)
    expect(state.statusCode).toBe(403)
    expect(mockIsFeatureEnabled).toHaveBeenCalledWith('bullseye.simulator')
    expect(next).not.toHaveBeenCalled()
  })

  it('requireFeatureOrOperator: operator allowed standalone feature when resolver allows', async () => {
    mockIsFeatureEnabled.mockResolvedValue(true)
    const m = requireFeatureOrOperator(ds, 'bullseye.simulator')
    const { res } = makeRes()
    const next = vi.fn()
    const p = testPrincipal({
      userId: 1,
      orgId: 1,
      orgSlug: 'plat',
      isAdmin: true,
      isProvider: false,
      roleKeys: ['platform_admin'],
      orgType: PLATFORM_ORG_TYPE_CODE,
      effectiveOrgId: 1,
      effectiveOrgSlug: 'plat',
      effectiveOrgType: PLATFORM_ORG_TYPE_CODE,
      homeOrgType: PLATFORM_ORG_TYPE_CODE,
      homeIsAdmin: true,
      actingAsUserId: null,
    })
    await m(makeReq(p), res, next)
    expect(mockIsFeatureEnabled).toHaveBeenCalledWith('bullseye.simulator')
    expect(next).toHaveBeenCalledTimes(1)
  })

  it('requireFeatureOrOperator: impersonating session uses feature resolver', async () => {
    mockIsFeatureEnabled.mockResolvedValue(true)
    const m = requireFeatureOrOperator(ds, 'org-admin.users.manage')
    const { res } = makeRes()
    const next = vi.fn()
    const p = testPrincipal({
      userId: 42,
      orgId: 200,
      orgSlug: 'acme',
      isAdmin: true,
      isProvider: false,
      roleKeys: ['practice_manager'],
      orgType: 2,
      effectiveOrgId: 200,
      effectiveOrgSlug: 'acme',
      effectiveOrgType: 2,
      homeOrgType: PLATFORM_ORG_TYPE_CODE,
      homeIsAdmin: true,
      actingAsUserId: 42,
    })
    await m(makeReq(p), res, next)
    expect(mockIsFeatureEnabled).toHaveBeenCalled()
    expect(next).toHaveBeenCalledTimes(1)
  })

  it('requireAnyFeatureOrOperator: portfolio facilities.manage unlocks locations without locations.manage', async () => {
    mockIsFeatureEnabled.mockImplementation(
      async (key: string) => key === 'operational.facilities.manage',
    )
    const m = requireAnyFeatureOrOperator(ds, [
      'org-admin.locations.manage',
      'operational.facilities.manage',
    ])
    const { res } = makeRes()
    const next = vi.fn()
    const p = testPrincipal({
      userId: 42,
      orgId: 100,
      orgSlug: 'net',
      isAdmin: true,
      isProvider: false,
      roleKeys: ['org_admin'],
      orgType: 1,
      effectiveOrgId: 100,
      effectiveOrgSlug: 'net',
      effectiveOrgType: 1,
      homeOrgType: PLATFORM_ORG_TYPE_CODE,
      homeIsAdmin: true,
      actingAsUserId: 42,
    })
    await m(makeReq(p), res, next)
    expect(next).toHaveBeenCalledTimes(1)
  })
})

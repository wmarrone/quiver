import type { Request, Response } from 'express'
import type { DataSource } from 'typeorm'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { requireFeature } from '../../../services/authz/featureGuards'
import type { Principal } from '../../../types/principal'

const mockIsFeatureEnabled = vi.fn()

vi.mock('../../../services/featureAccess/FeatureAccessResolver', () => ({
  FeatureAccessResolver: vi.fn().mockImplementation(() => ({
    isFeatureEnabled: (...args: unknown[]) => mockIsFeatureEnabled(...args),
    isAppEnabled: (...args: unknown[]) => mockIsFeatureEnabled(...args),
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
    const p = {
      userId: 1,
      orgId: 1,
      orgSlug: 'o',
      isAdmin: false,
      isProvider: false,
      roleKeys: ['org_user'] as const,
      orgType: 1,
      effectiveOrgId: 1,
      effectiveOrgSlug: 'o',
      effectiveOrgType: 1,
      isCrossOrg: false,
      canAccessPhi: true,
    } satisfies Principal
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
    const p = {
      userId: 1,
      orgId: 1,
      orgSlug: 'o',
      isAdmin: true,
      isProvider: false,
      roleKeys: ['org_admin'] as const,
      orgType: 1,
      effectiveOrgId: 1,
      effectiveOrgSlug: 'o',
      effectiveOrgType: 1,
      isCrossOrg: false,
      canAccessPhi: true,
    } satisfies Principal
    await m(makeReq(p), res, next)
    expect(next).toHaveBeenCalledTimes(1)
  })
})

import type { Request, Response } from 'express'
import type { DataSource } from 'typeorm'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { requireAnyFeature, requireFeature } from '../../../services/authz/featureGuards'
import type { Principal } from '../../../types/principal'
import { testPrincipal } from '../../testPrincipal'

const mockResolve = vi.fn()

vi.mock('../../../services/featureAccess/resolveEffectiveFeatures', () => ({
  resolveEffectiveFeatures: (...args: unknown[]) => mockResolve(...args),
  isGrantedInAccess: (
    access: { features: string[]; decisions?: Record<string, { granted: boolean }> },
    key: string,
  ) => access.decisions?.[key]?.granted === true || access.features.includes(key),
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

const user = testPrincipal({
  userId: 1,
  orgId: 1,
  orgSlug: 'o',
  isAdmin: false,
  roleKeys: ['org_user'],
  orgType: 1,
})

describe('featureGuards', () => {
  const ds = {} as DataSource

  beforeEach(() => {
    mockResolve.mockReset()
  })

  it('requireFeature: 401 when unauthenticated', async () => {
    const m = requireFeature(ds, 'org-admin.users.manage')
    const { res, state } = makeRes()
    const next = vi.fn()
    await m(makeReq(undefined), res, next)
    expect(state.statusCode).toBe(401)
    expect(next).not.toHaveBeenCalled()
  })

  it('requireFeature: 403 when granted is false', async () => {
    mockResolve.mockResolvedValue({
      features: [],
      decisions: {
        'org-admin.users.manage': { granted: false, visible: false, reason: 'not-granted' },
      },
    })
    const m = requireFeature(ds, 'org-admin.users.manage')
    const { res, state } = makeRes()
    const next = vi.fn()
    await m(makeReq(user), res, next)
    expect(state.statusCode).toBe(403)
    expect(next).not.toHaveBeenCalled()
  })

  it('requireFeature: next when granted is true even if not visible', async () => {
    mockResolve.mockResolvedValue({
      features: ['operational.facilities.manage'],
      decisions: {
        'operational.facilities.manage': {
          granted: true,
          visible: false,
          reason: 'no-operational-scope',
        },
      },
    })
    const m = requireFeature(ds, 'operational.facilities.manage')
    const { res } = makeRes()
    const next = vi.fn()
    await m(makeReq(user), res, next)
    expect(next).toHaveBeenCalled()
  })

  it('requireFeature: operators still need a real grant', async () => {
    mockResolve.mockResolvedValue({
      features: [],
      decisions: {
        'org-admin.users.manage': { granted: false, visible: false, reason: 'not-granted' },
      },
    })
    const operator = testPrincipal({
      userId: 9,
      orgId: 1,
      orgSlug: 'platform',
      isAdmin: true,
      roleKeys: ['platform_admin'],
      orgType: 0,
      homeOrgType: 0,
      homeIsAdmin: true,
    })
    const m = requireFeature(ds, 'org-admin.users.manage')
    const { res, state } = makeRes()
    const next = vi.fn()
    await m(makeReq(operator), res, next)
    expect(state.statusCode).toBe(403)
    expect(next).not.toHaveBeenCalled()
  })

  it('requireAnyFeature: next when any listed key is granted', async () => {
    mockResolve.mockResolvedValue({
      features: ['vcp.planner'],
      decisions: {
        'vcp.calculator': { granted: false, visible: false, reason: 'not-granted' },
        'vcp.planner': { granted: true, visible: true },
      },
    })
    const m = requireAnyFeature(ds, ['vcp.calculator', 'vcp.planner'])
    const { res } = makeRes()
    const next = vi.fn()
    await m(makeReq(user), res, next)
    expect(next).toHaveBeenCalled()
  })

  it('requireAnyFeature: 403 when neither vcp.calculator nor vcp.planner is granted', async () => {
    mockResolve.mockResolvedValue({
      features: [],
      decisions: {
        'vcp.calculator': { granted: false, visible: false, reason: 'not-granted' },
        'vcp.planner': { granted: false, visible: false, reason: 'not-granted' },
      },
    })
    const m = requireAnyFeature(ds, ['vcp.calculator', 'vcp.planner'])
    const { res, state } = makeRes()
    const next = vi.fn()
    await m(makeReq(user), res, next)
    expect(state.statusCode).toBe(403)
    expect(next).not.toHaveBeenCalled()
  })

  it('requireFeature(vcp.planner): 403 so refresh-from-actuals stays planner-only', async () => {
    mockResolve.mockResolvedValue({
      features: ['vcp.calculator'],
      decisions: {
        'vcp.calculator': { granted: true, visible: true },
        'vcp.planner': { granted: false, visible: false, reason: 'not-granted' },
      },
    })
    const m = requireFeature(ds, 'vcp.planner')
    const { res, state } = makeRes()
    const next = vi.fn()
    await m(makeReq(user), res, next)
    expect(state.statusCode).toBe(403)
    expect(next).not.toHaveBeenCalled()
  })
})

import type { Request, Response } from 'express'
import type { DataSource } from 'typeorm'
import { APP_KEYS, FEATURE_KEYS, ORG_TYPE_BY_KEY } from '@quiver/types'
import { describe, expect, it, vi } from 'vitest'
import { createMeController } from '../../controllers/meController'
import type { Principal } from '../../types/principal'

const platformType = ORG_TYPE_BY_KEY.get('platform')!.code

const mockGetAccess = vi.fn()

vi.mock('../../services/featureAccess/FeatureAccessResolver', () => ({
  FeatureAccessResolver: vi.fn().mockImplementation(() => ({
    getAccess: (...args: unknown[]) => mockGetAccess(...args),
    isAppEnabled: vi.fn(),
    isFeatureEnabled: vi.fn(),
  })),
}))

function makeRes(): { res: Response; bag: { body: unknown } } {
  const bag = { body: undefined as unknown }
  const res = {
    json(b: unknown) {
      bag.body = b
    },
  } as unknown as Response
  return { res, bag }
}

describe('createMeController.featureAccess', () => {
  it('returns apps and features from resolver', async () => {
    mockGetAccess.mockResolvedValue({
      apps: ['acquisitions', 'org-admin'],
      features: ['org-admin.users.manage'],
    })
    const c = createMeController({} as DataSource)
    const { res, bag } = makeRes()
    const p = {
      userId: 1,
      orgId: 1,
      orgSlug: 'practice',
      isAdmin: true,
      isProvider: false,
      roleKeys: ['practice_manager'] as const,
      orgType: 2,
      effectiveOrgId: 1,
      effectiveOrgSlug: 'practice',
      effectiveOrgType: 2,
      isCrossOrg: false,
      canAccessPhi: true,
    } satisfies Principal
    const req = { principal: p } as unknown as Request
    const next = vi.fn()
    await c.featureAccess(req, res, next)
    expect(bag.body).toEqual({
      apps: ['acquisitions', 'org-admin'],
      features: ['org-admin.users.manage'],
    })
  })

  it('returns full apps and features from resolver for platform admin', async () => {
    mockGetAccess.mockResolvedValue({
      apps: [...APP_KEYS],
      features: [...FEATURE_KEYS],
    })
    const c = createMeController({} as DataSource)
    const { res, bag } = makeRes()
    const p = {
      userId: 1,
      orgId: 1,
      orgSlug: 'platform',
      isAdmin: true,
      isProvider: false,
      roleKeys: ['platform_admin'] as const,
      orgType: platformType,
      effectiveOrgId: 1,
      effectiveOrgSlug: 'platform',
      effectiveOrgType: platformType,
      isCrossOrg: false,
      canAccessPhi: true,
    } satisfies Principal
    const req = { principal: p } as unknown as Request
    await c.featureAccess(req, res, vi.fn())
    expect(bag.body).toEqual({
      apps: [...APP_KEYS],
      features: [...FEATURE_KEYS],
    })
  })

  it('401 when principal missing', async () => {
    const c = createMeController({} as DataSource)
    let status = 0
    const res = {
      status(code: number) {
        status = code
        return this
      },
      type() {
        return this
      },
      json() {},
    } as unknown as Response
    await c.featureAccess({ principal: undefined } as unknown as Request, res, vi.fn())
    expect(status).toBe(401)
  })
})

import type { Response } from 'express'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ORG_TYPE_BY_KEY } from '@quiver/types'
import { testPrincipal } from '../../../__tests__/testPrincipal'
import type { OpsScopeOrg, OpsScopeResolution } from '../resolveOpsScope'

const resolveAccess = vi.fn()
const authorizedFinancialTree = vi.fn()

vi.mock('../../authz/CrossOrgAccessResolver', () => ({
  CrossOrgAccessResolver: vi.fn().mockImplementation(() => ({
    resolveAccess,
  })),
}))

vi.mock('../../vcp/vcpOrgRollupService', async () => {
  // eslint-disable-next-line @typescript-eslint/consistent-type-imports -- vitest importActual typing
  const actual = await vi.importActual<typeof import('../../vcp/vcpOrgRollupService')>(
    '../../vcp/vcpOrgRollupService',
  )
  return {
    ...actual,
    VcpOrgRollupService: vi.fn().mockImplementation(() => ({
      authorizedFinancialTree,
    })),
  }
})

vi.mock('../resolveOpsScope', () => ({
  resolveOpsScope: vi.fn(),
}))

import { resolveOpsScope } from '../resolveOpsScope'
import { resolveOpsWriteTarget } from '../opsScopeWriteTarget'

const networkType = ORG_TYPE_BY_KEY.get('network')!.code
const supportType = ORG_TYPE_BY_KEY.get('support_service')!.code
const aud = ORG_TYPE_BY_KEY.get('aud_practice')!.code

const ssSelf: OpsScopeOrg = {
  id: 5,
  slug: 'facilities',
  name: 'Facilities Co',
  type: supportType,
  ehrSystem: null,
  ehrPracticeId: null,
}
const net: OpsScopeOrg = {
  id: 1,
  slug: 'net',
  name: 'Network',
  type: networkType,
  ehrSystem: null,
  ehrPracticeId: null,
}
const practice: OpsScopeOrg = {
  id: 10,
  slug: 'clinic',
  name: 'Clinic',
  type: aud,
  ehrSystem: 1,
  ehrPracticeId: '1333',
}

function ssScope(overrides: Partial<OpsScopeResolution> = {}): OpsScopeResolution {
  return {
    self: ssSelf,
    practices: [practice],
    coverageNetworks: [net],
    scopeOrgIds: [5, 1, 10],
    canOwnNetworkScope: true,
    operationalScopeOrgCount: 1,
    ...overrides,
  }
}

function networkScope(): OpsScopeResolution {
  return {
    self: net,
    practices: [practice],
    coverageNetworks: [],
    scopeOrgIds: [1, 10],
    canOwnNetworkScope: true,
    operationalScopeOrgCount: 1,
  }
}

function practiceScope(): OpsScopeResolution {
  return {
    self: practice,
    practices: [],
    coverageNetworks: [],
    scopeOrgIds: [10],
    canOwnNetworkScope: false,
    operationalScopeOrgCount: 1,
  }
}

function emptyFinancialTree() {
  return {
    orgIds: [],
    orgSlugs: [],
    switchTargetIds: [],
    parentByPracticeId: new Map(),
    nodesByOrgId: new Map(),
    childIds: new Map(),
  }
}

function mockRes() {
  const res = {
    statusCode: 200,
    body: null as unknown,
    status(code: number) {
      this.statusCode = code
      return this
    },
    json(payload: unknown) {
      this.body = payload
      return this
    },
    type() {
      return this
    },
  }
  return res as unknown as Response & { statusCode: number; body: unknown }
}

describe('resolveOpsWriteTarget', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    ;(resolveOpsScope as ReturnType<typeof vi.fn>).mockResolvedValue(ssScope())
    authorizedFinancialTree.mockResolvedValue(emptyFinancialTree())
    resolveAccess.mockResolvedValue([
      {
        targetOrgId: 10,
        targetOrgSlug: 'clinic',
        accessLevel: 'full',
        relationshipContext: 2,
        canAccessPhi: true,
        stakeholderOnly: false,
      },
    ])
  })

  it('allows a Support Service admin with BA (restricted) to write a practice-owned row', async () => {
    resolveAccess.mockResolvedValue([
      {
        targetOrgId: 10,
        targetOrgSlug: 'clinic',
        accessLevel: 'restricted',
        relationshipContext: 2,
        canAccessPhi: true,
        stakeholderOnly: false,
      },
    ])
    const principal = testPrincipal({
      userId: 9,
      orgId: 5,
      orgSlug: 'facilities',
      isAdmin: true,
      orgType: supportType,
    })
    const res = mockRes()
    const target = await resolveOpsWriteTarget({} as never, principal, {
      ownerPracticeSlug: 'clinic',
      res,
    })
    expect(target).not.toBeNull()
    expect(target!.ownerOrgId).toBe(10)
    expect(target!.isPractice).toBe(true)
    expect(res.statusCode).toBe(200)
  })

  it('allows a Support Service non-admin (read) to write a practice-owned row', async () => {
    resolveAccess.mockResolvedValue([
      {
        targetOrgId: 10,
        targetOrgSlug: 'clinic',
        accessLevel: 'read',
        relationshipContext: 2,
        canAccessPhi: true,
        stakeholderOnly: false,
      },
    ])
    const principal = testPrincipal({
      userId: 9,
      orgId: 5,
      orgSlug: 'facilities',
      isAdmin: false,
      orgType: supportType,
    })
    const res = mockRes()
    const target = await resolveOpsWriteTarget({} as never, principal, {
      ownerPracticeSlug: 'clinic',
      res,
    })
    expect(target).not.toBeNull()
    expect(target!.ownerOrgId).toBe(10)
    expect(res.statusCode).toBe(200)
  })

  it('denies a Network non-admin writing a practice-owned row (still requires full)', async () => {
    ;(resolveOpsScope as ReturnType<typeof vi.fn>).mockResolvedValue(networkScope())
    resolveAccess.mockResolvedValue([
      {
        targetOrgId: 10,
        targetOrgSlug: 'clinic',
        accessLevel: 'read',
        relationshipContext: 0,
        canAccessPhi: true,
        stakeholderOnly: false,
      },
    ])
    const principal = testPrincipal({
      userId: 9,
      orgId: 1,
      orgSlug: 'net',
      isAdmin: false,
      orgType: networkType,
    })
    const res = mockRes()
    const db = {
      getRepository: () => ({
        findOne: async () => ({ id: 10, slug: 'clinic' }),
      }),
    }
    const target = await resolveOpsWriteTarget(db as never, principal, {
      ownerPracticeSlug: 'clinic',
      res,
    })
    expect(target).toBeNull()
    expect(res.statusCode).toBe(403)
    expect(res.body).toMatchObject({
      type: '/problems/cross-org-denied',
      status: 403,
      readable: true,
      slug: 'clinic',
    })
  })

  it('targets the single coverage Network for Support Service networkWide writes', async () => {
    resolveAccess.mockResolvedValue([
      {
        targetOrgId: 1,
        targetOrgSlug: 'net',
        accessLevel: 'restricted',
        relationshipContext: 2,
        canAccessPhi: true,
        stakeholderOnly: false,
      },
    ])
    const principal = testPrincipal({
      userId: 9,
      orgId: 5,
      orgSlug: 'facilities',
      isAdmin: true,
      orgType: supportType,
    })
    const res = mockRes()
    const target = await resolveOpsWriteTarget({} as never, principal, {
      networkWide: true,
      res,
    })
    expect(target).not.toBeNull()
    expect(target!.ownerOrgId).toBe(1)
    expect(target!.isPractice).toBe(false)
    expect(res.statusCode).toBe(200)
  })

  it('rejects networkWide when a Support Service covers multiple Networks', async () => {
    const netB: OpsScopeOrg = {
      id: 2,
      slug: 'net-b',
      name: 'Network B',
      type: networkType,
      ehrSystem: null,
      ehrPracticeId: null,
    }
    ;(resolveOpsScope as ReturnType<typeof vi.fn>).mockResolvedValue(
      ssScope({
        coverageNetworks: [net, netB],
        canOwnNetworkScope: false,
        scopeOrgIds: [5, 1, 2, 10],
      }),
    )
    const principal = testPrincipal({
      userId: 9,
      orgId: 5,
      orgSlug: 'facilities',
      isAdmin: true,
      orgType: supportType,
    })
    const res = mockRes()
    const target = await resolveOpsWriteTarget({} as never, principal, {
      networkWide: true,
      res,
    })
    expect(target).toBeNull()
    expect(res.statusCode).toBe(400)
    expect(resolveAccess).not.toHaveBeenCalled()
  })

  it('denies Support Service writes when the resolver returns no grant', async () => {
    resolveAccess.mockResolvedValue([])
    const principal = testPrincipal({
      userId: 9,
      orgId: 5,
      orgSlug: 'facilities',
      isAdmin: true,
      orgType: supportType,
    })
    const res = mockRes()
    const target = await resolveOpsWriteTarget({} as never, principal, {
      ownerPracticeSlug: 'clinic',
      res,
    })
    expect(target).toBeNull()
    expect(res.statusCode).toBe(403)
  })

  it('allows a network admin switched into a portfolio practice the grant does not list', async () => {
    ;(resolveOpsScope as ReturnType<typeof vi.fn>).mockResolvedValue(practiceScope())
    resolveAccess.mockResolvedValue([])
    authorizedFinancialTree.mockResolvedValue({
      ...emptyFinancialTree(),
      nodesByOrgId: new Map([
        [
          practice.id,
          {
            orgId: practice.id,
            canAccessPhi: true,
            stakeholderOnly: false,
            accessLevel: 'full',
            practiceGroupParentId: null,
          },
        ],
      ]),
    })
    const principal = testPrincipal({
      userId: 9,
      orgId: net.id,
      orgSlug: net.slug,
      effectiveOrgId: practice.id,
      effectiveOrgSlug: practice.slug,
      isCrossOrg: true,
      isAdmin: true,
      orgType: networkType,
    })
    const res = mockRes()
    const target = await resolveOpsWriteTarget({} as never, principal, { res })
    expect(target).not.toBeNull()
    expect(target!.ownerOrgId).toBe(practice.id)
    expect(res.statusCode).toBe(200)
  })

  it('denies a switched write when neither the grant nor the financial tree admits the org', async () => {
    resolveAccess.mockResolvedValue([])
    const principal = testPrincipal({
      userId: 9,
      orgId: net.id,
      orgSlug: net.slug,
      effectiveOrgId: practice.id,
      isCrossOrg: true,
      isAdmin: true,
      orgType: networkType,
    })
    const res = mockRes()
    const target = await resolveOpsWriteTarget({} as never, principal, { res })
    expect(target).toBeNull()
    expect(res.statusCode).toBe(403)
    expect(resolveOpsScope).not.toHaveBeenCalled()
  })

  it('denies a switched write on a stakeholder financial node even when the level is full', async () => {
    resolveAccess.mockResolvedValue([])
    authorizedFinancialTree.mockResolvedValue({
      ...emptyFinancialTree(),
      nodesByOrgId: new Map([
        [
          practice.id,
          {
            orgId: practice.id,
            canAccessPhi: true,
            stakeholderOnly: true,
            accessLevel: 'full',
            practiceGroupParentId: null,
          },
        ],
      ]),
    })
    const principal = testPrincipal({
      userId: 9,
      orgId: net.id,
      orgSlug: net.slug,
      effectiveOrgId: practice.id,
      isCrossOrg: true,
      isAdmin: true,
      orgType: networkType,
    })
    const res = mockRes()
    const target = await resolveOpsWriteTarget({} as never, principal, { res })
    expect(target).toBeNull()
    expect(res.statusCode).toBe(403)
  })

  it('refuses a write after a switch into a stakeholder-reached org', async () => {
    const principal = testPrincipal({
      userId: 4,
      orgId: 1,
      effectiveOrgId: 10,
      isCrossOrg: true,
      stakeholderEntry: true,
      isAdmin: true,
      orgType: networkType,
    })
    const res = mockRes()
    const target = await resolveOpsWriteTarget({} as never, principal, { res })
    expect(target).toBeNull()
    expect(res.statusCode).toBe(403)
    expect(resolveOpsScope).not.toHaveBeenCalled()
  })
})

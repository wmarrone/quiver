import type { Request, Response } from 'express'
import type { DataSource } from 'typeorm'
import { describe, expect, it, vi } from 'vitest'
import { ORG_TYPE_BY_KEY } from '@quiver/types'
import { createOrgFeatureAccessController } from '../../controllers/orgFeatureAccessController'
import { Org } from '../../entities/Org'
import { OrgFeatureGrant } from '../../entities/OrgFeatureGrant'
import { OrgRelationship } from '../../entities/OrgRelationship'
import { FeatureDefault } from '../../entities/FeatureDefault'
import { SUPPORT_SERVICE_CLINICAL_REQUIRES_BA_MESSAGE } from '../../services/featureAccess/supportServiceClinicalBa'
import type { Principal } from '../../types/principal'
import { testPrincipal } from '../testPrincipal'

const supportType = ORG_TYPE_BY_KEY.get('support_service')!.code

function makeReq(
  audit: { log: ReturnType<typeof vi.fn> },
  principal: Principal,
  slug = 'acme',
  body?: unknown,
): Request {
  return { params: { slug }, audit, principal, body } as unknown as Request
}

function makeRes(): Response {
  return {
    status: vi.fn().mockReturnThis(),
    send: vi.fn().mockReturnThis(),
    type: vi.fn().mockReturnThis(),
    json: vi.fn().mockReturnThis(),
  } as unknown as Response
}

const platformPrincipal = testPrincipal({
  userId: 1,
  orgId: 1,
  orgSlug: 'platform',
  isAdmin: true,
  isProvider: false,
  roleKeys: ['platform_admin'],
  orgType: 0,
  effectiveOrgId: 1,
  effectiveOrgSlug: 'platform',
  effectiveOrgType: 0,
  isCrossOrg: false,
  canAccessPhi: true,
  homeOrgType: 0,
  homeIsAdmin: true,
})

function problemDetail(res: Response): string | undefined {
  const json = res.json as ReturnType<typeof vi.fn>
  return (json.mock.calls[0]?.[0] as { detail?: string } | undefined)?.detail
}

function mockPutOverridesDs(opts: {
  org: { id: number; slug: string; type: number } | null
  edges?: Array<{ id: number; isHipaaBa: boolean; targetOrgId?: number }>
  allowEdgeLoad?: boolean
}): { ds: DataSource; transaction: ReturnType<typeof vi.fn> } {
  const edges = (opts.edges ?? []).map((e) => ({
    ...e,
    targetOrgId: e.targetOrgId ?? e.id,
  }))
  const transaction = vi.fn(async (fn: (em: unknown) => Promise<unknown>) => {
    const em = {
      getRepository: (entity: unknown) => {
        if (entity === OrgFeatureGrant) {
          return {
            find: vi.fn().mockResolvedValue([]),
            insert: vi.fn().mockResolvedValue(undefined),
          }
        }
        if (entity === FeatureDefault) {
          return { find: vi.fn().mockResolvedValue([]) }
        }
        throw new Error(`unexpected em.getRepository: ${String(entity)}`)
      },
      delete: vi.fn().mockResolvedValue({ affected: 0, raw: [] }),
      insert: vi.fn().mockResolvedValue(undefined),
    }
    return fn(em)
  })
  const ds = {
    getRepository: (entity: unknown) => {
      if (entity === Org) {
        return {
          findOne: vi.fn().mockResolvedValue(opts.org),
          find: vi.fn().mockResolvedValue(edges.map((e) => ({ id: e.targetOrgId }))),
        }
      }
      if (entity === OrgRelationship) {
        if (opts.allowEdgeLoad === false) {
          throw new Error('should not load support_service edges')
        }
        return { find: vi.fn().mockResolvedValue(edges) }
      }
      throw new Error(`unexpected getRepository: ${String(entity)}`)
    },
    transaction,
  } as unknown as DataSource
  return { ds, transaction }
}

const clinicalOverrides = {
  featureOverrides: [
    {
      roleKey: 'org_admin' as const,
      featureKey: 'cdr.clinical-review.read' as const,
      enabled: true,
    },
  ],
}

const operationalOverrides = {
  featureOverrides: [
    {
      roleKey: 'org_admin' as const,
      featureKey: 'operational.facilities.manage' as const,
      enabled: true,
    },
  ],
}

describe('createOrgFeatureAccessController.deleteOverrides', () => {
  const principal = platformPrincipal

  it('audit details include reset-to-template mode, orgSlug, and prior grant count', async () => {
    const auditLog = vi.fn().mockResolvedValue(undefined)
    const dataSource = {
      getRepository: (entity: unknown) => {
        if (entity === Org) {
          return {
            findOne: vi.fn().mockResolvedValue({ id: 42, slug: 'acme', type: supportType }),
          }
        }
        throw new Error(`unexpected getRepository: ${String(entity)}`)
      },
      transaction: async (fn: (em: unknown) => Promise<unknown>) => {
        const em = {
          getRepository: (entity: unknown) => {
            if (entity === OrgFeatureGrant) {
              return {
                count: vi.fn().mockResolvedValue(2),
                insert: vi.fn().mockResolvedValue(undefined),
              }
            }
            if (entity === FeatureDefault) {
              return { find: vi.fn().mockResolvedValue([]) }
            }
            throw new Error(`unexpected em.getRepository: ${String(entity)}`)
          },
          delete: vi.fn().mockResolvedValue({ affected: 1, raw: [] }),
        }
        return fn(em)
      },
    } as unknown as DataSource

    const c = createOrgFeatureAccessController(dataSource)
    const req = makeReq({ log: auditLog }, principal)
    const res = makeRes()
    await c.deleteOverrides(req, res, vi.fn())

    expect(auditLog).toHaveBeenCalledTimes(1)
    const payload = auditLog.mock.calls[0]![0] as {
      action: string
      details: {
        mode: string
        orgSlug: string
        priorFeatureOverrideCount: number
      }
    }
    expect(payload.action).toBe('FEATURE_OVERRIDE_UPDATED')
    expect(payload.details.mode).toBe('reset-to-template')
    expect(payload.details.orgSlug).toBe('acme')
    expect(payload.details.priorFeatureOverrideCount).toBe(2)
  })
})

describe('createOrgFeatureAccessController.putOverrides', () => {
  const ssOrg = { id: 42, slug: 'acme', type: supportType }

  it('SS + clinical enabled + no edges → 400, persist nothing', async () => {
    const { ds, transaction } = mockPutOverridesDs({ org: ssOrg, edges: [] })
    const c = createOrgFeatureAccessController(ds)
    const auditLog = vi.fn()
    const res = makeRes()
    await c.putOverrides(
      makeReq({ log: auditLog }, platformPrincipal, 'acme', clinicalOverrides),
      res,
      vi.fn(),
    )
    expect(res.status).toHaveBeenCalledWith(400)
    expect(problemDetail(res)).toBe(SUPPORT_SERVICE_CLINICAL_REQUIRES_BA_MESSAGE)
    expect(transaction).not.toHaveBeenCalled()
    expect(auditLog).not.toHaveBeenCalled()
  })

  it('SS + clinical + only non-BA edge → 400, persist nothing', async () => {
    const { ds, transaction } = mockPutOverridesDs({
      org: ssOrg,
      edges: [{ id: 1, isHipaaBa: false }],
    })
    const c = createOrgFeatureAccessController(ds)
    const auditLog = vi.fn()
    const res = makeRes()
    await c.putOverrides(
      makeReq({ log: auditLog }, platformPrincipal, 'acme', clinicalOverrides),
      res,
      vi.fn(),
    )
    expect(res.status).toHaveBeenCalledWith(400)
    expect(problemDetail(res)).toBe(SUPPORT_SERVICE_CLINICAL_REQUIRES_BA_MESSAGE)
    expect(transaction).not.toHaveBeenCalled()
  })

  it('SS + clinical + mixed BA and non-BA → 400, persist nothing', async () => {
    const { ds, transaction } = mockPutOverridesDs({
      org: ssOrg,
      edges: [
        { id: 1, isHipaaBa: true },
        { id: 2, isHipaaBa: false },
      ],
    })
    const c = createOrgFeatureAccessController(ds)
    const auditLog = vi.fn()
    const res = makeRes()
    await c.putOverrides(
      makeReq({ log: auditLog }, platformPrincipal, 'acme', clinicalOverrides),
      res,
      vi.fn(),
    )
    expect(res.status).toHaveBeenCalledWith(400)
    expect(problemDetail(res)).toBe(SUPPORT_SERVICE_CLINICAL_REQUIRES_BA_MESSAGE)
    expect(transaction).not.toHaveBeenCalled()
  })

  it('SS + clinical + all edges BA → 204', async () => {
    const { ds, transaction } = mockPutOverridesDs({
      org: ssOrg,
      edges: [
        { id: 1, isHipaaBa: true },
        { id: 2, isHipaaBa: true },
      ],
    })
    const c = createOrgFeatureAccessController(ds)
    const auditLog = vi.fn().mockResolvedValue(undefined)
    const res = makeRes()
    await c.putOverrides(
      makeReq({ log: auditLog }, platformPrincipal, 'acme', clinicalOverrides),
      res,
      vi.fn(),
    )
    expect(res.status).toHaveBeenCalledWith(204)
    expect(transaction).toHaveBeenCalledTimes(1)
    expect(auditLog).toHaveBeenCalledTimes(1)
  })

  it('SS + operational only + no BA → 204', async () => {
    const { ds, transaction } = mockPutOverridesDs({
      org: ssOrg,
      allowEdgeLoad: false,
    })
    const c = createOrgFeatureAccessController(ds)
    const auditLog = vi.fn().mockResolvedValue(undefined)
    const res = makeRes()
    await c.putOverrides(
      makeReq({ log: auditLog }, platformPrincipal, 'acme', operationalOverrides),
      res,
      vi.fn(),
    )
    expect(res.status).toHaveBeenCalledWith(204)
    expect(transaction).toHaveBeenCalledTimes(1)
  })

  it('QVR-261-AC6: rejects org_admin/org_user rows on a practice group with 400 Invalid role key', async () => {
    const pgOrg = { id: 77, slug: 'pgorg', type: 1, isPracticeGroup: true }
    const { ds, transaction } = mockPutOverridesDs({
      org: pgOrg as { id: number; slug: string; type: number },
    })
    const c = createOrgFeatureAccessController(ds)
    const auditLog = vi.fn()
    const res = makeRes()
    await c.putOverrides(
      makeReq({ log: auditLog }, platformPrincipal, 'pgorg', {
        featureOverrides: [{ roleKey: 'org_admin', featureKey: 'vcp.calculator', enabled: true }],
      }),
      res,
      vi.fn(),
    )
    expect(res.status).toHaveBeenCalledWith(400)
    expect(problemDetail(res)).toBe('Grant rows must match the organization’s role columns.')
    expect(transaction).not.toHaveBeenCalled()
    expect(auditLog).not.toHaveBeenCalled()
  })

  it('QVR-261-AC6: rejects practice_provider rows on a regular Network with 400 Invalid role key', async () => {
    const netOrg = { id: 78, slug: 'netorg', type: 1, isPracticeGroup: false }
    const { ds, transaction } = mockPutOverridesDs({
      org: netOrg as { id: number; slug: string; type: number },
    })
    const c = createOrgFeatureAccessController(ds)
    const auditLog = vi.fn()
    const res = makeRes()
    await c.putOverrides(
      makeReq({ log: auditLog }, platformPrincipal, 'netorg', {
        featureOverrides: [
          { roleKey: 'practice_provider', featureKey: 'vcp.calculator', enabled: true },
        ],
      }),
      res,
      vi.fn(),
    )
    expect(res.status).toHaveBeenCalledWith(400)
    expect(problemDetail(res)).toBe('Grant rows must match the organization’s role columns.')
    expect(transaction).not.toHaveBeenCalled()
  })
})

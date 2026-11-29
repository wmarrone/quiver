import type { Request, Response } from 'express'
import type { DataSource } from 'typeorm'
import { describe, expect, it, vi } from 'vitest'
import { ORG_TYPE_BY_KEY } from '@quiver/types'
import { createFeatureAccessInternalController } from '../../controllers/featureAccessInternalController'
import { FeatureDefault } from '../../entities/FeatureDefault'
import { SUPPORT_SERVICE_CLINICAL_REQUIRES_BA_MESSAGE } from '../../services/featureAccess/supportServiceClinicalBa'
import type { Principal } from '../../types/principal'
import { testPrincipal } from '../testPrincipal'

const supportType = ORG_TYPE_BY_KEY.get('support_service')!.code

function makeReq(
  body: unknown,
  audit: { log: ReturnType<typeof vi.fn> },
  principal: Principal,
): Request {
  return { body, audit, principal } as unknown as Request
}

function makeRes(): Response {
  return {
    status: vi.fn().mockReturnThis(),
    send: vi.fn().mockReturnThis(),
    type: vi.fn().mockReturnThis(),
    json: vi.fn().mockReturnThis(),
  } as unknown as Response
}

function mockDataSourceForPutDefaults(opts: {
  beforeFeat: Array<{ orgType: number; roleKey: string; featureKey: string; enabled: boolean }>
}): DataSource {
  return {
    transaction: async (fn: (em: unknown) => Promise<unknown>) => {
      const em = {
        getRepository: (cls: unknown) => {
          if (cls === FeatureDefault) {
            return {
              find: async () => opts.beforeFeat.map((r, i) => ({ ...r, id: i + 1 })),
              insert: vi.fn().mockResolvedValue(undefined),
            }
          }
          throw new Error(`unexpected entity ${String(cls)}`)
        },
        createQueryBuilder: () => ({
          delete: () => ({
            from: () => ({
              execute: vi.fn().mockResolvedValue(undefined),
            }),
          }),
        }),
      }
      return fn(em)
    },
  } as unknown as DataSource
}

function mockDataSourceForDeleteDefaults(opts: {
  beforeFeat: Array<{ orgType: number; roleKey: string; featureKey: string; enabled: boolean }>
}): DataSource {
  return {
    transaction: async (fn: (em: unknown) => Promise<unknown>) => {
      const em = {
        getRepository: (cls: unknown) => {
          if (cls === FeatureDefault) {
            return {
              find: async () => opts.beforeFeat.map((r, i) => ({ ...r, id: i + 1 })),
            }
          }
          throw new Error(`unexpected entity ${String(cls)}`)
        },
        createQueryBuilder: () => ({
          delete: () => ({
            from: () => ({
              execute: vi.fn().mockResolvedValue(undefined),
            }),
          }),
        }),
      }
      return fn(em)
    },
  } as unknown as DataSource
}

describe('createFeatureAccessInternalController', () => {
  const principal = testPrincipal({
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

  it('putDefaults: audit details include mode replace and featureChanges diff', async () => {
    const auditLog = vi.fn().mockResolvedValue(undefined)
    const ds = mockDataSourceForPutDefaults({
      beforeFeat: [
        { orgType: 1, roleKey: 'org_admin', featureKey: 'vcp.calculator', enabled: true },
      ],
    })
    const c = createFeatureAccessInternalController(ds)
    const body = {
      featureDefaults: [
        { orgType: 1, roleKey: 'org_admin', featureKey: 'vcp.calculator', enabled: false },
        { orgType: 1, roleKey: 'org_user', featureKey: 'vcp.calculator', enabled: true },
      ],
    }
    const req = makeReq(body, { log: auditLog }, principal)
    const res = makeRes()
    await c.putDefaults(req, res, vi.fn())
    expect(auditLog).toHaveBeenCalledTimes(1)
    const payload = auditLog.mock.calls[0]![0] as {
      action: string
      details: {
        mode: string
        featureChanges: { added: unknown[]; changed: unknown[]; removed: unknown[] }
      }
    }
    expect(payload.action).toBe('FEATURE_DEFAULT_UPDATED')
    expect(payload.details.mode).toBe('replace')
    expect(payload.details.featureChanges.changed.length).toBe(1)
    expect(payload.details.featureChanges.added.length).toBe(1)
    expect(payload.details.featureChanges.removed.length).toBe(0)
  })

  it('deleteDefaults: audit details include cleared mode and prior feature count', async () => {
    const auditLog = vi.fn().mockResolvedValue(undefined)
    const ds = mockDataSourceForDeleteDefaults({
      beforeFeat: [
        {
          orgType: 0,
          roleKey: 'platform_admin',
          featureKey: 'vcp.calculator',
          enabled: true,
        },
      ],
    })
    const c = createFeatureAccessInternalController(ds)
    const req = makeReq(undefined, { log: auditLog }, principal)
    const res = makeRes()
    await c.deleteDefaults(req, res, vi.fn())
    expect(auditLog).toHaveBeenCalledTimes(1)
    const payload = auditLog.mock.calls[0]![0] as {
      action: string
      details: {
        mode: string
        priorFeatureDefaultCount: number
      }
    }
    expect(payload.action).toBe('FEATURE_DEFAULT_UPDATED')
    expect(payload.details.mode).toBe('cleared')
    expect(payload.details.priorFeatureDefaultCount).toBe(1)
  })

  it('putDefaults: clinical enabled for support_service org type → 400, persist nothing', async () => {
    const transaction = vi.fn()
    const ds = { transaction } as unknown as DataSource
    const c = createFeatureAccessInternalController(ds)
    const auditLog = vi.fn()
    const res = makeRes()
    await c.putDefaults(
      makeReq(
        {
          featureDefaults: [
            {
              orgType: supportType,
              roleKey: 'org_admin',
              featureKey: 'cdr.clinical-review.read',
              enabled: true,
            },
          ],
        },
        { log: auditLog },
        principal,
      ),
      res,
      vi.fn(),
    )
    expect(res.status).toHaveBeenCalledWith(400)
    const json = res.json as ReturnType<typeof vi.fn>
    expect((json.mock.calls[0]?.[0] as { detail?: string }).detail).toBe(
      SUPPORT_SERVICE_CLINICAL_REQUIRES_BA_MESSAGE,
    )
    expect(transaction).not.toHaveBeenCalled()
    expect(auditLog).not.toHaveBeenCalled()
  })

  it('QVR-261-AC7: putDefaults preserves both regular Network (org_*) and Practice group (practice_*) rows under orgType 1', async () => {
    const inserted: unknown[][] = []
    const ds = {
      transaction: async (fn: (em: unknown) => Promise<unknown>) => {
        const em = {
          getRepository: (cls: unknown) => {
            if (cls === FeatureDefault) {
              return {
                find: async () => [
                  {
                    id: 1,
                    orgType: 1,
                    roleKey: 'org_admin',
                    featureKey: 'vcp.calculator',
                    enabled: true,
                  },
                  {
                    id: 2,
                    orgType: 1,
                    roleKey: 'practice_provider',
                    featureKey: 'operational.facilities.manage',
                    enabled: false,
                  },
                ],
                insert: vi.fn(async (rows: unknown[]) => {
                  inserted.push(rows)
                }),
              }
            }
            throw new Error(`unexpected entity ${String(cls)}`)
          },
          createQueryBuilder: () => ({
            delete: () => ({
              from: () => ({
                execute: vi.fn().mockResolvedValue(undefined),
              }),
            }),
          }),
        }
        return fn(em)
      },
    } as unknown as DataSource

    const c = createFeatureAccessInternalController(ds)
    const auditLog = vi.fn().mockResolvedValue(undefined)
    const res = makeRes()
    await c.putDefaults(
      makeReq(
        {
          featureDefaults: [
            { orgType: 1, roleKey: 'org_admin', featureKey: 'vcp.calculator', enabled: true },
            { orgType: 1, roleKey: 'org_user', featureKey: 'vcp.calculator', enabled: true },
            {
              orgType: 1,
              roleKey: 'practice_manager',
              featureKey: 'vcp.calculator',
              enabled: true,
            },
            {
              orgType: 1,
              roleKey: 'practice_provider',
              featureKey: 'operational.facilities.manage',
              enabled: true,
            },
            { orgType: 1, roleKey: 'practice_pcc', featureKey: 'vcp.calculator', enabled: true },
          ],
        },
        { log: auditLog },
        principal,
      ),
      res,
      vi.fn(),
    )
    expect(res.status).toHaveBeenCalledWith(204)
    expect(inserted).toHaveLength(1)
    expect(inserted[0]).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          orgType: 1,
          roleKey: 'org_admin',
          featureKey: 'vcp.calculator',
          enabled: true,
        }),
        expect.objectContaining({
          orgType: 1,
          roleKey: 'org_user',
          featureKey: 'vcp.calculator',
          enabled: true,
        }),
        expect.objectContaining({
          orgType: 1,
          roleKey: 'practice_manager',
          featureKey: 'vcp.calculator',
          enabled: true,
        }),
        expect.objectContaining({
          orgType: 1,
          roleKey: 'practice_provider',
          featureKey: 'operational.facilities.manage',
          enabled: true,
        }),
        expect.objectContaining({
          orgType: 1,
          roleKey: 'practice_pcc',
          featureKey: 'vcp.calculator',
          enabled: true,
        }),
      ]),
    )
  })
})

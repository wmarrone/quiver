import type { Request, Response } from 'express'
import type { DataSource } from 'typeorm'
import { describe, expect, it, vi } from 'vitest'
import { createFeatureAccessInternalController } from '../../controllers/featureAccessInternalController'
import { AppDefault } from '../../entities/AppDefault'
import { FeatureDefault } from '../../entities/FeatureDefault'
import type { Principal } from '../../types/principal'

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
  } as unknown as Response
}

function mockDataSourceForPutDefaults(opts: {
  beforeApp: Array<{ orgType: number; roleKey: string; appKey: string; enabled: boolean }>
  beforeFeat: Array<{ orgType: number; roleKey: string; featureKey: string; enabled: boolean }>
}): DataSource {
  return {
    transaction: async (fn: (em: unknown) => Promise<unknown>) => {
      const em = {
        getRepository: (cls: unknown) => {
          if (cls === AppDefault) {
            return {
              find: async () => opts.beforeApp.map((r, i) => ({ ...r, id: i + 1 })),
              insert: vi.fn().mockResolvedValue(undefined),
            }
          }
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
  beforeApp: Array<{ orgType: number; roleKey: string; appKey: string; enabled: boolean }>
  beforeFeat: Array<{ orgType: number; roleKey: string; featureKey: string; enabled: boolean }>
}): DataSource {
  return {
    transaction: async (fn: (em: unknown) => Promise<unknown>) => {
      const em = {
        getRepository: (cls: unknown) => {
          if (cls === AppDefault) {
            return {
              find: async () => opts.beforeApp.map((r, i) => ({ ...r, id: i + 1 })),
            }
          }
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
  const principal: Principal = {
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
  }

  it('putDefaults: audit details include mode replace and appChanges diff', async () => {
    const auditLog = vi.fn().mockResolvedValue(undefined)
    const ds = mockDataSourceForPutDefaults({
      beforeApp: [{ orgType: 1, roleKey: 'org_admin', appKey: 'acquisitions', enabled: true }],
      beforeFeat: [],
    })
    const c = createFeatureAccessInternalController(ds)
    const body = {
      appDefaults: [
        { orgType: 1, roleKey: 'org_admin', appKey: 'acquisitions', enabled: false },
        { orgType: 1, roleKey: 'org_user', appKey: 'acquisitions', enabled: true },
      ],
      featureDefaults: [],
    }
    const req = makeReq(body, { log: auditLog }, principal)
    const res = makeRes()
    await c.putDefaults(req, res, vi.fn())
    expect(auditLog).toHaveBeenCalledTimes(1)
    const payload = auditLog.mock.calls[0]![0] as {
      action: string
      details: {
        mode: string
        appChanges: { added: unknown[]; changed: unknown[]; removed: unknown[] }
        featureChanges: { added: unknown[]; changed: unknown[]; removed: unknown[] }
      }
    }
    expect(payload.action).toBe('FEATURE_DEFAULT_UPDATED')
    expect(payload.details.mode).toBe('replace')
    expect(payload.details.appChanges.changed.length).toBe(1)
    expect(payload.details.appChanges.added.length).toBe(1)
    expect(payload.details.appChanges.removed.length).toBe(0)
    expect(payload.details.featureChanges.added).toEqual([])
  })

  it('deleteDefaults: audit details include cleared mode and prior counts', async () => {
    const auditLog = vi.fn().mockResolvedValue(undefined)
    const ds = mockDataSourceForDeleteDefaults({
      beforeApp: [{ orgType: 0, roleKey: 'platform_admin', appKey: 'acquisitions', enabled: true }],
      beforeFeat: [
        {
          orgType: 0,
          roleKey: 'platform_admin',
          featureKey: 'acquisitions.summary',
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
        priorAppDefaultCount: number
        priorFeatureDefaultCount: number
      }
    }
    expect(payload.action).toBe('FEATURE_DEFAULT_UPDATED')
    expect(payload.details.mode).toBe('cleared')
    expect(payload.details.priorAppDefaultCount).toBe(1)
    expect(payload.details.priorFeatureDefaultCount).toBe(1)
  })
})

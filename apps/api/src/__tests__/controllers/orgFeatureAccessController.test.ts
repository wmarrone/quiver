import type { Request, Response } from 'express'
import type { DataSource } from 'typeorm'
import { describe, expect, it, vi } from 'vitest'
import { createOrgFeatureAccessController } from '../../controllers/orgFeatureAccessController'
import { Org } from '../../entities/Org'
import { OrgAppOverride } from '../../entities/OrgAppOverride'
import { OrgFeatureOverride } from '../../entities/OrgFeatureOverride'
import type { Principal } from '../../types/principal'

function makeReq(
  audit: { log: ReturnType<typeof vi.fn> },
  principal: Principal,
  slug = 'acme',
): Request {
  return { params: { slug }, audit, principal } as unknown as Request
}

function makeRes(): Response {
  return {
    status: vi.fn().mockReturnThis(),
    send: vi.fn().mockReturnThis(),
  } as unknown as Response
}

describe('createOrgFeatureAccessController.deleteOverrides', () => {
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

  it('audit details include cleared mode, orgSlug, and prior override counts', async () => {
    const auditLog = vi.fn().mockResolvedValue(undefined)
    const dataSource = {
      getRepository: (entity: unknown) => {
        if (entity === Org) {
          return {
            findOne: vi.fn().mockResolvedValue({ id: 42, slug: 'acme' }),
          }
        }
        throw new Error(`unexpected getRepository: ${String(entity)}`)
      },
      transaction: async (fn: (em: unknown) => Promise<unknown>) => {
        const em = {
          getRepository: (entity: unknown) => {
            if (entity === OrgAppOverride) {
              return { count: vi.fn().mockResolvedValue(3) }
            }
            if (entity === OrgFeatureOverride) {
              return { count: vi.fn().mockResolvedValue(2) }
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
        priorAppOverrideCount: number
        priorFeatureOverrideCount: number
      }
    }
    expect(payload.action).toBe('FEATURE_OVERRIDE_UPDATED')
    expect(payload.details.mode).toBe('cleared')
    expect(payload.details.orgSlug).toBe('acme')
    expect(payload.details.priorAppOverrideCount).toBe(3)
    expect(payload.details.priorFeatureOverrideCount).toBe(2)
  })
})

import type { Request, Response } from 'express'
import { describe, expect, it } from 'vitest'
import { requireAdmin, requirePlatformAdmin } from '../../services/authz/withinOrg'
import type { AuditLogWriter } from '../../services/audit/AuditLogWriter'
import { PROBLEM_TYPES } from '../../middleware/problemJson'
import { roleKeysForUser } from '@quiver/types'
import type { Principal } from '../../types/principal'

function baseP(p: Partial<Principal>): Principal {
  const orgType = p.orgType ?? 2
  const isAdmin = p.isAdmin ?? false
  const isProvider = p.isProvider ?? false
  const roleKeys = p.roleKeys ?? roleKeysForUser(orgType, isAdmin, isProvider)
  return {
    userId: p.userId ?? 1,
    orgId: p.orgId ?? 1,
    orgSlug: p.orgSlug ?? 'a',
    isAdmin,
    isProvider,
    roleKeys,
    orgType,
    effectiveOrgId: p.effectiveOrgId ?? 1,
    effectiveOrgSlug: p.effectiveOrgSlug ?? 'a',
    effectiveOrgType: p.effectiveOrgType ?? orgType,
    isCrossOrg: p.isCrossOrg ?? false,
    canAccessPhi: p.canAccessPhi ?? true,
  }
}

describe('withinOrg', () => {
  it('requireAdmin: 403 + audit when not admin', async () => {
    const m = requireAdmin()
    const auditCalls: unknown[] = []
    const p = baseP({ isAdmin: false })
    const req = {
      principal: p,
      audit: {
        log: async (e: unknown) => auditCalls.push(e),
      } as unknown as AuditLogWriter,
    } as unknown as Request
    const out: { code?: number; body?: { type: string } } = {}
    const res = {
      status: (c: number) => {
        out.code = c
        return res
      },
      type: () => res,
      json: (b: { type: string }) => {
        out.body = b
        return res
      },
    } as unknown as Response
    await m(req, res, () => {})
    expect(out.code).toBe(403)
    expect(out.body?.type).toBe(PROBLEM_TYPES.forbidden)
    expect((auditCalls[0] as { action: string })?.action).toBe('AUTHZ_FORBIDDEN')
  })

  it('requirePlatformAdmin: 403 + ACCESS_DENIED when not platform admin', async () => {
    const m = requirePlatformAdmin()
    const auditCalls: unknown[] = []
    const p = baseP({ isAdmin: true, orgType: 2 })
    const req = {
      principal: p,
      audit: {
        log: async (e: unknown) => auditCalls.push(e),
      } as unknown as AuditLogWriter,
    } as unknown as Request
    const out: { code?: number; body?: { type: string } } = {}
    const res = {
      status: (c: number) => {
        out.code = c
        return res
      },
      type: () => res,
      json: (b: { type: string }) => {
        out.body = b
        return res
      },
    } as unknown as Response
    await m(req, res, () => {})
    expect(out.code).toBe(403)
    expect(out.body?.type).toBe(PROBLEM_TYPES.forbidden)
    expect((auditCalls[0] as { action: string })?.action).toBe('ACCESS_DENIED')
  })
})

import type { Request, Response } from 'express'
import { describe, expect, it } from 'vitest'
import { requireAdmin } from '../../services/authz/withinOrg'
import type { AuditLogWriter } from '../../services/audit/AuditLogWriter'
import { PROBLEM_TYPES } from '../../middleware/problemJson'
import type { Principal } from '../../types/principal'
import { testPrincipal } from '../testPrincipal'

function baseP(p: Partial<Principal>): Principal {
  return testPrincipal({ userId: 1, orgId: 1, orgSlug: 'a', ...p })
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
})

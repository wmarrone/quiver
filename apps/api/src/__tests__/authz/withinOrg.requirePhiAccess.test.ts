import express from 'express'
import { describe, expect, it } from 'vitest'
import request from 'supertest'
import type { AuditLogWriter } from '../../services/audit/AuditLogWriter'
import { roleKeysForUser } from '@quiver/types'
import type { Principal } from '../../types/principal'
import { requirePhiAccess } from '../../services/authz/withinOrg'
import { PROBLEM_TYPES } from '../../middleware/problemJson'

function makePrincipal(overrides: Partial<Principal>): Principal {
  const orgType = overrides.orgType ?? 2
  const isAdmin = overrides.isAdmin ?? true
  const isProvider = overrides.isProvider ?? false
  const roleKeys = overrides.roleKeys ?? roleKeysForUser(orgType, isAdmin, isProvider)
  return {
    userId: overrides.userId ?? 1,
    orgId: overrides.orgId ?? 1,
    orgSlug: overrides.orgSlug ?? 'a',
    isAdmin,
    isProvider,
    roleKeys,
    orgType,
    effectiveOrgId: overrides.effectiveOrgId ?? 1,
    effectiveOrgSlug: overrides.effectiveOrgSlug ?? 'a',
    effectiveOrgType: overrides.effectiveOrgType ?? orgType,
    isCrossOrg: overrides.isCrossOrg ?? false,
    canAccessPhi: overrides.canAccessPhi ?? true,
  }
}

describe('requirePhiAccess', () => {
  function mountApp(p: Principal | undefined, auditLog: unknown[]) {
    const app = express()
    app.use((req, _res, next) => {
      if (p != null) {
        const r = req as express.Request & { principal?: Principal }
        r.principal = p
        r.audit = {
          log: async (e: unknown) => {
            auditLog.push(e)
          },
        } as unknown as AuditLogWriter
      }
      next()
    })
    app.get('/x', requirePhiAccess(), (_req, res) => {
      res.sendStatus(200)
    })
    return app
  }

  it('allows next when canAccessPhi is true', async () => {
    const app = mountApp(makePrincipal({ canAccessPhi: true }), [])
    const res = await request(app).get('/x')
    expect(res.status).toBe(200)
  })

  it('returns 403 when canAccessPhi is false', async () => {
    const logs: unknown[] = []
    const app = mountApp(makePrincipal({ canAccessPhi: false }), logs)
    const res = await request(app).get('/x')
    expect(res.status).toBe(403)
    expect(res.type).toMatch(/json/)
    expect((res.body as { type?: string }).type).toBe(PROBLEM_TYPES.phiRestrictedContext)
    expect((logs[0] as { action: string })?.action).toBe('PHI_ACCESS_DENIED')
  })

  it('401 when no principal', async () => {
    const app = mountApp(undefined, [])
    const res = await request(app).get('/x')
    expect(res.status).toBe(401)
  })
})

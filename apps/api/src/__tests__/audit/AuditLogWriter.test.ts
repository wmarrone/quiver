import { describe, expect, it } from 'vitest'
import { AuditLog } from '../../entities/AuditLog'
import {
  AuditLogWriter,
  redactDetails,
  appendAuditEvent,
} from '../../services/audit/AuditLogWriter'
import { appendOnlyAuditLogGuards } from '../../repositories/auditLogRepository'
import type { Request } from 'express'
import type { DataSource } from 'typeorm'
import type { Principal } from '../../types/principal'
import { testPrincipal } from '../testPrincipal'

describe('redactDetails', () => {
  it('strips known sensitive field names (password, token, secret, *_secret)', () => {
    const r = redactDetails({
      email: 'a@b.c',
      password: 'p',
      token: 't',
      my_secret: 'c',
    })
    expect(r.email).toBe('a@b.c')
    expect(r.password).toBe('[REDACTED]')
    expect(r.token).toBe('[REDACTED]')
    expect((r as { my_secret: string }).my_secret).toBe('[REDACTED]')
  })
})

describe('appendOnlyAuditLogGuards', () => {
  it('rejects update/delete', () => {
    expect(() => appendOnlyAuditLogGuards.update()).toThrow(/append-only/)
    expect(() => appendOnlyAuditLogGuards.remove()).toThrow(/append-only/)
  })
})

/**
 * Matches `getAppendOnlyAuditLogRepository` → `getRepository(AuditLog).extend(...)`.
 */
function mockDataSource(capture: { rows: object[] }): DataSource {
  return {
    getRepository: (e: object) => {
      if (e === AuditLog) {
        return {
          extend: () => ({
            insert: async (row: object) => {
              capture.rows.push(row)
            },
            ...appendOnlyAuditLogGuards,
          }),
        }
      }
      return {
        extend: () => ({}),
      }
    },
  } as unknown as DataSource
}

describe('AuditLogWriter.log: actingAsUserId propagation', () => {
  it('uses principal.actingAsUserId by default', async () => {
    const cap = { rows: [] as object[] }
    const w = new AuditLogWriter(mockDataSource(cap), () => {
      return {
        headers: {},
        ip: '10.0.0.1',
        method: 'GET',
        originalUrl: '/api/x',
      } as unknown as Request
    })
    const p: Principal = testPrincipal({
      userId: 5,
      orgId: 200,
      orgSlug: 'acme',
      orgType: 2,
      actingAsUserId: 5,
      homeUserId: 1,
      homeOrgId: 100,
      homeOrgType: 0,
      homeIsAdmin: true,
    })
    await w.log({ action: 'IMPERSONATION_TERMINATED', resourceType: 'user', resourceId: 5 }, p)
    const row = cap.rows[0] as { actingAsUserId: number | null; actorUserId: number }
    expect(row.actingAsUserId).toBe(5)
    expect(row.actorUserId).toBe(1)
  })

  it('event.actingAsUserId overrides principal.actingAsUserId when set', async () => {
    const cap = { rows: [] as object[] }
    const w = new AuditLogWriter(mockDataSource(cap), () => {
      return {
        headers: {},
        ip: '10.0.0.1',
        method: 'POST',
        originalUrl: '/api/me/impersonate',
      } as unknown as Request
    })
    const p: Principal = testPrincipal({
      userId: 1,
      orgId: 100,
      orgSlug: 'platform',
      orgType: 0,
      isAdmin: true,
      homeOrgType: 0,
      homeIsAdmin: true,
    })
    await w.log(
      {
        action: 'IMPERSONATION_STARTED',
        resourceType: 'user',
        resourceId: 42,
        actingAsUserId: 42,
      },
      p,
    )
    const row = cap.rows[0] as { actingAsUserId: number | null }
    expect(row.actingAsUserId).toBe(42)
  })

  it('null override clears principal.actingAsUserId for this row', async () => {
    const cap = { rows: [] as object[] }
    const w = new AuditLogWriter(mockDataSource(cap), () => {
      return {
        headers: {},
        ip: '10.0.0.1',
        method: 'GET',
        originalUrl: '/api/x',
      } as unknown as Request
    })
    const p: Principal = testPrincipal({
      userId: 5,
      orgId: 200,
      orgSlug: 'acme',
      actingAsUserId: 5,
    })
    await w.log(
      {
        action: 'TEST',
        resourceType: 'res',
        resourceId: 1,
        actingAsUserId: null,
      },
      p,
    )
    const row = cap.rows[0] as { actingAsUserId: number | null }
    expect(row.actingAsUserId).toBeNull()
  })
})

describe('AuditLogWriter.log', () => {
  it('merges request metadata and required audit fields', async () => {
    const cap = { rows: [] as object[] }
    const w = new AuditLogWriter(mockDataSource(cap), () => {
      return {
        headers: { 'user-agent': 'vitest', 'x-request-id': 'req-1' },
        ip: '10.0.0.1',
        method: 'POST',
        originalUrl: '/api/test?x=1',
      } as unknown as Request
    })
    const p: Principal = testPrincipal({
      userId: 1,
      orgId: 2,
      orgSlug: 'a',
      isAdmin: false,
      isProvider: false,
      orgType: 2,
      effectiveOrgId: 2,
      effectiveOrgSlug: 'a',
      effectiveOrgType: 2,
      isCrossOrg: false,
      canAccessPhi: true,
    })
    await w.log({ action: 'test.action', resourceType: 'res', resourceId: 3, details: { x: 1 } }, p)
    expect(cap.rows).toHaveLength(1)
    const row = cap.rows[0] as {
      action: string
      effectiveOrgId: number
      userAgent: string
      requestPath: string
      requestMethod: string
      details: { requestId: string }
    }
    expect(row.action).toBe('test.action')
    expect(row.details.requestId).toBe('req-1')
    expect(row.effectiveOrgId).toBe(2)
    expect(row.userAgent).toBe('vitest')
    expect(row.requestPath).toBe('/api/test')
    expect(row.requestMethod).toBe('POST')
  })
})

function mockDataSourceForAppend(capture: { rows: object[] }): DataSource {
  return {
    getRepository: (e: object) => {
      if (e === AuditLog) {
        return {
          extend: () => ({
            insert: async (row: object) => {
              capture.rows.push(row)
            },
            ...appendOnlyAuditLogGuards,
          }),
        }
      }
      return {
        extend: () => ({}),
      }
    },
  } as unknown as DataSource
}

describe('appendAuditEvent', () => {
  it('redacts and inserts (no request)', async () => {
    const cap = { rows: [] as object[] }
    await appendAuditEvent(mockDataSourceForAppend(cap), {
      action: 'LOGIN',
      actorUserId: 1,
      actorOrgId: 2,
      resourceType: 'user',
      resourceId: 1,
      details: { password: 'nope' },
      ipAddress: '10.0.0.0',
    })
    const inserted = cap.rows[0] as {
      details: { password: string; requestId: string }
      effectiveOrgId: number
    }
    expect(inserted.details.password).toBe('[REDACTED]')
    expect(typeof inserted.details.requestId).toBe('string')
    expect(inserted.details.requestId.length).toBeGreaterThan(0)
    expect(inserted.effectiveOrgId).toBe(2)
  })
})

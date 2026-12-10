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
    expect(redactDetails(null)).toEqual({})
    expect(redactDetails({ merged_into_guid: 'g', nested: { token: 't', ok: 1 } }).nested).toEqual({
      token: '[REDACTED]',
      ok: 1,
    })
  })

  it('redacts NPI and license number keys while keeping changed-key lists intact (QVR-152-UNIT-06)', () => {
    const r = redactDetails({
      npi: '1234567893',
      npiNumber: '1234567893',
      npi_number: '1234567893',
      licenseNumber: 'AUD-12345',
      license_number: 'AUD-12345',
      changed: ['npi', 'licenseNumber'],
      state: 'TX',
    })
    expect(r.npi).toBe('[REDACTED]')
    expect(r.npiNumber).toBe('[REDACTED]')
    expect(r.npi_number).toBe('[REDACTED]')
    expect(r.licenseNumber).toBe('[REDACTED]')
    expect(r.license_number).toBe('[REDACTED]')
    expect(r.changed).toEqual(['npi', 'licenseNumber'])
    expect(r.state).toBe('TX')
  })

  it('redacts preview keys for credential create and rotation events (QVR-201 AC5 / Bob 6)', () => {
    const r = redactDetails({
      slug: 'cred-1',
      preview: '••••••••ab12',
      nested: { preview: '••••xy99', credentialType: 'vendor_portal' },
    })
    expect(r.slug).toBe('cred-1')
    expect(r.preview).toBe('[REDACTED]')
    expect(r.nested).toEqual({
      preview: '[REDACTED]',
      credentialType: 'vendor_portal',
    })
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

  it('falls back to the principal and ignores a non-string user agent', async () => {
    const cap = { rows: [] as object[] }
    const w = new AuditLogWriter(mockDataSource(cap), () => {
      return {
        headers: { 'user-agent': ['not-a-string'] },
        ip: '10.0.0.1',
        method: 'GET',
        url: '/api/only',
        principal: undefined,
      } as unknown as Request
    })
    const p: Principal = testPrincipal({
      userId: 9,
      orgId: 3,
      homeUserId: 9,
      homeOrgId: 3,
      effectiveOrgId: 3,
      actingAsUserId: 2,
    })
    await w.log({ action: 'test.action', resourceType: 'res', resourceId: 1 }, p)
    const row = cap.rows[0] as {
      actorUserId: number | null
      userAgent: string | null
      actingAsUserId: number | null
    }
    expect(row.actorUserId).toBe(9)
    expect(row.userAgent).toBeNull()
    expect(row.actingAsUserId).toBe(2)
  })

  it('uses a null actor when the event omits one and there is no principal', async () => {
    const cap = { rows: [] as object[] }
    const w = new AuditLogWriter(mockDataSource(cap), () => {
      return { headers: { 'user-agent': '' }, ip: '127.0.0.1', method: 'GET' } as unknown as Request
    })
    await w.log({
      action: 'test.action',
      resourceType: 'res',
      resourceId: 1,
      actorUserId: undefined,
      actorOrgId: 3,
      actingAsUserId: undefined,
    })
    const row = cap.rows[0] as {
      actorUserId: number | null
      actingAsUserId: number | null
      requestPath: string | null
    }
    expect(row.actorUserId).toBeNull()
    expect(row.actingAsUserId).toBeNull()
    expect(row.requestPath).toBeNull()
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

  it('keeps a supplied request id and stores blank request fields as null', async () => {
    const cap = { rows: [] as object[] }
    await appendAuditEvent(mockDataSourceForAppend(cap), {
      action: 'LOGIN',
      actorUserId: null,
      actorOrgId: 2,
      resourceType: 'user',
      resourceId: 1,
      details: { requestId: 'fixed' },
      ipAddress: '127.0.0.1',
      userAgent: 'a'.repeat(600),
      requestPath: '',
      requestMethod: '',
      actingAsUserId: 3,
    })
    const inserted = cap.rows[0] as {
      details: { requestId: string }
      userAgent: string | null
      requestPath: string | null
      requestMethod: string | null
      actingAsUserId: number | null
    }
    expect(inserted.details.requestId).toBe('fixed')
    expect(inserted.userAgent).toHaveLength(512)
    expect(inserted.requestPath).toBeNull()
    expect(inserted.requestMethod).toBeNull()
    expect(inserted.actingAsUserId).toBe(3)
  })
})

describe('AuditLogWriter missing actor org', () => {
  it('throws before insert when neither the event nor the principal has an org', async () => {
    const cap = { rows: [] as object[] }
    const w = new AuditLogWriter(mockDataSource(cap), () => {
      return { headers: {}, ip: '127.0.0.1', method: 'GET', url: '' } as unknown as Request
    })
    await expect(
      w.log({ action: 'TEST', resourceType: 'res', resourceId: 1, actorUserId: null }),
    ).rejects.toThrow(/actor org/)
    expect(cap.rows).toHaveLength(0)
  })
})

describe('AuditLogWriter.log: effectiveOrgId', () => {
  const writer = (cap: { rows: object[] }) =>
    new AuditLogWriter(mockDataSource(cap), () => {
      return {
        headers: {},
        ip: '10.0.0.1',
        method: 'GET',
        originalUrl: '/api/x',
      } as unknown as Request
    })
  const principal = testPrincipal({
    userId: 5,
    orgId: 200,
    effectiveOrgId: 200,
    orgSlug: 'acme',
    orgType: 2,
    homeUserId: 5,
    homeOrgId: 200,
  })

  it('takes the principal’s effective org by default', async () => {
    const cap = { rows: [] as object[] }
    await writer(cap).log({ action: 'X', resourceType: 'res', resourceId: 1 }, principal)
    expect((cap.rows[0] as { effectiveOrgId: number }).effectiveOrgId).toBe(200)
  })

  it('records the org the event happened in when the event names it', async () => {
    const cap = { rows: [] as object[] }
    await writer(cap).log(
      { action: 'X', resourceType: 'res', resourceId: 1, actorOrgId: 300, effectiveOrgId: 300 },
      principal,
    )
    const row = cap.rows[0] as { effectiveOrgId: number; actorOrgId: number }
    expect(row.effectiveOrgId).toBe(300)
    expect(row.actorOrgId).toBe(300)
  })
})

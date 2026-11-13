import type { Request } from 'express'
import type { DataSource } from 'typeorm'
import { describe, expect, it } from 'vitest'
import { testPrincipal } from '../../../__tests__/testPrincipal'
import { AuditLog } from '../../../entities/AuditLog'
import { createComposedRequest } from '../../../mcp/composeRequest'
import { appendOnlyAuditLogGuards } from '../../../repositories/auditLogRepository'
import type { PrincipalAuthn } from '../../../types/principal'
import { appendAuditEvent, AuditLogWriter } from '../AuditLogWriter'

type Row = {
  actorUserId: number | null
  actingAsUserId: number | null
  details: Record<string, unknown>
}

function capture() {
  const rows: Row[] = []
  const dataSource = {
    getRepository: (entity: object) => ({
      extend: () =>
        entity === AuditLog
          ? { insert: async (row: Row) => void rows.push(row), ...appendOnlyAuditLogGuards }
          : {},
    }),
  } as unknown as DataSource
  return { rows, dataSource }
}

const bearer: PrincipalAuthn = {
  method: 'assistant_bearer',
  grantId: 11,
  grantSlug: 'grant1',
  oauthClientId: 'assistant-client',
  via: 'mcp',
}

const agent = testPrincipal({ userId: 7, orgId: 3, authn: bearer })
const session = testPrincipal({ userId: 7, orgId: 3 })

function composedReq(): Request {
  const call = createComposedRequest({
    url: '/api/location-tags',
    method: 'POST',
    body: '{}',
    mcpCallId: '0123456789abcdef',
    authorization: 'Bearer tok',
    remoteAddress: '203.0.113.10',
  })
  return call.req as unknown as Request
}

function plainReq(): Request {
  return {
    headers: { 'x-mcp-call-id': 'forged' },
    ip: '203.0.113.10',
    method: 'POST',
    originalUrl: '/mcp',
  } as unknown as Request
}

const event = {
  action: 'LOCATION_TAG_CREATED',
  resourceType: 'location_tag',
  resourceId: 1,
  details: { slug: 'tag1', assistant: { via: 'spoofed' } },
}

describe('details.assistant', () => {
  it('attributes a composed write after the controller details and keeps the human actor', async () => {
    const { rows, dataSource } = capture()
    const req = composedReq()
    await new AuditLogWriter(dataSource, () => req).log(event, agent)
    expect(rows[0]!.details).toMatchObject({
      slug: 'tag1',
      assistant: {
        via: 'mcp',
        grantSlug: 'grant1',
        oauthClientId: 'assistant-client',
        mcpCallId: '0123456789abcdef',
      },
    })
    expect(rows[0]!.actorUserId).toBe(7)
    expect(rows[0]!.actingAsUserId).toBeNull()
  })

  it('omits mcpCallId outside a composed request and never reads it from a header', async () => {
    const { rows, dataSource } = capture()
    const req = Object.assign(plainReq(), { principal: agent })
    await new AuditLogWriter(dataSource, () => req).log(event, null)
    expect(rows[0]!.details['assistant']).toEqual({
      via: 'mcp',
      grantSlug: 'grant1',
      oauthClientId: 'assistant-client',
    })
  })

  it('leaves session rows without details.assistant, even when a controller names one', async () => {
    const { rows, dataSource } = capture()
    const req = composedReq()
    await new AuditLogWriter(dataSource, () => req).log(event, session)
    expect(rows[0]!.details).not.toHaveProperty('assistant')
    expect(rows[0]!.details['slug']).toBe('tag1')
  })

  it('attributes appendAuditEvent rows only when the caller passes an assistant authn', async () => {
    const { rows, dataSource } = capture()
    const base = {
      action: 'AUTHZ_FORBIDDEN',
      actorUserId: 7,
      actorOrgId: 3,
      resourceType: 'assistant_oauth_grant',
      resourceId: 11,
      details: { gate: 'token', assistant: 'spoofed' },
      ipAddress: '203.0.113.10',
    }
    await appendAuditEvent(dataSource, base, { authn: bearer, request: composedReq() })
    await appendAuditEvent(dataSource, base, { authn: { method: 'session' }, request: plainReq() })
    await appendAuditEvent(dataSource, base)
    expect(rows[0]!.details['assistant']).toMatchObject({ mcpCallId: '0123456789abcdef' })
    expect(rows[1]!.details).not.toHaveProperty('assistant')
    expect(rows[2]!.details).not.toHaveProperty('assistant')
    expect(rows[2]!.details['gate']).toBe('token')
  })
})

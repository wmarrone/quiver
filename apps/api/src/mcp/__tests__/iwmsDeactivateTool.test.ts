import type { IncomingMessage, ServerResponse } from 'node:http'
import { describe, expect, it, vi } from 'vitest'
import type { DataSource } from 'typeorm'
import { MemoryAssistantLimiter } from '../../services/assistant/assistantLimiter'
import { MemoryDeactivateToken } from '../../services/assistant/assistantDeactivateToken'
import { executeDeactivateIwmsRecord } from '../deactivateIwmsRecordTool'
import { CONFIRMATION_NO_LONGER_MATCHES, DEPENDENTS_STILL_REFERENCE } from '../iwmsDeactivateCopy'
import { executePreviewIwmsDeactivation } from '../previewIwmsDeactivationTool'
import { IWMS_WRITES, previewIwmsDeactivationInputSchema } from '../iwmsWriteCatalog'
import type { McpToolContext } from '../mcpToolContract'

const UPDATED = '2026-01-01T00:00:00.000Z'
const TOKEN = 'ab'.repeat(32)

function jsonHandle(
  status: number,
  body: unknown,
  seen?: { method?: string; url?: string; length?: unknown },
) {
  return (req: IncomingMessage, res: ServerResponse) => {
    if (seen != null) {
      seen.method = req.method
      seen.url = req.url
      seen.length = req.headers['content-length']
    }
    res.statusCode = status
    res.end(body == null ? '' : JSON.stringify(body))
  }
}

function counts(n: number): DataSource {
  return {
    manager: {
      query: async (sql: string) => {
        if (sql.includes('SELECT `id`')) return [{ id: 5 }]
        if (sql.includes('location_tag_assignment')) return [{ n }]
        if (
          sql.includes('vendor_id') ||
          sql.includes('ops_license') ||
          sql.includes('org_operational_profile')
        ) {
          return [{ n }]
        }
        if (sql.includes('FROM `vendor`') || sql.includes('contact_id')) return [{ n: 0 }]
        return [{ n: 0 }]
      },
    },
  } as unknown as DataSource
}

function ctx(input: unknown, extra: Partial<McpToolContext> = {}): McpToolContext {
  return {
    handle: jsonHandle(200, { id: 5, slug: 'ab12', deactivatedAt: null, updatedAt: UPDATED }),
    authorization: 'Bearer tok',
    remoteAddress: '203.0.113.10',
    input,
    writeAllowed: true,
    homeUserId: 7,
    grantId: 3,
    actingOrgId: null,
    effectiveActingOrgId: 3,
    audit: async () => undefined,
    limiter: new MemoryAssistantLimiter(),
    deactivateHourMax: 60,
    writePerMinute: 10,
    writePerDay: 0,
    dataSource: counts(0),
    ...extra,
  }
}

describe('preview_iwms_deactivation', () => {
  it('rejects practiceSlug before a composed read and issues a token only when clear', async () => {
    expect(
      previewIwmsDeactivationInputSchema.safeParse({
        resource: 'equipment',
        slug: 'ab12',
        practiceSlug: 'other',
      }).success,
    ).toBe(false)

    const cross = await executePreviewIwmsDeactivation(
      ctx(
        { resource: 'location_tag', slug: 'ab12' },
        { handle: jsonHandle(403, { type: '/problems/cross-org-denied', status: 403 }) },
      ),
    )
    expect(cross.kind).toBe('denied')

    const missing = await executePreviewIwmsDeactivation(
      ctx({ resource: 'equipment', slug: 'ab12' }, { handle: jsonHandle(404, { status: 404 }) }),
    )
    expect(missing).toMatchObject({
      kind: 'result',
      isError: true,
      body: { status: 404 },
    })

    const tokens = new MemoryDeactivateToken()
    const issued = await executePreviewIwmsDeactivation(
      ctx({ resource: 'equipment', slug: 'ab12' }, { deactivateTokens: tokens }),
    )
    expect(issued).toMatchObject({ kind: 'result', isError: false })
    const body = (issued as { body: { confirmToken?: string; record: { id: number } } }).body
    expect(body.record.id).toBe(5)
    expect(body.confirmToken).toMatch(/^[a-f0-9]{64}$/)

    const blocked = await executePreviewIwmsDeactivation(
      ctx(
        { resource: 'vendor', slug: 'ab12' },
        { deactivateTokens: tokens, dataSource: counts(2) },
      ),
    )
    expect(blocked).toMatchObject({
      kind: 'result',
      isError: false,
      body: { dependents: { activeVendorContractCount: 2 } },
    })
    expect((blocked as { body: { confirmToken?: string } }).body.confirmToken).toBeUndefined()

    const inactive = await executePreviewIwmsDeactivation(
      ctx(
        { resource: 'equipment', slug: 'ab12' },
        {
          deactivateTokens: tokens,
          handle: jsonHandle(200, {
            id: 5,
            deactivatedAt: '2026-01-02T00:00:00.000Z',
            updatedAt: UPDATED,
          }),
        },
      ),
    )
    expect((inactive as { body: { confirmToken?: string } }).body.confirmToken).toBeUndefined()

    const unauth = await executePreviewIwmsDeactivation(
      ctx({ resource: 'equipment', slug: 'ab12' }, { handle: jsonHandle(401, { status: 401 }) }),
    )
    expect(unauth.kind).toBe('unauthorized')

    const noDb = await executePreviewIwmsDeactivation(
      ctx({ resource: 'location_tag', slug: 'ab12' }, { dataSource: undefined }),
    )
    expect(noDb.kind).toBe('internal')

    const tag = await executePreviewIwmsDeactivation(
      ctx(
        { resource: 'location_tag', slug: 'ab12' },
        { deactivateTokens: tokens, dataSource: counts(0) },
      ),
    )
    expect(tag).toMatchObject({ body: { assignedLocationCount: 0 } })
    expect((tag as { body: { confirmToken?: string } }).body.confirmToken).toMatch(/^[a-f0-9]{64}$/)

    const assigned = await executePreviewIwmsDeactivation(
      ctx(
        { resource: 'location_tag', slug: 'ab12' },
        { deactivateTokens: tokens, dataSource: counts(1) },
      ),
    )
    expect(assigned).toMatchObject({ body: { assignedLocationCount: 1 } })
    expect((assigned as { body: { confirmToken?: string } }).body.confirmToken).toMatch(
      /^[a-f0-9]{64}$/,
    )

    const missingId = jsonHandle(200, { slug: 'ab12', deactivatedAt: null, updatedAt: UPDATED })
    const vendor = await executePreviewIwmsDeactivation(
      ctx({ resource: 'vendor', slug: 'ab12' }, { deactivateTokens: tokens, handle: missingId }),
    )
    expect(vendor).toMatchObject({
      body: {
        dependents: { activeVendorContractCount: 0 },
        confirmToken: expect.stringMatching(/^[a-f0-9]{64}$/),
      },
    })
    const contact = await executePreviewIwmsDeactivation(
      ctx({ resource: 'contact', slug: 'ab12' }, { deactivateTokens: tokens, handle: missingId }),
    )
    expect(contact).toMatchObject({
      body: {
        dependents: {
          activeOpsLicenseCount: 0,
          activeOrgProfileCount: 0,
          activeVendorCount: 0,
          activeVendorContractCount: 0,
        },
      },
    })
    const unsigned = await executePreviewIwmsDeactivation(
      ctx({ resource: 'equipment', slug: 'ab12' }, { deactivateTokens: tokens, grantId: 0 }),
    )
    expect((unsigned as { body: { confirmToken?: string } }).body.confirmToken).toBeUndefined()

    const contactBlocked = await executePreviewIwmsDeactivation(
      ctx(
        { resource: 'contact', slug: 'ab12' },
        { deactivateTokens: tokens, dataSource: counts(1) },
      ),
    )
    expect(contactBlocked).toMatchObject({
      body: { dependents: { activeOpsLicenseCount: 1 } },
    })
    expect(
      (contactBlocked as { body: { confirmToken?: string } }).body.confirmToken,
    ).toBeUndefined()

    const untagged = await executePreviewIwmsDeactivation(
      ctx(
        { resource: 'location_tag', slug: 'ab12' },
        {
          deactivateTokens: tokens,
          dataSource: counts(0),
          handle: jsonHandle(200, { slug: 'ab12', deactivatedAt: null, updatedAt: UPDATED }),
        },
      ),
    )
    expect(untagged).toMatchObject({ body: { assignedLocationCount: 0 } })

    const huge = 'x'.repeat(150_000)
    const truncated = await executePreviewIwmsDeactivation(
      ctx(
        { resource: 'equipment', slug: 'ab12' },
        {
          deactivateTokens: tokens,
          handle: jsonHandle(200, { id: 5, note: huge, deactivatedAt: null, updatedAt: UPDATED }),
        },
      ),
    )
    expect(truncated).toMatchObject({ body: { truncated: true } })
    expect((truncated as { body: { confirmToken?: string } }).body.confirmToken).toBeUndefined()

    const unread = await executePreviewIwmsDeactivation(
      ctx({ resource: 'equipment', slug: 'ab12' }),
    )
    expect((unread as { body: { confirmToken?: string } }).body.confirmToken).toBeUndefined()
  })

  it('issues a document token with no dependents', async () => {
    const tokens = new MemoryDeactivateToken()
    const seen: { method?: string; url?: string } = {}
    const issued = await executePreviewIwmsDeactivation(
      ctx(
        { resource: 'document', slug: 'ab12' },
        {
          deactivateTokens: tokens,
          handle: jsonHandle(
            200,
            {
              id: 5,
              slug: 'ab12',
              title: 'Lease',
              notes: 'kept',
              deactivatedAt: null,
              updatedAt: UPDATED,
            },
            seen,
          ),
        },
      ),
    )
    expect(seen).toEqual({ method: 'GET', url: '/api/documents/ab12' })
    expect(issued).toMatchObject({
      kind: 'result',
      isError: false,
      body: { record: { title: 'Lease', notes: 'kept' } },
    })
    const body = issued as {
      body: { confirmToken?: string; dependents?: unknown; assignedLocationCount?: unknown }
    }
    expect(body.body.confirmToken).toMatch(/^[a-f0-9]{64}$/)
    expect(body.body.dependents).toBeUndefined()
    expect(body.body.assignedLocationCount).toBeUndefined()
  })
})

describe('deactivate_iwms_record', () => {
  it('refuses a token issued for another org and spends it only for the issuing org', async () => {
    const tokens = new MemoryDeactivateToken(() => new Date(UPDATED), {
      updatedAtIso: async () => UPDATED,
    })
    const issued = await tokens.issue({
      userId: 7,
      grantId: 3,
      resource: 'equipment',
      slug: 'ab12',
      recordUpdatedAt: UPDATED,
      actingOrgId: 3,
    })
    if (issued.kind !== 'issued') throw new Error('expected a token')
    const otherHandle = vi.fn()
    const other = await executeDeactivateIwmsRecord(
      ctx(
        { resource: 'equipment', slug: 'ab12', confirmToken: issued.token },
        { deactivateTokens: tokens, effectiveActingOrgId: 9, handle: otherHandle },
      ),
    )
    expect(other).toMatchObject({
      kind: 'result',
      isError: true,
      body: { error: expect.stringContaining(CONFIRMATION_NO_LONGER_MATCHES) },
    })
    expect(otherHandle).not.toHaveBeenCalled()
    const seen: { method?: string; url?: string } = {}
    const same = await executeDeactivateIwmsRecord(
      ctx(
        { resource: 'equipment', slug: 'ab12', confirmToken: issued.token },
        {
          deactivateTokens: tokens,
          effectiveActingOrgId: 3,
          handle: jsonHandle(204, null, seen),
        },
      ),
    )
    expect(same).toMatchObject({ kind: 'result', isError: false })
    expect(seen.method).toBe('DELETE')
    expect(seen.url).toBe('/api/equipment/ab12')
  })

  it('composes DELETE for a document and does not send a body or X-Org-Context', async () => {
    const tokens = new MemoryDeactivateToken(() => new Date(UPDATED), {
      updatedAtIso: async () => UPDATED,
    })
    const issued = await tokens.issue({
      userId: 7,
      grantId: 3,
      resource: 'document',
      slug: 'ab12',
      recordUpdatedAt: UPDATED,
      actingOrgId: 3,
    })
    if (issued.kind !== 'issued') throw new Error('expected a token')
    const seen: { method?: string; url?: string; length?: unknown; org?: unknown } = {}
    const handle = (req: IncomingMessage, res: ServerResponse) => {
      seen.method = req.method
      seen.url = req.url
      seen.length = req.headers['content-length']
      seen.org = req.headers['x-org-context']
      res.statusCode = 204
      res.end()
    }
    const out = await executeDeactivateIwmsRecord(
      ctx(
        { resource: 'document', slug: 'ab12', confirmToken: issued.token },
        { deactivateTokens: tokens, handle },
      ),
    )
    expect(out).toMatchObject({ kind: 'result', isError: false })
    expect(seen.method).toBe('DELETE')
    expect(seen.url).toBe('/api/documents/ab12')
    expect(seen.org).toBeUndefined()
    expect(seen.length == null || seen.length === '0').toBe(true)
    expect(IWMS_WRITES.document.deactivate?.path('ab12')).toBe('/api/documents/ab12')
  })

  it('refuses a read-only caller before claim and a bad token after one hour slot', async () => {
    const tokens = new MemoryDeactivateToken(() => new Date(UPDATED), {
      updatedAtIso: async () => UPDATED,
    })
    let claims = 0
    const store = {
      issue: (input: Parameters<MemoryDeactivateToken['issue']>[0]) => tokens.issue(input),
      claim: async (input: Parameters<MemoryDeactivateToken['claim']>[0]) => {
        claims += 1
        return tokens.claim(input)
      },
    }
    const limiter = new MemoryAssistantLimiter()
    const readOnly = await executeDeactivateIwmsRecord(
      ctx(
        { resource: 'equipment', slug: 'ab12', confirmToken: TOKEN },
        { writeAllowed: false, deactivateTokens: store, limiter },
      ),
    )
    expect(readOnly).toMatchObject({
      kind: 'result',
      isError: true,
      body: { error: 'This connection cannot make changes.' },
    })
    expect(claims).toBe(0)

    const refused = await executeDeactivateIwmsRecord(
      ctx(
        { resource: 'equipment', slug: 'ab12', confirmToken: TOKEN },
        { deactivateTokens: store, limiter },
      ),
    )
    expect(refused).toMatchObject({ kind: 'result', isError: true })
    expect((refused as { body: { error: string } }).body.error).toContain(
      CONFIRMATION_NO_LONGER_MATCHES,
    )
    expect(claims).toBe(1)
    await expect(limiter.allow('user:mcp-deactivate:hour:7', 1, 3_600_000)).resolves.toBe(false)
    await expect(limiter.allow('user:mcp-write:min:7', 1)).resolves.toBe(true)

    const practice = await executeDeactivateIwmsRecord(
      ctx({ resource: 'equipment', slug: 'ab12', confirmToken: TOKEN, practiceSlug: 'other' }),
    )
    expect(practice.kind).toBe('invalid')

    const closed = await executeDeactivateIwmsRecord(
      ctx(
        { resource: 'equipment', slug: 'ab12', confirmToken: TOKEN },
        { deactivateTokens: undefined },
      ),
    )
    expect(closed.kind).toBe('internal')
    const noUser = await executeDeactivateIwmsRecord(
      ctx({ resource: 'equipment', slug: 'ab12', confirmToken: TOKEN }, { homeUserId: undefined }),
    )
    expect(noUser.kind).toBe('internal')
    const limited = await executeDeactivateIwmsRecord(
      ctx(
        { resource: 'equipment', slug: 'ab12', confirmToken: TOKEN },
        { deactivateTokens: store, limiter: undefined },
      ),
    )
    expect(limited.kind).toBe('rate_limited')
  })

  it('spends the token and one hour slot when a dependent appears after claim, and deletes when clear', async () => {
    const live = UPDATED
    const tokens = new MemoryDeactivateToken(() => new Date(UPDATED), {
      updatedAtIso: async () => live,
    })
    const issued = await tokens.issue({
      userId: 7,
      grantId: 3,
      resource: 'vendor',
      slug: 'ab12',
      recordUpdatedAt: UPDATED,
      actingOrgId: 3,
    })
    if (issued.kind !== 'issued') throw new Error('token')
    const hour = new MemoryAssistantLimiter()
    const blocked = await executeDeactivateIwmsRecord(
      ctx(
        { resource: 'vendor', slug: 'ab12', confirmToken: issued.token },
        { deactivateTokens: tokens, limiter: hour, dataSource: counts(1) },
      ),
    )
    expect(blocked).toMatchObject({ kind: 'result', isError: true })
    expect((blocked as { body: { error: string } }).body.error).toContain(
      DEPENDENTS_STILL_REFERENCE,
    )
    expect(
      await tokens.claim({
        userId: 7,
        grantId: 3,
        token: issued.token,
        resource: 'vendor',
        slug: 'ab12',
        actingOrgId: 3,
      }),
    ).toMatchObject({ kind: 'reused' })
    await expect(hour.allow('user:mcp-deactivate:hour:7', 1, 3_600_000)).resolves.toBe(false)
    await expect(hour.allow('user:mcp-write:min:7', 1)).resolves.toBe(true)

    const clear = await tokens.issue({
      userId: 7,
      grantId: 3,
      resource: 'equipment',
      slug: 'ab12',
      recordUpdatedAt: UPDATED,
      actingOrgId: 3,
    })
    if (clear.kind !== 'issued') throw new Error('token')
    const seen: { method?: string; url?: string; length?: unknown } = {}
    const phases: string[] = []
    const done = await executeDeactivateIwmsRecord(
      ctx(
        { resource: 'equipment', slug: 'ab12', confirmToken: clear.token },
        {
          deactivateTokens: tokens,
          limiter: new MemoryAssistantLimiter(),
          handle: jsonHandle(204, null, seen),
          audit: async (row) => {
            phases.push(String(row.phase))
            expect(row.writeOp).toBe('deactivate')
            expect(row).not.toHaveProperty('targetPracticeSlug')
          },
        },
      ),
    )
    expect(done).toMatchObject({ kind: 'result', isError: false, body: { body: null } })
    expect(seen.method).toBe('DELETE')
    expect(seen.url).toBe('/api/equipment/ab12')
    expect(seen.length).toBeUndefined()
    expect(phases).toEqual(['attempt', 'result'])
  })

  it('covers a contact block, a missing id, and the closed charge paths', async () => {
    const tokens = new MemoryDeactivateToken(() => new Date(UPDATED), {
      updatedAtIso: async () => UPDATED,
    })
    const issue = async (resource: 'contact' | 'vendor' | 'equipment') => {
      const issued = await tokens.issue({
        userId: 7,
        grantId: 3,
        resource,
        slug: 'ab12',
        recordUpdatedAt: UPDATED,
        actingOrgId: 3,
      })
      if (issued.kind !== 'issued') throw new Error('token')
      return issued.token
    }
    const contact = await executeDeactivateIwmsRecord(
      ctx(
        { resource: 'contact', slug: 'ab12', confirmToken: await issue('contact') },
        { deactivateTokens: tokens, dataSource: counts(1) },
      ),
    )
    expect((contact as { body: { error: string } }).body.error).toContain(
      DEPENDENTS_STILL_REFERENCE,
    )

    const noDb = await executeDeactivateIwmsRecord(
      ctx(
        { resource: 'vendor', slug: 'ab12', confirmToken: await issue('vendor') },
        { deactivateTokens: tokens, dataSource: undefined },
      ),
    )
    expect(noDb).toMatchObject({ kind: 'result', isError: true })

    const noId = {
      manager: { query: async () => [] },
    } as unknown as DataSource
    const gone = await executeDeactivateIwmsRecord(
      ctx(
        { resource: 'vendor', slug: 'ab12', confirmToken: await issue('vendor') },
        { deactivateTokens: tokens, dataSource: noId, handle: jsonHandle(204, null) },
      ),
    )
    expect(gone).toMatchObject({ kind: 'result', isError: false })

    const capped = await executeDeactivateIwmsRecord(
      ctx(
        { resource: 'equipment', slug: 'ab12', confirmToken: await issue('equipment') },
        { deactivateTokens: tokens, deactivateHourMax: -1 },
      ),
    )
    expect(capped.kind).toBe('rate_limited')

    const writes = await executeDeactivateIwmsRecord(
      ctx(
        { resource: 'equipment', slug: 'ab12', confirmToken: await issue('equipment') },
        { deactivateTokens: tokens, writePerMinute: -1 },
      ),
    )
    expect(writes.kind).toBe('rate_limited')

    const saved = IWMS_WRITES.equipment.deactivate
    IWMS_WRITES.equipment.deactivate = undefined
    try {
      const unbound = await executeDeactivateIwmsRecord(
        ctx(
          { resource: 'equipment', slug: 'ab12', confirmToken: await issue('equipment') },
          { deactivateTokens: tokens },
        ),
      )
      expect(unbound.kind).toBe('internal')
    } finally {
      IWMS_WRITES.equipment.deactivate = saved
    }

    const blank = await executeDeactivateIwmsRecord(ctx(undefined, { deactivateTokens: tokens }))
    expect(blank.kind).toBe('invalid')

    const ungranted = await executeDeactivateIwmsRecord(
      ctx(
        { resource: 'equipment', slug: 'ab12', confirmToken: TOKEN },
        { deactivateTokens: tokens, grantId: undefined },
      ),
    )
    expect(ungranted).toMatchObject({ kind: 'result', isError: true })

    const blockedHour = await executeDeactivateIwmsRecord(
      ctx(
        { resource: 'contact', slug: 'ab12', confirmToken: await issue('contact') },
        { deactivateTokens: tokens, dataSource: counts(1), deactivateHourMax: -1 },
      ),
    )
    expect(blockedHour.kind).toBe('rate_limited')

    const defaults = await executeDeactivateIwmsRecord(
      ctx(
        { resource: 'equipment', slug: 'ab12', confirmToken: await issue('equipment') },
        { deactivateTokens: tokens, writePerMinute: undefined, writePerDay: undefined },
      ),
    )
    expect(defaults.kind).toBe('rate_limited')
  })
})

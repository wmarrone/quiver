import type { IncomingMessage, ServerResponse } from 'node:http'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { composedMcpCallId } from '../composeRequest'
import {
  IWMS_WRITE_OUTCOME_UNKNOWN,
  runIwmsWrite,
  writeOutcome,
  type IwmsWriteIdempotency,
  type PreparedIwmsWrite,
} from '../iwmsWriteTool'
import {
  INTERNAL_TOOL_BODY,
  ORG_NOT_MEMBER_RECORD_DETAIL,
  type McpToolContext,
} from '../mcpToolContract'

const create: PreparedIwmsWrite = {
  tool: 'create_iwms_record',
  resource: 'location_tag',
  writeOp: 'create',
  method: 'POST',
  path: '/api/location-tags',
  body: '{"name":"North"}',
  targetPracticeSlug: 'practice1',
}

const update: PreparedIwmsWrite = {
  tool: 'update_iwms_record',
  resource: 'location_tag',
  writeOp: 'update',
  method: 'PATCH',
  path: '/api/location-tags/tag1',
  body: '{"name":"South"}',
  targetSlug: 'tag1',
}

type Event =
  | { kind: 'audit'; details: Record<string, string | number> }
  | { kind: 'compose'; callId: string | null }

function harness(handle: (req: IncomingMessage, res: ServerResponse) => void) {
  const events: Event[] = []
  const ctx: McpToolContext = {
    authorization: 'Bearer tok',
    remoteAddress: '203.0.113.10',
    input: {},
    actingOrgId: null,
    effectiveActingOrgId: 3,
    handle: (req, res) => {
      events.push({ kind: 'compose', callId: composedMcpCallId(req) })
      handle(req, res)
    },
    audit: async (details) => {
      events.push({ kind: 'audit', details })
    },
  }
  return { ctx, events }
}

function respond(status: number, body: unknown) {
  return (_req: IncomingMessage, res: ServerResponse) => {
    res.statusCode = status
    res.end(JSON.stringify(body))
  }
}

function idempotency(
  claim: Awaited<ReturnType<IwmsWriteIdempotency['claim']>> = { kind: 'claimed' },
) {
  return {
    claim: vi.fn(async () => claim),
    store: vi.fn(async () => undefined),
    release: vi.fn(async () => undefined),
  }
}

function audits(events: Event[]) {
  return events.flatMap((e) => (e.kind === 'audit' ? [e.details] : []))
}

describe('runIwmsWrite', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('writes the attempt row, composes, then writes the result row with one call id', async () => {
    const { ctx, events } = harness(respond(201, { slug: 'tag1', name: 'North' }))
    const keys = idempotency()
    const outcome = await runIwmsWrite(ctx, create, keys)
    expect(events.map((e) => (e.kind === 'audit' ? e.details['phase'] : 'compose'))).toEqual([
      'attempt',
      'compose',
      'result',
    ])
    const [attempt, result] = audits(events)
    const compose = events[1] as { callId: string }
    expect(attempt).toEqual({
      mcpTool: 'create_iwms_record',
      iwmsResource: 'location_tag',
      writeOp: 'create',
      mcpCallId: compose.callId,
      phase: 'attempt',
      targetPracticeSlug: 'practice1',
    })
    expect(compose.callId).toMatch(/^[0-9a-f]{16}$/)
    expect(result).toMatchObject({
      phase: 'result',
      outcome: 'ok',
      status: 201,
      mcpCallId: compose.callId,
    })
    expect(outcome).toEqual({
      kind: 'result',
      body: { body: { slug: 'tag1', name: 'North' } },
      isError: false,
    })
    expect(keys.store).toHaveBeenCalledWith({
      body: { body: { slug: 'tag1', name: 'North' } },
      isError: false,
    })
    expect(keys.release).not.toHaveBeenCalled()
  })

  it('adds created to an org profile 201 and strips orgId from the tool result', async () => {
    const { ctx } = harness(respond(201, { notes: 'opened', orgId: 4, taxId: '12-3456789' }))
    const outcome = await runIwmsWrite(ctx, {
      ...update,
      resource: 'org_profile',
      method: 'PATCH',
      path: '/api/org-profile',
      body: '{"notes":"opened"}',
      targetSlug: undefined,
    })
    expect(outcome).toEqual({
      kind: 'result',
      body: { body: { notes: 'opened', taxId: '12-3456789' }, created: true },
      isError: false,
    })
  })

  it('names the target slug on an update and runs without an idempotency key', async () => {
    const { ctx, events } = harness(respond(200, { slug: 'tag1' }))
    await runIwmsWrite(ctx, update)
    expect(audits(events)[0]).toMatchObject({ writeOp: 'update', targetSlug: 'tag1' })
    expect(audits(events)[0]).not.toHaveProperty('targetPracticeSlug')
  })

  it('composes nothing and releases the key when the attempt row fails or audit is missing', async () => {
    const handle = vi.fn(respond(201, {}))
    const failing = harness(handle)
    failing.ctx.audit = async () => {
      throw new Error('audit down')
    }
    const keys = idempotency()
    expect(await runIwmsWrite(failing.ctx, create, keys)).toEqual({
      kind: 'result',
      body: INTERNAL_TOOL_BODY,
      isError: true,
    })
    expect(keys.release).toHaveBeenCalledOnce()
    const missing = harness(handle)
    delete missing.ctx.audit
    expect(await runIwmsWrite(missing.ctx, create)).toMatchObject({ body: INTERNAL_TOOL_BODY })
    expect(handle).not.toHaveBeenCalled()
  })

  it('records unknown and stores the result when the compose throws or returns 5xx', async () => {
    const thrown = harness(() => {
      throw new Error('boom')
    })
    const keys = idempotency()
    expect(await runIwmsWrite(thrown.ctx, create, keys)).toEqual({
      kind: 'result',
      body: IWMS_WRITE_OUTCOME_UNKNOWN,
      isError: true,
    })
    expect(audits(thrown.events)[1]).toMatchObject({ phase: 'result', outcome: 'unknown' })
    expect(audits(thrown.events)[1]).not.toHaveProperty('status')
    expect(keys.store).toHaveBeenCalledWith({ body: IWMS_WRITE_OUTCOME_UNKNOWN, isError: true })
    const failed = harness(respond(500, { type: '/problems/internal-error', detail: 'secret' }))
    const outcome = await runIwmsWrite(failed.ctx, create)
    expect(outcome).toMatchObject({ body: IWMS_WRITE_OUTCOME_UNKNOWN })
    expect(audits(failed.events)[1]).toMatchObject({ outcome: 'unknown', status: 500 })
  })

  it('records unknown on a compose timeout', async () => {
    const { ctx, events } = harness(() => undefined)
    ctx.timeoutMs = 5
    expect(await runIwmsWrite(ctx, create)).toMatchObject({ body: IWMS_WRITE_OUTCOME_UNKNOWN })
    expect(audits(events)[1]).toMatchObject({ outcome: 'unknown' })
  })

  it('returns only type, title and status for a 4xx and releases the key', async () => {
    const { ctx, events } = harness(
      respond(400, {
        type: '/problems/bad-request',
        title: 'Invalid request',
        status: 400,
        detail: 'name',
      }),
    )
    const keys = idempotency()
    expect(await runIwmsWrite(ctx, create, keys)).toEqual({
      kind: 'result',
      body: {
        status: 400,
        problem: { type: '/problems/bad-request', title: 'Invalid request', status: 400 },
      },
      isError: true,
    })
    expect(audits(events)[1]).toMatchObject({ outcome: 'invalid', status: 400 })
    expect(keys.release).toHaveBeenCalledOnce()
    expect(keys.store).not.toHaveBeenCalled()
    const owner = harness(
      respond(400, {
        type: '/problems/bad-request',
        title: 'Invalid request',
        status: 400,
        detail:
          'ownerPracticeSlug is required when operating as a Network that is not a practice group',
      }),
    )
    expect(await runIwmsWrite(owner.ctx, create)).toMatchObject({
      body: {
        status: 400,
        problem: {
          type: '/problems/bad-request',
          title: 'Invalid request',
          status: 400,
          detail:
            'ownerPracticeSlug is required when operating as a Network that is not a practice group',
        },
      },
    })
    const carried = harness(
      respond(400, {
        type: '/problems/bad-request',
        title: 'Invalid request',
        status: 400,
        detail: 'ownerPracticeSlug must refer to a practice organization: member-practice',
      }),
    )
    const rentStep = harness(
      respond(400, {
        type: '/problems/bad-request',
        title: 'Invalid request',
        status: 400,
        detail: "Remove the rent steps before changing this contract's type",
      }),
    )
    expect(await runIwmsWrite(rentStep.ctx, update)).toMatchObject({
      body: {
        problem: {
          detail: "Remove the rent steps before changing this contract's type",
        },
      },
    })
    for (const detail of [
      "Remove the rent steps before changing this contract's type",
      "Remove the rent steps before changing this contract's billing frequency or amount",
      'Set the billing frequency to Monthly, Quarterly or Annual and enter a base rent greater than 0 before adding rent steps.',
      'Two active rent steps cannot share an effective date.',
      'slug is not allowed when creating a rent step',
      'That rent step does not belong to this contract.',
    ]) {
      const allowed = harness(
        respond(400, {
          type: '/problems/bad-request',
          title: 'Invalid request',
          status: 400,
          detail,
        }),
      )
      expect(await runIwmsWrite(allowed.ctx, update)).toMatchObject({
        body: { problem: { detail } },
      })
    }
    const valued = harness(
      respond(400, {
        type: '/problems/bad-request',
        title: 'Invalid request',
        status: 400,
        detail: 'That rent step does not belong to this contract. step-slug-1',
      }),
    )
    expect(await runIwmsWrite(valued.ctx, update)).toEqual({
      kind: 'result',
      body: {
        status: 400,
        problem: { type: '/problems/bad-request', title: 'Invalid request', status: 400 },
      },
      isError: true,
    })
    expect(await runIwmsWrite(carried.ctx, create)).toEqual({
      kind: 'result',
      body: {
        status: 400,
        problem: { type: '/problems/bad-request', title: 'Invalid request', status: 400 },
      },
      isError: true,
    })
  })

  it('maps a 403 to denied and a 401 to unauthorized after the result row', async () => {
    const denied = harness(respond(403, 'not json'))
    expect(await runIwmsWrite(denied.ctx, create)).toMatchObject({
      body: { status: 403, problem: { status: 403 } },
    })
    expect(audits(denied.events)[1]).toMatchObject({ outcome: 'denied' })
    const readable = harness(
      respond(403, {
        type: '/problems/cross-org-denied',
        title: 'Cross-organization access denied',
        status: 403,
        detail:
          'Full access to the target practice is required to create or update operational records there',
        readable: true,
        slug: 'child',
      }),
    )
    expect(await runIwmsWrite(readable.ctx, update)).toEqual({
      kind: 'result',
      body: {
        type: '/problems/org-not-member-read-only',
        status: 403,
        detail: ORG_NOT_MEMBER_RECORD_DETAIL,
        slug: 'child',
        readable: true,
      },
      isError: true,
    })
    expect(ORG_NOT_MEMBER_RECORD_DETAIL).toBe(
      "This record is readable through your network, but it is not writable. You are not a member of its organization, so you can't change it. Use list_my_orgs to see the organizations you can act as.",
    )
    const hidden = harness(respond(403, { type: '/problems/cross-org-denied', status: 403 }))
    expect(await runIwmsWrite(hidden.ctx, update)).toEqual({
      kind: 'result',
      body: { type: '/problems/cross-org-denied', status: 403 },
      isError: true,
    })
    const expired = harness(respond(401, { type: '/problems/auth-required' }))
    expect(await runIwmsWrite(expired.ctx, update)).toEqual({ kind: 'unauthorized' })
    expect(audits(expired.events)[1]).toMatchObject({ outcome: 'denied', status: 401 })
  })

  it('returns the tool result when the result row or the key store fails', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const { ctx } = harness(respond(201, { slug: 'tag1' }))
    let calls = 0
    ctx.audit = async () => {
      calls += 1
      if (calls === 2) throw new Error('audit down')
    }
    const keys = idempotency()
    keys.store.mockRejectedValueOnce(new Error('db down'))
    expect(await runIwmsWrite(ctx, create, keys)).toMatchObject({ isError: false })
    expect(error).toHaveBeenCalledWith(
      expect.stringContaining('assistant_write_result_audit_failed'),
    )
    expect(error).toHaveBeenCalledWith(
      expect.stringContaining('assistant_write_idempotency_failed'),
    )
  })

  it('serves a replay or a refusal from the key without rows or compose', async () => {
    for (const claim of [
      { kind: 'replay' as const, result: { body: { body: { slug: 'tag1' } }, isError: false } },
      { kind: 'refused' as const, result: { body: { status: 409, problem: {} }, isError: true } },
    ]) {
      const { ctx, events } = harness(respond(201, {}))
      expect(await runIwmsWrite(ctx, create, idempotency(claim))).toEqual({
        kind: 'result',
        ...claim.result,
      })
      expect(events).toEqual([])
    }
  })

  it('maps statuses to outcomes', () => {
    expect(writeOutcome(null)).toBe('unknown')
    expect(writeOutcome(204)).toBe('ok')
    expect(writeOutcome(302)).toBe('unknown')
    expect(writeOutcome(404)).toBe('invalid')
    expect(writeOutcome(409)).toBe('invalid')
    expect(writeOutcome(422)).toBe('invalid')
    expect(writeOutcome(503)).toBe('unknown')
  })
})

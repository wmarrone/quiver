import express, { type NextFunction, type Request, type Response } from 'express'
import request from 'supertest'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import type { McpTool, McpToolContext, McpToolOutcome } from '../mcpToolContract'
import type * as Tools from '../tools'
import type { AuditLogEvent } from '../../services/audit/AuditLogWriter'
import { MemoryAssistantLimiter } from '../../services/assistant/assistantLimiter'
import { createAssistantMcpRouter } from '../../routes/assistantMcp'

const fake = vi.hoisted(() => ({
  execute: undefined as unknown as (ctx: McpToolContext) => Promise<McpToolOutcome>,
  seen: [] as McpToolContext[],
}))

vi.mock('../tools', async (importOriginal) => {
  const actual = await importOriginal<typeof Tools>()
  const tool = (name: string, audit?: 'self', writes?: boolean): McpTool => ({
    name,
    description: name,
    failureMessage: `${name} did not finish.`,
    inputSchema: z.object({}).strict(),
    execute: async (ctx) => {
      fake.seen.push(ctx)
      return fake.execute(ctx)
    },
    ...(audit != null ? { audit } : {}),
    ...(writes === true ? { writes: true } : {}),
  })
  const extra = [tool('self_tool', 'self'), tool('plain_tool'), tool('write_tool', 'self', true)]
  return {
    ...actual,
    MCP_TOOLS: [...actual.MCP_TOOLS, ...extra],
    findMcpTool: (name: string) => extra.find((t) => t.name === name) ?? actual.findMcpTool(name),
  }
})

const bearerAuthn = {
  method: 'assistant_bearer',
  via: 'direct',
  grantId: 11,
  grantSlug: 'grant1',
  oauthClientId: 'assistant-client',
}

type AppOptions = {
  writeAllowed?: boolean
  authn?: Record<string, unknown> | null
  principal?: boolean
  audit?: boolean
  writePerMinute?: number
}

function app(options: AppOptions = {}) {
  const rows: Array<{ action: string; details: Record<string, unknown> }> = []
  const server = express()
  server.use(express.json())
  server.use((req: Request, _res: Response, next: NextFunction) => {
    if (options.audit !== false) {
      req.audit = {
        log: async (event: AuditLogEvent) => {
          rows.push({ action: event.action, details: event.details ?? {} })
        },
      } as never
    }
    next()
  })
  const authn =
    options.authn === undefined
      ? {
          ...bearerAuthn,
          ...(options.writeAllowed != null ? { writeAllowed: options.writeAllowed } : {}),
        }
      : options.authn
  server.use(
    '/mcp',
    createAssistantMcpRouter({
      flagOn: async () => true,
      bearer: {
        authenticate: async (req: Request, _res: Response, next: NextFunction) => {
          if (options.principal !== false) {
            req.principal = {
              homeUserId: 7,
              homeOrgId: 1,
              homeOrgSlug: 'homeorg',
              effectiveOrgSlug: 'homeorg',
              actingAsUserId: null,
              ...(authn != null ? { authn } : {}),
            } as never
          }
          next()
        },
      } as never,
      limiter: new MemoryAssistantLimiter(),
      handle: () => undefined,
      ...(options.writePerMinute != null
        ? {
            writePerMinute: async () => options.writePerMinute!,
            writePerDay: async () => 0,
          }
        : {}),
    }),
  )
  return { server, rows }
}

function call(name: string) {
  return { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: {} } }
}

describe('self-audited MCP tools', () => {
  beforeEach(() => {
    fake.seen.length = 0
  })

  it('binds the outer audit writer with grant fields and the home org, and returns the result as-is', async () => {
    fake.execute = async (ctx) => {
      await ctx.audit!({ mcpTool: 'self_tool', phase: 'attempt', grantSlug: 'spoofed' })
      return { kind: 'result', body: { status: 409, problem: { status: 409 } }, isError: true }
    }
    const { server, rows } = app({ writeAllowed: true })
    const res = await request(server).post('/mcp').send(call('self_tool'))
    expect(res.body.result).toMatchObject({
      isError: true,
      structuredContent: { status: 409, problem: { status: 409 } },
    })
    expect(fake.seen[0]!.writeAllowed).toBe(true)
    expect(rows).toEqual([
      {
        action: 'assistant.mcp',
        details: {
          mcpTool: 'self_tool',
          phase: 'attempt',
          authMethod: 'oauth_bearer_assistant',
          oauthClientId: 'assistant-client',
          grantSlug: 'grant1',
          effectiveOrgSlug: 'homeorg',
          actingOrgSource: 'default',
        },
      },
    ])
  })

  it('writes no router row for a self tool, whatever it returns or throws', async () => {
    const principal = { effectiveOrgSlug: 'homeorg' } as never
    for (const [outcome, body] of [
      [
        { kind: 'ok', body: { x: 1 }, principal },
        { type: '/problems/internal-error', status: 500 },
      ],
      [
        { kind: 'failed', body: { x: 1 }, principal },
        { type: '/problems/internal-error', status: 500 },
      ],
      [{ kind: 'invalid', detail: 'bad input' }, { error: 'bad input' }],
      ['throw', { error: 'self_tool did not finish.' }],
    ] as const) {
      fake.execute = async () => {
        if (outcome === 'throw') throw new Error('boom')
        return outcome as McpToolOutcome
      }
      const { server, rows } = app()
      const res = await request(server).post('/mcp').send(call('self_tool'))
      expect(res.body.result).toMatchObject({ isError: true, structuredContent: body })
      expect(rows).toEqual([])
      expect(fake.seen.at(-1)!.writeAllowed).toBe(false)
    }
  })

  it('gives a self tool no audit writer and no write when the principal has no assistant authn', async () => {
    fake.execute = async () => ({ kind: 'invalid', detail: 'x' })
    for (const authn of [null, { method: 'session', writeAllowed: true }]) {
      const { server } = app({ authn })
      await request(server).post('/mcp').send(call('self_tool'))
      expect(fake.seen.at(-1)!.audit).toBeUndefined()
      expect(fake.seen.at(-1)!.writeAllowed).toBe(false)
    }
    expect(fake.seen).toHaveLength(2)
  })

  it('rejects write arguments and a non-member org before the read-only refusal', async () => {
    const { server, rows } = app()
    const malformed = await request(server)
      .post('/mcp')
      .send({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: {
          name: 'create_iwms_record',
          arguments: {
            resource: 'location_tag',
            data: { name: 'North' },
            practiceSlug: 'other',
          },
        },
      })
    expect(malformed.body.result.isError).toBe(true)
    expect(malformed.body.result.structuredContent.error).toBe(
      'practiceSlug is not a field on this resource.',
    )
    expect(rows).toEqual([])

    const denied = await request(server)
      .post('/mcp')
      .send({
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/call',
        params: {
          name: 'create_iwms_record',
          arguments: {
            resource: 'location_tag',
            data: { name: 'North' },
            orgSlug: 'notamember',
          },
        },
      })
    expect(denied.body.result.structuredContent).toEqual({
      type: '/problems/cross-org-denied',
      status: 403,
    })
    expect(rows).toEqual([
      expect.objectContaining({
        action: 'assistant.mcp',
        details: expect.objectContaining({
          mcpTool: 'create_iwms_record',
          result: 'denied',
          actingOrgSource: 'default',
        }),
      }),
    ])

    const refused = await request(server)
      .post('/mcp')
      .send({
        jsonrpc: '2.0',
        id: 3,
        method: 'tools/call',
        params: {
          name: 'create_iwms_record',
          arguments: { resource: 'location_tag', data: { name: 'North' } },
        },
      })
    expect(refused.body.result.structuredContent).toEqual({
      error: 'This connection cannot make changes.',
    })
  })

  it('does not run a tool when the principal has no home org', async () => {
    fake.execute = async () => ({ kind: 'result', body: { ok: true }, isError: false })
    const bare = express()
    bare.use(express.json())
    bare.use(
      '/mcp',
      createAssistantMcpRouter({
        flagOn: async () => true,
        bearer: {
          authenticate: async (req: Request, _res: Response, next: NextFunction) => {
            req.audit = { log: async () => undefined } as never
            req.principal = {
              homeUserId: 7,
              effectiveOrgSlug: 'homeorg',
              actingAsUserId: null,
              authn: bearerAuthn,
            } as never
            next()
          },
        } as never,
        limiter: new MemoryAssistantLimiter(),
        handle: () => undefined,
      }),
    )
    const res = await request(bare).post('/mcp').send(call('self_tool'))
    expect(res.body.result.structuredContent).toEqual({
      type: '/problems/cross-org-denied',
      status: 403,
    })
    expect(fake.seen).toEqual([])
  })

  it('refuses before any tool runs when the request has no principal or no audit writer', async () => {
    fake.execute = async () => ({ kind: 'invalid', detail: 'x' })
    for (const options of [{ principal: false }, { audit: false }] satisfies AppOptions[]) {
      const { server } = app(options)
      const res = await request(server).post('/mcp').send(call('self_tool'))
      expect(res.status).toBe(500)
    }
    expect(fake.seen).toEqual([])
  })

  it('sends a 401 when a self tool reports the composed token was rejected', async () => {
    fake.execute = async () => ({ kind: 'unauthorized' })
    const { server } = app({ writeAllowed: true })
    const res = await request(server).post('/mcp').send(call('self_tool'))
    expect(res.status).toBe(401)
  })

  it('lists the write tools when the grant may write, and omits them otherwise', async () => {
    const names = async (writeAllowed?: boolean) => {
      const { server } = app(writeAllowed == null ? {} : { writeAllowed })
      const res = await request(server)
        .post('/mcp')
        .send({ jsonrpc: '2.0', id: 1, method: 'tools/list' })
      expect(res.status).toBe(200)
      return (res.body.result.tools as Array<{ name: string; inputSchema: { type?: string } }>).map(
        (tool) => tool.name,
      )
    }
    const closed = await names()
    expect(closed).not.toContain('create_iwms_record')
    expect(closed).not.toContain('update_iwms_record')
    const open = await names(true)
    expect(open).toEqual(expect.arrayContaining(['create_iwms_record', 'update_iwms_record']))
    const { server } = app({ writeAllowed: true })
    const listed = await request(server)
      .post('/mcp')
      .send({ jsonrpc: '2.0', id: 2, method: 'tools/list' })
    for (const tool of listed.body.result.tools as Array<{ inputSchema: { type?: string } }>) {
      expect(tool.inputSchema.type).toBe('object')
    }
  })

  it('charges one write slot per batch call and returns -32000 once the cap is spent', async () => {
    fake.execute = async () => ({ kind: 'result', body: { ok: true }, isError: false })
    const { server, rows } = app({ writeAllowed: true, writePerMinute: 2 })
    const batch = [1, 2, 3].map((id) => ({
      jsonrpc: '2.0',
      id,
      method: 'tools/call',
      params: { name: 'write_tool', arguments: {} },
    }))
    const res = await request(server).post('/mcp').send(batch)
    expect(res.status).toBe(200)
    expect(res.body[0].result).toMatchObject({ isError: false })
    expect(res.body[1].result).toMatchObject({ isError: false })
    expect(res.body[2].error.code).toBe(-32000)
    expect(fake.seen).toHaveLength(2)
    expect(rows).toEqual([])
  })

  it('gives other tools no audit writer', async () => {
    fake.execute = async () => ({ kind: 'invalid', detail: 'x' })
    const { server } = app({ writeAllowed: true })
    await request(server).post('/mcp').send(call('plain_tool'))
    expect(fake.seen[0]).not.toHaveProperty('audit')
    expect(fake.seen[0]!.writeAllowed).toBe(true)
  })
})

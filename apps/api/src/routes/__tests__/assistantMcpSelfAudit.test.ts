import express, { type NextFunction, type Request, type Response } from 'express'
import request from 'supertest'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import type { McpTool, McpToolContext, McpToolOutcome } from '../../mcp/mcpToolContract'
import type * as Tools from '../../mcp/tools'
import type { AuditLogEvent } from '../../services/audit/AuditLogWriter'
import { MemoryAssistantLimiter } from '../../services/assistant/assistantLimiter'
import { createAssistantMcpRouter } from '../assistantMcp'

const fake = vi.hoisted(() => ({
  execute: undefined as unknown as (ctx: McpToolContext) => Promise<McpToolOutcome>,
  seen: [] as McpToolContext[],
}))

vi.mock('../../mcp/tools', async (importOriginal) => {
  const actual = await importOriginal<typeof Tools>()
  const tool = (name: string, audit?: 'self'): McpTool => ({
    name,
    description: name,
    failureMessage: `${name} did not finish.`,
    inputSchema: z.object({}).strict(),
    execute: async (ctx) => {
      fake.seen.push(ctx)
      return fake.execute(ctx)
    },
    ...(audit != null ? { audit } : {}),
  })
  const extra = [tool('self_tool', 'self'), tool('plain_tool')]
  return {
    ...actual,
    MCP_TOOLS: [...actual.MCP_TOOLS, ...extra],
    findMcpTool: (name: string) => extra.find((t) => t.name === name) ?? actual.findMcpTool(name),
  }
})

function app(writeAllowed: boolean | undefined) {
  const rows: Array<{ action: string; details: Record<string, unknown> }> = []
  const server = express()
  server.use(express.json())
  server.use((req: Request, _res: Response, next: NextFunction) => {
    req.audit = {
      log: async (event: AuditLogEvent) => {
        rows.push({ action: event.action, details: event.details ?? {} })
      },
    } as never
    next()
  })
  server.use(
    '/mcp',
    createAssistantMcpRouter({
      flagOn: async () => true,
      bearer: {
        authenticate: async (req: Request, _res: Response, next: NextFunction) => {
          req.principal = {
            homeUserId: 7,
            homeOrgSlug: 'homeorg',
            effectiveOrgSlug: 'homeorg',
            actingAsUserId: null,
            authn: {
              method: 'assistant_bearer',
              via: 'direct',
              grantId: 11,
              grantSlug: 'grant1',
              oauthClientId: 'assistant-client',
              ...(writeAllowed != null ? { writeAllowed } : {}),
            },
          } as never
          next()
        },
      } as never,
      limiter: new MemoryAssistantLimiter(),
      handle: () => undefined,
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
    const { server, rows } = app(true)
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
      const { server, rows } = app(undefined)
      const res = await request(server).post('/mcp').send(call('self_tool'))
      expect(res.body.result).toMatchObject({ isError: true, structuredContent: body })
      expect(rows).toEqual([])
      expect(fake.seen.at(-1)!.writeAllowed).toBe(false)
    }
  })

  it('sends a 401 when a self tool reports the composed token was rejected', async () => {
    fake.execute = async () => ({ kind: 'unauthorized' })
    const { server } = app(true)
    const res = await request(server).post('/mcp').send(call('self_tool'))
    expect(res.status).toBe(401)
  })

  it('gives other tools no audit writer', async () => {
    fake.execute = async () => ({ kind: 'invalid', detail: 'x' })
    const { server } = app(true)
    await request(server).post('/mcp').send(call('plain_tool'))
    expect(fake.seen[0]).not.toHaveProperty('audit')
    expect(fake.seen[0]!.writeAllowed).toBe(true)
  })
})

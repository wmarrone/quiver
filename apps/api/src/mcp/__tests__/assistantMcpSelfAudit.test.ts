import type { IncomingMessage, ServerResponse } from 'node:http'
import express, { type NextFunction, type Request, type Response } from 'express'
import request from 'supertest'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import * as env from '../../config/env'
import type { McpTool, McpToolContext, McpToolOutcome } from '../mcpToolContract'
import type * as Tools from '../tools'
import type { AuditLogEvent } from '../../services/audit/AuditLogWriter'
import * as principalBuild from '../../services/auth/buildPrincipalForUser'
import { Org } from '../../entities/Org'
import { User } from '../../entities/User'
import { MemoryAssistantLimiter } from '../../services/assistant/assistantLimiter'
import { readableOpsScope } from '../../services/operational/readableOpsScope'
import { createAssistantMcpRouter } from '../../routes/assistantMcp'
import { mcpAuditDetailFields, ORG_NOT_MEMBER_READ_ONLY_DETAIL } from '../mcpToolContract'

const fake = vi.hoisted(() => ({
  execute: undefined as unknown as (ctx: McpToolContext) => Promise<McpToolOutcome>,
  seen: [] as McpToolContext[],
}))

vi.mock('../../services/operational/readableOpsScope', () => ({
  readableOpsScope: vi.fn(),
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
  const slugTool: McpTool = {
    name: 'slug_tool',
    description: 'slug_tool',
    failureMessage: 'slug_tool did not finish.',
    inputSchema: z.object({ orgSlug: z.string().optional() }).strict(),
    execute: async (ctx) => {
      fake.seen.push(ctx)
      return fake.execute(ctx)
    },
  }
  const looseTool: McpTool = {
    name: 'loose_tool',
    description: 'loose_tool',
    failureMessage: 'loose_tool did not finish.',
    inputSchema: z.string(),
    execute: async (ctx) => {
      fake.seen.push(ctx)
      return fake.execute(ctx)
    },
  }
  const listed = [
    tool('self_tool', 'self'),
    tool('plain_tool'),
    tool('write_tool', 'self', true),
    slugTool,
  ]
  const extra = [...listed, looseTool]
  return {
    ...actual,
    MCP_TOOLS: [...actual.MCP_TOOLS, ...listed],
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
  /** `null` omits the field. A number sets it. Omitted uses the usual value. */
  homeUserId?: number | null
  homeOrgId?: number | null
  effectiveOrgId?: number
  dataSource?: unknown
  withStores?: boolean
  auditThrows?: boolean
}

function app(options: AppOptions = {}) {
  const rows: Array<{ action: string; details: Record<string, unknown> }> = []
  const server = express()
  server.use(express.json())
  server.use((req: Request, _res: Response, next: NextFunction) => {
    if (options.audit !== false) {
      req.audit = {
        log: async (event: AuditLogEvent) => {
          if (options.auditThrows === true) throw new Error('audit down')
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
              ...(options.homeUserId === null ? {} : { homeUserId: options.homeUserId ?? 7 }),
              ...(options.homeOrgId === null ? {} : { homeOrgId: options.homeOrgId ?? 1 }),
              ...(options.effectiveOrgId != null ? { effectiveOrgId: options.effectiveOrgId } : {}),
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
      ...(options.dataSource != null ? { dataSource: options.dataSource as never } : {}),
      ...(options.withStores
        ? {
            writeIdempotency: {
              claim: async () => ({ kind: 'claimed' as const }),
              store: async () => undefined,
              release: async () => undefined,
            },
            deactivateTokens: {
              issue: async () => ({ kind: 'invalid_grant' as const }),
              claim: async () => ({ kind: 'missing' as const }),
            },
          }
        : {}),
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

const GENERIC_DENIAL = { type: '/problems/cross-org-denied', status: 403 }

describe('self-audited MCP tools', () => {
  beforeEach(() => {
    fake.seen.length = 0
    vi.mocked(readableOpsScope).mockReset()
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

  it('covers router fallbacks the live grant never takes', async () => {
    const principal = { effectiveOrgSlug: 'homeorg' } as never
    fake.execute = async (ctx) => {
      ctx.handle({} as IncomingMessage, {} as ServerResponse)
      return { kind: 'ok', body: { ok: true }, principal }
    }
    const session = await request(app({ authn: { method: 'session' }, withStores: true }).server)
      .post('/mcp')
      .send(call('plain_tool'))
    expect(session.body.result.structuredContent).toEqual({ ok: true })
    expect(fake.seen[0]).toMatchObject({
      defaultOrgId: 1,
      writeIdempotency: expect.any(Object),
      deactivateTokens: expect.any(Object),
    })

    fake.execute = async () => ({ kind: 'rate_limited' })
    const limited = await request(app().server).post('/mcp').send(call('plain_tool'))
    expect(limited.body.error).toMatchObject({ code: -32000, message: 'Rate limit exceeded' })

    fake.execute = async () => ({ kind: 'denied', principal: null })
    const denied = await request(app().server).post('/mcp').send(call('plain_tool'))
    expect(denied.body.result.structuredContent).toEqual({
      type: '/problems/cross-org-denied',
      status: 403,
    })

    fake.execute = async () => ({ kind: 'result', body: { ran: true }, isError: false })
    const missingArgs = await request(app().server)
      .post('/mcp')
      .send({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'plain_tool' } })
    expect(missingArgs.body.result.structuredContent).toEqual({ ran: true })

    for (const params of [null, { name: 1 }, []]) {
      const unknown = await request(app().server)
        .post('/mcp')
        .send({ jsonrpc: '2.0', id: 1, method: 'tools/call', params })
      expect(unknown.body.error.code).toBe(-32602)
    }

    const seenBeforeReject = fake.seen.length
    const rejected = await request(app().server)
      .post('/mcp')
      .send({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name: 'plain_tool', arguments: { extra: true } },
      })
    expect(rejected.body.result.isError).toBe(true)
    expect(rejected.body.result.structuredContent.error).toBe(
      'extra is not a field on this resource.',
    )
    expect(fake.seen).toHaveLength(seenBeforeReject)

    fake.execute = async () => ({ kind: 'result', body: { loose: true }, isError: false })
    const loose = await request(app().server)
      .post('/mcp')
      .send({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name: 'loose_tool', arguments: 'text' },
      })
    expect(loose.body.result.structuredContent).toEqual({ loose: true })

    const seenBeforeUser = fake.seen.length
    const noUser = await request(app({ homeUserId: null }).server)
      .post('/mcp')
      .send(call('plain_tool'))
    expect(noUser.status).toBe(500)
    expect(fake.seen).toHaveLength(seenBeforeUser)

    const allowlist = vi.spyOn(env, 'getAssistantOauthRedirectAllowlist').mockReturnValue([
      { uri: '::not-a-url', displayName: 'Bad' },
      { uri: 'https://connector.example/cb', displayName: 'Ok' },
    ])
    const origin = await request(app().server)
      .post('/mcp')
      .set('Origin', 'https://connector.example')
      .send(call('plain_tool'))
    allowlist.mockRestore()
    expect(origin.status).toBe(200)

    const built = vi.spyOn(principalBuild, 'buildPrincipalForUser').mockResolvedValue({
      kind: 'ok',
      principal: { orgId: 4, effectiveOrgSlug: 'other' } as never,
    })
    fake.execute = async () => ({ kind: 'result', body: { chosen: true }, isError: false })
    const chosen = await request(
      app({
        homeOrgId: null,
        dataSource: { getRepository: () => ({ findOne: async () => ({ id: 7, org: { id: 1 } }) }) },
      }).server,
    )
      .post('/mcp')
      .send({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name: 'slug_tool', arguments: { orgSlug: 'other' } },
      })
    built.mockRestore()
    expect(chosen.body.result.structuredContent).toEqual({ chosen: true })
    expect(fake.seen.at(-1)).not.toHaveProperty('defaultOrgId')

    const missingUser = await request(
      app({
        dataSource: { getRepository: () => ({ findOne: async () => null }) },
      }).server,
    )
      .post('/mcp')
      .send({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name: 'slug_tool', arguments: { orgSlug: 'missing' } },
      })
    expect(missingUser.body.result.structuredContent).toEqual({
      type: '/problems/cross-org-denied',
      status: 403,
    })

    const missed = vi.spyOn(principalBuild, 'buildPrincipalForUser').mockResolvedValue({
      kind: 'miss',
    })
    const notMember = await request(
      app({
        dataSource: {
          getRepository: () => ({ findOne: async () => ({ id: 7, org: { id: 1 } }) }),
        },
      }).server,
    )
      .post('/mcp')
      .send({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name: 'slug_tool', arguments: { orgSlug: 'other' } },
      })
    missed.mockRestore()
    expect(notMember.body.result.structuredContent).toEqual({
      type: '/problems/cross-org-denied',
      status: 403,
    })

    const bare = express()
    bare.use((req, _res, next) => {
      req.body = { id: undefined, method: 1 }
      req.audit = { log: async () => undefined } as never
      req.principal = { homeUserId: 7, homeOrgId: 1, effectiveOrgSlug: 'homeorg' } as never
      next()
    })
    bare.use(
      '/mcp',
      createAssistantMcpRouter({
        flagOn: async () => true,
        bearer: {
          authenticate: async (_req: Request, _res: Response, next: NextFunction) => next(),
        } as never,
        limiter: new MemoryAssistantLimiter(),
        handle: () => undefined,
      }),
    )
    const invalid = await request(bare).post('/mcp')
    expect(invalid.body).toMatchObject({ id: null, error: { code: -32600 } })
  })

  it('tells a readable non-member apart from an unreadable org and an unknown slug', async () => {
    vi.mocked(readableOpsScope).mockResolvedValue({
      scopeOrgIds: [1, 40],
    } as never)
    const built = vi
      .spyOn(principalBuild, 'buildPrincipalForUser')
      .mockImplementation(async (_db, _user, options) => {
        if (options?.orgSlug === 'member') {
          return { kind: 'ok', principal: { orgId: 4, effectiveOrgSlug: 'member' } as never }
        }
        return { kind: 'miss' }
      })
    fake.execute = async () => ({ kind: 'result', body: { chosen: true }, isError: false })
    const orgs: Record<string, { id: number; slug: string }> = {
      member: { id: 4, slug: 'member' },
      child: { id: 40, slug: 'child' },
      stranger: { id: 99, slug: 'stranger' },
    }
    const dataSource = {
      getRepository(entity: object) {
        if (entity === User) {
          return { findOne: async () => ({ id: 7, org: { id: 1 } }) }
        }
        if (entity === Org) {
          return {
            findOne: async (opts: { where?: { slug?: string } }) =>
              orgs[opts.where?.slug ?? ''] ?? null,
          }
        }
        return { findOne: async () => null }
      },
    }
    const server = app({ effectiveOrgId: 1, dataSource }).server
    const callSlug = (id: number, orgSlug: string) =>
      request(server)
        .post('/mcp')
        .send({
          jsonrpc: '2.0',
          id,
          method: 'tools/call',
          params: { name: 'slug_tool', arguments: { orgSlug } },
        })

    const member = await callSlug(1, 'member')
    expect(member.body.result.structuredContent).toEqual({ chosen: true })
    expect(member.body.result.isError).toBe(false)

    const readable = await callSlug(2, 'child')
    expect(readable.body.result.isError).toBe(true)
    expect(readable.body.result.structuredContent).toEqual({
      type: '/problems/org-not-member-read-only',
      status: 403,
      detail: ORG_NOT_MEMBER_READ_ONLY_DETAIL,
      slug: 'child',
      readable: true,
    })
    expect(ORG_NOT_MEMBER_READ_ONLY_DETAIL).toBe(
      "You can read this organization through your network, but you are not a member of it, so you can't act as it or change it. Use list_my_orgs to see the organizations you can act as.",
    )

    const unreadable = await callSlug(3, 'stranger')
    const unknown = await callSlug(4, 'missing')
    expect(unreadable.body.result.structuredContent).toEqual(GENERIC_DENIAL)
    expect(unknown.body.result.structuredContent).toEqual(unreadable.body.result.structuredContent)
    expect(JSON.stringify(unreadable.body)).not.toContain('stranger')
    expect(JSON.stringify(unknown.body)).not.toContain('missing')
    expect(fake.seen).toHaveLength(1)
    built.mockRestore()
  })

  it('denies a chosen org when the data source or the home org id is missing, and does not execute', async () => {
    fake.execute = async () => ({ kind: 'result', body: { ran: true }, isError: false })
    const noStore = await request(app().server)
      .post('/mcp')
      .send({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name: 'slug_tool', arguments: { orgSlug: 'other' } },
      })
    expect(noStore.body.result.structuredContent).toEqual({
      type: '/problems/cross-org-denied',
      status: 403,
    })
    expect(fake.seen).toHaveLength(0)

    const noHome = await request(app({ homeOrgId: null }).server)
      .post('/mcp')
      .send(call('plain_tool'))
    expect(noHome.body.result.structuredContent).toEqual({
      type: '/problems/cross-org-denied',
      status: 403,
    })
    expect(fake.seen).toHaveLength(0)
  })

  it('returns the denial when the audit write throws', async () => {
    fake.execute = async () => ({
      kind: 'denied',
      principal: { effectiveOrgSlug: 'homeorg' } as never,
    })
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const res = await request(app({ auditThrows: true }).server)
      .post('/mcp')
      .send(call('plain_tool'))
    expect(res.status).toBe(200)
    expect(res.body.result.structuredContent).toEqual({
      type: '/problems/cross-org-denied',
      status: 403,
    })
    expect(logged).toHaveBeenCalledWith(expect.stringContaining('assistant_mcp_audit_failed'))
    logged.mockRestore()
  })

  it('returns the tool data when the success audit throws', async () => {
    fake.execute = async () => ({
      kind: 'ok',
      body: { kept: true },
      principal: { effectiveOrgSlug: 'homeorg' } as never,
    })
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const res = await request(app({ auditThrows: true }).server)
      .post('/mcp')
      .send(call('plain_tool'))
    expect(res.status).toBe(200)
    expect(res.body.result.isError).toBe(false)
    expect(res.body.result.structuredContent).toEqual({ kept: true })
    expect(logged).toHaveBeenCalledWith(expect.stringContaining('assistant_mcp_audit_failed'))
    logged.mockRestore()
  })

  it('extracts only non-empty allowlisted fields in mcpAuditDetailFields', () => {
    expect(mcpAuditDetailFields(undefined)).toEqual({})
    expect(
      mcpAuditDetailFields({
        iwmsResource: '',
        adminResource: '',
        targetSlug: '',
        confirmKind: '',
        kpiScopeKind: '',
      }),
    ).toEqual({})
    expect(
      mcpAuditDetailFields({
        iwmsResource: 'location',
        adminResource: 'user',
        targetSlug: 'usr1',
        confirmKind: 'deactivate_user',
        actingOrgSource: 'operator',
        kpiScopeKind: 'org',
        kpiNodeCount: 4,
        kpiMonths: 12,
      }),
    ).toEqual({
      iwmsResource: 'location',
      adminResource: 'user',
      targetSlug: 'usr1',
      confirmKind: 'deactivate_user',
      actingOrgSource: 'operator',
      kpiScopeKind: 'org',
      kpiNodeCount: 4,
      kpiMonths: 12,
    })
    expect(mcpAuditDetailFields({ actingOrgSource: 'default' })).toEqual({
      actingOrgSource: 'default',
    })
    expect(mcpAuditDetailFields({ actingOrgSource: 'chosen' })).toEqual({
      actingOrgSource: 'chosen',
    })
  })
})

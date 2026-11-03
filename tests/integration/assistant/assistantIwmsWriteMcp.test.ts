import request from 'supertest'
import type { Express } from 'express'
import { beforeAll, expect, it, vi } from 'vitest'
import { generateSlug } from '@quiver/types'
import { AppDataSource } from '../../../apps/api/src/db/data-source'
import { AuditLog } from '../../../apps/api/src/entities/AuditLog'
import { LocationTag } from '../../../apps/api/src/entities/LocationTag'
import { PlatformSetting } from '../../../apps/api/src/entities/PlatformSetting'
import { createIntegrationApp } from '../helpers/createIntegrationApp'
import {
  ASSISTANT_REDIRECT_ALLOW,
  connectAssistant,
  setAssistantFlag,
  setPlatformBoolean,
  type ConnectedAssistant,
} from '../helpers/assistantConnect'
import { applyIntegrationAuthEnv } from '../helpers/integrationEnv'
import { seedOrg } from '../seed'
import { describeDb } from '../setup'

const { exchangeAuthorizationCode, refreshWithRefreshToken, revokeRefreshToken } = vi.hoisted(
  () => ({
    exchangeAuthorizationCode: vi.fn(),
    refreshWithRefreshToken: vi.fn(),
    revokeRefreshToken: vi.fn(),
  }),
)

vi.mock('../../../apps/api/src/services/auth/tokenExchange', async (importOriginal) => {
  /* eslint-disable @typescript-eslint/consistent-type-imports -- vitest importOriginal typing */
  const actual =
    await importOriginal<typeof import('../../../apps/api/src/services/auth/tokenExchange')>()
  /* eslint-enable @typescript-eslint/consistent-type-imports */
  return { ...actual, exchangeAuthorizationCode, refreshWithRefreshToken, revokeRefreshToken }
})

const READ_TOOLS = [
  'get_practice',
  'list_practices',
  'list_definitions',
  'get_definition',
  'list_iwms_records',
  'get_iwms_record',
]

async function setPlatformNumber(settingKey: string, value: number): Promise<void> {
  const repo = AppDataSource.getRepository(PlatformSetting)
  const existing = await repo.findOne({ where: { settingKey } })
  if (existing == null) {
    await repo.save(repo.create({ settingKey, valueJson: value }))
    return
  }
  existing.valueJson = value
  await repo.save(existing)
}

function mcp(app: Express, token: string, body: unknown) {
  return request(app).post('/mcp').set('Authorization', `Bearer ${token}`).send(body)
}

function createBody(id: number, key: string, name: string) {
  return {
    jsonrpc: '2.0',
    id,
    method: 'tools/call',
    params: {
      name: 'create_iwms_record',
      arguments: { resource: 'location_tag', idempotencyKey: key, data: { name } },
    },
  }
}

describeDb('integration: assistant IWMS write tools', () => {
  let app: Express
  let signingKey: Parameters<typeof connectAssistant>[1]
  let practice!: ConnectedAssistant
  let practiceOrgId = 0

  async function tagCount(orgId = practiceOrgId) {
    return AppDataSource.getRepository(LocationTag).count({ where: { orgId } })
  }

  async function watermark() {
    const row = await AppDataSource.getRepository(AuditLog)
      .createQueryBuilder('a')
      .orderBy('a.id', 'DESC')
      .getOne()
    return row?.id ?? 0
  }

  async function rowsSince(id: number, userId: number) {
    return AppDataSource.getRepository(AuditLog)
      .createQueryBuilder('a')
      .where('a.id > :id', { id })
      .andWhere('a.actorUserId = :userId', { userId })
      .orderBy('a.id', 'ASC')
      .getMany()
  }

  beforeAll(async () => {
    applyIntegrationAuthEnv()
    process.env.ASSISTANT_OAUTH_REDIRECT_URIS = ASSISTANT_REDIRECT_ALLOW
    delete process.env.PLATFORM_ASSISTANT_MCP_WRITE
    delete process.env.PLATFORM_ASSISTANT_MCP_WRITE_PER_MINUTE
    const sys = await seedOrg(AppDataSource, { name: 'Audit system', type: 0 })
    process.env.AUTH_SYSTEM_AUDIT_ORG_ID = String(sys.id)
    await setAssistantFlag(true)
    const started = await createIntegrationApp(AppDataSource)
    app = started.app
    signingKey = started.idTokenSigningKey
    const org = await seedOrg(AppDataSource, { name: 'Write practice', type: 2 })
    practiceOrgId = org.id
    practice = await connectAssistant(
      app,
      signingKey,
      { exchangeAuthorizationCode, refreshWithRefreshToken },
      org.id,
      `ada@${generateSlug()}.write.test`,
      { write: true },
    )
  })

  it('AC14: tools/list returns 200 and root-object schemas when write is on', async () => {
    const listed = await mcp(app, practice.access, { jsonrpc: '2.0', id: 1, method: 'tools/list' })
    expect(listed.status).toBe(200)
    const tools = listed.body.result.tools as Array<{
      name: string
      inputSchema: { type?: string; oneOf?: unknown; anyOf?: unknown; allOf?: unknown }
    }>
    expect(tools.map((tool) => tool.name)).toEqual([
      ...READ_TOOLS,
      'create_iwms_record',
      'update_iwms_record',
    ])
    for (const tool of tools) {
      expect(tool.inputSchema.type).toBe('object')
      expect(tool.inputSchema.oneOf).toBeUndefined()
      expect(tool.inputSchema.anyOf).toBeUndefined()
      expect(tool.inputSchema.allOf).toBeUndefined()
    }
  })

  it('creates one tag per key, replays the stored body, and shares one mcpCallId across the audit rows', async () => {
    const mark = await watermark()
    const created = await mcp(app, practice.access, createBody(2, 'samekey01', 'Lease one'))
    expect(created.body.result.isError).toBe(false)
    const body = created.body.result.structuredContent.body as { slug: string; name: string }
    expect(body.name).toBe('Lease one')
    expect(await tagCount()).toBe(1)
    const relevant = (await rowsSince(mark, practice.userId)).filter(
      (row) => row.action === 'assistant.mcp' || row.action === 'LOCATION_TAG_CREATED',
    )
    expect(relevant.map((row) => row.action)).toEqual([
      'assistant.mcp',
      'LOCATION_TAG_CREATED',
      'assistant.mcp',
    ])
    const attempt = relevant[0]!.details as { mcpCallId?: string; phase?: string }
    const createdRow = relevant[1]!.details as {
      assistant?: { mcpCallId?: string; grantSlug?: string }
    }
    const result = relevant[2]!.details as { mcpCallId?: string; phase?: string; outcome?: string }
    expect(attempt.phase).toBe('attempt')
    expect(result.phase).toBe('result')
    expect(result.outcome).toBe('ok')
    expect(attempt.mcpCallId).toMatch(/^[0-9a-f]{16}$/)
    expect(createdRow.assistant?.mcpCallId).toBe(attempt.mcpCallId)
    expect(result.mcpCallId).toBe(attempt.mcpCallId)
    expect(createdRow.assistant?.grantSlug).toEqual(expect.any(String))

    const replay = await mcp(app, practice.access, createBody(3, 'samekey01', 'Lease one'))
    expect(replay.body.result.isError).toBe(false)
    expect(replay.body.result.structuredContent.body.slug).toBe(body.slug)
    expect(await tagCount()).toBe(1)
    expect(
      (await rowsSince(relevant[2]!.id, practice.userId)).filter(
        (row) => row.action === 'assistant.mcp',
      ),
    ).toEqual([])

    const mismatch = await mcp(app, practice.access, createBody(4, 'samekey01', 'Lease other'))
    expect(mismatch.body.result.isError).toBe(true)
    expect(mismatch.body.result.structuredContent).toMatchObject({
      status: 422,
      problem: { type: '/problems/idempotency-mismatch', status: 422 },
    })
    expect(await tagCount()).toBe(1)

    const second = await mcp(app, practice.access, createBody(5, 'otherkey01', 'Lease two'))
    expect(second.body.result.isError).toBe(false)
    expect(second.body.result.structuredContent.body.slug).not.toBe(body.slug)
    expect(await tagCount()).toBe(2)
  })

  it('stops the third composing create at a per-minute write cap of 2, and counts an invalid call and a replay', async () => {
    await setPlatformNumber('platform.assistant_mcp_write_per_minute', 2)
    const org = await seedOrg(AppDataSource, { name: 'Capped practice', type: 2 })
    const capped = await connectAssistant(
      app,
      signingKey,
      { exchangeAuthorizationCode, refreshWithRefreshToken },
      org.id,
      `bea@${generateSlug()}.cap.test`,
      { write: true },
    )
    const first = await mcp(app, capped.access, createBody(1, 'capkey01', 'Cap one'))
    const second = await mcp(app, capped.access, createBody(2, 'capkey02', 'Cap two'))
    const third = await mcp(app, capped.access, createBody(3, 'capkey03', 'Cap three'))
    expect(first.body.result.isError).toBe(false)
    expect(second.body.result.isError).toBe(false)
    expect(third.body.error.code).toBe(-32000)
    expect(await tagCount(org.id)).toBe(2)

    const counted = await connectAssistant(
      app,
      signingKey,
      { exchangeAuthorizationCode, refreshWithRefreshToken },
      org.id,
      `cy@${generateSlug()}.cap.test`,
      { write: true },
    )
    const invalid = await mcp(app, counted.access, {
      jsonrpc: '2.0',
      id: 4,
      method: 'tools/call',
      params: {
        name: 'create_iwms_record',
        arguments: { resource: 'location_tag', data: { name: 'Nope' }, practiceSlug: 'other' },
      },
    })
    expect(invalid.body.result.isError).toBe(true)
    const made = await mcp(app, counted.access, createBody(5, 'countkey01', 'Counted'))
    expect(made.body.result.isError).toBe(false)
    const replay = await mcp(app, counted.access, createBody(6, 'countkey01', 'Counted'))
    expect(replay.body.error.code).toBe(-32000)
    expect(await tagCount(org.id)).toBe(3)
  })

  it('hides write tools while the kill switch is off, and a downgraded grant stays read when the switch comes back', async () => {
    await setPlatformNumber('platform.assistant_mcp_write_per_minute', 0)
    await setPlatformBoolean('platform.assistant_mcp_write', false)
    const hidden = await mcp(app, practice.access, { jsonrpc: '2.0', id: 7, method: 'tools/list' })
    const names = (hidden.body.result.tools as Array<{ name: string }>).map((tool) => tool.name)
    expect(names).toEqual(READ_TOOLS)
    const refused = await mcp(app, practice.access, createBody(8, 'offkey0001', 'While off'))
    expect(refused.body.result.isError).toBe(true)
    const read = await mcp(app, practice.access, {
      jsonrpc: '2.0',
      id: 9,
      method: 'tools/call',
      params: { name: 'list_iwms_records', arguments: { resource: 'location_tag' } },
    })
    expect(read.body.result.isError).toBe(false)

    await setPlatformBoolean('platform.assistant_mcp_write', true)
    const downgraded = await practice.agent
      .post('/api/me/assistant-grant/scope')
      .send({ level: 'read' })
    expect(downgraded.status).toBe(204)
    const after = await mcp(app, practice.access, createBody(10, 'backon0001', 'After downgrade'))
    expect(after.body.result.isError).toBe(true)
    expect(await tagCount()).toBe(2)
  })
})

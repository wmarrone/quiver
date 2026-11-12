import request from 'supertest'
import type { Express } from 'express'
import { afterAll, beforeAll, expect, it, vi } from 'vitest'
import { generateSlug } from '@quiver/types'
import { AppDataSource } from '../../../apps/api/src/db/data-source'
import { AssistantOauthGrant } from '../../../apps/api/src/entities/AssistantOauthGrant'
import { AuditLog } from '../../../apps/api/src/entities/AuditLog'
import { LocationTag } from '../../../apps/api/src/entities/LocationTag'
import {
  TypeOrmWriteIdempotency,
  hashIdempotencyData,
} from '../../../apps/api/src/services/assistant/assistantWriteIdempotency'
import { createIntegrationApp } from '../helpers/createIntegrationApp'
import {
  ASSISTANT_REDIRECT_ALLOW,
  connectAssistant,
  setAssistantFlag,
  type ConnectedAssistant,
} from '../helpers/assistantConnect'
import {
  ASSISTANT_SETTINGS_HOOK_TIMEOUT_MS,
  holdAssistantSettings,
  setAssistantSetting,
  type AssistantSettingsHold,
} from '../helpers/assistantSettings'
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

const TAG_FIELDS = [
  'id',
  'slug',
  'orgId',
  'ownerOrgSlug',
  'ownerName',
  'ownerEhrSystem',
  'ownerEhrPracticeId',
  'name',
  'deactivatedAt',
  'createdAt',
  'updatedAt',
] as const

const SENSITIVE_DETAIL_KEYS = new Set(['id', 'orgId', 'taxId', 'accountNumber'])
const TAX_ID = '12-3456789'
const LEGACY_ID = 424242
const LEGACY_ORG_ID = 515151

type IdempotencyRow = {
  data_hash: string
  result_json: string | null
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

function parsedTagData(name: string) {
  return { name, ownerPracticeSlug: null }
}

function assertNoSensitiveDetails(details: Record<string, unknown>, bannedText: string[]): void {
  const walk = (value: unknown): void => {
    if (Array.isArray(value)) {
      for (const item of value) walk(item)
      return
    }
    if (value == null || typeof value !== 'object') return
    for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
      expect(SENSITIVE_DETAIL_KEYS.has(key)).toBe(false)
      expect(key).not.toBe('body')
      walk(child)
    }
  }
  walk(details)
  const text = JSON.stringify(details)
  for (const banned of bannedText) expect(text).not.toContain(banned)
}

describeDb('integration: IWMS MCP redaction leaves HTTP bodies alone', () => {
  let app: Express
  let writer!: ConnectedAssistant
  let writerOrgId = 0
  let settings: AssistantSettingsHold | undefined

  const mcp = (body: unknown) =>
    request(app).post('/mcp').set('Authorization', `Bearer ${writer.access}`).send(body)

  async function idempotencyRow(key: string): Promise<IdempotencyRow | undefined> {
    const rows = (await AppDataSource.query(
      'SELECT `data_hash`, `result_json` FROM `assistant_write_idempotency` WHERE `user_id` = ? AND `idempotency_key` = ?',
      [writer.userId, key],
    )) as IdempotencyRow[]
    return rows[0]
  }

  async function tagDataHash(name: string): Promise<string> {
    const grant = await AppDataSource.getRepository(AssistantOauthGrant).findOneByOrFail({
      userId: writer.userId,
    })
    return hashIdempotencyData(parsedTagData(name), {
      actingOrgId: writerOrgId,
      userId: writer.userId,
      grantId: grant.id,
      resource: 'location_tag',
    })
  }

  async function audits(): Promise<AuditLog[]> {
    return AppDataSource.getRepository(AuditLog).find({
      where: { actorUserId: writer.userId },
      order: { id: 'ASC' },
    })
  }

  beforeAll(async () => {
    settings = await holdAssistantSettings()
    applyIntegrationAuthEnv()
    process.env.ASSISTANT_OAUTH_REDIRECT_URIS = ASSISTANT_REDIRECT_ALLOW
    const sys = await seedOrg(AppDataSource, { name: 'Redaction audit', type: 0 })
    process.env.AUTH_SYSTEM_AUDIT_ORG_ID = String(sys.id)
    await setAssistantFlag(true)
    await setAssistantSetting('platform.assistant_mcp_write', true)
    const started = await createIntegrationApp(AppDataSource)
    app = started.app
    const org = await seedOrg(AppDataSource, { name: 'Redaction practice', type: 2 })
    writerOrgId = org.id
    writer = await connectAssistant(
      app,
      started.idTokenSigningKey,
      { exchangeAuthorizationCode, refreshWithRefreshToken },
      org.id,
      `redact@${generateSlug()}.redact.test`,
      { write: true },
    )
  }, ASSISTANT_SETTINGS_HOOK_TIMEOUT_MS)

  afterAll(async () => {
    await settings?.release()
  })

  it('keeps id and orgId on session reads and the full location-tag body on session writes', async () => {
    const location = await writer.agent
      .post('/api/locations')
      .send({ name: 'Redaction site', type: 'physical', taxId: TAX_ID })
    const unit = await writer.agent.post('/api/operating-units').send({ name: 'Redaction unit' })
    const created = await writer.agent.post('/api/location-tags').send({ name: 'Session tag' })
    expect(location.status).toBe(201)
    expect(unit.status).toBe(201)
    expect(created.status).toBe(201)
    for (const field of TAG_FIELDS) expect(created.body).toHaveProperty(field)
    expect(created.body.id).toEqual(expect.any(Number))
    expect(created.body.orgId).toBe(writerOrgId)
    expect(created.body).not.toHaveProperty('taxId')

    const patched = await writer.agent
      .patch(`/api/location-tags/${created.body.slug as string}`)
      .send({ name: 'Session tag renamed' })
    expect(patched.status).toBe(200)
    for (const field of TAG_FIELDS) expect(patched.body).toHaveProperty(field)
    expect(patched.body.id).toBe(created.body.id)
    expect(patched.body.orgId).toBe(writerOrgId)
    expect(patched.body.name).toBe('Session tag renamed')

    const lists = await Promise.all([
      writer.agent.get('/api/locations'),
      writer.agent.get('/api/operating-units'),
      writer.agent.get('/api/location-tags'),
    ])
    const expected = [
      { slug: location.body.slug as string, id: location.body.id as number },
      { slug: unit.body.slug as string, id: unit.body.id as number },
      { slug: created.body.slug as string, id: created.body.id as number },
    ]
    lists.forEach((res, index) => {
      expect(res.status).toBe(200)
      expect(Array.isArray(res.body)).toBe(true)
      const row = (res.body as { slug: string; id: number; orgId: number }[]).find(
        (item) => item.slug === expected[index]!.slug,
      )
      expect(row?.id).toBe(expected[index]!.id)
      expect(row?.orgId).toBe(writerOrgId)
    })

    const entity = (await audits()).filter((row) =>
      ['LOCATION_CREATED', 'LOCATION_TAG_CREATED', 'LOCATION_TAG_UPDATED'].includes(row.action),
    )
    expect(entity.length).toBeGreaterThan(0)
    for (const row of entity) {
      assertNoSensitiveDetails(row.details, [TAX_ID])
    }
  })

  it('redacts a legacy replay in the response only and stores a fresh create without ids', async () => {
    const legacyKey = 'legacykey01'
    const legacyHash = await tagDataHash('Legacy tag')
    const store = new TypeOrmWriteIdempotency(AppDataSource)
    await store.claim({
      userId: writer.userId,
      key: legacyKey,
      resource: 'location_tag',
      dataHash: legacyHash,
    })
    await store.store({
      userId: writer.userId,
      key: legacyKey,
      result: {
        body: {
          body: {
            id: LEGACY_ID,
            orgId: LEGACY_ORG_ID,
            slug: 'legacy-slug',
            name: 'Legacy tag',
            ownerEhrSystem: 3,
            ownerEhrPracticeId: 'ehr-keep',
          },
          created: true,
        },
        isError: false,
      },
    })
    const seeded = await idempotencyRow(legacyKey)
    const tagsBefore = await AppDataSource.getRepository(LocationTag).count({
      where: { orgId: writerOrgId },
    })

    const replay = await mcp(createBody(1, legacyKey, 'Legacy tag'))
    expect(replay.status).toBe(200)
    expect(replay.body.result.isError).toBe(false)
    expect(replay.body.result.structuredContent).toEqual({
      body: {
        slug: 'legacy-slug',
        name: 'Legacy tag',
        ownerEhrSystem: 3,
        ownerEhrPracticeId: 'ehr-keep',
      },
      created: true,
    })
    expect(JSON.stringify(replay.body.result.structuredContent)).not.toContain(String(LEGACY_ID))
    expect(JSON.stringify(replay.body.result.structuredContent)).not.toContain(
      String(LEGACY_ORG_ID),
    )
    expect(await idempotencyRow(legacyKey)).toEqual(seeded)
    expect(seeded?.data_hash).toBe(legacyHash)
    expect(seeded?.result_json).toContain(`"id":${LEGACY_ID}`)
    expect(seeded?.result_json).toContain(`"orgId":${LEGACY_ORG_ID}`)
    expect(
      await AppDataSource.getRepository(LocationTag).count({ where: { orgId: writerOrgId } }),
    ).toBe(tagsBefore)

    const freshKey = 'freshkey001'
    const beforeAudits = await audits()
    const created = await mcp(createBody(2, freshKey, 'Fresh tag'))
    expect(created.status).toBe(200)
    expect(created.body.result.isError).toBe(false)
    const freshBody = created.body.result.structuredContent.body as Record<string, unknown>
    expect(freshBody.name).toBe('Fresh tag')
    expect(freshBody).not.toHaveProperty('id')
    expect(freshBody).not.toHaveProperty('orgId')
    const stored = await idempotencyRow(freshKey)
    expect(stored?.data_hash).toBe(await tagDataHash('Fresh tag'))
    const storedResult = JSON.parse(stored?.result_json ?? 'null') as {
      body: { body: Record<string, unknown> }
      isError: boolean
    }
    expect(storedResult).toEqual({
      body: { body: freshBody },
      isError: false,
    })
    expect(storedResult.body.body).not.toHaveProperty('id')
    expect(storedResult.body.body).not.toHaveProperty('orgId')

    const added = (await audits()).filter(
      (row) => !beforeAudits.some((prior) => prior.id === row.id),
    )
    const mcpRows = added.filter((row) => row.action === 'assistant.mcp')
    const entityRows = added.filter((row) => row.action === 'LOCATION_TAG_CREATED')
    expect(mcpRows.length).toBeGreaterThan(0)
    expect(entityRows).toHaveLength(1)
    for (const row of [...mcpRows, ...entityRows]) {
      assertNoSensitiveDetails(row.details, [TAX_ID, String(LEGACY_ORG_ID)])
    }
  })
})

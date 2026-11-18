import request from 'supertest'
import type { Express } from 'express'
import { afterAll, beforeAll, expect, it, vi } from 'vitest'
import { generateSlug } from '@quiver/types'
import { AppDataSource } from '../../../apps/api/src/db/data-source'
import { AssistantOauthGrant } from '../../../apps/api/src/entities/AssistantOauthGrant'
import { AuditLog } from '../../../apps/api/src/entities/AuditLog'
import { LocationTag } from '../../../apps/api/src/entities/LocationTag'
import {
  IDEMPOTENCY_WINDOW_MS,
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
import { seedOrg, seedUser } from '../seed'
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

type Row = {
  user_id: number
  idempotency_key: string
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

/** A store whose clock sits past the window, so the rows it writes are already expired. */
function expiredStore() {
  return new TypeOrmWriteIdempotency(
    AppDataSource,
    () => new Date(Date.now() - IDEMPOTENCY_WINDOW_MS - 60_000),
  )
}

describeDb('integration: assistant write idempotency on MySQL', () => {
  let app: Express
  let writer!: ConnectedAssistant
  let writerOrgId = 0
  let settings: AssistantSettingsHold | undefined

  const mcp = (body: unknown) =>
    request(app).post('/mcp').set('Authorization', `Bearer ${writer.access}`).send(body)

  async function rows(userId: number): Promise<Row[]> {
    return (await AppDataSource.query(
      'SELECT `user_id`, `idempotency_key`, `data_hash`, `result_json` FROM `assistant_write_idempotency` WHERE `user_id` = ? ORDER BY `idempotency_key`',
      [userId],
    )) as Row[]
  }

  async function tagNames(): Promise<string[]> {
    const tags = await AppDataSource.getRepository(LocationTag).find({
      where: { orgId: writerOrgId },
    })
    return tags.map((tag) => tag.name).sort()
  }

  async function tagDataHash(name: string): Promise<string> {
    const grant = await AppDataSource.getRepository(AssistantOauthGrant).findOneByOrFail({
      userId: writer.userId,
    })
    return hashIdempotencyData(
      { name, ownerPracticeSlug: null },
      {
        actingOrgId: writerOrgId,
        userId: writer.userId,
        grantId: grant.id,
        resource: 'location_tag',
      },
    )
  }

  async function mcpRowsFor(userId: number): Promise<number> {
    return AppDataSource.getRepository(AuditLog).count({
      where: { actorUserId: userId, action: 'assistant.mcp' },
    })
  }

  beforeAll(async () => {
    settings = await holdAssistantSettings()
    applyIntegrationAuthEnv()
    process.env.ASSISTANT_OAUTH_REDIRECT_URIS = ASSISTANT_REDIRECT_ALLOW
    const sys = await seedOrg(AppDataSource, { name: 'Audit system', type: 0 })
    process.env.AUTH_SYSTEM_AUDIT_ORG_ID = String(sys.id)
    await setAssistantFlag(true)
    await setAssistantSetting('platform.assistant_mcp_write', true)
    const started = await createIntegrationApp(AppDataSource)
    app = started.app
    const org = await seedOrg(AppDataSource, { name: 'Idempotency practice', type: 2 })
    writerOrgId = org.id
    writer = await connectAssistant(
      app,
      started.idTokenSigningKey,
      { exchangeAuthorizationCode, refreshWithRefreshToken },
      org.id,
      `ida@${generateSlug()}.idem.test`,
      { write: true },
    )
  }, ASSISTANT_SETTINGS_HOOK_TIMEOUT_MS)

  afterAll(async () => {
    await settings?.release()
  })

  it('returns the 409 in-progress result for a claimed key with no result, and composes nothing', async () => {
    const store = new TypeOrmWriteIdempotency(AppDataSource)
    const claim = await store.claim({
      userId: writer.userId,
      key: 'pendingkey1',
      resource: 'location_tag',
      dataHash: await tagDataHash('Pending'),
    })
    expect(claim).toEqual({ kind: 'claimed' })
    const namesBefore = await tagNames()
    const auditsBefore = await mcpRowsFor(writer.userId)

    const res = await mcp(createBody(1, 'pendingkey1', 'Pending'))
    expect(res.body.result.isError).toBe(true)
    expect(res.body.result.structuredContent).toEqual({
      status: 409,
      problem: {
        type: '/problems/idempotency-in-progress',
        title:
          'Create already in progress. Retry later with the same idempotency key and never start a new create.',
        status: 409,
      },
    })
    expect(await tagNames()).toEqual(namesBefore)
    expect(await mcpRowsFor(writer.userId)).toBe(auditsBefore)
    expect(
      (await rows(writer.userId)).find((row) => row.idempotency_key === 'pendingkey1'),
    ).toMatchObject({ result_json: null })
  })

  it('replaces an expired row, so the same key with new data creates', async () => {
    const old = expiredStore()
    await old.claim({
      userId: writer.userId,
      key: 'expiredkey1',
      resource: 'location_tag',
      dataHash: await tagDataHash('Old name'),
    })
    await old.store({
      userId: writer.userId,
      key: 'expiredkey1',
      result: { body: { body: { slug: 'oldslug', name: 'Old name' } }, isError: false },
    })

    const res = await mcp(createBody(2, 'expiredkey1', 'New name'))
    expect(res.body.result.isError).toBe(false)
    expect(res.body.result.structuredContent.body).toMatchObject({ name: 'New name' })
    expect(res.body.result.structuredContent.body.slug).not.toBe('oldslug')
    expect(await tagNames()).toContain('New name')
    const stored = (await rows(writer.userId)).filter(
      (row) => row.idempotency_key === 'expiredkey1',
    )
    expect(stored).toHaveLength(1)
    expect(stored[0]!.data_hash).not.toBe(await tagDataHash('Old name'))
    expect(stored[0]!.result_json).toContain('New name')
    expect(stored[0]!.result_json).not.toContain('oldslug')
  })

  it("purges the caller's expired rows on claim and leaves another user's expired rows alone", async () => {
    const other = await seedUser(AppDataSource, {
      orgId: writerOrgId,
      email: `other@${generateSlug()}.idem.test`,
    })
    const old = expiredStore()
    for (const userId of [writer.userId, other.id]) {
      await old.claim({
        userId,
        key: 'stalekey01',
        resource: 'location_tag',
        dataHash: 'a'.repeat(64),
      })
    }

    const fresh = new TypeOrmWriteIdempotency(AppDataSource)
    await expect(
      fresh.claim({
        userId: writer.userId,
        key: 'freshkey01',
        resource: 'location_tag',
        dataHash: 'b'.repeat(64),
      }),
    ).resolves.toEqual({ kind: 'claimed' })

    const mine = (await rows(writer.userId)).map((row) => row.idempotency_key)
    expect(mine).toContain('freshkey01')
    expect(mine).not.toContain('stalekey01')
    expect(await rows(other.id)).toEqual([
      expect.objectContaining({ user_id: other.id, idempotency_key: 'stalekey01' }),
    ])
  })
})

import type { IncomingMessage, ServerResponse } from 'node:http'
import request from 'supertest'
import type { Express } from 'express'
import { afterAll, beforeAll, expect, it, vi } from 'vitest'
import { generateSlug } from '@quiver/types'
import { AppDataSource } from '../../../apps/api/src/db/data-source'
import { AuditLog } from '../../../apps/api/src/entities/AuditLog'
import { LocationTag } from '../../../apps/api/src/entities/LocationTag'
import { composedWrite } from '../../../apps/api/src/mcp/composedWrite'
import { IWMS_WRITE_OUTCOME_UNKNOWN } from '../../../apps/api/src/mcp/iwmsWriteTool'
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

const READ_TOOLS = [
  'list_my_orgs',
  'get_my_account',
  'get_platform_status',
  'get_org_status',
  'get_security_events',
  'list_admin_records',
  'get_admin_record',
  'get_user_access',
  'list_feature_holders',
  'get_access_history',
  'get_practice',
  'list_practices',
  'list_definitions',
  'get_definition',
  'list_iwms_records',
  'get_iwms_record',
  'get_document_download_url',
  'preview_iwms_deactivation',
  'get_kpi_scope_tree',
  'get_kpi_history',
]

const WRITE_ON_TOOLS = [
  'list_my_orgs',
  'get_my_account',
  'get_platform_status',
  'get_org_status',
  'get_security_events',
  'list_admin_records',
  'get_admin_record',
  'get_user_access',
  'list_feature_holders',
  'get_access_history',
  'get_practice',
  'list_practices',
  'list_definitions',
  'get_definition',
  'list_iwms_records',
  'get_iwms_record',
  'create_iwms_record',
  'confirm_document',
  'get_document_download_url',
  'update_iwms_record',
  'preview_iwms_deactivation',
  'deactivate_iwms_record',
  'get_kpi_scope_tree',
  'get_kpi_history',
  'create_admin_record',
  'update_admin_record',
  'delete_admin_record',
  'run_operator_action',
  'preview_admin_change',
  'apply_admin_change',
  'bulk_invite_users',
  'copy_user_access',
]

const ENTITY_AUDIT_TRIGGER = 'qvr124_it_fail_location_tag_audit'

function mcp(app: Express, token: string, body: unknown) {
  return request(app).post('/mcp').set('Authorization', `Bearer ${token}`).send(body)
}

function createBody(id: number, key: string | null, name: string) {
  return {
    jsonrpc: '2.0',
    id,
    method: 'tools/call',
    params: {
      name: 'create_iwms_record',
      arguments: {
        resource: 'location_tag',
        ...(key != null ? { idempotencyKey: key } : {}),
        data: { name },
      },
    },
  }
}

describeDb('integration: assistant IWMS write tools', () => {
  let app: Express
  let signingKey: Parameters<typeof connectAssistant>[1]
  let practice!: ConnectedAssistant
  let practiceOrgId = 0
  let settings: AssistantSettingsHold | undefined

  const handle = (req: IncomingMessage, res: ServerResponse) => {
    ;(app as unknown as (a: IncomingMessage, b: ServerResponse, n: () => void) => void)(
      req,
      res,
      () => undefined,
    )
  }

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

  async function connectWriter(orgName: string, local: string) {
    const org = await seedOrg(AppDataSource, { name: orgName, type: 2 })
    const connected = await connectAssistant(
      app,
      signingKey,
      { exchangeAuthorizationCode, refreshWithRefreshToken },
      org.id,
      `${local}@${generateSlug()}.write.test`,
      { write: true },
    )
    return { org, connected }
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
    signingKey = started.idTokenSigningKey
    const { org, connected } = await connectWriter('Write practice', 'ada')
    practiceOrgId = org.id
    practice = connected
  }, ASSISTANT_SETTINGS_HOOK_TIMEOUT_MS)

  afterAll(async () => {
    await AppDataSource.query(`DROP TRIGGER IF EXISTS \`${ENTITY_AUDIT_TRIGGER}\``)
    await settings?.release()
  })

  it('AC14: tools/list returns 200 and root-object schemas when write is on', async () => {
    const listed = await mcp(app, practice.access, { jsonrpc: '2.0', id: 1, method: 'tools/list' })
    expect(listed.status).toBe(200)
    const tools = listed.body.result.tools as Array<{
      name: string
      inputSchema: { type?: string; oneOf?: unknown; anyOf?: unknown; allOf?: unknown }
    }>
    expect(tools.map((tool) => tool.name)).toEqual(WRITE_ON_TOOLS)
    for (const tool of tools) {
      expect(tool.inputSchema.type).toBe('object')
      expect(tool.inputSchema.oneOf).toBeUndefined()
      expect(tool.inputSchema.anyOf).toBeUndefined()
      expect(tool.inputSchema.allOf).toBeUndefined()
    }
  })

  it('creates one tag per key, replays the stored body, and shares one mcpCallId across the audit rows', async () => {
    const before = await tagCount()
    const mark = await watermark()
    const created = await mcp(app, practice.access, createBody(2, 'samekey01', 'Lease one'))
    expect(created.body.result.isError).toBe(false)
    const body = created.body.result.structuredContent.body as { slug: string; name: string }
    expect(body.name).toBe('Lease one')
    expect(await tagCount()).toBe(before + 1)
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
    expect(await tagCount()).toBe(before + 1)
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
    expect(await tagCount()).toBe(before + 1)

    const second = await mcp(app, practice.access, createBody(5, 'otherkey01', 'Lease two'))
    expect(second.body.result.isError).toBe(false)
    expect(second.body.result.structuredContent.body.slug).not.toBe(body.slug)
    expect(await tagCount()).toBe(before + 2)
  })

  it('stops the third composing create at a per-minute write cap of 2, and counts an invalid call and a replay', async () => {
    await setAssistantSetting('platform.assistant_mcp_write_per_minute', 2)
    try {
      const { org, connected: capped } = await connectWriter('Capped practice', 'bea')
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
    } finally {
      await setAssistantSetting('platform.assistant_mcp_write_per_minute', null)
    }
  })

  it('AC8: at the default per-minute limit of 300, write 301 returns -32000 and creates nothing', async () => {
    await setAssistantSetting('platform.assistant_mcp_write_per_minute', null)
    const { org, connected: busy } = await connectWriter('Default limit practice', 'dee')
    let id = 0
    for (let post = 0; post < 30; post += 1) {
      const batch = Array.from({ length: 10 }, () => {
        id += 1
        return createBody(id, null, `Default ${id}`)
      })
      const res = await mcp(app, busy.access, batch)
      expect(res.status).toBe(200)
      for (const reply of res.body as Array<{ result?: { isError: boolean } }>) {
        expect(reply.result?.isError, `write ${id}`).toBe(false)
      }
    }
    expect(await tagCount(org.id)).toBe(300)
    const mark = await watermark()
    const over = await mcp(app, busy.access, createBody(301, null, 'Default 301'))
    expect(over.body.error.code).toBe(-32000)
    expect(await tagCount(org.id)).toBe(300)
    expect(
      (await rowsSince(mark, busy.userId)).filter((row) => row.action === 'assistant.mcp'),
    ).toEqual([])
  }, 300_000)

  it('AC7: a real entity-audit insert failure after save records outcome unknown and returns the fixed result', async () => {
    const { org, connected: audited } = await connectWriter('Audit failure practice', 'eve')
    await AppDataSource.query(`DROP TRIGGER IF EXISTS \`${ENTITY_AUDIT_TRIGGER}\``)
    await AppDataSource.query(
      `CREATE TRIGGER \`${ENTITY_AUDIT_TRIGGER}\` BEFORE INSERT ON \`audit_log\` FOR EACH ROW
       BEGIN
         IF NEW.\`action\` = 'LOCATION_TAG_CREATED' AND NEW.\`actor_user_id\` = ${Number(audited.userId)} THEN
           SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'forced entity audit failure';
         END IF;
       END`,
    )
    try {
      const mark = await watermark()
      const res = await mcp(app, audited.access, createBody(1, null, 'Audit fails'))
      expect(res.body.result.isError).toBe(true)
      expect(res.body.result.structuredContent).toEqual(IWMS_WRITE_OUTCOME_UNKNOWN)
      expect(await tagCount(org.id)).toBe(1)
      const rows = await rowsSince(mark, audited.userId)
      expect(rows.filter((row) => row.action === 'LOCATION_TAG_CREATED')).toEqual([])
      const mcpRows = rows
        .filter((row) => row.action === 'assistant.mcp')
        .map((row) => row.details as { phase?: string; outcome?: string; mcpCallId?: string })
      expect(mcpRows.map((row) => row.phase)).toEqual(['attempt', 'result'])
      expect(mcpRows[1]).toMatchObject({ outcome: 'unknown', mcpCallId: mcpRows[0]!.mcpCallId })
    } finally {
      await AppDataSource.query(`DROP TRIGGER IF EXISTS \`${ENTITY_AUDIT_TRIGGER}\``)
    }
  })

  it('kill switch off: hides write tools, refuses a replay and a composed write at the setting gate, and a downgraded grant stays read when it comes back', async () => {
    const { org, connected } = await connectWriter('Kill switch practice', 'gia')
    const replayKey = 'offreplay1'
    const made = await mcp(app, connected.access, createBody(6, replayKey, 'Before off'))
    expect(made.body.result.isError).toBe(false)
    const before = await tagCount(org.id)

    await setAssistantSetting('platform.assistant_mcp_write', false)
    try {
      const hidden = await mcp(app, connected.access, {
        jsonrpc: '2.0',
        id: 7,
        method: 'tools/list',
      })
      const names = (hidden.body.result.tools as Array<{ name: string }>).map((tool) => tool.name)
      expect(names).toEqual(READ_TOOLS)

      const mark = await watermark()
      const replay = await mcp(app, connected.access, createBody(8, replayKey, 'Before off'))
      expect(replay.body.result.isError).toBe(true)
      expect(replay.body.result.structuredContent).not.toHaveProperty('body')
      expect(JSON.stringify(replay.body.result)).not.toContain('Before off')
      const fresh = await mcp(app, connected.access, createBody(9, 'offkey0001', 'While off'))
      expect(fresh.body.result.isError).toBe(true)
      expect(await tagCount(org.id)).toBe(before)
      expect(
        (await rowsSince(mark, connected.userId)).filter((row) => row.action === 'assistant.mcp'),
      ).toEqual([])

      const callId = generateSlug().toLowerCase().padEnd(16, '0').slice(0, 16)
      const composed = await composedWrite({
        handle,
        method: 'POST',
        path: '/api/location-tags',
        body: JSON.stringify({ name: 'Composed while off' }),
        mcpCallId: callId,
        authorization: `Bearer ${connected.access}`,
        remoteAddress: '203.0.113.10',
      })
      expect(composed.status).toBe(403)
      const refusals = (await rowsSince(mark, connected.userId)).filter(
        (row) =>
          row.action === 'AUTHZ_FORBIDDEN' &&
          (row.details as { assistant?: { mcpCallId?: string } }).assistant?.mcpCallId === callId,
      )
      expect(refusals.map((row) => row.details)).toEqual([
        expect.objectContaining({ reason: 'write_not_permitted', gate: 'setting' }),
      ])
      expect(await tagCount(org.id)).toBe(before)

      const read = await mcp(app, connected.access, {
        jsonrpc: '2.0',
        id: 10,
        method: 'tools/call',
        params: { name: 'list_iwms_records', arguments: { resource: 'location_tag' } },
      })
      expect(read.body.result.isError).toBe(false)
    } finally {
      await setAssistantSetting('platform.assistant_mcp_write', true)
    }

    const downgraded = await connected.agent
      .post('/api/me/assistant-grant/scope')
      .send({ level: 'read' })
    expect(downgraded.status).toBe(204)
    const after = await mcp(app, connected.access, createBody(11, 'backon0001', 'After downgrade'))
    expect(after.body.result.isError).toBe(true)
    expect(await tagCount(org.id)).toBe(before)
  })
})

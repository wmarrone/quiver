import type { IncomingMessage, ServerResponse } from 'node:http'
import request from 'supertest'
import type { Express } from 'express'
import { afterAll, beforeAll, expect, it, vi } from 'vitest'
import { generateSlug } from '@quiver/types'
import { AppDataSource } from '../../../apps/api/src/db/data-source'
import { AuditLog } from '../../../apps/api/src/entities/AuditLog'
import { LocationTag } from '../../../apps/api/src/entities/LocationTag'
import { dispatchComposed } from '../../../apps/api/src/mcp/composedGet'
import { composedWrite } from '../../../apps/api/src/mcp/composedWrite'
import { createComposedRequest } from '../../../apps/api/src/mcp/composeRequest'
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

describeDb('integration: assistant write gate', () => {
  let app: Express
  let practice!: ConnectedAssistant
  let practiceOrgId = 0
  let tagSlug = ''
  let settings: AssistantSettingsHold | undefined

  const handle = (req: IncomingMessage, res: ServerResponse) => {
    ;(app as unknown as (a: IncomingMessage, b: ServerResponse, n: () => void) => void)(
      req,
      res,
      () => undefined,
    )
  }

  const compose = (method: 'POST' | 'PATCH', path: string, mcpCallId: string) =>
    composedWrite({
      handle,
      method,
      path,
      body: JSON.stringify({ name: 'Lease renewal 2027' }),
      mcpCallId,
      authorization: `Bearer ${practice.access}`,
      remoteAddress: '203.0.113.10',
    })

  async function refusal(mcpCallId: string) {
    const rows = await AppDataSource.getRepository(AuditLog)
      .createQueryBuilder('a')
      .where('a.actorUserId = :id', { id: practice.userId })
      .andWhere('a.action = :action', { action: 'AUTHZ_FORBIDDEN' })
      .getMany()
    return rows.filter((row) => {
      const assistant = (row.details as { assistant?: { mcpCallId?: string } }).assistant
      return assistant?.mcpCallId === mcpCallId
    })
  }

  async function tagCount() {
    return AppDataSource.getRepository(LocationTag).count({ where: { orgId: practiceOrgId } })
  }

  beforeAll(async () => {
    settings = await holdAssistantSettings()
    applyIntegrationAuthEnv()
    process.env.ASSISTANT_OAUTH_REDIRECT_URIS = ASSISTANT_REDIRECT_ALLOW
    const sys = await seedOrg(AppDataSource, { name: 'Audit system', type: 0 })
    process.env.AUTH_SYSTEM_AUDIT_ORG_ID = String(sys.id)
    await setAssistantFlag(true)
    await setAssistantSetting('platform.assistant_mcp_write', false)
    const started = await createIntegrationApp(AppDataSource)
    app = started.app
    const org = await seedOrg(AppDataSource, { name: 'Write gate practice', type: 2 })
    practiceOrgId = org.id
    practice = await connectAssistant(
      app,
      started.idTokenSigningKey,
      { exchangeAuthorizationCode, refreshWithRefreshToken },
      org.id,
      `ada@${generateSlug()}.gate.test`,
    )
    const tag = await practice.agent.post('/api/location-tags').send({ name: 'Clinic' })
    expect(tag.status).toBe(201)
    tagSlug = tag.body.slug as string
  }, ASSISTANT_SETTINGS_HOOK_TIMEOUT_MS)

  afterAll(async () => {
    await settings?.release()
  })

  it('returns 401 before verification for direct Bearer writes', async () => {
    const before = await tagCount()
    const bearer = `Bearer ${practice.access}`
    const post = await request(app)
      .post('/api/location-tags')
      .set('Authorization', bearer)
      .send({ name: 'X' })
    const patch = await request(app)
      .patch(`/api/location-tags/${tagSlug}`)
      .set('Authorization', bearer)
      .send({ name: 'X' })
    const del = await request(app)
      .delete(`/api/location-tags/${tagSlug}`)
      .set('Authorization', bearer)
    const scope = await request(app)
      .post('/api/me/assistant-grant/scope')
      .set('Authorization', bearer)
      .send({ level: 'read' })
    const members = await request(app)
      .put(`/api/operating-units/${tagSlug}/members`)
      .set('Authorization', bearer)
      .send({ leafUnitSlugs: [], locationSlugs: [] })
    const profile = await request(app)
      .patch('/api/org-profile')
      .set('Authorization', bearer)
      .send({ notes: 'x' })
    const contact = await request(app)
      .post('/api/contacts')
      .set('Authorization', bearer)
      .send({ firstName: 'Ada', lastName: 'Lovelace' })
    const locationImport = await request(app)
      .post('/api/locations/import')
      .set('Authorization', bearer)
      .send({})
    const equipmentImport = await request(app)
      .post('/api/equipment/import')
      .set('Authorization', bearer)
      .send({})
    const directWrites = await Promise.all(
      (
        [
          ['post', '/api/locations'],
          ['patch', `/api/locations/${tagSlug}`],
          ['post', '/api/operating-units'],
          ['patch', `/api/operating-units/${tagSlug}`],
          ['patch', `/api/contacts/${tagSlug}`],
          ['post', '/api/vendors'],
          ['patch', `/api/vendors/${tagSlug}`],
          ['post', '/api/equipment'],
          ['patch', `/api/equipment/${tagSlug}`],
          ['post', '/api/vendor-contracts'],
          ['patch', `/api/vendor-contracts/${tagSlug}`],
          ['post', '/api/ops-licenses'],
          ['patch', `/api/ops-licenses/${tagSlug}`],
        ] as const
      ).map(([method, path]) =>
        request(app)[method](path).set('Authorization', bearer).send({ name: 'X' }),
      ),
    )
    for (const res of [
      post,
      patch,
      del,
      scope,
      members,
      profile,
      contact,
      locationImport,
      equipmentImport,
      ...directWrites,
    ]) {
      expect(res.status).toBe(401)
    }
    expect(await tagCount()).toBe(before)
  })

  it('refuses a composed create with the setting gate while the write switch is off', async () => {
    const before = await tagCount()
    const callId = generateSlug().toLowerCase().padEnd(16, '0').slice(0, 16)
    const res = await compose('POST', '/api/location-tags', callId)
    expect(res.status).toBe(403)
    expect(res.body).toMatchObject({ type: '/problems/forbidden', status: 403 })
    expect(await tagCount()).toBe(before)
    const rows = await refusal(callId)
    expect(rows).toHaveLength(1)
    expect(rows[0]!.details).toMatchObject({
      via: 'assistant_bearer',
      reason: 'write_not_permitted',
      gate: 'setting',
      assistant: { via: 'mcp', mcpCallId: callId },
    })
    expect(rows[0]!.actorUserId).toBe(practice.userId)
  })

  it('allows composed PUT only for operating-unit members, and refuses the other shapes at the allowlist', async () => {
    const before = await tagCount()
    const membersId = generateSlug().toLowerCase().padEnd(16, '0').slice(0, 16)
    const membersCall = createComposedRequest({
      url: `/api/operating-units/${tagSlug}/members`,
      method: 'PUT',
      body: '{"leafUnitSlugs":[],"locationSlugs":[]}',
      mcpCallId: membersId,
      authorization: `Bearer ${practice.access}`,
      remoteAddress: '203.0.113.10',
    })
    const members = await dispatchComposed(handle, membersCall, undefined)
    expect(members.status).toBe(403)
    const membersRows = await refusal(membersId)
    expect(membersRows.map((row) => (row.details as { gate: string }).gate)).toEqual(['setting'])

    for (const [method, path] of [
      ['PUT', `/api/location-tags/${tagSlug}`],
      ['DELETE', `/api/location-tags/${tagSlug}`],
      ['POST', '/api/me/assistant-grant/scope'],
      ['PUT', `/api/operating-units/${tagSlug}`],
      ['PUT', `/api/operating-units/${tagSlug}/members/extra`],
      ['PUT', `/api/operating-units/${tagSlug}/members/`],
      ['PUT', `/api/operating-units/%2Fmembers`],
      ['PUT', '/api/operating-units//members'],
      ['PUT', `/api/Operating-units/${tagSlug}/members`],
      ['PATCH', `/api/operating-units/${tagSlug}/members`],
      ['DELETE', `/api/operating-units/${tagSlug}/members`],
      ['PUT', '/api/org-profile'],
      ['PATCH', `/api/locations/${tagSlug}/members`],
      ['POST', `/api/contacts/${tagSlug}/members`],
      ['PUT', '/api/contacts'],
    ] as const) {
      const callId = generateSlug().toLowerCase().padEnd(16, '0').slice(0, 16)
      const call = createComposedRequest({
        url: path,
        method: 'POST',
        body: '{"level":"read"}',
        mcpCallId: callId,
        authorization: `Bearer ${practice.access}`,
        remoteAddress: '203.0.113.10',
      })
      call.req.method = method
      const res = await dispatchComposed(handle, call, undefined)
      expect(res.status, `${method} ${path}`).toBe(403)
      const rows = await refusal(callId)
      expect(rows.map((row) => (row.details as { gate: string }).gate)).toEqual(['allowlist'])
    }
    expect(await tagCount()).toBe(before)
    const scopeChanges = await AppDataSource.getRepository(AuditLog).count({
      where: { actorUserId: practice.userId, action: 'assistant.scope_change' },
    })
    expect(scopeChanges).toBe(0)
    const tag = await AppDataSource.getRepository(LocationTag).findOneByOrFail({ slug: tagSlug })
    expect(tag.deactivatedAt).toBeNull()
  })

  it('keeps composed reads working for a read-only grant', async () => {
    const call = createComposedRequest({
      url: '/api/location-tags',
      authorization: `Bearer ${practice.access}`,
      remoteAddress: '203.0.113.10',
    })
    const res = await dispatchComposed(handle, call, undefined)
    expect(res.status).toBe(200)
    expect(res.body).toEqual(expect.arrayContaining([expect.objectContaining({ slug: tagSlug })]))
  })
})

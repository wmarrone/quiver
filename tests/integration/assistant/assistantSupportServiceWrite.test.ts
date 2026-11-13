import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Express } from 'express'
import { afterAll, beforeAll, expect, it, vi } from 'vitest'
import { ORG_TYPE_BY_KEY, RELATIONSHIP_CONTEXT_BY_KEY, generateSlug } from '@quiver/types'
import { AppDataSource } from '../../../apps/api/src/db/data-source'
import { LocationTag } from '../../../apps/api/src/entities/LocationTag'
import { Org } from '../../../apps/api/src/entities/Org'
import { OrgRelationship } from '../../../apps/api/src/entities/OrgRelationship'
import { runOrgDeactivation } from '../../../apps/api/src/services/orgRelationships/deactivateIncidentEdges'
import { composedWrite } from '../../../apps/api/src/mcp/composedWrite'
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
import { seedOrg, seedRelationship } from '../seed'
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

const supportServiceType = ORG_TYPE_BY_KEY.get('support_service')!.code
const practiceType = ORG_TYPE_BY_KEY.get('aud_practice')!.code
const supportServiceContext = RELATIONSHIP_CONTEXT_BY_KEY.get('support_service')!.code

describeDb('integration: assistant support-service write', () => {
  let app: Express
  let assistant!: ConnectedAssistant
  let practiceOrgId = 0
  let practiceSlug = ''
  let serviceOrgId = 0
  let edgeId = 0
  let settings: AssistantSettingsHold | undefined

  const handle = (req: IncomingMessage, res: ServerResponse) => {
    ;(app as unknown as (a: IncomingMessage, b: ServerResponse, n: () => void) => void)(
      req,
      res,
      () => undefined,
    )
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
    const service = await seedOrg(AppDataSource, {
      name: 'Support service',
      type: supportServiceType,
    })
    serviceOrgId = service.id
    const practice = await seedOrg(AppDataSource, { name: 'Covered practice', type: practiceType })
    practiceOrgId = practice.id
    practiceSlug = practice.slug
    const edge = await seedRelationship(AppDataSource, {
      sourceOrgId: service.id,
      targetOrgId: practice.id,
      context: supportServiceContext,
      isHipaaBa: true,
    })
    edgeId = edge.id
    assistant = await connectAssistant(
      app,
      started.idTokenSigningKey,
      { exchangeAuthorizationCode, refreshWithRefreshToken },
      service.id,
      `ada@${generateSlug()}.ss.test`,
      { write: true },
    )
  }, ASSISTANT_SETTINGS_HOOK_TIMEOUT_MS)

  afterAll(async () => {
    await settings?.release()
  })

  it('AC13: removing a Support Service edge stops an assistant write to that practice; QVR-36 extends this to a soft-deleted edge and a deactivated-then-reactivated org', async () => {
    const created = await composedWrite({
      handle,
      method: 'POST',
      path: '/api/location-tags',
      body: JSON.stringify({ name: 'Covered clinic', ownerPracticeSlug: practiceSlug }),
      mcpCallId: 'ac13create000001',
      authorization: `Bearer ${assistant.access}`,
      remoteAddress: '203.0.113.20',
    })
    expect(created.status).toBe(201)
    expect(
      await AppDataSource.getRepository(LocationTag).count({ where: { orgId: practiceOrgId } }),
    ).toBe(1)

    await AppDataSource.getRepository(OrgRelationship).delete({ id: edgeId })

    const denied = await composedWrite({
      handle,
      method: 'POST',
      path: '/api/location-tags',
      body: JSON.stringify({ name: 'After removal', ownerPracticeSlug: practiceSlug }),
      mcpCallId: 'ac13denied000001',
      authorization: `Bearer ${assistant.access}`,
      remoteAddress: '203.0.113.20',
    })
    expect(denied.status).toBe(404)
    expect(
      await AppDataSource.getRepository(LocationTag).count({ where: { orgId: practiceOrgId } }),
    ).toBe(1)
  })

  it('a soft-deleted Support Service edge stops an assistant write to that practice', async () => {
    const practice = await seedOrg(AppDataSource, {
      name: `Soft practice ${generateSlug()}`,
      type: practiceType,
    })
    const edge = await seedRelationship(AppDataSource, {
      sourceOrgId: serviceOrgId,
      targetOrgId: practice.id,
      context: supportServiceContext,
      isHipaaBa: true,
    })
    const created = await composedWrite({
      handle,
      method: 'POST',
      path: '/api/location-tags',
      body: JSON.stringify({ name: 'Before soft delete', ownerPracticeSlug: practice.slug }),
      mcpCallId: 'ac13softok000001',
      authorization: `Bearer ${assistant.access}`,
      remoteAddress: '203.0.113.21',
    })
    expect(created.status).toBe(201)

    edge.deactivatedAt = new Date()
    await AppDataSource.getRepository(OrgRelationship).save(edge)

    const denied = await composedWrite({
      handle,
      method: 'POST',
      path: '/api/location-tags',
      body: JSON.stringify({ name: 'After soft delete', ownerPracticeSlug: practice.slug }),
      mcpCallId: 'ac13softdeny0001',
      authorization: `Bearer ${assistant.access}`,
      remoteAddress: '203.0.113.21',
    })
    expect(denied.status).toBe(404)
  })

  it('deactivating a practice and reactivating it keeps assistant writes denied', async () => {
    const practice = await seedOrg(AppDataSource, {
      name: 'Reactivated practice',
      type: practiceType,
    })
    const edge = await seedRelationship(AppDataSource, {
      sourceOrgId: serviceOrgId,
      targetOrgId: practice.id,
      context: supportServiceContext,
      isHipaaBa: true,
    })
    const created = await composedWrite({
      handle,
      method: 'POST',
      path: '/api/location-tags',
      body: JSON.stringify({ name: 'Before deactivate', ownerPracticeSlug: practice.slug }),
      mcpCallId: 'ac13reactok00001',
      authorization: `Bearer ${assistant.access}`,
      remoteAddress: '203.0.113.22',
    })
    expect(created.status).toBe(201)

    const loaded = await AppDataSource.getRepository(Org).findOneByOrFail({ id: practice.id })
    await AppDataSource.transaction(async (manager) => {
      await runOrgDeactivation(manager, loaded)
    })
    loaded.deactivatedAt = null
    await AppDataSource.getRepository(Org).save(loaded)

    const edgeAfter = await AppDataSource.getRepository(OrgRelationship).findOneByOrFail({
      id: edge.id,
    })
    expect(edgeAfter.deactivatedAt).not.toBeNull()

    const denied = await composedWrite({
      handle,
      method: 'POST',
      path: '/api/location-tags',
      body: JSON.stringify({ name: 'After reactivate', ownerPracticeSlug: practice.slug }),
      mcpCallId: 'ac13reactdeny001',
      authorization: `Bearer ${assistant.access}`,
      remoteAddress: '203.0.113.22',
    })
    expect(denied.status).toBe(404)
  })
})

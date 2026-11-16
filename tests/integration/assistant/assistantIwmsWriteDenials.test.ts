import request from 'supertest'
import type { Express } from 'express'
import { afterAll, beforeAll, expect, it, vi } from 'vitest'
import { generateSlug, NONCLINICAL_SCOPE_BY_KEY, RELATIONSHIP_CONTEXT_BY_KEY } from '@quiver/types'
import { AppDataSource } from '../../../apps/api/src/db/data-source'
import { AuditLog } from '../../../apps/api/src/entities/AuditLog'
import { LocationTag } from '../../../apps/api/src/entities/LocationTag'
import { OperatingUnit } from '../../../apps/api/src/entities/OperatingUnit'
import { OrgFeatureGrant } from '../../../apps/api/src/entities/OrgFeatureGrant'
import { UserOperatingUnitGrant } from '../../../apps/api/src/entities/UserOperatingUnitGrant'
import { UserOrgMembership } from '../../../apps/api/src/entities/UserOrgMembership'
import { ORG_NOT_MEMBER_RECORD_DETAIL } from '../../../apps/api/src/mcp/mcpToolContract'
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

const FACILITIES = 'operational.facilities.manage'

type Tag = { slug: string; name: string; orgId: number }

function toolCall(id: number, name: string, args: unknown) {
  return { jsonrpc: '2.0', id, method: 'tools/call', params: { name, arguments: args } }
}

function createArgs(name: string, ownerPracticeSlug?: string) {
  return {
    resource: 'location_tag',
    data: { name, ...(ownerPracticeSlug != null ? { ownerPracticeSlug } : {}) },
  }
}

/**
 * A route refusal keeps the problem title. A cross-org refusal is type and status only,
 * unless the route marked the target readable, which the tool explains.
 */
function deniedResult(cookie: request.Response) {
  const body = cookie.body as {
    type: string
    title: string
    status: number
    readable?: boolean
    slug?: string
  }
  if (body.type === '/problems/cross-org-denied' && body.readable === true && body.slug != null) {
    return {
      type: '/problems/org-not-member-read-only',
      status: 403,
      detail: ORG_NOT_MEMBER_RECORD_DETAIL,
      slug: body.slug,
      readable: true,
    }
  }
  if (body.type === '/problems/cross-org-denied') {
    return { type: body.type, status: cookie.status }
  }
  return {
    status: cookie.status,
    problem: { type: body.type, title: body.title, status: body.status },
  }
}

describeDb('integration: assistant IWMS write denials (AC6)', () => {
  let app: Express
  let signingKey: Parameters<typeof connectAssistant>[1]
  let settings: AssistantSettingsHold | undefined
  let id = 0

  const mcp = (who: ConnectedAssistant, name: string, args: unknown) =>
    request(app)
      .post('/mcp')
      .set('Authorization', `Bearer ${who.access}`)
      .send(toolCall(++id, name, args))

  const connect = (orgId: number, local: string, admin = true) =>
    connectAssistant(
      app,
      signingKey,
      { exchangeAuthorizationCode, refreshWithRefreshToken },
      orgId,
      `${local}@${generateSlug()}.deny.test`,
      { write: true, admin },
    )

  async function seedTag(orgId: number, name: string): Promise<Tag> {
    const repo = AppDataSource.getRepository(LocationTag)
    const saved = await repo.save(repo.create({ orgId, name, deactivatedAt: null }))
    return { slug: saved.slug, name: saved.name, orgId }
  }

  async function tagSnapshot(orgIds: number[]) {
    const tags = await AppDataSource.getRepository(LocationTag).find({
      where: orgIds.map((orgId) => ({ orgId })),
      order: { id: 'ASC' },
    })
    return tags.map((tag) => ({ orgId: tag.orgId, slug: tag.slug, name: tag.name }))
  }

  async function lastResultRow(userId: number) {
    return AppDataSource.getRepository(AuditLog).findOne({
      where: { action: 'assistant.mcp', actorUserId: userId },
      order: { id: 'DESC' },
    })
  }

  /** Runs the cookie request and the tool call, and checks both refuse alike and change no tag. */
  async function expectDenied(opts: {
    who: ConnectedAssistant
    orgIds: number[]
    cookie: () => Promise<request.Response>
    tool: string
    args: unknown
    status: number
    type?: string
    outcome: 'denied' | 'invalid'
  }) {
    const before = await tagSnapshot(opts.orgIds)
    const cookie = await opts.cookie()
    expect(cookie.status, JSON.stringify(cookie.body)).toBe(opts.status)
    if (opts.type != null) expect(cookie.body.type).toBe(opts.type)
    const tool = await mcp(opts.who, opts.tool, opts.args)
    expect(tool.body.result.isError).toBe(true)
    expect(tool.body.result.structuredContent).toEqual(deniedResult(cookie))
    expect(await tagSnapshot(opts.orgIds)).toEqual(before)
    expect((await lastResultRow(opts.who.userId))?.details).toMatchObject({
      phase: 'result',
      outcome: opts.outcome,
      status: opts.status,
    })
  }

  let practiceOrgId = 0
  let practiceTag!: Tag
  let admin!: ConnectedAssistant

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
    const practice = await seedOrg(AppDataSource, { name: 'Deny practice', type: 2 })
    practiceOrgId = practice.id
    practiceTag = await seedTag(practice.id, 'Home tag')
    admin = await connect(practice.id, 'admin')
  }, ASSISTANT_SETTINGS_HOOK_TIMEOUT_MS)

  afterAll(async () => {
    await settings?.release()
  })

  it('refuses a create and an update without operational.facilities.manage', async () => {
    const org = await seedOrg(AppDataSource, { name: 'No facilities practice', type: 2 })
    const tag = await seedTag(org.id, 'Kept name')
    const who = await connect(org.id, 'nofac')
    const grants = AppDataSource.getRepository(OrgFeatureGrant)
    await grants.update({ orgId: org.id, featureKey: FACILITIES }, { enabled: false })
    expect(
      await grants.count({ where: { orgId: org.id, featureKey: FACILITIES, enabled: true } }),
    ).toBe(0)

    await expectDenied({
      who,
      orgIds: [org.id],
      cookie: () => who.agent.post('/api/location-tags').send({ name: 'Blocked' }),
      tool: 'create_iwms_record',
      args: createArgs('Blocked'),
      status: 403,
      type: '/problems/forbidden',
      outcome: 'denied',
    })
    await expectDenied({
      who,
      orgIds: [org.id],
      cookie: () => who.agent.patch(`/api/location-tags/${tag.slug}`).send({ name: 'Renamed' }),
      tool: 'update_iwms_record',
      args: { resource: 'location_tag', slug: tag.slug, data: { name: 'Renamed' } },
      status: 403,
      type: '/problems/forbidden',
      outcome: 'denied',
    })
  })

  it('refuses a read-edge portfolio user writing a member practice through ownerPracticeSlug', async () => {
    const network = await seedOrg(AppDataSource, { name: 'Deny network', type: 1 })
    const member = await seedOrg(AppDataSource, { name: 'Deny member practice', type: 2 })
    await seedRelationship(AppDataSource, {
      sourceOrgId: network.id,
      targetOrgId: member.id,
      context: RELATIONSHIP_CONTEXT_BY_KEY.get('portfolio')!.code,
    })
    const memberTag = await seedTag(member.id, 'Member tag')
    const reader = await connect(network.id, 'netread', false)
    await AppDataSource.getRepository(UserOrgMembership).update(
      { userId: reader.userId, orgId: network.id },
      { nonclinicalScope: NONCLINICAL_SCOPE_BY_KEY.get('practice')!.code },
    )
    const memberSlug = member.slug

    await expectDenied({
      who: reader,
      orgIds: [network.id, member.id],
      cookie: () =>
        reader.agent
          .post('/api/location-tags')
          .send({ name: 'Edge create', ownerPracticeSlug: memberSlug }),
      tool: 'create_iwms_record',
      args: createArgs('Edge create', memberSlug),
      status: 403,
      type: '/problems/cross-org-denied',
      outcome: 'denied',
    })
    await expectDenied({
      who: reader,
      orgIds: [network.id, member.id],
      cookie: () =>
        reader.agent.patch(`/api/location-tags/${memberTag.slug}`).send({ name: 'Edge rename' }),
      tool: 'update_iwms_record',
      args: { resource: 'location_tag', slug: memberTag.slug, data: { name: 'Edge rename' } },
      status: 403,
      type: '/problems/cross-org-denied',
      outcome: 'denied',
    })

    const fullEdge = await connect(network.id, 'netadmin')
    const allowed = await mcp(fullEdge, 'create_iwms_record', createArgs('Full edge', memberSlug))
    expect(allowed.body.result.isError).toBe(false)
    expect(allowed.body.result.structuredContent.body).toMatchObject({
      name: 'Full edge',
      ownerOrgSlug: memberSlug,
    })
  })

  it('refuses a unit-scoped user', async () => {
    const unitRepo = AppDataSource.getRepository(OperatingUnit)
    const unit = await unitRepo.save(
      unitRepo.create({ orgId: practiceOrgId, name: 'North', code: null, deactivatedAt: null }),
    )
    const unitUser = await connect(practiceOrgId, 'unit')
    await AppDataSource.getRepository(UserOrgMembership).update(
      { userId: unitUser.userId, orgId: practiceOrgId },
      { nonclinicalScope: NONCLINICAL_SCOPE_BY_KEY.get('units')!.code },
    )
    await AppDataSource.getRepository(UserOperatingUnitGrant).save({
      userId: unitUser.userId,
      orgId: practiceOrgId,
      operatingUnitId: unit.id,
    })

    await expectDenied({
      who: unitUser,
      orgIds: [practiceOrgId],
      cookie: () => unitUser.agent.post('/api/location-tags').send({ name: 'Unit create' }),
      tool: 'create_iwms_record',
      args: createArgs('Unit create'),
      status: 403,
      outcome: 'denied',
    })
    await expectDenied({
      who: unitUser,
      orgIds: [practiceOrgId],
      cookie: () =>
        unitUser.agent
          .patch(`/api/location-tags/${practiceTag.slug}`)
          .send({ name: 'Unit rename' }),
      tool: 'update_iwms_record',
      args: { resource: 'location_tag', slug: practiceTag.slug, data: { name: 'Unit rename' } },
      status: 403,
      outcome: 'denied',
    })
  })

  it('refuses a cross-org slug from an unrelated practice', async () => {
    const other = await seedOrg(AppDataSource, { name: 'Unrelated practice', type: 2 })
    const otherTag = await seedTag(other.id, 'Not yours')
    const otherSlug = other.slug

    await expectDenied({
      who: admin,
      orgIds: [practiceOrgId, other.id],
      cookie: () =>
        admin.agent.patch(`/api/location-tags/${otherTag.slug}`).send({ name: 'Taken over' }),
      tool: 'update_iwms_record',
      args: { resource: 'location_tag', slug: otherTag.slug, data: { name: 'Taken over' } },
      status: 404,
      type: '/problems/not-found',
      outcome: 'invalid',
    })
    await expectDenied({
      who: admin,
      orgIds: [practiceOrgId, other.id],
      cookie: () =>
        admin.agent
          .post('/api/location-tags')
          .send({ name: 'Planted', ownerPracticeSlug: otherSlug }),
      tool: 'create_iwms_record',
      args: createArgs('Planted', otherSlug),
      status: 404,
      type: '/problems/not-found',
      outcome: 'invalid',
    })
  })
})

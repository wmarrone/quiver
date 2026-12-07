import request from 'supertest'
import type { Express } from 'express'
import { afterAll, beforeAll, expect, it, vi } from 'vitest'
import {
  ACTIVE_ORG_UNAVAILABLE,
  generateSlug,
  IWMS_LIST_RESOURCES,
  PLATFORM_ORG_TYPE_CODE,
  NONCLINICAL_SCOPE_BY_KEY,
  ORG_NOT_MEMBER_READ_ONLY,
  ORG_TYPE_BY_KEY,
  RELATIONSHIP_CONTEXT_BY_KEY,
} from '@quiver/types'
import { grantEligiblePersonFeaturesForTest } from '../../../apps/api/src/__tests__/helpers/grantPersonFeatureForTest'
import { AppDataSource } from '../../../apps/api/src/db/data-source'
import { AssistantWriteIdempotency } from '../../../apps/api/src/entities/AssistantWriteIdempotency'
import { AuditLog } from '../../../apps/api/src/entities/AuditLog'
import { Org } from '../../../apps/api/src/entities/Org'
import { ExpressSession } from '../../../apps/api/src/entities/ExpressSession'
import { LocationTag } from '../../../apps/api/src/entities/LocationTag'
import { RateLimitHit } from '../../../apps/api/src/entities/RateLimitHit'
import { UserOperatingUnitGrant } from '../../../apps/api/src/entities/UserOperatingUnitGrant'
import { UserOrgMembership } from '../../../apps/api/src/entities/UserOrgMembership'
import * as composeRequest from '../../../apps/api/src/mcp/composeRequest'
import {
  ORG_NOT_MEMBER_READ_ONLY_DETAIL,
  ORG_NOT_MEMBER_RECORD_DETAIL,
} from '../../../apps/api/src/mcp/mcpToolContract'
import { IWMS_RECORDS } from '../../../apps/api/src/mcp/iwmsRecordCatalog'
import * as principalBuild from '../../../apps/api/src/services/auth/buildPrincipalForUser'
import {
  ASSISTANT_MCP_USER_PER_MINUTE,
  assistantLimit,
} from '../../../apps/api/src/services/assistant/assistantLimiter'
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
import { seedNetworkIwmsAssignments, seedOrg, seedRelationship } from '../seed'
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

const PRACTICE = ORG_TYPE_BY_KEY.get('aud_practice')!.code
const NETWORK = ORG_TYPE_BY_KEY.get('network')!.code
const SUPPORT = ORG_TYPE_BY_KEY.get('support_service')!.code
const PORTFOLIO = RELATIONSHIP_CONTEXT_BY_KEY.get('portfolio')!.code
const HOLDING = RELATIONSHIP_CONTEXT_BY_KEY.get('holding')!.code
const STAKEHOLDER = RELATIONSHIP_CONTEXT_BY_KEY.get('stakeholder')!.code
const SUPPORT_EDGE = RELATIONSHIP_CONTEXT_BY_KEY.get('support_service')!.code
const PRACTICE_SCOPE = NONCLINICAL_SCOPE_BY_KEY.get('practice')!.code
const UNITS_SCOPE = NONCLINICAL_SCOPE_BY_KEY.get('units')!.code
const DENIED = { type: '/problems/cross-org-denied', status: 403 }

function collectedSlugs(body: unknown): string[] {
  const found: string[] = []
  const walk = (value: unknown): void => {
    if (Array.isArray(value)) {
      for (const item of value) walk(item)
      return
    }
    if (value == null || typeof value !== 'object') return
    for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
      if (key === 'slug' && typeof child === 'string') found.push(child)
      else walk(child)
    }
  }
  walk(body)
  return found.sort()
}
const UNAVAILABLE = { type: ACTIVE_ORG_UNAVAILABLE, status: 403 }

const EVERY_TOOL: Array<[string, unknown]> = [
  ['list_my_orgs', {}],
  ['get_practice', {}],
  ['list_practices', {}],
  ['list_definitions', {}],
  ['get_definition', { id: 'metric.example' }],
  ['list_iwms_records', { resource: 'location_tag' }],
  ['get_iwms_record', { resource: 'location_tag', slug: 'ab12cd' }],
  ['create_iwms_record', { resource: 'location_tag', data: { name: 'Nope' } }],
  ['update_iwms_record', { resource: 'location_tag', slug: 'ab12cd', data: { name: 'Nope' } }],
  ['preview_iwms_deactivation', { resource: 'location_tag', slug: 'ab12cd' }],
  [
    'deactivate_iwms_record',
    { resource: 'location_tag', slug: 'ab12cd', confirmToken: 'ab'.repeat(32) },
  ],
  ['get_kpi_scope_tree', {}],
  ['get_kpi_history', {}],
]

describeDb('integration: acting org on the assistant payload', () => {
  let app: Express
  let signingKey: Parameters<typeof connectAssistant>[1]
  let settings: AssistantSettingsHold | undefined
  let rpcId = 0

  beforeAll(async () => {
    settings = await holdAssistantSettings()
    applyIntegrationAuthEnv()
    process.env.ASSISTANT_OAUTH_REDIRECT_URIS = ASSISTANT_REDIRECT_ALLOW
    const sys = await seedOrg(AppDataSource, { name: 'Acting audit', type: 0 })
    process.env.AUTH_SYSTEM_AUDIT_ORG_ID = String(sys.id)
    await setAssistantFlag(true)
    await setAssistantSetting('platform.assistant_mcp_write', true)
    const started = await createIntegrationApp(AppDataSource)
    app = started.app
    signingKey = started.idTokenSigningKey
  }, ASSISTANT_SETTINGS_HOOK_TIMEOUT_MS)

  afterAll(async () => {
    await settings?.release()
  })

  function connect(orgId: number, local: string, admin = true) {
    return connectAssistant(
      app,
      signingKey,
      { exchangeAuthorizationCode, refreshWithRefreshToken },
      orgId,
      `${local}@${generateSlug()}.acting.test`,
      { write: true, admin },
    )
  }

  async function addMembership(
    userId: number,
    orgId: number,
    flags: { isAdmin: boolean; isProvider?: boolean; scope: number },
  ) {
    await AppDataSource.getRepository(UserOrgMembership).save({
      userId,
      orgId,
      isAdmin: flags.isAdmin,
      isProvider: flags.isProvider ?? false,
      nonclinicalScope: flags.scope,
      deactivatedAt: null,
    })
    await grantEligiblePersonFeaturesForTest(AppDataSource, userId, orgId)
  }

  async function mcp(who: ConnectedAssistant, name: string, args: unknown) {
    rpcId += 1
    return request(app)
      .post('/mcp')
      .set('Authorization', `Bearer ${who.access}`)
      .send({ jsonrpc: '2.0', id: rpcId, method: 'tools/call', params: { name, arguments: args } })
  }

  async function activeTags(orgId: number) {
    const tags = await AppDataSource.getRepository(LocationTag).find({ where: { orgId } })
    return tags.filter((tag) => tag.deactivatedAt == null).length
  }

  async function sessionFor(userId: number) {
    const rows = await AppDataSource.getRepository(ExpressSession).find()
    const matches = rows.flatMap((row) => {
      let data: { passport?: { user?: number }; activeOrgId?: number }
      try {
        data = JSON.parse(row.data) as { passport?: { user?: number }; activeOrgId?: number }
      } catch {
        return []
      }
      return data.passport?.user === userId ? [{ sid: row.sid, data }] : []
    })
    expect(matches).toHaveLength(1)
    return matches[0]!
  }

  async function setLimitHits(limitKey: string, hits: number) {
    await AppDataSource.query(
      `INSERT INTO \`rate_limit_hit\` (\`limit_key\`, \`hits\`, \`expires_at\`)
       VALUES (?, ?, ?)
       ON DUPLICATE KEY UPDATE \`hits\` = VALUES(\`hits\`), \`expires_at\` = VALUES(\`expires_at\`)`,
      [limitKey, hits, new Date(Date.now() + 10 * 60_000)],
    )
  }

  it('AC1: an admin-only write succeeds in the non-default org and is refused on the default org', async () => {
    const home = await seedOrg(AppDataSource, { name: 'Default not admin', type: PRACTICE })
    const other = await seedOrg(AppDataSource, { name: 'Admin elsewhere', type: PRACTICE })
    const who = await connect(home.id, 'pcc', false)
    await addMembership(who.userId, other.id, { isAdmin: true, scope: PRACTICE_SCOPE })
    const homeBefore = await activeTags(home.id)

    const acted = await mcp(who, 'create_iwms_record', {
      resource: 'location_tag',
      orgSlug: other.slug,
      data: { name: 'Admin tag' },
    })
    expect(acted.body.result?.isError, JSON.stringify(acted.body)).toBe(false)
    expect(await activeTags(other.id)).toBe(1)

    const refused = await mcp(who, 'create_iwms_record', {
      resource: 'location_tag',
      data: { name: 'Default tag' },
    })
    expect(refused.body.result?.isError).toBe(true)
    expect(refused.body.result?.structuredContent?.problem?.type).toBe('/problems/forbidden')
    expect(await activeTags(home.id)).toBe(homeBefore)
  })

  it('a practice non-admin with no orgSlug gets the feature-gate denial', async () => {
    const home = await seedOrg(AppDataSource, { name: 'Feature gate practice', type: PRACTICE })
    const who = await connect(home.id, 'featgate', false)
    const refused = await mcp(who, 'create_iwms_record', {
      resource: 'location_tag',
      data: { name: 'No slug' },
    })
    expect(refused.body.result?.isError).toBe(true)
    expect(refused.body.result?.structuredContent).toEqual({
      status: 403,
      problem: {
        type: '/problems/forbidden',
        title: 'Access denied',
        status: 403,
      },
    })
  })

  it('AC5(b): a membership that dies between composed calls is denied and writes no row', async () => {
    const home = await seedOrg(AppDataSource, { name: 'Mid-call practice', type: PRACTICE })
    const who = await connect(home.id, 'mid')
    const real = principalBuild.buildPrincipalForUser

    const kill = (at: number) => {
      let strictCalls = 0
      return vi
        .spyOn(principalBuild, 'buildPrincipalForUser')
        .mockImplementation(async (...args) => {
          if (args[2]?.strict === true) {
            strictCalls += 1
            if (strictCalls >= at) {
              await AppDataSource.getRepository(UserOrgMembership).update(
                { userId: who.userId, orgId: home.id },
                { deactivatedAt: new Date() },
              )
            }
          }
          return real(...args)
        })
    }

    const readSpy = kill(3)
    try {
      const read = await mcp(who, 'get_practice', { orgSlug: home.slug })
      expect(read.body.result?.structuredContent, JSON.stringify(read.body)).toEqual(UNAVAILABLE)
      expect(read.body.result?.structuredContent).not.toHaveProperty('practice')
      expect(read.body.result?.structuredContent).not.toHaveProperty('locations')
      expect(read.body.result?.structuredContent).not.toHaveProperty('operatingUnits')
    } finally {
      readSpy.mockRestore()
    }

    await AppDataSource.getRepository(UserOrgMembership).update(
      { userId: who.userId, orgId: home.id },
      { deactivatedAt: null },
    )
    const before = await activeTags(home.id)
    const writeSpy = kill(2)
    try {
      const write = await mcp(who, 'create_iwms_record', {
        resource: 'location_tag',
        orgSlug: home.slug,
        idempotencyKey: `mid${generateSlug()}`.slice(0, 16),
        data: { name: 'Should not land' },
      })
      expect(write.body.result?.structuredContent, JSON.stringify(write.body)).toEqual(UNAVAILABLE)
    } finally {
      writeSpy.mockRestore()
    }
    expect(await activeTags(home.id)).toBe(before)

    const later = async (name: string, args: Record<string, unknown>, at: number) => {
      await AppDataSource.getRepository(UserOrgMembership).update(
        { userId: who.userId, orgId: home.id },
        { deactivatedAt: null },
      )
      const spy = kill(at)
      try {
        const result = await mcp(who, name, { ...args, orgSlug: home.slug })
        expect(result.body.result?.structuredContent, name).toEqual(UNAVAILABLE)
      } finally {
        spy.mockRestore()
      }
    }
    await later('list_practices', {}, 2)
    await later('list_definitions', {}, 2)
    await later('get_definition', { id: 'kpi.revenue' }, 2)
    await later('list_iwms_records', { resource: 'location_tag' }, 2)
    await later('get_iwms_record', { resource: 'location_tag', slug: 'ab12cd' }, 2)
    await later('preview_iwms_deactivation', { resource: 'location_tag', slug: 'ab12cd' }, 2)

    await AppDataSource.getRepository(UserOrgMembership).update(
      { userId: who.userId, orgId: home.id },
      { deactivatedAt: null },
    )
    let builds = 0
    const listSpy = vi
      .spyOn(principalBuild, 'buildPrincipalForUser')
      .mockImplementation(async (...args) => {
        builds += 1
        if (builds >= 2) {
          await AppDataSource.getRepository(UserOrgMembership).update(
            { userId: who.userId, orgId: home.id },
            { deactivatedAt: new Date() },
          )
        }
        return real(...args)
      })
    try {
      const listed = await mcp(who, 'list_my_orgs', {})
      expect(listed.status).toBe(401)
      expect(JSON.stringify(listed.body)).not.toContain(home.slug)
    } finally {
      listSpy.mockRestore()
    }
  })

  it('AC6: acting as the unit-scoped org hides the other unit, and the default org does not', async () => {
    const home = await seedOrg(AppDataSource, { name: 'Unrestricted home', type: PRACTICE })
    const other = await seedOrg(AppDataSource, { name: 'Unit practice', type: PRACTICE })
    const who = await connect(home.id, 'wide')
    const host = await connect(other.id, 'host')
    const north = await host.agent.post('/api/operating-units').send({ name: 'North' })
    const south = await host.agent.post('/api/operating-units').send({ name: 'South' })
    expect(north.status, JSON.stringify(north.body)).toBe(201)
    expect(south.status, JSON.stringify(south.body)).toBe(201)
    const northLoc = await host.agent.post('/api/locations').send({
      name: 'North office',
      type: 'physical',
      operatingUnitSlug: north.body.slug,
    })
    const southLoc = await host.agent.post('/api/locations').send({
      name: 'South office',
      type: 'physical',
      operatingUnitSlug: south.body.slug,
    })
    expect(northLoc.status, JSON.stringify(northLoc.body)).toBe(201)
    expect(southLoc.status, JSON.stringify(southLoc.body)).toBe(201)
    const homeLoc = await who.agent.post('/api/locations').send({
      name: 'Home office',
      type: 'physical',
    })
    expect(homeLoc.status, JSON.stringify(homeLoc.body)).toBe(201)
    await addMembership(who.userId, other.id, { isAdmin: true, scope: UNITS_SCOPE })
    await AppDataSource.getRepository(UserOperatingUnitGrant).save({
      userId: who.userId,
      orgId: other.id,
      operatingUnitId: north.body.id,
    })

    const scoped = await mcp(who, 'list_iwms_records', {
      resource: 'location',
      orgSlug: other.slug,
    })
    expect(scoped.body.result?.isError, JSON.stringify(scoped.body)).toBe(false)
    const scopedText = JSON.stringify(scoped.body.result?.structuredContent)
    expect(scopedText).toContain('North office')
    expect(scopedText).not.toContain('South office')
    expect(scopedText).not.toContain('Home office')

    const wide = await mcp(who, 'list_iwms_records', { resource: 'location' })
    expect(wide.body.result?.isError, JSON.stringify(wide.body)).toBe(false)
    const wideText = JSON.stringify(wide.body.result?.structuredContent)
    expect(wideText).toContain('Home office')
    expect(wideText).not.toContain('South office')
  })

  it('AC8: lists only the public org fields, and a dead default membership refuses every tool', async () => {
    const home = await seedOrg(AppDataSource, { name: 'Snapshot home', type: PRACTICE })
    const other = await seedOrg(AppDataSource, { name: 'Snapshot other', type: PRACTICE })
    const who = await connect(home.id, 'snap')
    await addMembership(who.userId, other.id, { isAdmin: false, scope: PRACTICE_SCOPE })

    const listed = await mcp(who, 'list_my_orgs', {})
    expect(listed.body.result?.isError, JSON.stringify(listed.body)).toBe(false)
    const orgs = listed.body.result?.structuredContent?.orgs as Array<{
      slug: string
      name: string
      roleLabel: string
      isDefault: boolean
    }>
    expect(orgs.map((org) => org.slug).sort()).toEqual([home.slug, other.slug].sort())
    expect(orgs.filter((org) => org.isDefault)).toEqual([
      expect.objectContaining({ slug: home.slug, roleLabel: 'Manager', isDefault: true }),
    ])
    for (const org of orgs) {
      expect(Object.keys(org).sort()).toEqual(['isDefault', 'name', 'roleLabel', 'slug'])
    }
    const dumped = JSON.stringify(orgs)
    for (const hidden of [
      'orgId',
      'orgType',
      'isPracticeGroup',
      'isAdmin',
      'isProvider',
      'ehrSystem',
      'ehrPracticeId',
    ]) {
      expect(dumped).not.toContain(hidden)
    }
    for (const org of orgs) {
      const chosen = await mcp(who, 'list_practices', { orgSlug: org.slug })
      expect(chosen.body.result?.isError, JSON.stringify(chosen.body)).toBe(false)
    }

    await AppDataSource.getRepository(UserOrgMembership).update(
      { userId: who.userId, orgId: home.id },
      { deactivatedAt: new Date() },
    )
    const mcpBefore = await AppDataSource.getRepository(AuditLog).count({
      where: { action: 'assistant.mcp', actorUserId: who.userId },
    })
    const failureBefore = await AppDataSource.getRepository(AuditLog).count({
      where: { action: 'LOGIN_FAILURE', actorUserId: who.userId },
    })
    for (const [name, args] of EVERY_TOOL) {
      const refused = await mcp(who, name, args)
      expect(refused.status, name).toBe(401)
      expect(refused.body.type).toBe('/problems/auth-required')
    }
    expect(
      await AppDataSource.getRepository(AuditLog).count({
        where: { action: 'assistant.mcp', actorUserId: who.userId },
      }),
    ).toBe(mcpBefore)
    const failures = await AppDataSource.getRepository(AuditLog).find({
      where: { action: 'LOGIN_FAILURE', actorUserId: who.userId },
      order: { id: 'DESC' },
      take: EVERY_TOOL.length,
    })
    expect(failures).toHaveLength(EVERY_TOOL.length)
    expect(
      await AppDataSource.getRepository(AuditLog).count({
        where: { action: 'LOGIN_FAILURE', actorUserId: who.userId },
      }),
    ).toBe(failureBefore + EVERY_TOOL.length)
    for (const row of failures) {
      expect(row.details).toMatchObject({ via: 'assistant_bearer', reason: 'org_deactivated' })
    }
    for (const [name, args] of EVERY_TOOL) {
      if (name === 'list_my_orgs') continue
      const refused = await mcp(who, name, {
        ...(args as Record<string, unknown>),
        orgSlug: other.slug,
      })
      expect(refused.status, `${name} orgSlug`).toBe(401)
      expect(refused.body.type).toBe('/problems/auth-required')
    }
  })

  it('AC10: a chosen list_practices records both columns as the acting org and writes no hat change', async () => {
    const home = await seedOrg(AppDataSource, { name: 'Column home', type: PRACTICE })
    const other = await seedOrg(AppDataSource, { name: 'Column other', type: PRACTICE })
    const who = await connect(home.id, 'cols')
    await addMembership(who.userId, other.id, { isAdmin: true, scope: PRACTICE_SCOPE })
    const before = await AppDataSource.getRepository(AuditLog).count({
      where: { action: 'ACTIVE_ORG_CHANGED', actorUserId: who.userId },
    })
    const listed = await mcp(who, 'list_practices', { orgSlug: other.slug })
    expect(listed.body.result?.isError, JSON.stringify(listed.body)).toBe(false)
    const row = await AppDataSource.getRepository(AuditLog).findOne({
      where: { action: 'assistant.mcp', actorUserId: who.userId },
      order: { id: 'DESC' },
    })
    expect(row?.actorOrgId).toBe(other.id)
    expect(row?.effectiveOrgId).toBe(other.id)
    expect(row?.details).toMatchObject({
      actingOrgSource: 'chosen',
      mcpTool: 'list_practices',
    })
    expect(
      await AppDataSource.getRepository(AuditLog).count({
        where: { action: 'ACTIVE_ORG_CHANGED', actorUserId: who.userId },
      }),
    ).toBe(before)
  })

  it('AC11: another org mismatches a finished key, an in-flight key stays 409, and the default slug replays an omitted one', async () => {
    const home = await seedOrg(AppDataSource, { name: 'Hash home', type: PRACTICE })
    const other = await seedOrg(AppDataSource, { name: 'Hash other', type: PRACTICE })
    const who = await connect(home.id, 'hash')
    await addMembership(who.userId, other.id, { isAdmin: true, scope: PRACTICE_SCOPE })

    const created = await mcp(who, 'create_iwms_record', {
      resource: 'location_tag',
      idempotencyKey: 'sameorg01',
      data: { name: 'Shared' },
    })
    expect(created.body.result?.isError, JSON.stringify(created.body)).toBe(false)
    const slug = created.body.result?.structuredContent?.body?.slug as string
    const named = await mcp(who, 'create_iwms_record', {
      resource: 'location_tag',
      orgSlug: home.slug,
      idempotencyKey: 'sameorg01',
      data: { name: 'Shared' },
    })
    expect(named.body.result?.isError, JSON.stringify(named.body)).toBe(false)
    expect(named.body.result?.structuredContent?.body?.slug).toBe(slug)
    expect(await activeTags(home.id)).toBe(1)

    const mismatch = await mcp(who, 'create_iwms_record', {
      resource: 'location_tag',
      orgSlug: other.slug,
      idempotencyKey: 'sameorg01',
      data: { name: 'Shared' },
    })
    expect(mismatch.body.result?.structuredContent).toMatchObject({
      status: 422,
      problem: { type: '/problems/idempotency-mismatch', status: 422 },
    })
    expect(await activeTags(other.id)).toBe(0)

    await AppDataSource.getRepository(AssistantWriteIdempotency).save({
      userId: who.userId,
      idempotencyKey: 'inflight01',
      resource: 'location_tag',
      dataHash: 'a'.repeat(64),
      resultJson: null,
      createdAt: new Date(),
    })
    const inflight = await mcp(who, 'create_iwms_record', {
      resource: 'location_tag',
      orgSlug: other.slug,
      idempotencyKey: 'inflight01',
      data: { name: 'Other' },
    })
    expect(inflight.body.result?.structuredContent).toMatchObject({
      status: 409,
      problem: { type: '/problems/idempotency-in-progress', status: 409 },
    })
    expect(await activeTags(other.id)).toBe(0)

    const previewed = await mcp(who, 'preview_iwms_deactivation', {
      resource: 'location_tag',
      slug,
    })
    const token = previewed.body.result?.structuredContent?.confirmToken as string
    expect(token).toMatch(/^[a-f0-9]{64}$/)
    const wrongOrg = await mcp(who, 'deactivate_iwms_record', {
      resource: 'location_tag',
      slug,
      confirmToken: token,
      orgSlug: other.slug,
    })
    expect(wrongOrg.body.result?.isError).toBe(true)
    expect(JSON.stringify(wrongOrg.body.result?.structuredContent)).toContain('no longer matches')
    expect(await activeTags(home.id)).toBe(1)
    const spent = await mcp(who, 'deactivate_iwms_record', {
      resource: 'location_tag',
      slug,
      confirmToken: token,
    })
    expect(spent.body.result?.isError, JSON.stringify(spent.body)).toBe(false)
    expect(await activeTags(home.id)).toBe(0)
  })

  it('AC12: a denied orgSlug consumes a slot of the per-user ceiling', async () => {
    const home = await seedOrg(AppDataSource, { name: 'Ceiling home', type: PRACTICE })
    const unreachable = await seedOrg(AppDataSource, { name: 'Ceiling stranger', type: PRACTICE })
    const who = await connect(home.id, 'cap')
    const key = `asst:user:mcp:${who.userId}`
    const ceiling = assistantLimit(ASSISTANT_MCP_USER_PER_MINUTE)
    await setLimitHits(key, ceiling - 1)
    const denied = await mcp(who, 'list_practices', { orgSlug: unreachable.slug })
    expect(denied.body.result?.structuredContent).toEqual(DENIED)
    const row = await AppDataSource.getRepository(RateLimitHit).findOne({
      where: { limitKey: key },
    })
    expect(row?.hits).toBe(ceiling)
    const blocked = await mcp(who, 'get_practice', {})
    expect(blocked.body.error?.code).toBe(-32000)
  })

  it('AC17: naming the default org returns the same practice as omitting it', async () => {
    const home = await seedOrg(AppDataSource, { name: 'Compare home', type: PRACTICE })
    const who = await connect(home.id, 'cmp')
    const omitted = await mcp(who, 'get_practice', {})
    const named = await mcp(who, 'get_practice', { orgSlug: home.slug })
    expect(omitted.body.result?.isError, JSON.stringify(omitted.body)).toBe(false)
    expect(named.body.result?.structuredContent).toEqual(omitted.body.result?.structuredContent)
    const rows = await AppDataSource.getRepository(AuditLog).find({
      where: { action: 'assistant.mcp', actorUserId: who.userId },
      order: { id: 'DESC' },
      take: 2,
    })
    expect(rows.map((row) => row.details['actingOrgSource']).sort()).toEqual(['chosen', 'default'])
  })

  it('AC21: GET /auth/session with a revoked hat is 403, clears it, and then asks for a selection', async () => {
    const home = await seedOrg(AppDataSource, { name: 'Session home', type: PRACTICE })
    const hat = await seedOrg(AppDataSource, { name: 'Session hat', type: PRACTICE })
    const spare = await seedOrg(AppDataSource, { name: 'Session spare', type: PRACTICE })
    const who = await connect(home.id, 'sess')
    await addMembership(who.userId, hat.id, { isAdmin: true, scope: PRACTICE_SCOPE })
    await addMembership(who.userId, spare.id, { isAdmin: false, scope: PRACTICE_SCOPE })
    const switched = await who.agent.post('/api/me/active-org').send({ orgSlug: hat.slug })
    expect(switched.status, JSON.stringify(switched.body)).toBe(204)
    const before = await AppDataSource.getRepository(AuditLog).count({
      where: { action: 'ACTIVE_ORG_CHANGED', actorUserId: who.userId },
    })
    await AppDataSource.getRepository(UserOrgMembership).update(
      { userId: who.userId, orgId: hat.id },
      { deactivatedAt: new Date() },
    )
    const session = await who.agent.get('/auth/session')
    expect(session.status).toBe(403)
    expect(session.body).toEqual({
      type: ACTIVE_ORG_UNAVAILABLE,
      title: 'Active organization no longer available',
      status: 403,
    })
    expect(JSON.stringify(session.body)).not.toContain(hat.slug)
    const stored = await sessionFor(who.userId)
    expect(stored.data.activeOrgId).toBeUndefined()
    const audited = await AppDataSource.getRepository(AuditLog).find({
      where: { action: 'ACTIVE_ORG_CHANGED', actorUserId: who.userId },
      order: { id: 'ASC' },
    })
    expect(audited).toHaveLength(before + 1)
    expect(audited.at(-1)?.details).toMatchObject({
      fromOrgId: hat.id,
      fromOrgSlug: hat.slug,
      reason: 'membership_revoked',
    })
    expect(audited.at(-1)?.details).not.toHaveProperty('toOrgId')
    const again = await who.agent.get('/auth/session')
    expect(again.status).toBe(200)
    expect(again.body.principal.orgSlug).toBe(home.slug)
    expect(again.body.principal.needsOrgSelection).toBe(true)
  })

  it('AC21: a revoked web hat is 403 on an API route, clears the hat, and audits membership_revoked', async () => {
    const home = await seedOrg(AppDataSource, { name: 'Revoke home', type: PRACTICE })
    const hat = await seedOrg(AppDataSource, { name: 'Revoke hat', type: PRACTICE })
    const spare = await seedOrg(AppDataSource, { name: 'Revoke spare', type: PRACTICE })
    const who = await connect(home.id, 'revoke')
    await addMembership(who.userId, hat.id, { isAdmin: true, scope: PRACTICE_SCOPE })
    await addMembership(who.userId, spare.id, { isAdmin: false, scope: PRACTICE_SCOPE })
    const switched = await who.agent.post('/api/me/active-org').send({ orgSlug: hat.slug })
    expect(switched.status, JSON.stringify(switched.body)).toBe(204)
    const before = await sessionFor(who.userId)
    expect(before.data.activeOrgId).toBe(hat.id)
    await AppDataSource.getRepository(UserOrgMembership).update(
      { userId: who.userId, orgId: hat.id },
      { deactivatedAt: new Date() },
    )
    const revokedBefore = await AppDataSource.getRepository(AuditLog).count({
      where: { action: 'ACTIVE_ORG_CHANGED', actorUserId: who.userId },
    })

    const blocked = await who.agent.get('/api/org-profile')
    expect(blocked.status).toBe(403)
    expect(blocked.headers['content-type']).toMatch(/application\/problem\+json/)
    expect(blocked.body).toEqual({
      type: ACTIVE_ORG_UNAVAILABLE,
      title: 'Active organization no longer available',
      status: 403,
    })
    expect(JSON.stringify(blocked.body)).not.toContain(hat.slug)
    expect(JSON.stringify(blocked.body)).not.toContain(home.slug)

    const after = await sessionFor(who.userId)
    expect(after.sid).toBe(before.sid)
    expect(after.data.activeOrgId).toBeUndefined()
    const rows = await AppDataSource.getRepository(AuditLog).find({
      where: { action: 'ACTIVE_ORG_CHANGED', actorUserId: who.userId },
      order: { id: 'ASC' },
    })
    expect(rows).toHaveLength(revokedBefore + 1)
    const revoked = rows[rows.length - 1]!
    expect(revoked.actorOrgId).toBe(home.id)
    expect(revoked.resourceId).toBe(hat.id)
    expect(revoked.details).toMatchObject({
      fromOrgId: hat.id,
      fromOrgSlug: hat.slug,
      reason: 'membership_revoked',
    })
    expect(revoked.details).not.toHaveProperty('toOrgId')
    expect(revoked.details).not.toHaveProperty('toOrgSlug')
    expect(revoked.details).not.toHaveProperty('slug')

    const homeAgain = await who.agent.get('/api/org-profile')
    expect(homeAgain.status, JSON.stringify(homeAgain.body)).toBe(200)
    expect(homeAgain.body.orgId).toBe(home.id)
  })

  it('R6: get_practice with practiceSlug records the acting membership and the practice read', async () => {
    const home = await seedOrg(AppDataSource, { name: 'Split home', type: PRACTICE })
    const acting = await seedOrg(AppDataSource, { name: 'Split acting', type: PRACTICE })
    const target = await seedOrg(AppDataSource, { name: 'Split target', type: PRACTICE })
    await seedRelationship(AppDataSource, {
      sourceOrgId: acting.id,
      targetOrgId: target.id,
      context: PORTFOLIO,
    })
    const who = await connect(home.id, 'split')
    await addMembership(who.userId, acting.id, { isAdmin: true, scope: PRACTICE_SCOPE })

    const read = await mcp(who, 'get_practice', {
      orgSlug: acting.slug,
      practiceSlug: target.slug,
    })
    expect(read.body.result?.isError, JSON.stringify(read.body)).toBe(false)
    const row = await AppDataSource.getRepository(AuditLog).findOne({
      where: { action: 'assistant.mcp', actorUserId: who.userId },
      order: { id: 'DESC' },
    })
    expect(row?.actorOrgId).toBe(acting.id)
    expect(row?.effectiveOrgId).toBe(target.id)
    expect(row?.actorOrgId).not.toBe(home.id)
    expect(row?.effectiveOrgId).not.toBe(acting.id)
    expect(row?.details).toMatchObject({
      mcpTool: 'get_practice',
      actingOrgSource: 'chosen',
      effectiveOrgSlug: target.slug,
    })
  })

  it('AC20: a support-service membership matches the web', async () => {
    const home = await seedOrg(AppDataSource, { name: 'AC20 home', type: PRACTICE })
    const support = await seedOrg(AppDataSource, { name: 'AC20 support', type: SUPPORT })
    const network = await seedOrg(AppDataSource, { name: 'AC20 network', type: NETWORK })
    const practice = await seedOrg(AppDataSource, { name: 'AC20 covered', type: PRACTICE })
    await seedRelationship(AppDataSource, {
      sourceOrgId: support.id,
      targetOrgId: network.id,
      context: SUPPORT_EDGE,
    })
    await seedRelationship(AppDataSource, {
      sourceOrgId: network.id,
      targetOrgId: practice.id,
      context: PORTFOLIO,
    })
    const who = await connect(home.id, 'ac20')
    await addMembership(who.userId, support.id, { isAdmin: true, scope: PRACTICE_SCOPE })
    const listed = await mcp(who, 'list_practices', { orgSlug: support.slug })
    const switched = await who.agent.post('/api/me/active-org').send({ orgSlug: support.slug })
    expect(switched.status).toBe(204)
    const webList = await who.agent.get('/api/ops-scope/practices')
    expect(webList.status).toBe(200)
    expect(listed.body.result?.isError, JSON.stringify(listed.body)).toBe(false)
    const slugs = (listed.body.result?.structuredContent?.practices as Array<{ slug: string }>).map(
      (row) => row.slug,
    )
    expect(slugs).toContain(practice.slug)
    const webSlugs = (webList.body.practices as Array<{ orgSlug: string }>).map(
      (row) => row.orgSlug,
    )
    expect(slugs.sort()).toEqual(webSlugs.sort())
    const held = await seedOrg(AppDataSource, { name: 'AC20 stakeholder', type: PRACTICE })
    await seedRelationship(AppDataSource, {
      sourceOrgId: support.id,
      targetOrgId: held.id,
      context: STAKEHOLDER,
    })
    const listedAgain = await mcp(who, 'list_practices', { orgSlug: support.slug })
    const heldSlugs = (
      listedAgain.body.result?.structuredContent?.practices as Array<{ slug: string }>
    ).map((row) => row.slug)
    const webAgain = await who.agent.get('/api/ops-scope/practices')
    const webHeldSlugs = (webAgain.body.practices as Array<{ orgSlug: string }>).map(
      (row) => row.orgSlug,
    )
    expect(heldSlugs).toContain(practice.slug)
    expect(heldSlugs).not.toContain(held.slug)
    expect(heldSlugs.sort()).toEqual(webHeldSlugs.sort())
    for (const resource of IWMS_LIST_RESOURCES) {
      const profile = resource === 'org_profile'
      const agentList = await mcp(who, 'list_iwms_records', {
        resource,
        orgSlug: support.slug,
        ...(profile ? { ownerPracticeSlug: practice.slug } : {}),
      })
      expect(agentList.body.result?.isError, resource).toBe(false)
      const webResource = await who.agent.get(
        profile
          ? `${IWMS_RECORDS[resource].listPath}?ownerPracticeSlug=${encodeURIComponent(practice.slug)}`
          : IWMS_RECORDS[resource].listPath,
      )
      expect(webResource.status, resource).toBe(200)
      expect(collectedSlugs(agentList.body.result?.structuredContent), resource).toEqual(
        collectedSlugs(webResource.body),
      )
    }
    const created = await mcp(who, 'create_iwms_record', {
      resource: 'location_tag',
      orgSlug: support.slug,
      data: { name: 'Covered tag', ownerPracticeSlug: practice.slug },
    })
    expect(created.body.result?.isError, JSON.stringify(created.body)).toBe(false)
    const webTags = await who.agent.get(IWMS_RECORDS.location_tag.listPath)
    expect(webTags.status).toBe(200)
    expect(JSON.stringify(webTags.body)).toContain('Covered tag')
    const heldCreate = await mcp(who, 'create_iwms_record', {
      resource: 'location_tag',
      orgSlug: support.slug,
      data: { name: 'Held tag', ownerPracticeSlug: held.slug },
    })
    const webHeld = await who.agent
      .post('/api/location-tags')
      .send({ name: 'Held tag web', ownerPracticeSlug: held.slug })
    expect(webHeld.status).toBe(404)
    expect(webHeld.body.type).toBe('/problems/not-found')
    expect(heldCreate.body.result?.structuredContent).toMatchObject({
      status: webHeld.status,
      problem: { type: webHeld.body.type },
    })
    // A support-service non-admin may still write a covered practice. A
    // network non-admin on the portfolio edge can read the practice and
    // cannot write it: the cookie stays the generic denial, and the agent
    // is told the record is readable but not writable.
    const reader = await connect(network.id, 'ac20read', false)
    await AppDataSource.getRepository(UserOrgMembership).update(
      { userId: reader.userId, orgId: network.id },
      { nonclinicalScope: PRACTICE_SCOPE },
    )
    const denied = await mcp(reader, 'create_iwms_record', {
      resource: 'location_tag',
      data: { name: 'Read only', ownerPracticeSlug: practice.slug },
    })
    const webDenied = await reader.agent
      .post('/api/location-tags')
      .send({ name: 'Read only web', ownerPracticeSlug: practice.slug })
    expect(webDenied.status).toBe(403)
    expect(webDenied.body).toMatchObject({
      type: '/problems/cross-org-denied',
      status: 403,
      readable: true,
      slug: practice.slug,
    })
    expect(denied.body.result?.structuredContent).toEqual({
      type: ORG_NOT_MEMBER_READ_ONLY,
      status: 403,
      detail: ORG_NOT_MEMBER_RECORD_DETAIL,
      slug: practice.slug,
      readable: true,
    })
  })

  it('AC22: a practice six hops down can be listed, updated, previewed, and deactivated', async () => {
    const root = await seedOrg(AppDataSource, { name: 'Deep root', type: NETWORK })
    let previous = root
    for (let hop = 1; hop <= 5; hop += 1) {
      const node = await seedOrg(AppDataSource, { name: `Deep hop ${hop}`, type: NETWORK })
      await seedRelationship(AppDataSource, {
        sourceOrgId: previous.id,
        targetOrgId: node.id,
        context: HOLDING,
      })
      previous = node
    }
    const deep = await seedOrg(AppDataSource, { name: 'Deep practice', type: PRACTICE })
    await seedRelationship(AppDataSource, {
      sourceOrgId: previous.id,
      targetOrgId: deep.id,
      context: PORTFOLIO,
    })
    const stranger = await seedOrg(AppDataSource, { name: 'Deep stakeholder', type: PRACTICE })
    await seedRelationship(AppDataSource, {
      sourceOrgId: root.id,
      targetOrgId: stranger.id,
      context: STAKEHOLDER,
    })
    const home = await seedOrg(AppDataSource, { name: 'Deep home', type: PRACTICE })
    const who = await connect(home.id, 'deep')
    await addMembership(who.userId, root.id, { isAdmin: true, scope: PRACTICE_SCOPE })
    await seedNetworkIwmsAssignments(AppDataSource, who.userId, root.id)
    const listed = await mcp(who, 'list_practices', { orgSlug: root.slug })
    const switched = await who.agent.post('/api/me/active-org').send({ orgSlug: root.slug })
    expect(switched.status).toBe(204)
    const webList = await who.agent.get('/api/ops-scope/practices')
    expect(webList.status).toBe(200)
    expect(listed.body.result?.isError, JSON.stringify(listed.body)).toBe(false)
    const slugs = (listed.body.result?.structuredContent?.practices as Array<{ slug: string }>).map(
      (row) => row.slug,
    )
    expect(slugs).toContain(deep.slug)
    expect(slugs).not.toContain(stranger.slug)
    const webSlugs = (webList.body.practices as Array<{ orgSlug: string }>).map(
      (row) => row.orgSlug,
    )
    expect(slugs.sort()).toEqual(webSlugs.sort())
    for (const resource of IWMS_LIST_RESOURCES) {
      const profile = resource === 'org_profile'
      const agentList = await mcp(who, 'list_iwms_records', {
        resource,
        orgSlug: root.slug,
        ...(profile ? { ownerPracticeSlug: deep.slug } : {}),
      })
      expect(agentList.body.result?.isError, resource).toBe(false)
      const webResource = await who.agent.get(
        profile
          ? `${IWMS_RECORDS[resource].listPath}?ownerPracticeSlug=${encodeURIComponent(deep.slug)}`
          : IWMS_RECORDS[resource].listPath,
      )
      expect(webResource.status, resource).toBe(200)
      expect(collectedSlugs(agentList.body.result?.structuredContent), resource).toEqual(
        collectedSlugs(webResource.body),
      )
    }

    const created = await mcp(who, 'create_iwms_record', {
      resource: 'location_tag',
      orgSlug: root.slug,
      data: { name: 'Deep tag', ownerPracticeSlug: deep.slug },
    })
    expect(created.body.result?.isError, JSON.stringify(created.body)).toBe(false)
    const slug = created.body.result?.structuredContent?.body?.slug as string
    const got = await mcp(who, 'get_iwms_record', {
      resource: 'location_tag',
      slug,
      orgSlug: root.slug,
    })
    expect(got.body.result?.isError, JSON.stringify(got.body)).toBe(false)
    expect(JSON.stringify(got.body.result?.structuredContent)).toContain('Deep tag')
    const updated = await mcp(who, 'update_iwms_record', {
      resource: 'location_tag',
      slug,
      orgSlug: root.slug,
      data: { name: 'Deep renamed' },
    })
    expect(updated.body.result?.isError, JSON.stringify(updated.body)).toBe(false)
    const previewed = await mcp(who, 'preview_iwms_deactivation', {
      resource: 'location_tag',
      slug,
      orgSlug: root.slug,
    })
    const token = previewed.body.result?.structuredContent?.confirmToken as string
    expect(token).toMatch(/^[a-f0-9]{64}$/)
    const outside = await mcp(who, 'create_iwms_record', {
      resource: 'location_tag',
      orgSlug: root.slug,
      data: { name: 'Outside', ownerPracticeSlug: stranger.slug },
    })
    expect(outside.body.result?.structuredContent).toMatchObject({
      status: 404,
      problem: { type: '/problems/not-found', status: 404 },
    })
    const removed = await mcp(who, 'deactivate_iwms_record', {
      resource: 'location_tag',
      slug,
      orgSlug: root.slug,
      confirmToken: token,
    })
    expect(removed.body.result?.isError, JSON.stringify(removed.body)).toBe(false)
    expect(await activeTags(deep.id)).toBe(0)
  })

  it('AC3: naming the default org matches omitting it for each read tool', async () => {
    const home = await seedOrg(AppDataSource, { name: 'AC3 home', type: PRACTICE })
    const who = await connect(home.id, 'ac3')
    const created = await mcp(who, 'create_iwms_record', {
      resource: 'location_tag',
      data: { name: 'AC3 tag' },
    })
    expect(created.body.result?.isError, JSON.stringify(created.body)).toBe(false)
    const tagSlug = created.body.result?.structuredContent?.body?.slug as string
    const reads: Array<[string, Record<string, unknown>]> = [
      ['get_practice', {}],
      ['list_practices', {}],
      ['list_definitions', {}],
      ['get_definition', { id: 'kpi.revenue' }],
      ['list_iwms_records', { resource: 'location_tag' }],
      ['get_iwms_record', { resource: 'location_tag', slug: tagSlug }],
      ['preview_iwms_deactivation', { resource: 'location_tag', slug: 'missing' }],
      ['list_my_orgs', {}],
    ]
    for (const [name, args] of reads) {
      const omitted = await mcp(who, name, args)
      const named =
        name === 'list_my_orgs' ? omitted : await mcp(who, name, { ...args, orgSlug: home.slug })
      expect(named.body.result?.structuredContent, name).toEqual(
        omitted.body.result?.structuredContent,
      )
    }
    // A practice non-admin is stopped by the facilities feature gate first.
    // This writer is a network non-admin with practice scope, so the denial
    // is admission. The child is readable, and the tool says it is not writable.
    const network = await seedOrg(AppDataSource, { name: 'AC3 network', type: NETWORK })
    const child = await seedOrg(AppDataSource, { name: 'AC3 child', type: PRACTICE })
    await seedRelationship(AppDataSource, {
      sourceOrgId: network.id,
      targetOrgId: child.id,
      context: PORTFOLIO,
    })
    const writer = await connect(network.id, 'ac3deny', false)
    await AppDataSource.getRepository(UserOrgMembership).update(
      { userId: writer.userId, orgId: network.id },
      { nonclinicalScope: PRACTICE_SCOPE },
    )
    const deniedArgs = {
      resource: 'location_tag',
      data: { name: 'Denied', ownerPracticeSlug: child.slug },
    }
    const omittedDenial = await mcp(writer, 'create_iwms_record', deniedArgs)
    const namedDenial = await mcp(writer, 'create_iwms_record', {
      ...deniedArgs,
      orgSlug: network.slug,
    })
    const readableRecord = {
      type: '/problems/org-not-member-read-only',
      status: 403,
      detail: ORG_NOT_MEMBER_RECORD_DETAIL,
      slug: child.slug,
      readable: true,
    }
    expect(omittedDenial.body.result?.structuredContent).toEqual(readableRecord)
    expect(namedDenial.body.result?.structuredContent).toEqual(
      omittedDenial.body.result?.structuredContent,
    )
  })

  it('AC4: unreachable org slugs share one denial, and a malformed slug writes no row', async () => {
    const home = await seedOrg(AppDataSource, { name: 'AC4 home', type: PRACTICE })
    const deactivated = await seedOrg(AppDataSource, { name: 'AC4 dead org', type: PRACTICE })
    const inactive = await seedOrg(AppDataSource, { name: 'AC4 inactive', type: PRACTICE })
    const grantOnly = await seedOrg(AppDataSource, { name: 'AC4 grant', type: PRACTICE })
    const platform = await seedOrg(AppDataSource, {
      name: 'AC4 platform',
      type: PLATFORM_ORG_TYPE_CODE,
    })
    await seedRelationship(AppDataSource, {
      sourceOrgId: home.id,
      targetOrgId: grantOnly.id,
      context: PORTFOLIO,
    })
    await AppDataSource.getRepository(Org).update(
      { id: deactivated.id },
      { deactivatedAt: new Date() },
    )
    const who = await connect(home.id, 'ac4')
    await addMembership(who.userId, inactive.id, { isAdmin: true, scope: PRACTICE_SCOPE })
    await AppDataSource.getRepository(UserOrgMembership).update(
      { userId: who.userId, orgId: inactive.id },
      { deactivatedAt: new Date() },
    )
    const slugs = [generateSlug(), deactivated.slug, inactive.slug, platform.slug]
    const compose = vi.spyOn(composeRequest, 'createComposedRequest')
    const composedBefore = compose.mock.calls.length
    const missing = generateSlug()
    for (const [name, args] of EVERY_TOOL) {
      if (name === 'list_my_orgs') continue
      const denied = await mcp(who, name, {
        ...(args as Record<string, unknown>),
        orgSlug: missing,
      })
      expect(denied.body.result?.structuredContent, name).toEqual(DENIED)
      expect(JSON.stringify(denied.body), name).not.toContain(missing)
    }
    expect(compose.mock.calls.length).toBe(composedBefore)
    compose.mockRestore()
    const bodies: string[] = []
    for (const slug of slugs) {
      const before = await activeTags(home.id)
      const denied = await mcp(who, 'create_iwms_record', {
        resource: 'location_tag',
        orgSlug: slug,
        data: { name: 'Leak' },
      })
      expect(denied.body.result?.structuredContent, slug).toEqual(DENIED)
      expect(JSON.stringify(denied.body)).not.toContain(slug)
      expect(await activeTags(home.id)).toBe(before)
      const row = await AppDataSource.getRepository(AuditLog).findOne({
        where: { action: 'assistant.mcp', actorUserId: who.userId },
        order: { id: 'DESC' },
      })
      expect(row?.details).toMatchObject({ result: 'denied', actingOrgSource: 'default' })
      expect(JSON.stringify(row?.details)).not.toContain(slug)
      bodies.push(JSON.stringify(denied.body.result?.structuredContent))
    }
    expect(new Set(bodies).size).toBe(1)
    const beforeReadable = await activeTags(home.id)
    const readable = await mcp(who, 'create_iwms_record', {
      resource: 'location_tag',
      orgSlug: grantOnly.slug,
      data: { name: 'Leak' },
    })
    expect(readable.body.result?.structuredContent).toEqual({
      type: '/problems/org-not-member-read-only',
      status: 403,
      detail: ORG_NOT_MEMBER_READ_ONLY_DETAIL,
      slug: grantOnly.slug,
      readable: true,
    })
    expect(await activeTags(home.id)).toBe(beforeReadable)
    const readableAudit = await AppDataSource.getRepository(AuditLog).findOne({
      where: { action: 'assistant.mcp', actorUserId: who.userId },
      order: { id: 'DESC' },
    })
    expect(readableAudit?.details).toMatchObject({ result: 'denied', actingOrgSource: 'default' })
    expect(JSON.stringify(readableAudit?.details)).not.toContain(grantOnly.slug)
    const rowsBefore = await AppDataSource.getRepository(AuditLog).count({
      where: { action: 'assistant.mcp', actorUserId: who.userId },
    })
    const malformed = await mcp(who, 'list_practices', { orgSlug: 'Bad Slug' })
    expect(malformed.body.result?.isError).toBe(true)
    expect(malformed.body.result?.structuredContent).toEqual({
      error: 'list_practices only accepts orgSlug',
    })
    expect(
      await AppDataSource.getRepository(AuditLog).count({
        where: { action: 'assistant.mcp', actorUserId: who.userId },
      }),
    ).toBe(rowsBefore)
  })

  it('AC5(a): a membership removed between calls denies the next orgSlug', async () => {
    const home = await seedOrg(AppDataSource, { name: 'AC5a home', type: PRACTICE })
    const other = await seedOrg(AppDataSource, { name: 'AC5a other', type: PRACTICE })
    const who = await connect(home.id, 'ac5a')
    await addMembership(who.userId, other.id, { isAdmin: true, scope: PRACTICE_SCOPE })
    const first = await mcp(who, 'list_practices', { orgSlug: other.slug })
    expect(first.body.result?.isError, JSON.stringify(first.body)).toBe(false)
    await AppDataSource.getRepository(UserOrgMembership).update(
      { userId: who.userId, orgId: other.id },
      { deactivatedAt: new Date() },
    )
    const second = await mcp(who, 'list_practices', { orgSlug: other.slug })
    expect(second.body.result?.structuredContent).toEqual(DENIED)
  })

  it('AC9 and AC15: a chosen org matches the web session, including a member practice', async () => {
    const home = await seedOrg(AppDataSource, { name: 'AC9 home', type: PRACTICE })
    const network = await seedOrg(AppDataSource, { name: 'AC9 network', type: NETWORK })
    const member = await seedOrg(AppDataSource, { name: 'AC9 member', type: PRACTICE })
    await seedRelationship(AppDataSource, {
      sourceOrgId: network.id,
      targetOrgId: member.id,
      context: PORTFOLIO,
    })
    const who = await connect(home.id, 'ac9')
    await addMembership(who.userId, network.id, { isAdmin: true, scope: PRACTICE_SCOPE })
    await seedNetworkIwmsAssignments(AppDataSource, who.userId, network.id)
    const practice = await mcp(who, 'get_practice', { orgSlug: home.slug })
    const cookie = await who.agent.get('/api/org-profile')
    expect(practice.body.result?.isError, JSON.stringify(practice.body)).toBe(false)
    expect(practice.body.result?.structuredContent?.practice).toMatchObject({
      slug: cookie.body.slug,
    })
    const switched = await who.agent.post('/api/me/active-org').send({ orgSlug: network.slug })
    expect(switched.status).toBe(204)
    const listed = await mcp(who, 'list_practices', { orgSlug: network.slug })
    const web = await who.agent.get('/api/ops-scope/practices')
    const agentSlugs = (
      listed.body.result?.structuredContent?.practices as Array<{ slug: string }>
    ).map((row) => row.slug)
    const webSlugs = (web.body.practices as Array<{ orgSlug: string }>).map((row) => row.orgSlug)
    expect(agentSlugs.sort()).toEqual(webSlugs.sort())
    const reached = await mcp(who, 'get_practice', {
      orgSlug: network.slug,
      practiceSlug: member.slug,
    })
    const webPractice = await who.agent.get('/api/org-profile').set('X-Org-Context', member.slug)
    expect(reached.body.result?.isError, JSON.stringify(reached.body)).toBe(false)
    expect(reached.body.result?.structuredContent?.practice).toMatchObject({
      slug: webPractice.body.slug,
    })
    expect(JSON.stringify(reached.body.result?.structuredContent)).not.toContain('x-org-context')
  })

  it('AC16 and AC18: a practice outside the acting org is the same denial', async () => {
    const home = await seedOrg(AppDataSource, { name: 'AC16 home', type: PRACTICE })
    const network = await seedOrg(AppDataSource, { name: 'AC16 network', type: NETWORK })
    const stranger = await seedOrg(AppDataSource, { name: 'AC16 stranger', type: PRACTICE })
    const inactive = await seedOrg(AppDataSource, { name: 'AC16 inactive', type: PRACTICE })
    await AppDataSource.getRepository(Org).update(
      { id: inactive.id },
      { deactivatedAt: new Date() },
    )
    const who = await connect(home.id, 'ac16')
    await addMembership(who.userId, network.id, { isAdmin: true, scope: PRACTICE_SCOPE })
    const cases = [stranger.slug, generateSlug(), inactive.slug, home.slug]
    const bodies: string[] = []
    for (const practiceSlug of cases) {
      const denied = await mcp(who, 'get_practice', { orgSlug: network.slug, practiceSlug })
      expect(denied.body.result?.structuredContent, practiceSlug).toEqual(DENIED)
      expect(JSON.stringify(denied.body)).not.toContain(practiceSlug)
      bodies.push(JSON.stringify(denied.body.result?.structuredContent))
    }
    expect(new Set(bodies).size).toBe(1)
    const hat = await AppDataSource.getRepository(AuditLog).count({
      where: { action: 'ACTIVE_ORG_CHANGED', actorUserId: who.userId },
    })
    expect(hat).toBe(0)
  })

  it('AC19: a platform-default user is refused with and without a customer orgSlug', async () => {
    const home = await seedOrg(AppDataSource, { name: 'AC19 home', type: PRACTICE })
    const customer = await seedOrg(AppDataSource, { name: 'AC19 customer', type: PRACTICE })
    const who = await connect(home.id, 'ac19')
    await addMembership(who.userId, customer.id, { isAdmin: true, scope: PRACTICE_SCOPE })
    await AppDataSource.getRepository(Org).update({ id: home.id }, { type: PLATFORM_ORG_TYPE_CODE })
    for (const args of [{}, { orgSlug: customer.slug }]) {
      const before = await AppDataSource.getRepository(AuditLog).count({
        where: { action: 'assistant.mcp', actorUserId: who.userId },
      })
      const refused = await mcp(who, 'get_practice', args)
      expect(refused.status).toBe(401)
      expect(refused.body.type).toBe('/problems/auth-required')
      expect(JSON.stringify(refused.body)).not.toContain(customer.slug)
      expect(
        await AppDataSource.getRepository(AuditLog).count({
          where: { action: 'assistant.mcp', actorUserId: who.userId },
        }),
      ).toBe(before)
    }
    const failure = await AppDataSource.getRepository(AuditLog).findOne({
      where: { action: 'LOGIN_FAILURE', actorUserId: who.userId },
      order: { id: 'DESC' },
    })
    expect(failure?.details).toMatchObject({ reason: 'operator_not_allowed' })
  })

  it('QVR-261-AC9: list_my_orgs formats practice-group labels as Manager/Provider/PCC and regular Network labels as Admin/User', async () => {
    const pgMgr = await seedOrg(AppDataSource, {
      name: 'AC9 PG Mgr',
      type: NETWORK,
      isPracticeGroup: true,
    })
    const pgProv = await seedOrg(AppDataSource, {
      name: 'AC9 PG Prov',
      type: NETWORK,
      isPracticeGroup: true,
    })
    const pgDual = await seedOrg(AppDataSource, {
      name: 'AC9 PG Dual',
      type: NETWORK,
      isPracticeGroup: true,
    })
    const pgPcc = await seedOrg(AppDataSource, {
      name: 'AC9 PG PCC',
      type: NETWORK,
      isPracticeGroup: true,
    })
    const netAdmin = await seedOrg(AppDataSource, {
      name: 'AC9 Net Admin',
      type: NETWORK,
      isPracticeGroup: false,
    })
    const netUser = await seedOrg(AppDataSource, {
      name: 'AC9 Net User',
      type: NETWORK,
      isPracticeGroup: false,
    })
    const who = await connect(pgMgr.id, 'ac9pg')
    await addMembership(who.userId, pgProv.id, {
      isAdmin: false,
      isProvider: true,
      scope: PRACTICE_SCOPE,
    })
    await addMembership(who.userId, pgDual.id, {
      isAdmin: true,
      isProvider: true,
      scope: PRACTICE_SCOPE,
    })
    await addMembership(who.userId, pgPcc.id, {
      isAdmin: false,
      isProvider: false,
      scope: PRACTICE_SCOPE,
    })
    await addMembership(who.userId, netAdmin.id, { isAdmin: true, scope: PRACTICE_SCOPE })
    await addMembership(who.userId, netUser.id, { isAdmin: false, scope: PRACTICE_SCOPE })

    const listed = await mcp(who, 'list_my_orgs', {})
    expect(listed.body.result?.isError, JSON.stringify(listed.body)).toBe(false)
    const orgs = listed.body.result?.structuredContent?.orgs as Array<{
      slug: string
      name: string
      roleLabel: string
      isDefault: boolean
    }>
    const bySlug = new Map(orgs.map((o) => [o.slug, o]))
    expect(bySlug.get(pgMgr.slug)?.roleLabel).toBe('Manager')
    expect(bySlug.get(pgProv.slug)?.roleLabel).toBe('Provider')
    expect(bySlug.get(pgDual.slug)?.roleLabel).toBe('Manager · Provider')
    expect(bySlug.get(pgPcc.slug)?.roleLabel).toBe('PCC')
    expect(bySlug.get(netAdmin.slug)?.roleLabel).toBe('Admin')
    expect(bySlug.get(netUser.slug)?.roleLabel).toBe('User')
    for (const org of orgs) {
      expect(Object.keys(org).sort()).toEqual(['isDefault', 'name', 'roleLabel', 'slug'])
    }
  })
})

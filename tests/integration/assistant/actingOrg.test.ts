import request from 'supertest'
import type { Express } from 'express'
import { afterAll, beforeAll, expect, it, vi } from 'vitest'
import {
  ACTIVE_ORG_UNAVAILABLE,
  generateSlug,
  NONCLINICAL_SCOPE_BY_KEY,
  ORG_TYPE_BY_KEY,
  RELATIONSHIP_CONTEXT_BY_KEY,
} from '@quiver/types'
import { AppDataSource } from '../../../apps/api/src/db/data-source'
import { AssistantWriteIdempotency } from '../../../apps/api/src/entities/AssistantWriteIdempotency'
import { AuditLog } from '../../../apps/api/src/entities/AuditLog'
import { ExpressSession } from '../../../apps/api/src/entities/ExpressSession'
import { LocationTag } from '../../../apps/api/src/entities/LocationTag'
import { RateLimitHit } from '../../../apps/api/src/entities/RateLimitHit'
import { UserOperatingUnitGrant } from '../../../apps/api/src/entities/UserOperatingUnitGrant'
import { UserOrgMembership } from '../../../apps/api/src/entities/UserOrgMembership'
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

const PRACTICE = ORG_TYPE_BY_KEY.get('aud_practice')!.code
const NETWORK = ORG_TYPE_BY_KEY.get('network')!.code
const PORTFOLIO = RELATIONSHIP_CONTEXT_BY_KEY.get('portfolio')!.code
const HOLDING = RELATIONSHIP_CONTEXT_BY_KEY.get('holding')!.code
const STAKEHOLDER = RELATIONSHIP_CONTEXT_BY_KEY.get('stakeholder')!.code
const PRACTICE_SCOPE = NONCLINICAL_SCOPE_BY_KEY.get('practice')!.code
const UNITS_SCOPE = NONCLINICAL_SCOPE_BY_KEY.get('units')!.code
const DENIED = { type: '/problems/cross-org-denied', status: 403 }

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
    flags: { isAdmin: boolean; scope: number },
  ) {
    await AppDataSource.getRepository(UserOrgMembership).save({
      userId,
      orgId,
      isAdmin: flags.isAdmin,
      isProvider: false,
      nonclinicalScope: flags.scope,
      deactivatedAt: null,
    })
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
      expect(read.body.result?.structuredContent, JSON.stringify(read.body)).toEqual(DENIED)
      expect(read.body.result?.structuredContent).not.toHaveProperty('practice')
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
      expect(write.body.result?.structuredContent, JSON.stringify(write.body)).toEqual(DENIED)
    } finally {
      writeSpy.mockRestore()
    }
    expect(await activeTags(home.id)).toBe(before)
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
      expect.objectContaining({ slug: home.slug, roleLabel: 'Admin', isDefault: true }),
    ])
    for (const org of orgs) {
      expect(Object.keys(org).sort()).toEqual(['isDefault', 'name', 'roleLabel', 'slug'])
    }
    const dumped = JSON.stringify(orgs)
    for (const hidden of [
      'orgId',
      'orgType',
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

  it('AC21: GET /auth/session with a stale hat returns the default org and needs a selection', async () => {
    const home = await seedOrg(AppDataSource, { name: 'Session home', type: PRACTICE })
    const hat = await seedOrg(AppDataSource, { name: 'Session hat', type: PRACTICE })
    const spare = await seedOrg(AppDataSource, { name: 'Session spare', type: PRACTICE })
    const who = await connect(home.id, 'sess')
    await addMembership(who.userId, hat.id, { isAdmin: true, scope: PRACTICE_SCOPE })
    await addMembership(who.userId, spare.id, { isAdmin: false, scope: PRACTICE_SCOPE })
    const switched = await who.agent.post('/api/me/active-org').send({ orgSlug: hat.slug })
    expect(switched.status, JSON.stringify(switched.body)).toBe(204)
    await AppDataSource.getRepository(UserOrgMembership).update(
      { userId: who.userId, orgId: hat.id },
      { deactivatedAt: new Date() },
    )
    const session = await who.agent.get('/auth/session')
    expect(session.status).toBe(200)
    expect(session.body.principal.orgSlug).toBe(home.slug)
    expect(session.body.principal.orgId).toBe(home.id)
    expect(session.body.principal.needsOrgSelection).toBe(true)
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
    const who = await connect(root.id, 'deep')
    const listed = await mcp(who, 'list_practices', {})
    expect(listed.body.result?.isError, JSON.stringify(listed.body)).toBe(false)
    const slugs = (listed.body.result?.structuredContent?.practices as Array<{ slug: string }>).map(
      (row) => row.slug,
    )
    expect(slugs).toContain(deep.slug)
    expect(slugs).not.toContain(stranger.slug)

    const created = await mcp(who, 'create_iwms_record', {
      resource: 'location_tag',
      data: { name: 'Deep tag', ownerPracticeSlug: deep.slug },
    })
    expect(created.body.result?.isError, JSON.stringify(created.body)).toBe(false)
    const slug = created.body.result?.structuredContent?.body?.slug as string
    const got = await mcp(who, 'get_iwms_record', { resource: 'location_tag', slug })
    expect(got.body.result?.isError, JSON.stringify(got.body)).toBe(false)
    expect(JSON.stringify(got.body.result?.structuredContent)).toContain('Deep tag')
    const updated = await mcp(who, 'update_iwms_record', {
      resource: 'location_tag',
      slug,
      data: { name: 'Deep renamed' },
    })
    expect(updated.body.result?.isError, JSON.stringify(updated.body)).toBe(false)
    const previewed = await mcp(who, 'preview_iwms_deactivation', {
      resource: 'location_tag',
      slug,
    })
    const token = previewed.body.result?.structuredContent?.confirmToken as string
    expect(token).toMatch(/^[a-f0-9]{64}$/)
    const removed = await mcp(who, 'deactivate_iwms_record', {
      resource: 'location_tag',
      slug,
      confirmToken: token,
    })
    expect(removed.body.result?.isError, JSON.stringify(removed.body)).toBe(false)
    expect(await activeTags(deep.id)).toBe(0)
  })
})

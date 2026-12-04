import request from 'supertest'
import type { Express } from 'express'
import type { KeyLike } from 'jose'
import { afterAll, beforeAll, expect, it, vi } from 'vitest'
import { generateSlug, ORG_TYPE_BY_KEY, RELATIONSHIP_CONTEXT_BY_KEY } from '@quiver/types'
import { AppDataSource } from '../../../apps/api/src/db/data-source'
import { AssistantOauthGrant } from '../../../apps/api/src/entities/AssistantOauthGrant'
import { PlatformSetting } from '../../../apps/api/src/entities/PlatformSetting'
import { User } from '../../../apps/api/src/entities/User'
import {
  createIntegrationApp,
  INTEGRATION_ASSISTANT_CLIENT_ID,
} from '../helpers/createIntegrationApp'
import { loginWithMockJwtCallback } from '../helpers/sessionLogin'
import { seedAuthDomain, seedOrg, seedRelationship, seedUser } from '../seed'
import { describeDb } from '../setup'

const { exchangeAuthorizationCode } = vi.hoisted(() => ({
  exchangeAuthorizationCode: vi.fn(),
}))

vi.mock('../../../apps/api/src/services/auth/tokenExchange', async (importOriginal) => {
  /* eslint-disable @typescript-eslint/consistent-type-imports -- vitest importOriginal typing */
  const actual =
    await importOriginal<typeof import('../../../apps/api/src/services/auth/tokenExchange')>()
  /* eslint-enable @typescript-eslint/consistent-type-imports */
  return { ...actual, exchangeAuthorizationCode }
})

const INVESTOR = ORG_TYPE_BY_KEY.get('investor')!.code
const NETWORK = ORG_TYPE_BY_KEY.get('network')!.code
const PRACTICE = ORG_TYPE_BY_KEY.get('aud_practice')!.code
const PLATFORM = ORG_TYPE_BY_KEY.get('platform')!.code
const STAKEHOLDER = RELATIONSHIP_CONTEXT_BY_KEY.get('stakeholder')!.code

describeDb('integration: assistant disconnect revokes the grant', () => {
  const orgIds: number[] = []
  let previousAuditOrg: string | undefined
  let previousFlag: unknown
  let app: Express
  let idTokenSigningKey: KeyLike
  let investorAgent: ReturnType<typeof request.agent>
  let stakeholderAgent: ReturnType<typeof request.agent>
  let investorUserId = 0
  let stakeholderUserId = 0
  let practiceSlug = ''

  beforeAll(async () => {
    previousAuditOrg = process.env.AUTH_SYSTEM_AUDIT_ORG_ID
    const sys = await seedOrg(AppDataSource, {
      name: `Disconnect sys ${generateSlug()}`,
      type: PLATFORM,
    })
    process.env.AUTH_SYSTEM_AUDIT_ORG_ID = String(sys.id)
    orgIds.push(sys.id)
    previousFlag = await setAssistantFlag(true)
    const investor = await seedOrg(AppDataSource, {
      name: `Disconnect investor ${generateSlug()}`,
      type: INVESTOR,
    })
    const network = await seedOrg(AppDataSource, {
      name: `Disconnect network ${generateSlug()}`,
      type: NETWORK,
    })
    const practice = await seedOrg(AppDataSource, {
      name: `Disconnect practice ${generateSlug()}`,
      type: PRACTICE,
    })
    orgIds.push(investor.id, network.id, practice.id)
    practiceSlug = practice.slug
    await seedRelationship(AppDataSource, {
      sourceOrgId: network.id,
      targetOrgId: practice.id,
      context: STAKEHOLDER,
    })
    const investorUser = await seedCaller(investor.id, 'investor')
    const stakeholderUser = await seedCaller(network.id, 'stakeholder')
    investorUserId = investorUser.id
    stakeholderUserId = stakeholderUser.id
    await saveGrant(investorUser.id)
    await saveGrant(stakeholderUser.id)
    ;({ app, idTokenSigningKey } = await createIntegrationApp(AppDataSource))
    investorAgent = await login(investorUser.email)
    stakeholderAgent = await login(stakeholderUser.email)
  })

  afterAll(async () => {
    try {
      if (AppDataSource.isInitialized && orgIds.length > 0) {
        const userIds = [investorUserId, stakeholderUserId].filter((id) => id > 0)
        if (userIds.length > 0) {
          await AppDataSource.query(`DELETE FROM assistant_oauth_grant WHERE user_id IN (?)`, [
            userIds,
          ])
        }
        await AppDataSource.query(
          `DELETE FROM audit_log WHERE actor_org_id IN (?) OR effective_org_id IN (?)`,
          [orgIds, orgIds],
        )
        await AppDataSource.query(
          `DELETE FROM org_relationship WHERE source_org_id IN (?) OR target_org_id IN (?)`,
          [orgIds, orgIds],
        )
        await AppDataSource.query(`DELETE FROM org_feature_grant WHERE org_id IN (?)`, [orgIds])
        await AppDataSource.query(`DELETE FROM user_org_membership WHERE org_id IN (?)`, [orgIds])
        await AppDataSource.query(
          `DELETE p FROM user_feature_assignment_practice p
             INNER JOIN user_feature_assignment a ON a.id = p.assignment_id
             INNER JOIN user u ON u.id = a.user_id
             WHERE u.org_id IN (?)`,
          [orgIds],
        )
        await AppDataSource.query(
          `DELETE a FROM user_feature_assignment a INNER JOIN user u ON u.id = a.user_id WHERE u.org_id IN (?)`,
          [orgIds],
        )
        await AppDataSource.query(`DELETE FROM user WHERE org_id IN (?)`, [orgIds])
        await AppDataSource.query(`DELETE FROM auth_domain WHERE org_id IN (?)`, [orgIds])
        await AppDataSource.query(`DELETE FROM org WHERE id IN (?)`, [orgIds])
      }
      await restoreAssistantFlag(previousFlag)
    } finally {
      if (previousAuditOrg == null) delete process.env.AUTH_SYSTEM_AUDIT_ORG_ID
      else process.env.AUTH_SYSTEM_AUDIT_ORG_ID = previousAuditOrg
    }
  })

  it('revokes an investor grant at home and a switched stakeholder grant', async () => {
    const investorBefore = await grantStatus(investorUserId)
    expect(investorBefore).toBe('active')
    const profile = await investorAgent.post('/api/me/profile').send({ firstName: 'Blocked' })
    expect(profile.status, JSON.stringify(profile.body)).toBe(403)
    const removed = await investorAgent.delete('/api/me/assistant-grant')
    expect(removed.status, JSON.stringify(removed.body)).toBe(403)
    expect(await grantStatus(investorUserId)).toBe('active')
    const name = await AppDataSource.getRepository(User).findOneByOrFail({ id: investorUserId })
    expect(name.firstName).not.toBe('Blocked')

    const home = await investorAgent.post('/api/me/assistant-grant/disconnect')
    expect(home.status, JSON.stringify(home.body)).toBe(204)
    expect(await grantStatus(investorUserId)).toBe('revoked')

    expect(await grantStatus(stakeholderUserId)).toBe('active')
    const switchedProfile = await stakeholderAgent
      .post('/api/me/profile')
      .set('X-Org-Context', practiceSlug)
      .send({ firstName: 'Blocked' })
    expect(switchedProfile.status, JSON.stringify(switchedProfile.body)).toBe(403)
    expect(await grantStatus(stakeholderUserId)).toBe('active')
    const switched = await stakeholderAgent
      .post('/api/me/assistant-grant/disconnect')
      .set('X-Org-Context', practiceSlug)
    expect(switched.status, JSON.stringify(switched.body)).toBe(204)
    expect(await grantStatus(stakeholderUserId)).toBe('revoked')
  })

  async function login(email: string): Promise<ReturnType<typeof request.agent>> {
    const agent = request.agent(app)
    await loginWithMockJwtCallback(agent, {
      app,
      email,
      idTokenSigningKey,
      exchangeAuthorizationCode: vi.mocked(exchangeAuthorizationCode),
    })
    return agent
  }
})

async function grantStatus(userId: number): Promise<string | undefined> {
  const row = await AppDataSource.getRepository(AssistantOauthGrant).findOne({
    where: { userId, oauthClientId: INTEGRATION_ASSISTANT_CLIENT_ID },
  })
  return row?.status
}

async function saveGrant(userId: number): Promise<void> {
  const row = new AssistantOauthGrant()
  row.slug = generateSlug()
  row.userId = userId
  row.oauthClientId = INTEGRATION_ASSISTANT_CLIENT_ID
  row.cognitoUsername = `disconnect-${userId}`
  row.status = 'active'
  row.generation = 1
  row.connectedAt = new Date()
  await AppDataSource.getRepository(AssistantOauthGrant).save(row)
}

async function seedCaller(orgId: number, local: string): Promise<{ email: string; id: number }> {
  const domain = `${generateSlug()}.disconnect-${local}.test`
  await seedAuthDomain(AppDataSource, {
    orgId,
    domain,
    providerType: 'cognito_native',
    syncStatus: 'active',
  })
  const email = `${local}@${domain}`
  const user = await seedUser(AppDataSource, { orgId, email, isAdmin: true })
  return { email, id: user.id }
}

async function setAssistantFlag(on: boolean): Promise<unknown> {
  const repo = AppDataSource.getRepository(PlatformSetting)
  const existing = await repo.findOne({ where: { settingKey: 'platform.assistant_mcp' } })
  const previous = existing?.valueJson
  if (existing == null) {
    await repo.save(repo.create({ settingKey: 'platform.assistant_mcp', valueJson: on }))
    return undefined
  }
  existing.valueJson = on
  await repo.save(existing)
  return previous
}

async function restoreAssistantFlag(previous: unknown): Promise<void> {
  if (!AppDataSource.isInitialized) return
  const repo = AppDataSource.getRepository(PlatformSetting)
  const existing = await repo.findOne({ where: { settingKey: 'platform.assistant_mcp' } })
  if (existing == null) return
  if (previous === undefined) {
    await repo.delete({ settingKey: existing.settingKey })
    return
  }
  existing.valueJson = previous as never
  await repo.save(existing)
}

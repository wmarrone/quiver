import request from 'supertest'
import type { Express } from 'express'
import { SignJWT, type KeyLike } from 'jose'
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import {
  DOCUMENT_HOST_TYPE_BY_KEY,
  DOCUMENT_STATUS_BY_KEY,
  DOCUMENT_TYPE_BY_KEY,
  generateSlug,
  NONCLINICAL_SCOPE_BY_KEY,
  ORG_TYPE_BY_KEY,
  RELATIONSHIP_CONTEXT_BY_KEY,
} from '@quiver/types'
import { AppDataSource } from '../../../apps/api/src/db/data-source'
import { AuditLog } from '../../../apps/api/src/entities/AuditLog'
import { Contact } from '../../../apps/api/src/entities/Contact'
import { Document } from '../../../apps/api/src/entities/Document'
import { Org } from '../../../apps/api/src/entities/Org'
import { OrgFeatureGrant } from '../../../apps/api/src/entities/OrgFeatureGrant'
import { PlatformSetting } from '../../../apps/api/src/entities/PlatformSetting'
import { UserOperatingUnitGrant } from '../../../apps/api/src/entities/UserOperatingUnitGrant'
import { UserOrgMembership } from '../../../apps/api/src/entities/UserOrgMembership'
import { Vendor } from '../../../apps/api/src/entities/Vendor'
import { buildCognitoIssuerIdToken } from '../../../apps/api/src/services/cognito/tokenVerifier'
import { pkceS256Challenge } from '../../../apps/api/src/services/assistant/assistantCrypto'
import {
  createIntegrationApp,
  INTEGRATION_ASSISTANT_CLIENT_ID,
} from '../helpers/createIntegrationApp'
import {
  ASSISTANT_SETTINGS_HOOK_TIMEOUT_MS,
  holdAssistantSettings,
  type AssistantSettingsHold,
} from '../helpers/assistantSettings'
import { applyIntegrationAuthEnv } from '../helpers/integrationEnv'
import { loginWithMockJwtCallback } from '../helpers/sessionLogin'
import {
  seedAuthDomain,
  seedNetworkIwmsAssignments,
  seedOrg,
  seedRelationship,
  seedUser,
} from '../seed'
import { describeDb } from '../setup'

/** MCP results omit internal numeric id and orgId. Other cookie fields stay. */
function withoutInternalIds(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(withoutInternalIds)
  if (value == null || typeof value !== 'object') return value
  const out: Record<string, unknown> = {}
  for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
    if (key === 'id' || key === 'orgId') continue
    out[key] = withoutInternalIds(child)
  }
  return out
}

function projectedProblem(status: number, payload: unknown) {
  const body =
    payload != null && typeof payload === 'object' ? (payload as Record<string, unknown>) : null
  return {
    status,
    problem: {
      ...(typeof body?.type === 'string' ? { type: body.type } : {}),
      ...(typeof body?.title === 'string' ? { title: body.title } : {}),
      status: typeof body?.status === 'number' ? body.status : status,
    },
  }
}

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
  return {
    ...actual,
    exchangeAuthorizationCode,
    refreshWithRefreshToken,
    revokeRefreshToken,
  }
})

const REDIRECT = 'https://connector.example/cb'
const ALLOW = `${REDIRECT}|Example Connector`

function issuer(): string {
  return buildCognitoIssuerIdToken(
    process.env.AWS_REGION ?? 'us-east-2',
    process.env.COGNITO_USER_POOL_ID!,
  )
}

async function setAssistantFlag(on: boolean): Promise<void> {
  delete process.env.PLATFORM_ASSISTANT_MCP
  const repo = AppDataSource.getRepository(PlatformSetting)
  const existing = await repo.findOne({ where: { settingKey: 'platform.assistant_mcp' } })
  if (existing == null) {
    await repo.save(repo.create({ settingKey: 'platform.assistant_mcp', valueJson: on }))
    return
  }
  existing.valueJson = on
  await repo.save(existing)
}

async function signAccess(key: KeyLike, sub: string, originJti: string, username: string) {
  return new SignJWT({
    token_use: 'access',
    client_id: INTEGRATION_ASSISTANT_CLIENT_ID,
    scope: 'openid quiver/api.read',
    username,
    origin_jti: originJti,
  })
    .setProtectedHeader({ alg: 'RS256', kid: 'int-k1' })
    .setSubject(sub)
    .setIssuer(issuer())
    .setIssuedAt()
    .setExpirationTime('15m')
    .sign(key)
}

async function signId(key: KeyLike, sub: string, email: string, nonce: string) {
  return new SignJWT({
    token_use: 'id',
    sub,
    email,
    nonce,
    'cognito:username': `user-${sub}`,
  })
    .setProtectedHeader({ alg: 'RS256', kid: 'int-k1' })
    .setIssuer(issuer())
    .setAudience(INTEGRATION_ASSISTANT_CLIENT_ID)
    .setIssuedAt()
    .setExpirationTime('15m')
    .sign(key)
}

function hidden(html: string, name: string): string {
  const match = html.match(new RegExp(`name="${name}" value="([^"]+)"`))
  if (match == null) throw new Error(`missing ${name}`)
  return match[1]!
}

type Connected = {
  access: string
  agent: ReturnType<typeof request.agent>
  userId: number
}

async function connectAssistant(
  app: Express,
  signingKey: KeyLike,
  orgId: number,
  email: string,
): Promise<Connected> {
  const domain = email.slice(email.indexOf('@') + 1)
  const sub = `sub-${generateSlug()}`
  const user = await seedUser(AppDataSource, { orgId, email, isAdmin: true, cognitoSub: sub })
  const seededOrg = await AppDataSource.getRepository(Org).findOneBy({ id: orgId })
  if (
    seededOrg != null &&
    seededOrg.type === ORG_TYPE_BY_KEY.get('network')!.code &&
    !seededOrg.isPracticeGroup
  ) {
    await seedNetworkIwmsAssignments(AppDataSource, user.id, orgId)
  }
  await seedAuthDomain(AppDataSource, {
    orgId,
    domain,
    providerType: 'cognito_native',
    syncStatus: 'active',
  })
  const originJti = `origin-${generateSlug()}`
  const username = `user-${sub}`
  refreshWithRefreshToken.mockImplementation(async () => ({
    idToken: 'id',
    accessToken: await signAccess(signingKey, sub, originJti, username),
    refreshToken: 'cog-rotated',
  }))
  const agent = request.agent(app)
  await loginWithMockJwtCallback(agent, {
    app,
    email,
    idTokenSigningKey: signingKey,
    exchangeAuthorizationCode,
    cognitoSub: sub,
    cognitoUsername: username,
  })
  const verifier = `verifier-${generateSlug()}-0123456789`
  const authorize = await request(app)
    .get('/auth/assistant/authorize')
    .query({
      response_type: 'code',
      redirect_uri: REDIRECT,
      code_challenge: pkceS256Challenge(verifier),
      code_challenge_method: 'S256',
      scope: 'openid quiver/api.read',
      state: generateSlug(),
    })
  const authorizeUrl = new URL(authorize.headers.location as string)
  exchangeAuthorizationCode.mockResolvedValueOnce({
    idToken: await signId(signingKey, sub, email, authorizeUrl.searchParams.get('nonce')!),
    accessToken: await signAccess(signingKey, sub, originJti, username),
    refreshToken: `cog-${generateSlug()}`,
  })
  const callback = await request(app)
    .get('/auth/assistant/callback')
    .query({ code: 'cognito-code', state: authorizeUrl.searchParams.get('state') })
  const approved = await request(app)
    .post('/auth/assistant/consent')
    .set('Origin', process.env.API_PUBLIC_BASE_URL!)
    .type('form')
    .send({
      slug: hidden(callback.text, 'slug'),
      csrf: hidden(callback.text, 'csrf'),
      decision: 'approve',
    })
  const code = new URL(approved.headers.location as string).searchParams.get('code')
  const token = await request(app).post('/assistant/oauth/token').type('form').send({
    grant_type: 'authorization_code',
    code,
    redirect_uri: REDIRECT,
    code_verifier: verifier,
  })
  expect(token.status).toBe(200)
  return { access: token.body.access_token as string, agent, userId: user.id }
}

async function createRecord(
  agent: ReturnType<typeof request.agent>,
  path: string,
  body: unknown,
): Promise<{ slug: string; id: number }> {
  const res = await agent.post(path).send(body)
  if (res.status !== 201 || typeof res.body?.slug !== 'string') {
    throw new Error(`${path} -> ${res.status} ${JSON.stringify(res.body)}`)
  }
  return { slug: res.body.slug as string, id: res.body.id as number }
}

describeDb('integration: IWMS assistant reads', () => {
  let app: Express
  let practice!: Connected
  let unitUser!: Connected
  let network!: Connected
  let memberContactSlug = ''
  let memberVendorSlug = ''
  let inUnitDocSlug = ''
  let outUnitDocSlug = ''
  const slugs: Record<string, string> = {}
  let settings: AssistantSettingsHold | undefined

  const call = (access: string, body: unknown) =>
    request(app).post('/mcp').set('Authorization', `Bearer ${access}`).send(body)

  const toolCall = (id: number, name: string, args: unknown) => ({
    jsonrpc: '2.0',
    id,
    method: 'tools/call',
    params: { name, arguments: args },
  })

  beforeAll(async () => {
    settings = await holdAssistantSettings()
    applyIntegrationAuthEnv()
    process.env.ASSISTANT_OAUTH_REDIRECT_URIS = ALLOW
    const sys = await seedOrg(AppDataSource, { name: 'Audit system', type: 0 })
    process.env.AUTH_SYSTEM_AUDIT_ORG_ID = String(sys.id)
    await setAssistantFlag(true)
    const started = await createIntegrationApp(AppDataSource)
    app = started.app
    const practiceOrg = await seedOrg(AppDataSource, { name: 'IWMS practice', type: 2 })
    practice = await connectAssistant(
      app,
      started.idTokenSigningKey,
      practiceOrg.id,
      `ada@${generateSlug()}.iwms.test`,
    )
    const north = await createRecord(practice.agent, '/api/operating-units', { name: 'North' })
    const south = await createRecord(practice.agent, '/api/operating-units', { name: 'South' })
    const northLoc = await createRecord(practice.agent, '/api/locations', {
      name: 'North office',
      type: 'physical',
      operatingUnitSlug: north.slug,
    })
    const southLoc = await createRecord(practice.agent, '/api/locations', {
      name: 'South office',
      type: 'physical',
      operatingUnitSlug: south.slug,
    })
    const tag = await createRecord(practice.agent, '/api/location-tags', { name: 'Clinic' })
    const contact = await createRecord(practice.agent, '/api/contacts', {
      firstName: 'Office',
      lastName: 'Contact',
    })
    const vendor = await createRecord(practice.agent, '/api/vendors', { name: 'HVAC Vendor' })
    const equipment = await createRecord(practice.agent, '/api/equipment', {
      category: 'audiology',
      equipmentType: 'audiometer',
    })
    const contract = await createRecord(practice.agent, '/api/vendor-contracts', {
      scope: 'location',
      locationSlug: northLoc.slug,
      vendorSlug: vendor.slug,
      contractType: 'hvac',
      amountCents: 100,
    })
    const license = await createRecord(practice.agent, '/api/ops-licenses', {
      scope: 'practice',
      licenseType: 'business_operating',
      licenseNumber: 'BUS-1',
    })
    slugs.location = northLoc.slug
    slugs.operating_unit = north.slug
    slugs.location_tag = tag.slug
    slugs.contact = contact.slug
    slugs.vendor = vendor.slug
    slugs.equipment = equipment.slug
    slugs.vendor_contract = contract.slug
    slugs.ops_license = license.slug

    const locationHost = DOCUMENT_HOST_TYPE_BY_KEY.get('location')!.code
    const stored = DOCUMENT_STATUS_BY_KEY.get('stored')!.code
    const contractType = DOCUMENT_TYPE_BY_KEY.get('contract')!.code
    const docs = AppDataSource.getRepository(Document)
    const inDoc = docs.create({
      orgId: practiceOrg.id,
      hostType: locationHost,
      hostId: northLoc.id,
      documentType: contractType,
      title: 'North lease',
      fileName: 'north.pdf',
      contentType: 'application/pdf',
      byteSize: '12',
      storageKey: `test/${generateSlug()}`,
      status: stored,
      uploadedByUserId: practice.userId,
    })
    const outDoc = docs.create({
      orgId: practiceOrg.id,
      hostType: locationHost,
      hostId: southLoc.id,
      documentType: contractType,
      title: 'South lease',
      fileName: 'south.pdf',
      contentType: 'application/pdf',
      byteSize: '12',
      storageKey: `test/${generateSlug()}`,
      status: stored,
      uploadedByUserId: practice.userId,
    })
    inUnitDocSlug = (await docs.save(inDoc)).slug
    outUnitDocSlug = (await docs.save(outDoc)).slug
    slugs.document = inUnitDocSlug

    const units = NONCLINICAL_SCOPE_BY_KEY.get('units')!.code
    const unitEmail = `unit@${generateSlug()}.iwms.test`
    unitUser = await connectAssistant(app, started.idTokenSigningKey, practiceOrg.id, unitEmail)
    await AppDataSource.getRepository(UserOrgMembership).update(
      { userId: unitUser.userId, orgId: practiceOrg.id },
      { nonclinicalScope: units },
    )
    await AppDataSource.getRepository(UserOperatingUnitGrant).save({
      userId: unitUser.userId,
      orgId: practiceOrg.id,
      operatingUnitId: north.id,
    })

    const networkOrg = await seedOrg(AppDataSource, { name: 'IWMS network', type: 1 })
    const memberOrg = await seedOrg(AppDataSource, { name: 'Member practice', type: 2 })
    await seedRelationship(AppDataSource, {
      sourceOrgId: networkOrg.id,
      targetOrgId: memberOrg.id,
      context: RELATIONSHIP_CONTEXT_BY_KEY.get('portfolio')!.code,
    })
    memberContactSlug = generateSlug()
    memberVendorSlug = generateSlug()
    await AppDataSource.getRepository(Contact).save(
      AppDataSource.getRepository(Contact).create({
        slug: memberContactSlug,
        orgId: memberOrg.id,
        firstName: 'Member',
        lastName: 'Office',
      }),
    )
    await AppDataSource.getRepository(Vendor).save(
      AppDataSource.getRepository(Vendor).create({
        slug: memberVendorSlug,
        orgId: memberOrg.id,
        name: 'Member Vendor',
      }),
    )
    await AppDataSource.getRepository(Contact).save(
      AppDataSource.getRepository(Contact).create({
        slug: generateSlug(),
        orgId: networkOrg.id,
        firstName: 'Network',
        lastName: 'Office',
      }),
    )
    network = await connectAssistant(
      app,
      started.idTokenSigningKey,
      networkOrg.id,
      `net@${generateSlug()}.iwms.test`,
    )
  }, ASSISTANT_SETTINGS_HOOK_TIMEOUT_MS + 180_000)

  afterAll(async () => {
    await settings?.release()
  })

  beforeEach(async () => {
    process.env.ASSISTANT_OAUTH_REDIRECT_URIS = ALLOW
    await setAssistantFlag(true)
  })

  it('returns the same body as the home-org cookie route for each resource', async () => {
    const lists: { resource: string; path: string }[] = [
      { resource: 'location', path: '/api/locations' },
      { resource: 'operating_unit', path: '/api/operating-units' },
      { resource: 'location_tag', path: '/api/location-tags' },
      { resource: 'org_profile', path: '/api/org-profile' },
      { resource: 'contact', path: '/api/contacts' },
      { resource: 'vendor', path: '/api/vendors' },
      { resource: 'equipment', path: '/api/equipment' },
      { resource: 'vendor_contract', path: '/api/vendor-contracts' },
      { resource: 'ops_license', path: '/api/ops-licenses' },
      { resource: 'document', path: '/api/documents' },
    ]
    for (const [index, row] of lists.entries()) {
      const cookie = await practice.agent.get(row.path)
      expect(cookie.status).toBe(200)
      expect(cookie.headers['x-org-context']).toBeUndefined()
      const tool = await call(
        practice.access,
        toolCall(index + 1, 'list_iwms_records', { resource: row.resource }),
      )
      expect(tool.status).toBe(200)
      expect(tool.body.result.isError).toBe(false)
      expect(tool.body.result.structuredContent).toEqual({
        body: withoutInternalIds(cookie.body),
        truncated: false,
        hint: null,
      })
      expect(tool.body.result.content).toEqual([])
    }
    const gets = [
      'location',
      'operating_unit',
      'location_tag',
      'contact',
      'vendor',
      'equipment',
      'vendor_contract',
      'ops_license',
      'document',
    ] as const
    for (const [index, resource] of gets.entries()) {
      const slug = slugs[resource]
      const path =
        resource === 'location'
          ? `/api/locations/${slug}`
          : resource === 'operating_unit'
            ? `/api/operating-units/${slug}`
            : resource === 'location_tag'
              ? `/api/location-tags/${slug}`
              : resource === 'contact'
                ? `/api/contacts/${slug}`
                : resource === 'vendor'
                  ? `/api/vendors/${slug}`
                  : resource === 'equipment'
                    ? `/api/equipment/${slug}`
                    : resource === 'vendor_contract'
                      ? `/api/vendor-contracts/${slug}`
                      : resource === 'ops_license'
                        ? `/api/ops-licenses/${slug}`
                        : `/api/documents/${slug}`
      const cookie = await practice.agent.get(path)
      expect(cookie.status, resource).toBe(200)
      const tool = await call(
        practice.access,
        toolCall(20 + index, 'get_iwms_record', { resource, slug }),
      )
      expect(tool.body.result.isError, resource).toBe(false)
      expect(tool.body.result.structuredContent).toEqual({
        body: withoutInternalIds(cookie.body),
        truncated: false,
        hint: null,
      })
    }
  }, 120_000)

  it('does not give a network user member-practice contacts or vendors', async () => {
    const contacts = await call(
      network.access,
      toolCall(40, 'list_iwms_records', { resource: 'contact' }),
    )
    const vendors = await call(
      network.access,
      toolCall(41, 'list_iwms_records', { resource: 'vendor' }),
    )
    const cookieContacts = await network.agent.get('/api/contacts')
    const cookieVendors = await network.agent.get('/api/vendors')
    expect(contacts.body.result.structuredContent.body).toEqual(
      withoutInternalIds(cookieContacts.body),
    )
    expect(vendors.body.result.structuredContent.body).toEqual(
      withoutInternalIds(cookieVendors.body),
    )
    expect(JSON.stringify(contacts.body)).not.toContain(memberContactSlug)
    expect(JSON.stringify(vendors.body)).not.toContain(memberVendorSlug)
    const audits = AppDataSource.getRepository(AuditLog)
    const before = await audits.count({
      where: { action: 'assistant.mcp', actorUserId: network.userId },
    })
    const switched = await call(
      network.access,
      toolCall(42, 'list_iwms_records', { resource: 'contact', practiceSlug: 'memberorg' }),
    )
    expect(switched.body.result.isError).toBe(true)
    expect(JSON.stringify(switched.body)).not.toContain(memberContactSlug)
    expect(
      await audits.count({ where: { action: 'assistant.mcp', actorUserId: network.userId } }),
    ).toBe(before)
  })

  it('matches a unit-scoped user, including documents outside that unit', async () => {
    const cookieLocations = await unitUser.agent.get('/api/locations')
    const toolLocations = await call(
      unitUser.access,
      toolCall(50, 'list_iwms_records', { resource: 'location' }),
    )
    expect(toolLocations.body.result.structuredContent.body).toEqual(
      withoutInternalIds(cookieLocations.body),
    )
    expect(JSON.stringify(cookieLocations.body)).toContain(slugs.location)
    expect(JSON.stringify(cookieLocations.body)).not.toContain('South office')
    const cookieDocs = await unitUser.agent.get('/api/documents')
    const toolDocs = await call(
      unitUser.access,
      toolCall(51, 'list_iwms_records', { resource: 'document' }),
    )
    expect(toolDocs.body.result.structuredContent.body).toEqual(withoutInternalIds(cookieDocs.body))
    expect(JSON.stringify(cookieDocs.body)).toContain(inUnitDocSlug)
    expect(JSON.stringify(cookieDocs.body)).not.toContain(outUnitDocSlug)
  })

  it('returns the route 403 and one assistant.mcp error row when the feature is missing', async () => {
    const grants = AppDataSource.getRepository(OrgFeatureGrant)
    const practiceOrgId = (
      await AppDataSource.getRepository(UserOrgMembership).findOneByOrFail({
        userId: practice.userId,
      })
    ).orgId
    const featureKey = 'operational.equipment.manage'
    const roleKey = 'practice_manager'
    let grant = await grants.findOne({ where: { orgId: practiceOrgId, roleKey, featureKey } })
    const createdGrant = grant == null
    if (grant == null) {
      grant = grants.create({ orgId: practiceOrgId, roleKey, featureKey, enabled: false })
    } else {
      grant.enabled = false
    }
    await grants.save(grant)
    try {
      const cookie = await practice.agent.get('/api/equipment')
      expect(cookie.status).toBe(403)
      const audits = AppDataSource.getRepository(AuditLog)
      const before = await audits.count({
        where: { action: 'assistant.mcp', actorUserId: practice.userId },
      })
      const apiBefore = await audits.count({
        where: { action: 'assistant.api', actorUserId: practice.userId },
      })
      const tool = await call(
        practice.access,
        toolCall(60, 'list_iwms_records', { resource: 'equipment' }),
      )
      expect(tool.body.result.isError).toBe(true)
      expect(tool.body.result.structuredContent).toEqual(projectedProblem(403, cookie.body))
      expect(
        await audits.count({ where: { action: 'assistant.mcp', actorUserId: practice.userId } }),
      ).toBe(before + 1)
      const row = await audits.findOne({
        where: { action: 'assistant.mcp', actorUserId: practice.userId },
        order: { id: 'DESC' },
      })
      expect(row?.details).toMatchObject({ result: 'error', iwmsResource: 'equipment' })
      expect(
        await audits.count({ where: { action: 'assistant.api', actorUserId: practice.userId } }),
      ).toBe(apiBefore)
    } finally {
      if (createdGrant) await grants.delete({ id: grant.id })
      else {
        grant.enabled = true
        await grants.save(grant)
      }
    }
  })

  it('writes one assistant.mcp row with iwmsResource and no assistant.api row', async () => {
    const audits = AppDataSource.getRepository(AuditLog)
    const before = await audits.count({
      where: { action: 'assistant.mcp', actorUserId: practice.userId },
    })
    const apiBefore = await audits.count({
      where: { action: 'assistant.api', actorUserId: practice.userId },
    })
    const tool = await call(
      practice.access,
      toolCall(70, 'list_iwms_records', { resource: 'contact' }),
    )
    expect(tool.body.result.isError).toBe(false)
    expect(
      await audits.count({ where: { action: 'assistant.mcp', actorUserId: practice.userId } }),
    ).toBe(before + 1)
    const row = await audits.findOne({
      where: { action: 'assistant.mcp', actorUserId: practice.userId },
      order: { id: 'DESC' },
    })
    expect(row?.details).toMatchObject({ mcpTool: 'list_iwms_records', iwmsResource: 'contact' })
    expect(row?.details['result']).toBeUndefined()
    expect(JSON.stringify(row?.details ?? {})).not.toContain(slugs.contact)
    expect(
      await audits.count({ where: { action: 'assistant.api', actorUserId: practice.userId } }),
    ).toBe(apiBefore)
  })

  it('rejects unknown keys, a bad resource, org_profile on get, and a bad slug with no audit row', async () => {
    const audits = AppDataSource.getRepository(AuditLog)
    const before = await audits.count({
      where: { action: 'assistant.mcp', actorUserId: practice.userId },
    })
    const cases = [
      toolCall(80, 'list_iwms_records', { resource: 'contact', type: 'physical' }),
      toolCall(81, 'list_iwms_records', { resource: 'nope' }),
      toolCall(82, 'get_iwms_record', { resource: 'org_profile', slug: 'abc' }),
      toolCall(83, 'get_iwms_record', { resource: 'contact', slug: 'has space' }),
      toolCall(84, 'list_iwms_records', { resource: 'location', type: 'orbit' }),
      toolCall(85, 'list_iwms_records', { resource: 'equipment', category: 'orbit' }),
    ]
    for (const body of cases) {
      const tool = await call(practice.access, body)
      expect(tool.body.result.isError).toBe(true)
    }
    expect(
      await audits.count({ where: { action: 'assistant.mcp', actorUserId: practice.userId } }),
    ).toBe(before)
  })

  it('returns 401 for direct Bearer on new paths and keeps existing direct lists', async () => {
    const audits = AppDataSource.getRepository(AuditLog)
    const apiForUser = () =>
      audits.count({ where: { action: 'assistant.api', actorUserId: practice.userId } })
    const apiBefore = await apiForUser()
    const denied = [
      '/api/contacts',
      '/api/contacts/abc',
      '/api/vendors',
      '/api/location-tags',
      '/api/equipment',
      '/api/vendor-contracts',
      '/api/ops-licenses',
      '/api/documents',
      `/api/documents/${slugs.document}/content`,
      '/api/documents/foo%2Fbar',
      '/api/locations/abc/',
      '/api/Locations/abc',
      '/api/locations//abc',
      '/api/external-credentials',
      '/api/org-relationships',
    ]
    for (const path of denied) {
      const res = await request(app).get(path).set('Authorization', `Bearer ${practice.access}`)
      expect(res.status, path).toBe(401)
    }
    for (const path of ['/api/contacts', '/api/locations/abc', '/api/documents/abc']) {
      expect(
        (await request(app).post(path).set('Authorization', `Bearer ${practice.access}`).send({}))
          .status,
      ).toBe(401)
      expect(
        (
          await request(app)
            .patch(`${path}`)
            .set('Authorization', `Bearer ${practice.access}`)
            .send({})
        ).status,
      ).toBe(401)
      expect(
        (await request(app).delete(path).set('Authorization', `Bearer ${practice.access}`)).status,
      ).toBe(401)
    }
    expect(await apiForUser()).toBe(apiBefore)
    expect(
      (await request(app).get('/api/locations').set('Authorization', `Bearer ${practice.access}`))
        .status,
    ).toBe(200)
    expect(
      (
        await request(app)
          .get('/api/operating-units')
          .set('Authorization', `Bearer ${practice.access}`)
      ).status,
    ).toBe(200)
    expect(
      (await request(app).get('/api/org-profile').set('Authorization', `Bearer ${practice.access}`))
        .status,
    ).toBe(200)
    expect(await apiForUser()).toBe(apiBefore + 3)
    const deniedAgain = await request(app)
      .get('/api/contacts')
      .set('Authorization', `Bearer ${practice.access}`)
    expect(deniedAgain.status).toBe(401)
    expect(await apiForUser()).toBe(apiBefore + 3)
  })
})

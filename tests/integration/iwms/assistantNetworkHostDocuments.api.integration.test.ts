import request from 'supertest'
import type { Express } from 'express'
import { SignJWT, type KeyLike } from 'jose'
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import { generateSlug, ORG_TYPE_BY_KEY } from '@quiver/types'
import { AppDataSource } from '../../../apps/api/src/db/data-source'
import type { Org } from '../../../apps/api/src/entities/Org'
import { PlatformSetting } from '../../../apps/api/src/entities/PlatformSetting'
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
import { seedAuthDomain, seedNetworkIwmsAssignments, seedOrg, seedUser } from '../seed'
import { describeDb } from '../setup'
import {
  assignSubsetPractices,
  buildPrincipal,
  grantUserUnitScope,
  INVESTOR_TYPE,
  linkEdge,
  makeContract,
  makeDocument,
  makeIwmsDocsApp,
  makeLocation,
  makeOrg,
  makeUser,
  makeVendor,
  NETWORK_TYPE,
  NON_STAFF_HOST_TYPES,
  PORTFOLIO_CTX,
  PRACTICE_TYPE,
  seedFiveHostTypesWithDocs,
  seedGroupOperatingUnit,
  STAKEHOLDER_CTX,
} from './networkHostDocumentsFixtures'

const EXPECTED_DOC_KEYS = [
  'byteSize',
  'contentType',
  'createdAt',
  'deactivatedAt',
  'documentType',
  'fileName',
  'hostLabel',
  'hostSlug',
  'hostType',
  'notes',
  'slug',
  'status',
  'title',
  'updatedAt',
  'uploadedByUserSlug',
]

function withoutInternalIds(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(withoutInternalIds)
  if (value == null || typeof value !== 'object') return value
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (k === 'id' || k === 'orgId') continue
    out[k] = withoutInternalIds(v)
  }
  return out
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
  return { ...actual, exchangeAuthorizationCode, refreshWithRefreshToken, revokeRefreshToken }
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

type Connected = { access: string; agent: ReturnType<typeof request.agent>; userId: number }

async function connectUser(
  app: Express,
  signingKey: KeyLike,
  org: Org,
  email: string,
  opts: { isAdmin?: boolean; assignAllIwms?: boolean } = {},
): Promise<Connected> {
  const domain = email.slice(email.indexOf('@') + 1)
  const sub = `sub-${generateSlug()}`
  const user = await seedUser(AppDataSource, {
    orgId: org.id,
    email,
    isAdmin: opts.isAdmin ?? true,
    cognitoSub: sub,
  })
  if (
    opts.assignAllIwms !== false &&
    org.type === ORG_TYPE_BY_KEY.get('network')!.code &&
    !org.isPracticeGroup
  ) {
    await seedNetworkIwmsAssignments(AppDataSource, user.id, org.id)
  }
  await seedAuthDomain(AppDataSource, {
    orgId: org.id,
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
  const authz = await request(app)
    .get('/auth/assistant/authorize')
    .query({
      response_type: 'code',
      redirect_uri: REDIRECT,
      code_challenge: pkceS256Challenge(verifier),
      code_challenge_method: 'S256',
      scope: 'openid quiver/api.read',
      state: generateSlug(),
    })
  const authzUrl = new URL(authz.headers.location as string)
  exchangeAuthorizationCode.mockResolvedValueOnce({
    idToken: await signId(signingKey, sub, email, authzUrl.searchParams.get('nonce')!),
    accessToken: await signAccess(signingKey, sub, originJti, username),
    refreshToken: `cog-${generateSlug()}`,
  })
  const cb = await request(app)
    .get('/auth/assistant/callback')
    .query({ code: 'cognito-code', state: authzUrl.searchParams.get('state') })
  const approved = await request(app)
    .post('/auth/assistant/consent')
    .set('Origin', process.env.API_PUBLIC_BASE_URL!)
    .type('form')
    .send({
      slug: hidden(cb.text, 'slug'),
      csrf: hidden(cb.text, 'csrf'),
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

function mcpListDocs(
  app: Express,
  access: string,
  id: number,
  args: { hostType: string; hostSlug: string; includeDeactivated?: boolean },
) {
  return request(app)
    .post('/mcp')
    .set('Authorization', `Bearer ${access}`)
    .send({
      jsonrpc: '2.0',
      id,
      method: 'tools/call',
      params: { name: 'list_iwms_records', arguments: { resource: 'document', ...args } },
    })
}

describeDb('integration: QVR-296 assistant MCP parity for network host documents (AC6 + BH296P-1)', () => {
  let app: Express
  let signingKey: KeyLike
  let settings: AssistantSettingsHold | undefined

  beforeAll(async () => {
    settings = await holdAssistantSettings()
    applyIntegrationAuthEnv()
    process.env.ASSISTANT_OAUTH_REDIRECT_URIS = ALLOW
    const sys = await seedOrg(AppDataSource, { name: 'QVR296 Audit System', type: 0 })
    process.env.AUTH_SYSTEM_AUDIT_ORG_ID = String(sys.id)
    await setAssistantFlag(true)
    const created = await createIntegrationApp(AppDataSource)
    app = created.app
    signingKey = created.idTokenSigningKey
  }, ASSISTANT_SETTINGS_HOOK_TIMEOUT_MS + 60_000)

  afterAll(async () => {
    await settings?.release()
  }, ASSISTANT_SETTINGS_HOOK_TIMEOUT_MS)

  beforeEach(async () => {
    process.env.ASSISTANT_OAUTH_REDIRECT_URIS = ALLOW
    await setAssistantFlag(true)
  })

  it('QVR-296-AC6 (positive + redaction): network assistant matches web on all 5 non-staff host types including org, with id and orgId stripped', async () => {
    const network = await makeOrg('McpNetPos', NETWORK_TYPE)
    const child = await makeOrg('McpChildPos', PRACTICE_TYPE)
    await linkEdge(network, child, PORTFOLIO_CTX)
    const bundle = await seedFiveHostTypesWithDocs(child)
    const caller = await connectUser(
      app,
      signingKey,
      network,
      `pos@${generateSlug().toLowerCase()}.qvr296.test`,
    )

    for (const [i, hostType] of NON_STAFF_HOST_TYPES.entries()) {
      const { hostSlug } = bundle[hostType]
      const web = await caller.agent.get('/api/documents').query({ hostType, hostSlug })
      expect(web.status, `web:${hostType}`).toBe(200)
      expect(web.body.length, `web-len:${hostType}`).toBe(2)

      const mcp = await mcpListDocs(app, caller.access, i + 1, { hostType, hostSlug })
      expect(mcp.status, `mcp-http:${hostType}`).toBe(200)
      expect(mcp.body.result.isError, `mcp-err:${hostType}`).toBe(false)
      expect(mcp.body.result.structuredContent).toEqual({
        body: withoutInternalIds(web.body),
        truncated: false,
        hint: null,
      })

      const rows = mcp.body.result.structuredContent.body as Array<Record<string, unknown>>
      expect(rows.length).toBe(2)
      for (const row of rows) {
        expect('id' in row, `strip-id:${hostType}`).toBe(false)
        expect('orgId' in row, `strip-orgId:${hostType}`).toBe(false)
        expect(Object.keys(row).sort(), `keys:${hostType}`).toEqual(EXPECTED_DOC_KEYS)
      }
    }
  })

  it('QVR-296-AC6 (negative parity incl. org): uncovered, deactivated edge, stakeholder-only, and out-of-scope subset all 404 on all 5 host types', async () => {
    const network = await makeOrg('McpNetNeg', NETWORK_TYPE)
    const investor = await makeOrg('McpInvNeg', INVESTOR_TYPE)
    const uncovered = await makeOrg('McpUncov', PRACTICE_TYPE)
    const deactChild = await makeOrg('McpDeactEdge', PRACTICE_TYPE)
    const stakeChild = await makeOrg('McpStake', PRACTICE_TYPE)
    const p1 = await makeOrg('McpSubP1', PRACTICE_TYPE)
    const p2 = await makeOrg('McpSubP2', PRACTICE_TYPE)

    await linkEdge(network, deactChild, PORTFOLIO_CTX, { deactivated: true })
    await linkEdge(investor, stakeChild, STAKEHOLDER_CTX)
    await linkEdge(network, p1, PORTFOLIO_CTX)
    await linkEdge(network, p2, PORTFOLIO_CTX)

    const netCaller = await connectUser(app, signingKey, network, `net@${generateSlug().toLowerCase()}.qvr296.test`)
    const invCaller = await connectUser(app, signingKey, investor, `inv@${generateSlug().toLowerCase()}.qvr296.test`)
    const subCaller = await connectUser(
      app,
      signingKey,
      network,
      `sub@${generateSlug().toLowerCase()}.qvr296.test`,
      { assignAllIwms: false },
    )
    await assignSubsetPractices(
      subCaller.userId,
      network.id,
      ['operational.facilities.manage', 'operational.equipment.manage'],
      [p1.id],
    )

    const deniedCases = [
      { label: 'uncovered', caller: netCaller, bundle: await seedFiveHostTypesWithDocs(uncovered) },
      { label: 'deact-edge', caller: netCaller, bundle: await seedFiveHostTypesWithDocs(deactChild) },
      { label: 'stakeholder', caller: invCaller, bundle: await seedFiveHostTypesWithDocs(stakeChild) },
      { label: 'out-of-scope', caller: subCaller, bundle: await seedFiveHostTypesWithDocs(p2) },
    ]
    let rpcId = 100
    for (const row of deniedCases) {
      for (const hostType of NON_STAFF_HOST_TYPES) {
        const { hostSlug } = row.bundle[hostType]
        const web = await row.caller.agent.get('/api/documents').query({ hostType, hostSlug })
        expect(web.status, `web:${row.label}:${hostType}`).toBe(404)

        const mcp = await mcpListDocs(app, row.caller.access, ++rpcId, { hostType, hostSlug })
        expect(mcp.status).toBe(200)
        expect(mcp.body.result.isError, `mcp:${row.label}:${hostType}`).toBe(true)
        expect(mcp.body.result.structuredContent.status, `mcp-404:${row.label}:${hostType}`).toBe(404)
      }
    }
  })

  it('QVR-296-AC6 (unit-scoped incl. org + staff 403-first) & assistant BH296P-1', async () => {
    const pg = await makeOrg('McpPgUnit', NETWORK_TYPE, { isPracticeGroup: true })
    const child = await makeOrg('McpPgChild', PRACTICE_TYPE)
    await linkEdge(pg, child, PORTFOLIO_CTX)
    const locA = await makeLocation(child, 'MCP Unit A')
    const locB = await makeLocation(child, 'MCP Unit B')
    const unitA = await seedGroupOperatingUnit(pg, 'McpUA', [locA])
    await seedGroupOperatingUnit(pg, 'McpUB', [locB])

    const unitCaller = await connectUser(
      app,
      signingKey,
      pg,
      `unit@${generateSlug().toLowerCase()}.qvr296.test`,
      { isAdmin: false },
    )
    const userEntity = await AppDataSource.getRepository('User').findOneByOrFail({
      id: unitCaller.userId,
    })
    await grantUserUnitScope(userEntity as never, pg, unitA, [locA.id])
    const bundleB = await seedFiveHostTypesWithDocs(child, { location: locB })

    // Out-of-unit across all 5 host types INCLUDING explicit org-host -> 404
    let rpcId = 300
    for (const hostType of NON_STAFF_HOST_TYPES) {
      const { hostSlug } = bundleB[hostType]
      const web = await unitCaller.agent.get('/api/documents').query({ hostType, hostSlug })
      expect(web.status, `web-unit:${hostType}`).toBe(404)

      const mcp = await mcpListDocs(app, unitCaller.access, ++rpcId, { hostType, hostSlug })
      expect(mcp.body.result.isError, `mcp-unit:${hostType}`).toBe(true)
      expect(mcp.body.result.structuredContent.status, `mcp-unit-404:${hostType}`).toBe(404)
    }

    // Staff host: direct HTTP bearer -> 401; composed assistant_bearer route -> 403 before host lookup; MCP -> 403
    const directBearer = await request(app)
      .get('/api/documents')
      .set('Authorization', `Bearer ${unitCaller.access}`)
      .query({ hostType: 'staff', hostSlug: 'nonexistentstaffslug12' })
    expect(directBearer.status).toBe(401)

    const composedUser = await makeUser(pg)
    const composedApp = makeIwmsDocsApp(() =>
      buildPrincipal(composedUser, pg, {
        authn: {
          method: 'assistant_bearer',
          grantId: 1,
          grantSlug: 'test-grant',
          oauthClientId: 'test-client',
          via: 'mcp',
          writeAllowed: false,
        },
      }),
    )
    const composedStaff = await request(composedApp)
      .get('/api/documents')
      .query({ hostType: 'staff', hostSlug: 'nonexistentstaffslug12' })
    expect(composedStaff.status).toBe(403)
    expect(composedStaff.body.detail).toBe('Staff documents are not accessible via assistant tokens.')

    const staffMcp = await mcpListDocs(app, unitCaller.access, 399, {
      hostType: 'staff',
      hostSlug: 'nonexistentstaffslug12',
    })
    expect(staffMcp.body.result.isError).toBe(true)
    expect(staffMcp.body.result.structuredContent).toEqual({
      error: 'The IWMS arguments were rejected.',
    })

    // Assistant BH296P-1: includeDeactivated=true lists soft-deleted metadata; content stays 401
    const fullNet = await makeOrg('McpNetBH', NETWORK_TYPE)
    const bhChild = await makeOrg('McpChildBH', PRACTICE_TYPE)
    await linkEdge(fullNet, bhChild, PORTFOLIO_CTX)
    const vendor = await makeVendor(bhChild, 'MCP BH Vendor')
    const contract = await makeContract(bhChild, vendor)
    const softDeleted = await makeDocument({
      orgId: bhChild.id,
      hostType: 'vendor_contract',
      hostId: contract.id,
      title: 'MCP Archived Doc',
      fileName: 'mcp-archived.pdf',
      notes: 'Retained audit metadata',
      deactivatedAt: new Date(),
    })
    const bhCaller = await connectUser(
      app,
      signingKey,
      fullNet,
      `bh@${generateSlug().toLowerCase()}.qvr296.test`,
    )
    const mcpDel = await mcpListDocs(app, bhCaller.access, 400, {
      hostType: 'vendor_contract',
      hostSlug: contract.slug,
      includeDeactivated: true,
    })
    expect(mcpDel.body.result.isError).toBe(false)
    const rows = mcpDel.body.result.structuredContent.body as Array<Record<string, unknown>>
    const hit = rows.find((r) => r.slug === softDeleted.slug)
    expect(hit).toMatchObject({
      title: 'MCP Archived Doc',
      fileName: 'mcp-archived.pdf',
      notes: 'Retained audit metadata',
    })
    expect('id' in hit!).toBe(false)
    expect('orgId' in hit!).toBe(false)

    const contentBearer = await request(app)
      .get(`/api/documents/${softDeleted.slug}/content`)
      .set('Authorization', `Bearer ${bhCaller.access}`)
    expect(contentBearer.status).toBe(401)
  })
})

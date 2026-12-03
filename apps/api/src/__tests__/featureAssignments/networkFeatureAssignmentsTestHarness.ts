import express, { type Express } from 'express'
import request from 'supertest'
import { ORG_TYPE_BY_KEY, RELATIONSHIP_CONTEXT_BY_KEY, generateSlug } from '@quiver/types'
import { AppDataSource } from '../../db/data-source'
import { Location } from '../../entities/Location'
import { OpsLicense } from '../../entities/OpsLicense'
import type { Org } from '../../entities/Org'
import { OrgFeatureGrant } from '../../entities/OrgFeatureGrant'
import { OrgRelationship } from '../../entities/OrgRelationship'
import { Vendor } from '../../entities/Vendor'
import { VendorContract } from '../../entities/VendorContract'
import { createComposedRequest, type ComposedMethod } from '../../mcp/composeRequest'
import {
  AssistantBearerAuthenticator,
  ASSISTANT_WRITE_SCOPE,
  type BearerAuditEvent,
} from '../../middleware/assistantBearer'
import { createAuditContextMiddleware } from '../../middleware/auditContext'
import { createImpersonationMiddleware } from '../../middleware/impersonation'
import { createOrgContextMiddleware } from '../../middleware/orgContext'
import { createPrincipalMiddleware } from '../../middleware/principal'
import { createDocumentsRouter } from '../../routes/documents'
import { createEquipmentRouter } from '../../routes/equipment'
import { createExternalCredentialsRouter } from '../../routes/externalCredentials'
import { createFeatureAssignmentsRouter } from '../../routes/featureAssignments'
import { createLocationTagsRouter } from '../../routes/locationTags'
import { createLocationsRouter } from '../../routes/locations'
import { createMeRouter } from '../../routes/me'
import { createOpsLicensesRouter } from '../../routes/opsLicenses'
import { createOrgRelationshipsRouter } from '../../routes/orgRelationships'
import { createOrgsRouter } from '../../routes/orgs'
import { createUsersRouter } from '../../routes/users'
import { createArchimedesRouter } from '../../routes/archimedes'
import { createCdrRouter } from '../../routes/cdr'
import { createFinancialDashboardRouter } from '../../routes/financialDashboard'
import { createVcpRouter } from '../../routes/vcp'
import { PlatformSettingsService } from '../../services/platformSettings/PlatformSettingsService'
import { createVendorContractsRouter } from '../../routes/vendorContracts'
import type { AssistantGrantService } from '../../services/assistant/AssistantGrantService'
import { MemoryAssistantLimiter } from '../../services/assistant/assistantLimiter'
import type { CognitoAccessTokenVerifier } from '../../services/cognito/CognitoAccessTokenVerifier'
import type { EncryptedFieldService } from '../../services/crypto/EncryptedFieldService'
import type { DocumentStorageService } from '../../services/documents/DocumentStorageService'
import {
  attachTestAuthDomain,
  createOrgWithMaterializedGrants,
  saveTestMembership,
  saveTestUser,
  setupTestPlatformOperator,
  type SessionState,
} from '../helpers/practiceGroupTestFixtures'

export const NETWORK_TYPE = ORG_TYPE_BY_KEY.get('network')!.code
export const AUD_PRACTICE_TYPE = ORG_TYPE_BY_KEY.get('aud_practice')!.code
export const PORTFOLIO_CTX = RELATIONSHIP_CONTEXT_BY_KEY.get('portfolio')!.code

export const stubStorage = {
  presignPost: async () => ({ url: 'https://example.invalid', fields: {} }),
  presignGet: async () => ({ url: 'https://example.invalid', expiresInSeconds: 60 }),
  headObject: async () => ({ exists: false }),
  getObjectStream: async () => null,
  deleteObject: async () => {},
} as unknown as DocumentStorageService

export const stubEncryptedFields = {
  encrypt: async (plaintext: string) => `enc:${plaintext}`,
  decrypt: async (ciphertext: string) => ciphertext.replace(/^enc:/, ''),
} as unknown as EncryptedFieldService

export function makeTestApp(getSession: () => SessionState | undefined): Express {
  const app = express()
  app.use(express.json())
  app.use((req, _res, next) => {
    const s = getSession()
    const r = req as unknown as Record<string, unknown>
    if (s != null) {
      r.isAuthenticated = () => true
      r.user = { id: s.userId }
      r.session = s.session ?? {}
    } else {
      r.isAuthenticated = () => false
    }
    next()
  })
  app.use(createAuditContextMiddleware(AppDataSource))
  app.use(
    '/api',
    createPrincipalMiddleware(AppDataSource),
    createImpersonationMiddleware(AppDataSource),
    createOrgContextMiddleware(AppDataSource),
  )
  app.use('/api/me', createMeRouter(AppDataSource))
  app.use('/api/orgs', createOrgsRouter(AppDataSource))
  app.use('/api/users', createUsersRouter(AppDataSource))
  app.use('/api/feature-assignments', createFeatureAssignmentsRouter(AppDataSource))
  app.use('/api/org-relationships', createOrgRelationshipsRouter(AppDataSource))
  app.use('/api/locations', createLocationsRouter(AppDataSource))
  app.use('/api/location-tags', createLocationTagsRouter(AppDataSource))
  app.use('/api/equipment', createEquipmentRouter(AppDataSource))
  app.use('/api/vendor-contracts', createVendorContractsRouter(AppDataSource))
  app.use('/api/ops-licenses', createOpsLicensesRouter(AppDataSource))
  app.use('/api/documents', createDocumentsRouter(AppDataSource, stubStorage))
  app.use(
    '/api/external-credentials',
    createExternalCredentialsRouter({
      dataSource: AppDataSource,
      encryptedFields: stubEncryptedFields,
    }),
  )
  app.use('/api/vcp', createVcpRouter(AppDataSource))
  app.use(
    '/api/financial',
    createFinancialDashboardRouter(AppDataSource, new PlatformSettingsService(AppDataSource)),
  )
  app.use('/api/archimedes', createArchimedesRouter(AppDataSource))
  app.use(
    '/api/cdr',
    createCdrRouter({
      dataSource: AppDataSource,
      encryptedFields: stubEncryptedFields,
      platformSettings: new PlatformSettingsService(AppDataSource),
    }),
  )
  return app
}

export function makeComposedBearerApp(opts: {
  userSub: string
  userId: number
  writeEnabled: () => Promise<boolean>
  auditEvents?: BearerAuditEvent[]
}): {
  call: (
    method: ComposedMethod,
    url: string,
    body?: unknown,
  ) => Promise<{ status: number; body: Record<string, unknown> }>
  directCall: (
    method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE',
    url: string,
    body?: unknown,
  ) => Promise<{ status: number; body: Record<string, unknown> }>
} {
  const app = express()
  app.use(express.json())
  app.use(createAuditContextMiddleware(AppDataSource))

  const originJti = `jti-origin-${generateSlug()}`
  const now = Math.floor(Date.now() / 1000)
  const verifier = {
    verify: async () => ({
      sub: opts.userSub,
      username: opts.userSub,
      clientId: 'qvr176-test-client',
      scope: `openid ${ASSISTANT_WRITE_SCOPE}`,
      write: true,
      jti: originJti,
      originJti,
      iat: now,
      authTime: now,
      exp: now + 3600,
    }),
  } as unknown as CognitoAccessTokenVerifier

  const grants = {
    findForUser: async (userId: number, oauthClientId: string) =>
      userId === opts.userId && oauthClientId === 'qvr176-test-client'
        ? {
            id: 1,
            slug: 'qvr176grant1',
            userId: opts.userId,
            oauthClientId: 'qvr176-test-client',
            cognitoUsername: opts.userSub,
            status: 'active' as const,
            scopeLevel: 'read_write' as const,
            generation: 1,
            cognitoOriginJti: originJti,
            cognitoRefreshCiphertext: 'enc:stub',
            connectorRefreshHash: null,
            previousConnectorRefreshHash: null,
            refreshGeneration: 0,
            lastRotatedAt: null,
            revokedAt: null,
            revokedReason: null,
            createdAt: new Date(),
            updatedAt: new Date(),
          }
        : null,
  } as unknown as AssistantGrantService

  const auth = new AssistantBearerAuthenticator({
    dataSource: AppDataSource,
    verifier,
    grants,
    oauthClientId: 'qvr176-test-client',
    flagOn: async () => true,
    writeOn: opts.writeEnabled,
    limiter: new MemoryAssistantLimiter(),
    resourceMetadataUrl: 'https://example.invalid/.well-known/oauth-protected-resource',
    audit: async (_req, ev) => {
      opts.auditEvents?.push(ev)
    },
  })

  app.use('/api', (req, res, next) => {
    void auth.authenticate(req, res, next, { surface: 'read' })
  })
  app.use('/api', createOrgContextMiddleware(AppDataSource))
  app.use('/api/orgs', createOrgsRouter(AppDataSource))
  app.use('/api/users', createUsersRouter(AppDataSource))
  app.use('/api/feature-assignments', createFeatureAssignmentsRouter(AppDataSource))

  return {
    call: async (method, url, body) => {
      const c = createComposedRequest({
        method,
        url,
        authorization: 'Bearer test-token',
        remoteAddress: '127.0.0.1',
        mcpCallId: `mcp-${generateSlug()}`,
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      })
      app(c.req, c.res)
      const result = await c.done
      return { status: result.status, body: (result.body ?? {}) as Record<string, unknown> }
    },
    directCall: async (method, url, body) => {
      const m = method.toLowerCase() as 'get' | 'post' | 'patch' | 'put' | 'delete'
      const req = request(app)[m](url).set('Authorization', 'Bearer test-token')
      const res = body !== undefined ? await req.send(body as Record<string, unknown>) : await req
      return { status: res.status, body: (res.body ?? {}) as Record<string, unknown> }
    },
  }
}

export async function linkPortfolio(network: Org, practice: Org): Promise<OrgRelationship> {
  return AppDataSource.getRepository(OrgRelationship).save(
    AppDataSource.getRepository(OrgRelationship).create({
      sourceOrgId: network.id,
      targetOrgId: practice.id,
      context: PORTFOLIO_CTX,
      isHipaaBa: false,
      deactivatedAt: null,
    }),
  )
}

export async function seedLocation(org: Org, name: string): Promise<Location> {
  return AppDataSource.getRepository(Location).save(
    AppDataSource.getRepository(Location).create({
      orgId: org.id,
      name,
      type: 'clinic',
      deactivatedAt: null,
    }),
  )
}

async function seedContract(org: Org, title: string): Promise<VendorContract> {
  const vendor = await AppDataSource.getRepository(Vendor).save(
    AppDataSource.getRepository(Vendor).create({
      orgId: org.id,
      name: `Vendor ${title}`,
      deactivatedAt: null,
    }),
  )
  return AppDataSource.getRepository(VendorContract).save(
    AppDataSource.getRepository(VendorContract).create({
      orgId: org.id,
      scope: 2,
      locationId: null,
      vendorId: vendor.id,
      contractType: 1,
      description: title,
      deactivatedAt: null,
    }),
  )
}

async function seedLicense(org: Org, licenseNumber: string): Promise<OpsLicense> {
  return AppDataSource.getRepository(OpsLicense).save(
    AppDataSource.getRepository(OpsLicense).create({
      orgId: org.id,
      scope: 2,
      locationId: null,
      licenseType: 1,
      licenseNumber,
      deactivatedAt: null,
    }),
  )
}

export async function seedNetworkFixture() {
  const tag = generateSlug()
  const { operator } = await setupTestPlatformOperator(`QVR176 Plat ${tag}`)
  const net = await createOrgWithMaterializedGrants(`QVR176 Net ${tag}`, NETWORK_TYPE, false)
  const practiceA = await createOrgWithMaterializedGrants(
    `QVR176 Practice A ${tag}`,
    AUD_PRACTICE_TYPE,
    false,
  )
  const practiceB = await createOrgWithMaterializedGrants(
    `QVR176 Practice B ${tag}`,
    AUD_PRACTICE_TYPE,
    false,
  )
  const practiceC = await createOrgWithMaterializedGrants(
    `QVR176 Practice C ${tag}`,
    AUD_PRACTICE_TYPE,
    false,
  )
  const relA = await linkPortfolio(net, practiceA)
  const relB = await linkPortfolio(net, practiceB)
  const relC = await linkPortfolio(net, practiceC)

  const locA = await seedLocation(practiceA, `Loc A ${tag}`)
  const locB = await seedLocation(practiceB, `Loc B ${tag}`)
  const locC = await seedLocation(practiceC, `Loc C ${tag}`)
  const contractA = await seedContract(practiceA, `Contract A ${tag}`)
  const contractC = await seedContract(practiceC, `Contract C ${tag}`)
  const licenseA = await seedLicense(practiceA, `License A ${tag}`)
  const licenseC = await seedLicense(practiceC, `License C ${tag}`)

  const domain = `qvr176-${tag}.example.com`
  await attachTestAuthDomain(domain, net, [net, practiceA, practiceB, practiceC])

  const admin1 = await saveTestUser(net, {
    isAdmin: true,
    isProvider: false,
    domain,
    prefix: 'adm1',
  })
  await saveTestMembership(admin1.id, net.id, { isAdmin: true, isProvider: false })

  const admin2 = await saveTestUser(net, {
    isAdmin: true,
    isProvider: false,
    domain,
    prefix: 'adm2',
  })
  await saveTestMembership(admin2.id, net.id, { isAdmin: true, isProvider: false })

  const staff = await saveTestUser(net, {
    isAdmin: false,
    isProvider: false,
    domain,
    prefix: 'staff',
  })
  await saveTestMembership(staff.id, net.id, { isAdmin: false, isProvider: false })

  await AppDataSource.getRepository(OrgFeatureGrant).update(
    { orgId: net.id, roleKey: 'org_admin', featureKey: 'vcp.planner' },
    { enabled: true },
  )
  await AppDataSource.getRepository(OrgFeatureGrant).update(
    { orgId: net.id, roleKey: 'org_admin', featureKey: 'operational.facilities.manage' },
    { enabled: true },
  )
  await AppDataSource.getRepository(OrgFeatureGrant).update(
    { orgId: net.id, roleKey: 'org_admin', featureKey: 'operational.equipment.manage' },
    { enabled: true },
  )

  return {
    tag,
    operator,
    net,
    practiceA,
    practiceB,
    practiceC,
    relA,
    relB,
    relC,
    locA,
    locB,
    locC,
    contractA,
    contractC,
    licenseA,
    licenseC,
    admin1,
    admin2,
    staff,
  }
}

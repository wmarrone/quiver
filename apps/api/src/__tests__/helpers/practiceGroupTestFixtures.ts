import express, { type Express } from 'express'
import { ORG_TYPE_BY_KEY, RELATIONSHIP_CONTEXT_BY_KEY, generateSlug } from '@quiver/types'
import { AppDataSource } from '../../db/data-source'
import { AuthDomain } from '../../entities/AuthDomain'
import { AuthDomainOrgMembership } from '../../entities/AuthDomainOrgMembership'
import { Org } from '../../entities/Org'
import { OrgRelationship } from '../../entities/OrgRelationship'
import { User } from '../../entities/User'
import { UserOrgMembership } from '../../entities/UserOrgMembership'
import { createAuditContextMiddleware } from '../../middleware/auditContext'
import { createImpersonationMiddleware } from '../../middleware/impersonation'
import { createOrgContextMiddleware } from '../../middleware/orgContext'
import { createPrincipalMiddleware } from '../../middleware/principal'
import { createEquipmentRouter } from '../../routes/equipment'
import { createLocationsRouter } from '../../routes/locations'
import { createMeRouter } from '../../routes/me'
import { createOpsLicensesRouter } from '../../routes/opsLicenses'
import { createOrgsRouter } from '../../routes/orgs'
import { createUsersRouter } from '../../routes/users'
import { createVendorContractsRouter } from '../../routes/vendorContracts'
import { replaceOrgFeatureGrants } from '../../services/featureAccess/materializeOrgFeatureGrants'

export interface SessionState {
  userId: number
  session?: Record<string, unknown>
}

const PLATFORM_TYPE = ORG_TYPE_BY_KEY.get('platform')!.code
const AUD_PRACTICE_TYPE = ORG_TYPE_BY_KEY.get('aud_practice')!.code
const SUPPORT_EDGE_CTX = RELATIONSHIP_CONTEXT_BY_KEY.get('support_service')!.code

export function makePracticeGroupTestApp(
  getSession: () => SessionState | undefined,
  opts: { includeIwms?: boolean } = {},
): Express {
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
  if (opts.includeIwms) {
    app.use('/api/locations', createLocationsRouter(AppDataSource))
    app.use('/api/vendor-contracts', createVendorContractsRouter(AppDataSource))
    app.use('/api/ops-licenses', createOpsLicensesRouter(AppDataSource))
    app.use('/api/equipment', createEquipmentRouter(AppDataSource))
  }
  app.get('/api/_test/principal', (req, res) => {
    res.json({ roleKeys: req.principal?.roleKeys ?? [] })
  })
  return app
}

export async function saveTestOrg(
  name: string,
  type: number,
  isPracticeGroup: boolean,
  deactivatedAt: Date | null = null,
): Promise<Org> {
  const o = new Org()
  o.name = name
  o.type = type
  o.isHipaaCe = isPracticeGroup || type === AUD_PRACTICE_TYPE
  o.isPracticeGroup = isPracticeGroup
  o.deactivatedAt = deactivatedAt
  return AppDataSource.getRepository(Org).save(o)
}

export async function createOrgWithMaterializedGrants(
  name: string,
  type: number,
  isPracticeGroup = false,
): Promise<Org> {
  const saved = await saveTestOrg(name, type, isPracticeGroup)
  await AppDataSource.transaction(async (em) => {
    await replaceOrgFeatureGrants(em, saved.id, saved.type, saved.isPracticeGroup, null)
  })
  return saved
}

export async function saveTestUser(
  org: Org,
  opts: { isAdmin: boolean; isProvider: boolean; domain?: string; prefix?: string },
): Promise<User> {
  const u = new User()
  u.slug = generateSlug()
  u.email = `${opts.prefix ?? 'pgtest'}-${generateSlug()}@${opts.domain ?? 'example.com'}`
  u.firstName = 'PG'
  u.lastName = 'Member'
  u.orgId = org.id
  u.isAdmin = opts.isAdmin
  u.isProvider = opts.isProvider
  u.cognitoSub = null
  u.deactivatedAt = null
  return AppDataSource.getRepository(User).save(u)
}

export async function saveTestMembership(
  userId: number,
  orgId: number,
  opts: {
    isAdmin: boolean
    isProvider: boolean
    nonclinicalScope?: number
    deactivatedAt?: Date | null
  },
): Promise<UserOrgMembership> {
  const repo = AppDataSource.getRepository(UserOrgMembership)
  return repo.save(
    repo.create({
      userId,
      orgId,
      isAdmin: opts.isAdmin,
      isProvider: opts.isProvider,
      nonclinicalScope: opts.nonclinicalScope ?? 1,
      deactivatedAt: opts.deactivatedAt ?? null,
    }),
  )
}

export async function attachTestAuthDomain(
  domain: string,
  ownerOrg: Org,
  orgs: Org[],
): Promise<void> {
  const adRepo = AppDataSource.getRepository(AuthDomain)
  const ad = await adRepo.save(
    adRepo.create({
      orgId: ownerOrg.id,
      domain,
      providerType: 'cognito_native',
      cognitoIdpName: null,
      providerConfig: {},
      verifiedAt: new Date(),
      syncStatus: 'active',
      allowJitProvisioning: false,
      emailOtpLoginEnabled: false,
      deactivatedAt: null,
    }),
  )
  const mRepo = AppDataSource.getRepository(AuthDomainOrgMembership)
  await mRepo.save(
    orgs.map((o) =>
      mRepo.create({
        authDomainId: ad.id,
        orgId: o.id,
        isOwner: o.id === ownerOrg.id,
        jitEnabled: false,
        isPrimaryForJit: false,
      }),
    ),
  )
}

export async function setupTestPlatformOperator(
  labelPrefix = 'PG Platform',
): Promise<{ platform: Org; operator: User }> {
  const platform = await createOrgWithMaterializedGrants(
    `${labelPrefix} ${generateSlug()}`,
    PLATFORM_TYPE,
    false,
  )
  const operator = await saveTestUser(platform, { isAdmin: true, isProvider: false })
  await saveTestMembership(operator.id, platform.id, { isAdmin: true, isProvider: false })
  return { platform, operator }
}

export async function attachSupportClientBa(
  sourceOrgId: number,
  targetOrgId: number,
): Promise<void> {
  const repo = AppDataSource.getRepository(OrgRelationship)
  await repo.save(
    repo.create({
      sourceOrgId,
      targetOrgId,
      context: SUPPORT_EDGE_CTX,
      isHipaaBa: true,
      deactivatedAt: null,
    }),
  )
}

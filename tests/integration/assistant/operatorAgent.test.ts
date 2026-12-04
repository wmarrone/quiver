import { ListIdentityProvidersCommand } from '@aws-sdk/client-cognito-identity-provider'
import request from 'supertest'
import type { Express } from 'express'
import { afterAll, beforeAll, expect, it, vi } from 'vitest'
import {
  generateSlug,
  ORG_TYPE_BY_KEY,
  PLATFORM_ORG_TYPE_CODE,
  RELATIONSHIP_CONTEXT_BY_KEY,
  USER_PROVISIONING_STATUS_BY_KEY,
} from '@quiver/types'
import { AppDataSource } from '../../../apps/api/src/db/data-source'
import { AssistantOauthGrant } from '../../../apps/api/src/entities/AssistantOauthGrant'
import { AuditLog } from '../../../apps/api/src/entities/AuditLog'
import { AuthDomain } from '../../../apps/api/src/entities/AuthDomain'
import { AuthDomainOrgMembership } from '../../../apps/api/src/entities/AuthDomainOrgMembership'
import { Location } from '../../../apps/api/src/entities/Location'
import { OperatingUnit } from '../../../apps/api/src/entities/OperatingUnit'
import { OperatingUnitMemberLocation } from '../../../apps/api/src/entities/OperatingUnitMemberLocation'
import { OperatingUnitMemberUnit } from '../../../apps/api/src/entities/OperatingUnitMemberUnit'
import { Org } from '../../../apps/api/src/entities/Org'
import { OrgFeatureGrant } from '../../../apps/api/src/entities/OrgFeatureGrant'
import { OrgRelationship } from '../../../apps/api/src/entities/OrgRelationship'
import { PlatformJobRun } from '../../../apps/api/src/entities/PlatformJobRun'
import { ScheduledWorkItem } from '../../../apps/api/src/entities/ScheduledWorkItem'
import { User } from '../../../apps/api/src/entities/User'
import { UserFeatureAssignment } from '../../../apps/api/src/entities/UserFeatureAssignment'
import { UserFeatureAssignmentPractice } from '../../../apps/api/src/entities/UserFeatureAssignmentPractice'
import { UserOrgMembership } from '../../../apps/api/src/entities/UserOrgMembership'
import { canPrincipalAccessPhi } from '../../../apps/api/src/services/authz/withinOrg'
import type { Principal } from '../../../apps/api/src/types/principal'
import { createIntegrationApp } from '../helpers/createIntegrationApp'
import {
  ASSISTANT_REDIRECT_ALLOW,
  connectAssistant,
  setAssistantFlag,
} from '../helpers/assistantConnect'
import {
  ASSISTANT_SETTINGS_HOOK_TIMEOUT_MS,
  holdAssistantSettings,
  setAssistantSetting,
  type AssistantSettingsHold,
} from '../helpers/assistantSettings'
import { applyIntegrationAuthEnv } from '../helpers/integrationEnv'
import { seedOrg, seedUser } from '../seed'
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
const SUPPORT_SERVICE_CTX = RELATIONSHIP_CONTEXT_BY_KEY.get('support_service')!.code

const FORBIDDEN_NUMERIC_ID_KEYS = new Set(['id', 'orgId', 'userId', 'locationId', 'metadata'])

function assertNoForbiddenNumericIds(value: unknown, path = '$'): void {
  if (value === null || value === undefined || typeof value !== 'object') return
  if (Array.isArray(value)) {
    value.forEach((item, idx) => assertNoForbiddenNumericIds(item, `${path}[${idx}]`))
    return
  }
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (k === 'metadata') {
      throw new Error(`Forbidden key "metadata" found at ${path}.${k}`)
    }
    if (FORBIDDEN_NUMERIC_ID_KEYS.has(k) && typeof v === 'number') {
      throw new Error(`Forbidden numeric key "${k}" found at ${path}.${k}`)
    }
    assertNoForbiddenNumericIds(v, `${path}.${k}`)
  }
}

describeDb('integration: QVR-171 operator agent (MCP & platform monitoring)', () => {
  let app: Express
  let cognitoMock: Awaited<ReturnType<typeof createIntegrationApp>>['cognitoMock']
  let signingKey: Parameters<typeof connectAssistant>[1]
  let settings: AssistantSettingsHold | undefined
  let platformOrg: { id: number; slug: string }
  let customerOrg: { id: number; slug: string }
  let customerOrg2: { id: number; slug: string }
  let networkOrg: { id: number; slug: string }
  let rpcId = 0

  beforeAll(async () => {
    settings = await holdAssistantSettings()
    applyIntegrationAuthEnv()
    process.env.ASSISTANT_OAUTH_REDIRECT_URIS = ASSISTANT_REDIRECT_ALLOW

    platformOrg = await seedOrg(AppDataSource, {
      name: `Platform Ops ${generateSlug()}`,
      type: PLATFORM_ORG_TYPE_CODE,
    })
    customerOrg = await seedOrg(AppDataSource, {
      name: `Customer Practice A ${generateSlug()}`,
      type: PRACTICE,
    })
    customerOrg2 = await seedOrg(AppDataSource, {
      name: `Customer Practice B ${generateSlug()}`,
      type: PRACTICE,
    })
    networkOrg = await seedOrg(AppDataSource, {
      name: `Customer Network ${generateSlug()}`,
      type: NETWORK,
    })
    process.env.AUTH_SYSTEM_AUDIT_ORG_ID = String(platformOrg.id)

    await setAssistantFlag(true)
    await setAssistantSetting('platform.assistant_mcp_write', true)
    await setAssistantSetting('platform.assistant_mcp_operator', false)

    const started = await createIntegrationApp(AppDataSource)
    app = started.app
    cognitoMock = started.cognitoMock
    signingKey = started.idTokenSigningKey
  }, ASSISTANT_SETTINGS_HOOK_TIMEOUT_MS)

  afterAll(async () => {
    await settings?.release()
  })

  function mcpCall(access: string, name: string, args: Record<string, unknown> = {}) {
    rpcId += 1
    return request(app)
      .post('/mcp')
      .set('Authorization', `Bearer ${access}`)
      .send({ jsonrpc: '2.0', id: rpcId, method: 'tools/call', params: { name, arguments: args } })
  }

  function mcpListTools(access: string) {
    rpcId += 1
    return request(app)
      .post('/mcp')
      .set('Authorization', `Bearer ${access}`)
      .send({ jsonrpc: '2.0', id: rpcId, method: 'tools/list', params: {} })
  }

  function connect(orgId: number, local: string, opts?: { write?: boolean; admin?: boolean }) {
    return connectAssistant(
      app,
      signingKey,
      { exchangeAuthorizationCode, refreshWithRefreshToken },
      orgId,
      `${local}@${generateSlug()}.opmcp.test`,
      opts,
    )
  }

  it('AC1–AC3: gates operator MCP behind platform.assistant_mcp_operator, exposes Platform row ONLY to Platform-home users, and fails closed when toggled off', async () => {
    const customerConn = await connect(customerOrg.id, 'cust1', { write: true })
    expect(customerConn.access.length).toBeGreaterThan(0)

    // Give customer-home user a Platform membership too: list_my_orgs MUST still hide Platform row
    await AppDataSource.getRepository(UserOrgMembership).save({
      userId: customerConn.userId,
      orgId: platformOrg.id,
      isAdmin: false,
      isProvider: false,
      nonclinicalScope: 0,
      deactivatedAt: null,
    })

    // Turn operator switch ON, connect operator admin with write
    await setAssistantSetting('platform.assistant_mcp_operator', true)
    const opConn = await connect(platformOrg.id, 'op1', { write: true })

    const grantRes = await opConn.agent.get('/api/me/assistant-grant')
    expect(grantRes.status).toBe(200)
    expect(grantRes.body).toMatchObject({ enabled: true, status: 'connected', canConnect: true })

    // Platform-home user DOES see Platform row in list_my_orgs
    const opOrgsRes = await mcpCall(opConn.access, 'list_my_orgs')
    expect(opOrgsRes.status).toBe(200)
    expect(opOrgsRes.body.result.isError).toBe(false)
    const opOrgs = opOrgsRes.body.result.structuredContent.orgs as Array<{ slug: string }>
    expect(opOrgs.some((o) => o.slug === platformOrg.slug)).toBe(true)

    // Customer-home user with a Platform membership MUST NOT see Platform row in list_my_orgs
    const custOrgsRes = await mcpCall(customerConn.access, 'list_my_orgs')
    expect(custOrgsRes.status).toBe(200)
    expect(custOrgsRes.body.result.isError).toBe(false)
    const custOrgs = custOrgsRes.body.result.structuredContent.orgs as Array<{ slug: string }>
    expect(custOrgs.some((o) => o.slug === platformOrg.slug)).toBe(false)

    // AC19: get_my_account returns operator flags and clean projection
    const acctRes = await mcpCall(opConn.access, 'get_my_account')
    expect(acctRes.status).toBe(200)
    expect(acctRes.body.result.isError).toBe(false)
    expect(acctRes.body.result.structuredContent).toMatchObject({
      actingOrgSlug: platformOrg.slug,
      isOperator: true,
      operatorAgentEnabled: true,
      assistantWritesEnabled: true,
    })
    assertNoForbiddenNumericIds(acctRes.body.result.structuredContent)

    // Flip operator switch OFF -> operator bearer token immediately rejected; customer token still works
    await setAssistantSetting('platform.assistant_mcp_operator', false)
    const blockedOp = await mcpCall(opConn.access, 'get_my_account')
    expect([401, 403]).toContain(blockedOp.status)

    const grantOff = await opConn.agent.get('/api/me/assistant-grant')
    expect(grantOff.status).toBe(200)
    expect(grantOff.body.canConnect).toBe(false)

    const custStillOk = await mcpCall(customerConn.access, 'list_my_orgs')
    expect(custStillOk.status).toBe(200)
    expect(custStillOk.body.result.isError).toBe(false)

    await setAssistantSetting('platform.assistant_mcp_operator', true)
  })

  it('AC4: enforces sticky assistant PHI refusal regardless of operator/orgContext elevation AND rejects client-supplied X-Org-Context on direct bearer reads', async () => {
    const opConn = await connect(platformOrg.id, 'opPhi', { write: true })

    // 1. Sticky PHI refusal at the authz helper level: even if orgContext grants canAccessPhi=true,
    //    any assistant_bearer principal MUST return false from canPrincipalAccessPhi().
    const assistantOperatorPrincipal = {
      userId: opConn.userId,
      orgId: customerOrg.id,
      orgType: PRACTICE,
      isAdmin: true,
      isProvider: false,
      homeOrgId: platformOrg.id,
      homeOrgType: PLATFORM_ORG_TYPE_CODE,
      homeIsAdmin: true,
      canAccessPhi: true,
      orgContext: {
        effectiveOrgId: customerOrg.id,
        effectiveOrgType: PRACTICE,
        canAccessPhi: true,
        isCrossOrg: true,
        reason: 'platform_operator',
      },
      authn: {
        method: 'assistant_bearer',
        grantId: 1,
        grantSlug: 'grant1',
        oauthClientId: 'asst',
        scope: 'quiver:read quiver:write',
        mcpCallId: null,
        actingOrgId: customerOrg.id,
      },
    } as unknown as Principal
    expect(canPrincipalAccessPhi(assistantOperatorPrincipal)).toBe(false)

    const webOperatorPrincipal = {
      ...assistantOperatorPrincipal,
      authn: { method: 'session' },
    } as unknown as Principal
    expect(canPrincipalAccessPhi(webOperatorPrincipal)).toBe(true)

    // 2. Direct bearer read with client-supplied X-Org-Context MUST be rejected with 403
    //    (prevents bypassing /mcp acting-org resolution and audit).
    const directWithHeader = await request(app)
      .get('/api/org-profile')
      .set('Authorization', `Bearer ${opConn.access}`)
      .set('X-Org-Context', customerOrg.slug)
    expect(directWithHeader.status).toBe(403)
    expect(directWithHeader.body.detail).toContain('X-Org-Context')

    // 3. Control check: a customer admin calling direct /api/org-profile WITHOUT X-Org-Context succeeds (200),
    //    while with an unreachable customer org X-Org-Context it is still rejected with 403 cross-org-denied.
    const custConn = await connect(customerOrg.id, 'custPhi', { write: false, admin: true })
    const custDirectOk = await request(app)
      .get('/api/org-profile')
      .set('Authorization', `Bearer ${custConn.access}`)
    expect(custDirectOk.status).toBe(200)

    const custDirectWithHeader = await request(app)
      .get('/api/org-profile')
      .set('Authorization', `Bearer ${custConn.access}`)
      .set('X-Org-Context', customerOrg2.slug)
    expect(custDirectWithHeader.status).toBe(403)
  })

  it('AC5/AC6/AC7: surfaces seeded platform status findings, clears per-domain auth_domain_sync_failed on reconcile, serves org status, and scopes security events strictly', async () => {
    const opConn = await connect(platformOrg.id, 'opStatus', { write: true })
    const custConn = await connect(customerOrg.id, 'custStatus', { write: false })

    // Seed real faults in MySQL for AC5:
    // (a) PlatformJobRun with valid `counts` column + a failed job run -> job_failed
    await AppDataSource.getRepository(PlatformJobRun).save({
      slug: generateSlug(),
      jobKey: 'cdr_harvest',
      startedAt: new Date(Date.now() - 120_000),
      finishedAt: new Date(Date.now() - 60_000),
      outcome: 'failed',
      counts: { processed: 0 },
      errorCode: 'upstream_timeout',
    })

    // (b) Failed ScheduledWorkItem -> scheduled_work_failed
    await AppDataSource.getRepository(ScheduledWorkItem).save({
      slug: generateSlug(),
      orgId: customerOrg.id,
      kind: 'vcp.precompute_org',
      payloadJson: { orgSlug: customerOrg.slug },
      status: 'failed',
      availableAt: new Date(Date.now() - 60_000),
      finishedAt: new Date(),
      attempt: 3,
      lastError: 'test_failure',
    })

    // (c) Customer org with no active admin -> org_without_admin
    const orphanOrg = await seedOrg(AppDataSource, {
      name: `NoAdmin Practice ${generateSlug()}`,
      type: PRACTICE,
    })

    // (d) Stale invited user (>14d old, no cognitoSub) -> stale_invited_user
    const staleUser = await seedUser(AppDataSource, {
      orgId: customerOrg.id,
      email: `stale@${generateSlug()}.opmcp.test`,
      isAdmin: false,
      cognitoSub: null,
    })
    const invitedCode = USER_PROVISIONING_STATUS_BY_KEY.get('invited')!.code
    await AppDataSource.query(
      'UPDATE `user` SET provisioning_status = ?, last_login_at = NULL, created_at = DATE_SUB(NOW(), INTERVAL 20 DAY) WHERE id = ?',
      [invitedCode, staleUser.id],
    )

    // (e) Support org with clinical feature enabled and outgoing support_service edge lacking BA -> clinical_support_without_ba
    const supportOrg = await seedOrg(AppDataSource, {
      name: `Support NoBA ${generateSlug()}`,
      type: SUPPORT,
    })
    await AppDataSource.getRepository(OrgFeatureGrant).update(
      {
        orgId: supportOrg.id,
        roleKey: 'org_admin',
        featureKey: 'cdr.clinical-review.read',
      },
      { enabled: true },
    )
    await AppDataSource.getRepository(OrgRelationship).save({
      slug: generateSlug(),
      sourceOrgId: supportOrg.id,
      targetOrgId: customerOrg.id,
      context: SUPPORT_SERVICE_CTX,
      isHipaaBa: false,
    })

    // (f) Two auth domains with COGNITO_SYNC_FAILED; exercise REAL POST /api/internal/auth-domains/reconcile
    // so the controller repairs ONLY adCleared and writes AUTH_DOMAIN_RECONCILED with resourceId = adCleared.id.
    const idpClearedName = `idp-cleared-${generateSlug()}`
    const idpBrokenName = `idp-broken-${generateSlug()}`
    const adCleared = await AppDataSource.getRepository(AuthDomain).save({
      slug: generateSlug(),
      orgId: customerOrg.id,
      domain: `cleared-${generateSlug().toLowerCase()}.test`,
      providerType: 'saml',
      providerConfig: {},
      cognitoIdpName: idpClearedName,
      syncStatus: 'active',
    })
    const adStillBroken = await AppDataSource.getRepository(AuthDomain).save({
      slug: generateSlug(),
      orgId: customerOrg2.id,
      domain: `broken-${generateSlug().toLowerCase()}.test`,
      providerType: 'saml',
      providerConfig: {},
      cognitoIdpName: idpBrokenName,
      syncStatus: 'active',
    })
    const tFail = new Date(Date.now() - 30_000)
    const tFix = new Date(Date.now() - 5_000)
    await AppDataSource.getRepository(AuditLog).save([
      {
        action: 'COGNITO_SYNC_FAILED',
        actorUserId: opConn.userId,
        actorOrgId: platformOrg.id,
        effectiveOrgId: customerOrg.id,
        resourceType: 'auth_domain',
        resourceId: adCleared.id,
        details: { reason: 'idp_mismatch' },
        ipAddress: '127.0.0.1',
        requestPath: '/api/auth-domains/sync',
        requestMethod: 'POST',
        createdAt: tFail,
      },
      {
        action: 'COGNITO_SYNC_FAILED',
        actorUserId: opConn.userId,
        actorOrgId: platformOrg.id,
        effectiveOrgId: customerOrg2.id,
        resourceType: 'auth_domain',
        resourceId: adStillBroken.id,
        details: { reason: 'idp_mismatch' },
        ipAddress: '127.0.0.1',
        requestPath: '/api/auth-domains/sync',
        requestMethod: 'POST',
        createdAt: tFail,
      },
      // Non-security audit row & free-text reason row to verify AC7 filtering + reasonCode allowlist
      {
        action: 'LOCATION_UPDATED',
        actorUserId: opConn.userId,
        actorOrgId: platformOrg.id,
        effectiveOrgId: customerOrg.id,
        resourceType: 'location',
        resourceId: 1,
        details: { reason: 'secret patient free-text should never appear' },
        ipAddress: '127.0.0.1',
        requestPath: '/api/locations/loc1',
        requestMethod: 'PATCH',
        createdAt: tFix,
      },
      {
        action: 'ACCESS_DENIED',
        actorUserId: opConn.userId,
        actorOrgId: platformOrg.id,
        effectiveOrgId: customerOrg.id,
        resourceType: 'authorization',
        resourceId: opConn.userId,
        details: { reason: 'arbitrary-unlisted-free-text-leak' },
        ipAddress: '127.0.0.1',
        requestPath: '/api/operator/status',
        requestMethod: 'GET',
        createdAt: tFix,
      },
    ])

    // Stub Cognito so idpClearedName exists in pool (unattached -> repairable) while idpBrokenName is missing.
    cognitoMock
      .on(ListIdentityProvidersCommand)
      .resolves({ Providers: [{ ProviderName: idpClearedName }] })
    try {
      const reconcileRes = await opConn.agent
        .post('/api/internal/auth-domains/reconcile')
        .set('Origin', process.env.API_PUBLIC_BASE_URL!)
      expect(reconcileRes.status).toBe(200)
      expect(reconcileRes.body.repaired).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ slug: adCleared.slug, cognitoIdpName: idpClearedName }),
        ]),
      )
    } finally {
      cognitoMock.on(ListIdentityProvidersCommand).resolves({ Providers: [] })
    }

    // Confirm the controller wrote AUTH_DOMAIN_RECONCILED with the domain's real resourceId (not 0).
    const reconciledAudit = await AppDataSource.getRepository(AuditLog).findOne({
      where: {
        action: 'AUTH_DOMAIN_RECONCILED',
        resourceType: 'auth_domain',
        resourceId: adCleared.id,
      },
      order: { createdAt: 'DESC' },
    })
    expect(reconciledAudit).not.toBeNull()

    // AC5: Platform status (web + MCP) reports all seeded faults and cleared vs unbroken auth domain
    const statusWeb = await opConn.agent.get('/api/operator/status')
    expect(statusWeb.status).toBe(200)
    expect(statusWeb.body.release.dbOk).toBe(true)
    expect(statusWeb.body.jobs.length).toBe(8)
    const findingCodes = new Set(
      (statusWeb.body.findings as Array<{ code: string }>).map((f) => f.code),
    )
    expect(findingCodes.has('job_failed')).toBe(true)
    expect(findingCodes.has('background_work_failed')).toBe(true)
    expect(findingCodes.has('org_without_admin')).toBe(true)
    expect(findingCodes.has('invited_user_stale')).toBe(true)
    expect(findingCodes.has('clinical_support_without_ba')).toBe(true)
    expect(findingCodes.has('auth_domain_sync_failed')).toBe(true)

    const syncFindings = (
      statusWeb.body.findings as Array<{ code: string; subjectSlug?: string | null }>
    ).filter((f) => f.code === 'auth_domain_sync_failed')
    expect(syncFindings.some((f) => f.subjectSlug === adStillBroken.slug)).toBe(true)
    expect(syncFindings.some((f) => f.subjectSlug === adCleared.slug)).toBe(false)

    // Cleanup orphan org & broken auth domain after verification so later tests aren't noisy
    await AppDataSource.getRepository(Org).update(
      { id: orphanOrg.id },
      { deactivatedAt: new Date() },
    )

    expect((await custConn.agent.get('/api/operator/status')).status).toBe(403)

    const statusMcp = await mcpCall(opConn.access, 'get_platform_status')
    expect(statusMcp.status).toBe(200)
    expect(statusMcp.body.result.isError).toBe(false)
    assertNoForbiddenNumericIds(statusMcp.body.result.structuredContent)

    // AC6: Org status (web + MCP) + customer 403
    const orgStatusMcp = await mcpCall(opConn.access, 'get_org_status', {
      targetOrgSlug: customerOrg.slug,
    })
    expect(orgStatusMcp.status).toBe(200)
    expect(orgStatusMcp.body.result.isError).toBe(false)
    expect(orgStatusMcp.body.result.structuredContent.org.slug).toBe(customerOrg.slug)
    assertNoForbiddenNumericIds(orgStatusMcp.body.result.structuredContent)
    expect((await custConn.agent.get(`/api/operator/orgs/${customerOrg.slug}/status`)).status).toBe(
      403,
    )

    // AC7: Security events summary & list: excludes non-security actions (LOCATION_UPDATED) & suppresses free-text reasonCode
    const secSummary = await mcpCall(opConn.access, 'get_security_events', {
      mode: 'summary',
      window: '24h',
    })
    expect(secSummary.status).toBe(200)
    expect(secSummary.body.result.isError).toBe(false)
    expect(secSummary.body.result.structuredContent.window).toBe('24h')
    expect(
      (await custConn.agent.get('/api/operator/security-events/summary?window=24h')).status,
    ).toBe(403)

    const secList = await mcpCall(opConn.access, 'get_security_events', {
      mode: 'list',
      limit: 50,
    })
    expect(secList.status).toBe(200)
    expect(secList.body.result.isError).toBe(false)
    const secItems = secList.body.result.structuredContent.items as Array<{
      action: string
      reasonCode: string | null
    }>
    expect(secItems.some((i) => i.action === 'LOCATION_UPDATED')).toBe(false)
    expect(secItems.some((i) => i.reasonCode === 'arbitrary-unlisted-free-text-leak')).toBe(false)
    assertNoForbiddenNumericIds(secList.body.result.structuredContent)
  })

  it('AC8/AC9/AC10/AC11/AC15: enforces preview_admin_change authz, routine writes, slug relationships, confirm-tier parity/drift/replay, NULL record_updated_at, and hourly cap', async () => {
    const opConn = await connect(platformOrg.id, 'opConfirm', { write: true })
    const opReadOnly = await connect(platformOrg.id, 'opRo', { write: false })
    const custAdminA = await connect(customerOrg.id, 'custAdmA', { write: true, admin: true })
    const custUserB = await seedUser(AppDataSource, {
      orgId: customerOrg2.id,
      email: `userb@${generateSlug()}.opmcp.test`,
      isAdmin: false,
    })

    // 1. Read-only grant does NOT see preview_admin_change in tools/list and is refused on direct call
    const roList = await mcpListTools(opReadOnly.access)
    expect(roList.status).toBe(200)
    const roNames = (roList.body.result.tools as Array<{ name: string }>).map((t) => t.name)
    expect(roNames).not.toContain('preview_admin_change')
    const roPreview = await mcpCall(opReadOnly.access, 'preview_admin_change', {
      kind: 'org_deactivate',
      targetSlug: customerOrg2.slug,
    })
    expect(roPreview.status).toBe(200)
    expect(roPreview.body.result.isError).toBe(true)

    // 2. Customer admin of Org A CANNOT preview operator-only kinds or Org B's users
    for (const badPreview of [
      { kind: 'org_deactivate', targetSlug: customerOrg2.slug },
      { kind: 'org_reactivate', targetSlug: customerOrg2.slug },
      { kind: 'org_type_change', targetSlug: customerOrg2.slug, data: { type: NETWORK } },
      { kind: 'user_deactivate', targetSlug: custUserB.slug },
    ]) {
      const res = await mcpCall(custAdminA.access, 'preview_admin_change', badPreview)
      expect(res.status, badPreview.kind).toBe(200)
      expect(res.body.result.isError, badPreview.kind).toBe(true)
    }

    // 3. Routine create customer org via MCP + lossless org PATCH audit diff (AC20)
    const idem = `idem-${generateSlug()}`
    const createdOrgName = `Agent Created Practice ${generateSlug()}`
    const createRes = await mcpCall(opConn.access, 'create_admin_record', {
      resource: 'org',
      data: { name: createdOrgName, type: PRACTICE },
      idempotencyKey: idem,
    })
    expect(createRes.status).toBe(200)
    expect(createRes.body.result.isError).toBe(false)
    const createdSlug = createRes.body.result.structuredContent.slug as string
    assertNoForbiddenNumericIds(createRes.body.result.structuredContent)

    // Slug-based relationship create + response slugs (AC15)
    const relRes = await opConn.agent.post('/api/org-relationships').send({
      sourceOrgSlug: networkOrg.slug,
      targetOrgSlug: createdSlug,
      context: PORTFOLIO,
    })
    expect(relRes.status).toBe(201)
    expect(relRes.body.sourceOrgSlug).toBe(networkOrg.slug)
    expect(relRes.body.targetOrgSlug).toBe(createdSlug)

    // 4. Confirm-tier flow: preview -> DB row has NULL record_updated_at -> drift spends token -> fresh preview -> apply -> replay refused
    const preview1 = await mcpCall(opConn.access, 'preview_admin_change', {
      kind: 'org_deactivate',
      targetSlug: createdSlug,
    })
    expect(preview1.status).toBe(200)
    expect(preview1.body.result.isError).toBe(false)
    const token1 = preview1.body.result.structuredContent.confirmToken as string
    assertNoForbiddenNumericIds(preview1.body.result.structuredContent)

    // Verify confirm token row stores NULL in record_updated_at (Item 9)
    const nullRows = (await AppDataSource.query(
      `SELECT record_updated_at AS recordUpdatedAt, state_fingerprint AS stateFingerprint
         FROM assistant_deactivate_token
        WHERE user_id = ? AND resource = 'org_deactivate' AND slug = ?
        ORDER BY created_at DESC LIMIT 1`,
      [opConn.userId, createdSlug],
    )) as Array<{ recordUpdatedAt: string | null; stateFingerprint: string | null }>
    expect(nullRows[0]?.recordUpdatedAt).toBeNull()
    expect(nullRows[0]?.stateFingerprint).toBeTruthy()

    // Mutate target between preview and apply -> drift refuses and spends token1
    await mcpCall(opConn.access, 'update_admin_record', {
      resource: 'org',
      slug: createdSlug,
      data: { name: `${createdOrgName} Updated` },
    })

    const driftApply = await mcpCall(opConn.access, 'apply_admin_change', {
      kind: 'org_deactivate',
      targetSlug: createdSlug,
      confirmToken: token1,
    })
    expect(driftApply.status).toBe(200)
    expect(driftApply.body.result.isError).toBe(true)
    expect(driftApply.body.result.structuredContent?.reason).toBe('drift')

    // Fresh preview -> apply succeeds -> replay fails with 'reused'
    const preview2 = await mcpCall(opConn.access, 'preview_admin_change', {
      kind: 'org_deactivate',
      targetSlug: createdSlug,
    })
    expect(preview2.body.result.isError).toBe(false)
    const token2 = preview2.body.result.structuredContent.confirmToken as string

    const apply2 = await mcpCall(opConn.access, 'apply_admin_change', {
      kind: 'org_deactivate',
      targetSlug: createdSlug,
      confirmToken: token2,
    })
    expect(apply2.status).toBe(200)
    expect(apply2.body.result.isError).toBe(false)
    assertNoForbiddenNumericIds(apply2.body.result.structuredContent)

    const replay = await mcpCall(opConn.access, 'apply_admin_change', {
      kind: 'org_deactivate',
      targetSlug: createdSlug,
      confirmToken: token2,
    })
    expect(replay.status).toBe(200)
    expect(replay.body.result.isError).toBe(true)
    expect(replay.body.result.structuredContent?.reason).toBe('reused')

    // Verify audit_log has confirmed: true + stateFingerprint + payloadHash
    const audits = await AppDataSource.getRepository(AuditLog).find({
      where: { actorUserId: opConn.userId },
      order: { createdAt: 'DESC' },
      take: 20,
    })
    const confirmedRow = audits.find(
      (a) =>
        a.details != null &&
        (a.details as Record<string, unknown>).confirmed === true &&
        typeof (a.details as Record<string, unknown>).stateFingerprint === 'string' &&
        typeof (a.details as Record<string, unknown>).payloadHash === 'string',
    )
    expect(confirmedRow).toBeDefined()

    // AC11: Hourly confirm cap accounting — cap = 1; preview does NOT consume slot, 2nd apply is rate-limited
    await setAssistantSetting('platform.assistant_mcp_deactivate_per_hour', 1)
    const opCap = await connect(platformOrg.id, 'opCap', { write: true })
    const capOrg1 = await seedOrg(AppDataSource, {
      name: `CapOrg1 ${generateSlug()}`,
      type: PRACTICE,
    })
    const capOrg2 = await seedOrg(AppDataSource, {
      name: `CapOrg2 ${generateSlug()}`,
      type: PRACTICE,
    })

    // Multiple previews do NOT burn the hourly cap
    const pA = await mcpCall(opCap.access, 'preview_admin_change', {
      kind: 'org_deactivate',
      targetSlug: capOrg1.slug,
    })
    const pB = await mcpCall(opCap.access, 'preview_admin_change', {
      kind: 'org_deactivate',
      targetSlug: capOrg2.slug,
    })
    expect(pA.body.result.isError).toBe(false)
    expect(pB.body.result.isError).toBe(false)

    // First apply succeeds (consumes 1/1 hourly confirm slot)
    const a1 = await mcpCall(opCap.access, 'apply_admin_change', {
      kind: 'org_deactivate',
      targetSlug: capOrg1.slug,
      confirmToken: pA.body.result.structuredContent.confirmToken,
    })
    expect(a1.body.result.isError).toBe(false)

    // Second apply hits the shared hourly confirm cap (JSON-RPC -32000 Rate limit exceeded)
    const a2 = await mcpCall(opCap.access, 'apply_admin_change', {
      kind: 'org_deactivate',
      targetSlug: capOrg2.slug,
      confirmToken: pB.body.result.structuredContent.confirmToken,
    })
    expect(a2.body.error).toMatchObject({ code: -32000, message: 'Rate limit exceeded' })

    await setAssistantSetting('platform.assistant_mcp_deactivate_per_hour', 20)
  })

  it('AC12/AC13: refuses real R12 platform_protected (apply-template orgSlugs & from-scenario related) and enforces cross-channel guards', async () => {
    const opConn = await connect(platformOrg.id, 'opR12', { write: true })
    const custAdmin = await connect(customerOrg.id, 'custR12', { write: false, admin: true })
    const opUser = await AppDataSource.getRepository(User).findOneByOrFail({ id: opConn.userId })

    // R12: apply-template targeting Platform slug refused with gate='platform_protected'
    const tplPreview = await mcpCall(opConn.access, 'preview_admin_change', {
      kind: 'feature_apply_template',
      data: { orgSlugs: [platformOrg.slug] },
    })
    expect(tplPreview.body.result?.isError).toBe(false)
    const tplApply = await mcpCall(opConn.access, 'apply_admin_change', {
      kind: 'feature_apply_template',
      data: { orgSlugs: [platformOrg.slug] },
      confirmToken: tplPreview.body.result.structuredContent.confirmToken,
    })
    expect(tplApply.body.result.isError).toBe(true)
    expect(tplApply.body.result.structuredContent?.gate).toBe('platform_protected')

    // R12: schema-valid from-scenario attaching Platform org in related[].orgSlug refused with gate='platform_protected'
    const scenRes = await mcpCall(opConn.access, 'create_admin_record', {
      resource: 'org_from_scenario',
      data: {
        scenarioId: 'owned_clinic',
        org: { name: `Sneaky ${generateSlug()}`, type: PRACTICE },
        related: [{ role: 'support_client', orgSlug: platformOrg.slug }],
      },
    })
    expect(scenRes.status).toBe(200)
    expect(scenRes.body.result.isError).toBe(true)
    expect(scenRes.body.result.structuredContent?.gate).toBe('platform_protected')

    // R12: field_not_agent on org slug mutation
    const slugBlocked = await mcpCall(opConn.access, 'update_admin_record', {
      resource: 'org',
      slug: customerOrg.slug,
      data: { slug: 'renamed' },
    })
    expect(slugBlocked.body.result.isError).toBe(true)
    expect(slugBlocked.body.result.structuredContent?.gate).toBe('field_not_agent')

    // AC13: Self-deactivation refused in web session (403)
    const selfDeact = await opConn.agent
      .delete(`/api/users/${opUser.slug}`)
      .set('Origin', process.env.API_PUBLIC_BASE_URL!)
    expect(selfDeact.status).toBe(403)

    // AC13: Target-org membership admin check: customer admin of customerOrg cannot grant membership on networkOrg
    const outsiderUser = await seedUser(AppDataSource, {
      orgId: customerOrg.id,
      email: `outsider@${generateSlug()}.opmcp.test`,
      isAdmin: false,
    })
    const crossMem = await custAdmin.agent
      .post(`/api/users/${outsiderUser.slug}/memberships`)
      .set('Origin', process.env.API_PUBLIC_BASE_URL!)
      .send({ orgSlug: networkOrg.slug, isAdmin: false })
    expect(crossMem.status).toBe(403)
  })

  it('AC14: revokes active assistant grants transactionally AND revokes Cognito refresh token post-commit on all 4 operator-status changes + user deactivation', async () => {
    const actorOp = await connect(platformOrg.id, 'opActor14', { write: true })

    async function assertActiveGrant(userId: number) {
      const rows = await AppDataSource.getRepository(AssistantOauthGrant).find({
        where: { userId },
      })
      expect(rows.some((g) => g.status === 'active' && g.revokedAt == null)).toBe(true)
    }

    async function assertRevokedAndCognitoCalled(
      userId: number,
      access: string,
      callsBefore: number,
    ) {
      const rows = await AppDataSource.getRepository(AssistantOauthGrant).find({
        where: { userId },
      })
      expect(rows.every((g) => g.status === 'revoked' && g.revokedAt != null)).toBe(true)
      expect(revokeRefreshToken.mock.calls.length).toBeGreaterThan(callsBefore)
      const probe = await mcpCall(access, 'get_my_account')
      expect([401, 403]).toContain(probe.status)
    }

    // (1) platform_admin_granted: Platform non-admin -> Platform admin
    const target1 = await connect(platformOrg.id, 'opGrant14', { write: false, admin: false })
    const u1 = await AppDataSource.getRepository(User).findOneByOrFail({ id: target1.userId })
    await assertActiveGrant(u1.id)
    let calls = revokeRefreshToken.mock.calls.length
    const r1 = await actorOp.agent
      .patch(`/api/users/${u1.slug}`)
      .set('Origin', process.env.API_PUBLIC_BASE_URL!)
      .send({ isAdmin: true })
    expect(r1.status).toBe(200)
    await assertRevokedAndCognitoCalled(u1.id, target1.access, calls)

    // (2) platform_admin_revoked: Platform admin -> Platform non-admin
    const target2 = await connect(platformOrg.id, 'opDemote14', { write: true, admin: true })
    const u2 = await AppDataSource.getRepository(User).findOneByOrFail({ id: target2.userId })
    await assertActiveGrant(u2.id)
    calls = revokeRefreshToken.mock.calls.length
    const r2 = await actorOp.agent
      .patch(`/api/users/${u2.slug}`)
      .set('Origin', process.env.API_PUBLIC_BASE_URL!)
      .send({ isAdmin: false })
    expect(r2.status).toBe(200)
    await assertRevokedAndCognitoCalled(u2.id, target2.access, calls)

    // Helper to ensure an active AuthDomainOrgMembership exists so DomainMatchValidator permits moving homeOrg
    async function allowUserDomainInOrg(email: string, orgId: number) {
      const domain = email.split('@')[1]!.toLowerCase()
      let ad = await AppDataSource.getRepository(AuthDomain).findOne({ where: { domain } })
      if (ad == null) {
        ad = await AppDataSource.getRepository(AuthDomain).save({
          slug: generateSlug(),
          orgId,
          domain,
          providerType: 'saml',
          providerConfig: {},
          syncStatus: 'active',
        })
      }
      const existing = await AppDataSource.getRepository(AuthDomainOrgMembership).findOne({
        where: { authDomainId: ad.id, orgId },
      })
      if (existing == null) {
        await AppDataSource.getRepository(AuthDomainOrgMembership).save({
          authDomainId: ad.id,
          orgId,
        })
      }
    }

    // (3) home_org_to_platform: customer-home user -> home org moved to Platform
    const target3 = await connect(customerOrg.id, 'toPlat14', { write: false, admin: false })
    const u3 = await AppDataSource.getRepository(User).findOneByOrFail({ id: target3.userId })
    await allowUserDomainInOrg(u3.email!, platformOrg.id)
    await assertActiveGrant(u3.id)
    calls = revokeRefreshToken.mock.calls.length
    const r3 = await actorOp.agent
      .put(`/api/users/${u3.slug}/home-org`)
      .set('Origin', process.env.API_PUBLIC_BASE_URL!)
      .send({ orgSlug: platformOrg.slug })
    expect(r3.status).toBe(200)
    await assertRevokedAndCognitoCalled(u3.id, target3.access, calls)

    // (4) home_org_from_platform: Platform-home user -> home org moved to customerOrg
    const target4 = await connect(platformOrg.id, 'fromPlat14', { write: true, admin: true })
    const u4 = await AppDataSource.getRepository(User).findOneByOrFail({ id: target4.userId })
    await allowUserDomainInOrg(u4.email!, customerOrg.id)
    await assertActiveGrant(u4.id)
    calls = revokeRefreshToken.mock.calls.length
    const r4 = await actorOp.agent
      .put(`/api/users/${u4.slug}/home-org`)
      .set('Origin', process.env.API_PUBLIC_BASE_URL!)
      .send({ orgSlug: customerOrg.slug })
    expect(r4.status).toBe(200)
    await assertRevokedAndCognitoCalled(u4.id, target4.access, calls)

    // (5) user_deactivated: active operator deactivated
    const target5 = await connect(platformOrg.id, 'deact14', { write: true, admin: true })
    const u5 = await AppDataSource.getRepository(User).findOneByOrFail({ id: target5.userId })
    await assertActiveGrant(u5.id)
    calls = revokeRefreshToken.mock.calls.length
    const r5 = await actorOp.agent
      .delete(`/api/users/${u5.slug}`)
      .set('Origin', process.env.API_PUBLIC_BASE_URL!)
    expect(r5.status).toBe(204)
    await assertRevokedAndCognitoCalled(u5.id, target5.access, calls)
  })

  it('AC16/AC17/AC18: executes bulk_invite_users end-to-end without cross-tenant email leaks, copy_user_access without leaking unadministered orgs, and QVR-176 / mapping-impact tools', async () => {
    const opConn = await connect(platformOrg.id, 'opBatch', { write: true })
    const custAdminA = await connect(customerOrg.id, 'custBatchA', { write: true, admin: true })

    // Seed an active verified AuthDomain + membership on customerOrg for bulk invites
    const inviteDomain = `bulk-${generateSlug().toLowerCase()}.opmcp.test`
    const inviteAd = await AppDataSource.getRepository(AuthDomain).save({
      slug: generateSlug(),
      orgId: customerOrg.id,
      domain: inviteDomain,
      providerType: 'saml',
      providerConfig: {},
      syncStatus: 'active',
    })
    await AppDataSource.getRepository(AuthDomainOrgMembership).save({
      authDomainId: inviteAd.id,
      orgId: customerOrg.id,
    })

    // Seed an existing user in customerOrg2 (another tenant) to verify bulk_invite preview does NOT leak its existence
    const otherTenantEmail = `secret-${generateSlug().toLowerCase()}@${inviteDomain}`
    await seedUser(AppDataSource, {
      orgId: customerOrg2.id,
      email: otherTenantEmail,
      isAdmin: false,
    })

    // AC16: bulk_invite_users preview + apply in customerOrg
    const newEmail1 = `bulk1-${generateSlug().toLowerCase()}@${inviteDomain}`
    const newEmail2 = `bulk2-${generateSlug().toLowerCase()}@${inviteDomain}`
    const blockedEmail = `blocked-${generateSlug().toLowerCase()}@unlisted-domain.test`
    const bulkPreview = await mcpCall(opConn.access, 'bulk_invite_users', {
      orgSlug: customerOrg.slug,
      items: [
        { email: newEmail1, isAdmin: false, isProvider: false },
        { email: newEmail2, isAdmin: false, isProvider: true },
        { email: newEmail1, isAdmin: false, isProvider: false }, // duplicate_in_batch
        { email: blockedEmail, isAdmin: false, isProvider: false }, // domain_not_allowed
      ],
    })
    expect(bulkPreview.status).toBe(200)
    expect(bulkPreview.body.result.isError).toBe(false)
    const previewBody = bulkPreview.body.result.structuredContent
    expect(previewBody.mode).toBe('preview')
    expect(previewBody.acceptedCount).toBe(2)
    expect(previewBody.skippedCount).toBe(2)
    const bulkToken = previewBody.confirmToken as string
    assertNoForbiddenNumericIds(previewBody)

    // Previewing another tenant's email in customerOrg must NOT return `user_already_exists`
    const probePreview = await mcpCall(custAdminA.access, 'bulk_invite_users', {
      items: [{ email: otherTenantEmail, isAdmin: false }],
    })
    expect(probePreview.status).toBe(200)
    expect(probePreview.body.result.isError).toBe(false)
    const probeSkipped = probePreview.body.result.structuredContent.skipped as Array<{
      reason: string
    }>
    expect(probeSkipped.some((s) => s.reason === 'user_already_exists')).toBe(false)

    // Numeric locationIds is rejected by schema; unknown locationSlugs is refused with location_not_found
    const badNumLoc = await mcpCall(opConn.access, 'bulk_invite_users', {
      orgSlug: customerOrg.slug,
      items: [{ email: newEmail1, locationIds: [123] }],
    })
    expect(badNumLoc.status).toBe(200)
    expect(badNumLoc.body.result.isError).toBe(true)
    expect(String(badNumLoc.body.result.structuredContent?.error ?? '')).toMatch(
      /locationIds|unrecognized|rejected/i,
    )

    const unknownLocSlug = await mcpCall(opConn.access, 'bulk_invite_users', {
      orgSlug: customerOrg.slug,
      items: [{ email: newEmail1, locationSlugs: ['nonexistentLoc1'] }],
    })
    expect(unknownLocSlug.status).toBe(200)
    expect(unknownLocSlug.body.result.isError).toBe(false)
    expect(unknownLocSlug.body.result.structuredContent.skipped).toEqual([
      { label: newEmail1, reason: 'location_not_found' },
    ])

    // Apply bulk_invite_users and confirm BOTH users are actually created in MySQL!
    const bulkApply = await mcpCall(opConn.access, 'bulk_invite_users', {
      orgSlug: customerOrg.slug,
      items: [
        { email: newEmail1, isAdmin: false, isProvider: false },
        { email: newEmail2, isAdmin: false, isProvider: true },
        { email: newEmail1, isAdmin: false, isProvider: false },
        { email: blockedEmail, isAdmin: false, isProvider: false },
      ],
      confirmToken: bulkToken,
    })
    expect(bulkApply.status).toBe(200)
    expect(bulkApply.body.result.isError).toBe(false)
    expect(bulkApply.body.result.structuredContent.mode).toBe('applied')
    expect(bulkApply.body.result.structuredContent.acceptedCount).toBe(2)
    assertNoForbiddenNumericIds(bulkApply.body.result.structuredContent)

    const created1 = await AppDataSource.getRepository(User).findOne({
      where: { email: newEmail1 },
    })
    const created2 = await AppDataSource.getRepository(User).findOne({
      where: { email: newEmail2 },
    })
    expect(created1).not.toBeNull()
    expect(created2).not.toBeNull()

    // AC17: copy_user_access — source user has memberships in customerOrg, customerOrg2, and Platform
    const srcUser = await seedUser(AppDataSource, {
      orgId: customerOrg.id,
      email: `src-${generateSlug().toLowerCase()}@opmcp.test`,
      isAdmin: false,
    })
    await AppDataSource.getRepository(UserOrgMembership).save([
      {
        userId: srcUser.id,
        orgId: customerOrg2.id,
        isAdmin: false,
        isProvider: false,
        nonclinicalScope: 0,
        deactivatedAt: null,
      },
      {
        userId: srcUser.id,
        orgId: platformOrg.id,
        isAdmin: false,
        isProvider: false,
        nonclinicalScope: 0,
        deactivatedAt: null,
      },
    ])
    const dstUser = await seedUser(AppDataSource, {
      orgId: customerOrg.id,
      email: `dst-${generateSlug().toLowerCase()}@${inviteDomain}`,
      isAdmin: false,
    })
    // Allow inviteDomain on customerOrg2 too so DomainMatchValidator permits adding customerOrg2 membership
    await AppDataSource.getRepository(AuthDomainOrgMembership).save({
      authDomainId: inviteAd.id,
      orgId: customerOrg2.id,
    })

    // Customer admin of customerOrg previewing copy_user_access MUST NOT see customerOrg2 or Platform slugs!
    const custCopyPreview = await mcpCall(custAdminA.access, 'copy_user_access', {
      sourceUserSlug: srcUser.slug,
      targetUserSlug: dstUser.slug,
    })
    expect(custCopyPreview.status).toBe(200)
    expect(custCopyPreview.body.result.isError).toBe(false)
    const custCopyJson = JSON.stringify(custCopyPreview.body.result.structuredContent)
    expect(custCopyJson).not.toContain(customerOrg2.slug)
    expect(custCopyJson).not.toContain(platformOrg.slug)

    // Operator preview + apply copies customerOrg2 membership and skips Platform!
    const opCopyPreview = await mcpCall(opConn.access, 'copy_user_access', {
      sourceUserSlug: srcUser.slug,
      targetUserSlug: dstUser.slug,
    })
    expect(opCopyPreview.status).toBe(200)
    expect(opCopyPreview.body.result.isError).toBe(false)
    const copyToken = opCopyPreview.body.result.structuredContent.confirmToken as string
    assertNoForbiddenNumericIds(opCopyPreview.body.result.structuredContent)

    const opCopyApply = await mcpCall(opConn.access, 'copy_user_access', {
      sourceUserSlug: srcUser.slug,
      targetUserSlug: dstUser.slug,
      confirmToken: copyToken,
    })
    expect(opCopyApply.status).toBe(200)
    expect(opCopyApply.body.result.isError).toBe(false)
    assertNoForbiddenNumericIds(opCopyApply.body.result.structuredContent)

    const dstMemberships = await AppDataSource.getRepository(UserOrgMembership).find({
      where: { userId: dstUser.id },
    })
    expect(dstMemberships.some((m) => m.orgId === customerOrg2.id)).toBe(true)
    expect(dstMemberships.some((m) => m.orgId === platformOrg.id)).toBe(false)

    // AC18: QVR-176 visibility tools + mapping-impact + operator directory + docs search
    const userAccessMcp = await mcpCall(opConn.access, 'get_user_access', {
      userSlug: dstUser.slug,
    })
    expect(userAccessMcp.status).toBe(200)
    expect(userAccessMcp.body.result.isError).toBe(false)
    assertNoForbiddenNumericIds(userAccessMcp.body.result.structuredContent)

    const holdersMcp = await mcpCall(opConn.access, 'list_feature_holders', {
      targetOrgSlug: customerOrg.slug,
    })
    expect(holdersMcp.status).toBe(200)
    expect(holdersMcp.body.result.isError).toBe(false)
    assertNoForbiddenNumericIds(holdersMcp.body.result.structuredContent)

    const historyMcp = await mcpCall(opConn.access, 'get_access_history', {
      userSlug: dstUser.slug,
    })
    expect(historyMcp.status).toBe(200)
    expect(historyMcp.body.result.isError).toBe(false)
    assertNoForbiddenNumericIds(historyMcp.body.result.structuredContent)

    const impactMcp = await mcpCall(opConn.access, 'list_admin_records', {
      resource: 'mapping_impact',
      orgSlug: customerOrg.slug,
      mappingKind: 'fee',
    })
    expect(impactMcp.status).toBe(200)
    expect(impactMcp.body.result.isError).toBe(false)
    assertNoForbiddenNumericIds(impactMcp.body.result.structuredContent)

    const docsSearchMcp = await mcpCall(opConn.access, 'get_admin_record', {
      resource: 'operator_docs_search',
      q: 'assistant',
    })
    expect(docsSearchMcp.status).toBe(200)
    expect(docsSearchMcp.body.result.isError).toBe(false)
    assertNoForbiddenNumericIds(docsSearchMcp.body.result.structuredContent)
  })

  it('R2 tools/list hides operator-only tools from customer grants while showing them to operators', async () => {
    await setAssistantSetting('platform.assistant_mcp_operator', true)
    const opWrite = await connect(platformOrg.id, 'opToolsW', { write: true })
    const opRead = await connect(platformOrg.id, 'opToolsR', { write: false })
    const custWrite = await connect(customerOrg.id, 'custToolsW', { write: true, admin: true })

    const [opWRes, opRRes, custWRes] = await Promise.all([
      mcpListTools(opWrite.access),
      mcpListTools(opRead.access),
      mcpListTools(custWrite.access),
    ])
    const opWNames = (opWRes.body.result.tools as Array<{ name: string }>).map((t) => t.name)
    const opRNames = (opRRes.body.result.tools as Array<{ name: string }>).map((t) => t.name)
    const custWNames = (custWRes.body.result.tools as Array<{ name: string }>).map((t) => t.name)

    for (const tool of [
      'get_platform_status',
      'get_org_status',
      'get_security_events',
      'run_operator_action',
    ]) {
      expect(opWNames, `operator write sees ${tool}`).toContain(tool)
      expect(custWNames, `customer write hides ${tool}`).not.toContain(tool)
    }
    for (const tool of ['get_platform_status', 'get_org_status', 'get_security_events']) {
      expect(opRNames, `operator read sees ${tool}`).toContain(tool)
    }
    expect(opRNames).not.toContain('run_operator_action')
    // Shared R9 admin tools and get_my_account stay visible to customer org-admin write grants
    expect(custWNames).toContain('get_my_account')
    expect(custWNames).toContain('create_admin_record')
    expect(custWNames).toContain('get_user_access')
  })

  it('RD171C1-2: MCP feature-assignment create, change to all, revoke, visibility, and Platform-home refusal', async () => {
    await setAssistantSetting('platform.assistant_mcp_operator', true)
    const opConn = await connect(platformOrg.id, 'opAssign', { write: true })

    const tag = generateSlug()
    const net = await seedOrg(AppDataSource, {
      name: `Assign Net ${tag}`,
      type: NETWORK,
      isPracticeGroup: false,
    })
    const pracA = await seedOrg(AppDataSource, { name: `Assign A ${tag}`, type: PRACTICE })
    const pracB = await seedOrg(AppDataSource, { name: `Assign B ${tag}`, type: PRACTICE })
    const pracC = await seedOrg(AppDataSource, { name: `Assign C ${tag}`, type: PRACTICE })
    for (const p of [pracA, pracB, pracC]) {
      await AppDataSource.getRepository(OrgRelationship).save(
        AppDataSource.getRepository(OrgRelationship).create({
          sourceOrgId: net.id,
          targetOrgId: p.id,
          context: PORTFOLIO,
          isHipaaBa: false,
          deactivatedAt: null,
        }),
      )
    }
    await AppDataSource.getRepository(OrgFeatureGrant).update(
      { orgId: net.id, roleKey: 'org_admin', featureKey: 'operational.facilities.manage' },
      { enabled: true },
    )

    const netAdmin = await seedUser(AppDataSource, {
      orgId: net.id,
      email: `netadmin@${tag}.opmcp.test`,
      isAdmin: true,
    })

    // 1. Pre-assignment: get_user_access reports not-assigned on operational.facilities.manage
    const accessBefore = await mcpCall(opConn.access, 'get_user_access', {
      userSlug: netAdmin.slug,
    })
    expect(accessBefore.status).toBe(200)
    expect(accessBefore.body.result.isError).toBe(false)
    const beforeOrgs = accessBefore.body.result.structuredContent.orgs as Array<{
      orgSlug: string
      features: Array<{
        featureKey: string
        granted: boolean
        reason: string
        allPractices?: boolean
        practiceSlugs?: string[]
      }>
    }>
    const beforeHat = beforeOrgs.find((h) => h.orgSlug === net.slug)
    const beforeFac = beforeHat?.features.find(
      (f) => f.featureKey === 'operational.facilities.manage',
    )
    expect(beforeFac?.granted).toBe(false)
    expect(beforeFac?.reason).toBe('not-assigned')

    // 2. Create assignment for [pracA, pracB]
    const created = await mcpCall(opConn.access, 'create_admin_record', {
      resource: 'feature_assignment',
      userSlug: netAdmin.slug,
      targetOrgSlug: net.slug,
      data: {
        featureKey: 'operational.facilities.manage',
        practices: [pracA.slug, pracB.slug],
        reasonCode: 'role_responsibility',
      },
    })
    expect(created.status).toBe(200)
    expect(created.body.result.isError).toBe(false)
    const assignmentSlug = created.body.result.structuredContent.slug as string
    expect(assignmentSlug).toEqual(expect.any(String))
    assertNoForbiddenNumericIds(created.body.result.structuredContent)

    const accessSubset = await mcpCall(opConn.access, 'get_user_access', {
      userSlug: netAdmin.slug,
    })
    expect(accessSubset.body.result.isError).toBe(false)
    const subsetHat = (
      accessSubset.body.result.structuredContent.orgs as Array<{
        orgSlug: string
        features: Array<{
          featureKey: string
          granted: boolean
          allPractices?: boolean
          practiceSlugs?: string[]
        }>
      }>
    ).find((h) => h.orgSlug === net.slug)
    const subsetFac = subsetHat?.features.find(
      (f) => f.featureKey === 'operational.facilities.manage',
    )
    expect(subsetFac?.granted).toBe(true)
    expect(subsetFac?.allPractices).toBe(false)
    expect([...(subsetFac?.practiceSlugs ?? [])].sort()).toEqual([pracA.slug, pracB.slug].sort())

    const holdersSubset = await mcpCall(opConn.access, 'list_feature_holders', {
      targetOrgSlug: net.slug,
      featureKey: 'operational.facilities.manage',
    })
    expect(holdersSubset.body.result.isError).toBe(false)
    const subsetHolders = holdersSubset.body.result.structuredContent.holders as Array<{
      userSlug: string
      allPractices?: boolean
      practiceSlugs?: string[]
    }>
    const holderSub = subsetHolders.find((h) => h.userSlug === netAdmin.slug)
    expect(holderSub).toBeDefined()
    expect(holderSub?.allPractices).toBe(false)
    expect([...(holderSub?.practiceSlugs ?? [])].sort()).toEqual([pracA.slug, pracB.slug].sort())

    // 3. Update assignment to practices: 'all'
    const updated = await mcpCall(opConn.access, 'update_admin_record', {
      resource: 'feature_assignment',
      slug: assignmentSlug,
      data: { practices: 'all' },
    })
    expect(updated.status).toBe(200)
    expect(updated.body.result.isError).toBe(false)

    const accessAll = await mcpCall(opConn.access, 'get_user_access', {
      userSlug: netAdmin.slug,
    })
    const allHat = (
      accessAll.body.result.structuredContent.orgs as Array<{
        orgSlug: string
        features: Array<{ featureKey: string; granted: boolean; allPractices?: boolean }>
      }>
    ).find((h) => h.orgSlug === net.slug)
    const allFac = allHat?.features.find((f) => f.featureKey === 'operational.facilities.manage')
    expect(allFac?.granted).toBe(true)
    expect(allFac?.allPractices).toBe(true)

    const holdersAll = await mcpCall(opConn.access, 'list_feature_holders', {
      targetOrgSlug: net.slug,
      featureKey: 'operational.facilities.manage',
    })
    const holderAll = (
      holdersAll.body.result.structuredContent.holders as Array<{
        userSlug: string
        allPractices?: boolean
      }>
    ).find((h) => h.userSlug === netAdmin.slug)
    expect(holderAll?.allPractices).toBe(true)

    // 4. Revoke assignment -> get_user_access returns not-assigned and list_feature_holders drops the member
    const revoked = await mcpCall(opConn.access, 'update_admin_record', {
      resource: 'feature_assignment_revoke',
      slug: assignmentSlug,
      data: { reasonCode: 'role_change' },
    })
    expect(revoked.status).toBe(200)
    expect(revoked.body.result.isError).toBe(false)

    const accessAfter = await mcpCall(opConn.access, 'get_user_access', {
      userSlug: netAdmin.slug,
    })
    const afterHat = (
      accessAfter.body.result.structuredContent.orgs as Array<{
        orgSlug: string
        features: Array<{ featureKey: string; granted: boolean; reason: string }>
      }>
    ).find((h) => h.orgSlug === net.slug)
    const afterFac = afterHat?.features.find(
      (f) => f.featureKey === 'operational.facilities.manage',
    )
    expect(afterFac?.granted).toBe(false)
    expect(afterFac?.reason).toBe('not-assigned')

    const holdersAfter = await mcpCall(opConn.access, 'list_feature_holders', {
      targetOrgSlug: net.slug,
      featureKey: 'operational.facilities.manage',
    })
    const afterHolderSlugs = (
      holdersAfter.body.result.structuredContent.holders as Array<{ userSlug: string }>
    ).map((h) => h.userSlug)
    expect(afterHolderSlugs).not.toContain(netAdmin.slug)

    // 5. Platform-home user assignment write is refused with platform_protected over MCP
    const platUser = await seedUser(AppDataSource, {
      orgId: platformOrg.id,
      email: `plathome@${tag}.opmcp.test`,
      isAdmin: false,
    })
    await AppDataSource.getRepository(UserOrgMembership).save({
      userId: platUser.id,
      orgId: net.id,
      isAdmin: true,
      isProvider: false,
      nonclinicalScope: 0,
      deactivatedAt: null,
    })
    const platBlocked = await mcpCall(opConn.access, 'create_admin_record', {
      resource: 'feature_assignment',
      userSlug: platUser.slug,
      targetOrgSlug: net.slug,
      data: {
        featureKey: 'operational.facilities.manage',
        practices: 'all',
        reasonCode: 'role_responsibility',
      },
    })
    expect(platBlocked.status).toBe(200)
    expect(platBlocked.body.result.isError).toBe(true)
    expect(platBlocked.body.result.structuredContent?.gate).toBe('platform_protected')
  })

  it('RD171C1-1: org_practice_group_flip and org_type_change previews list revoked assignments + warn and match apply', async () => {
    await setAssistantSetting('platform.assistant_mcp_operator', true)
    const opConn = await connect(platformOrg.id, 'opPgFlip', { write: true })
    const tag = generateSlug()

    // Case A: regular Network flipped INTO a practice group (isPracticeGroup: false -> true)
    const flipNet = await seedOrg(AppDataSource, {
      name: `FlipNet ${tag}`,
      type: NETWORK,
      isPracticeGroup: false,
    })
    const flipUser = await seedUser(AppDataSource, {
      orgId: flipNet.id,
      email: `flipu@${tag}.opmcp.test`,
      isAdmin: true,
    })
    const flipAssignment = await AppDataSource.getRepository(UserFeatureAssignment).save(
      AppDataSource.getRepository(UserFeatureAssignment).create({
        slug: generateSlug(),
        userId: flipUser.id,
        orgId: flipNet.id,
        featureKey: 'operational.facilities.manage',
        allPractices: true,
        reasonCode: 'role_responsibility',
        grantedByUserId: opConn.userId,
        grantedVia: 'web',
        revokedAt: null,
        revokedByUserId: null,
        revokedVia: null,
      }),
    )

    const flipPreview = await mcpCall(opConn.access, 'preview_admin_change', {
      kind: 'org_practice_group_flip',
      targetSlug: flipNet.slug,
      data: { isPracticeGroup: true },
    })
    expect(flipPreview.status).toBe(200)
    expect(flipPreview.body.result.isError).toBe(false)
    const flipEffects = flipPreview.body.result.structuredContent.effects as {
      prunedFeatureAssignments: Array<{
        assignmentSlug: string
        userSlug: string
        featureKey: string
      }>
    }
    const flipWarnings = flipPreview.body.result.structuredContent.warnings as string[]
    expect(flipEffects.prunedFeatureAssignments).toEqual([
      {
        assignmentSlug: flipAssignment.slug,
        userSlug: flipUser.slug,
        featureKey: 'operational.facilities.manage',
      },
    ])
    expect(
      flipWarnings.some((w) => w.includes('1 per-person feature assignment(s) will be revoked')),
    ).toBe(true)

    const flipApply = await mcpCall(opConn.access, 'apply_admin_change', {
      kind: 'org_practice_group_flip',
      targetSlug: flipNet.slug,
      confirmToken: flipPreview.body.result.structuredContent.confirmToken as string,
      data: { isPracticeGroup: true },
    })
    expect(flipApply.status).toBe(200)
    expect(flipApply.body.result.isError).toBe(false)

    const flipReloaded = await AppDataSource.getRepository(UserFeatureAssignment).findOneByOrFail({
      id: flipAssignment.id,
    })
    expect(flipReloaded.revokedAt).not.toBeNull()
    expect(flipReloaded.revokedVia).toBe('system')

    // Case B: regular Network changed to a different org type (NETWORK -> PRACTICE)
    const typeNet = await seedOrg(AppDataSource, {
      name: `TypeNet ${tag}`,
      type: NETWORK,
      isPracticeGroup: false,
    })
    const typeUser = await seedUser(AppDataSource, {
      orgId: typeNet.id,
      email: `typeu@${tag}.opmcp.test`,
      isAdmin: true,
    })
    const typeAssignment = await AppDataSource.getRepository(UserFeatureAssignment).save(
      AppDataSource.getRepository(UserFeatureAssignment).create({
        slug: generateSlug(),
        userId: typeUser.id,
        orgId: typeNet.id,
        featureKey: 'operational.equipment.manage',
        allPractices: true,
        reasonCode: 'role_responsibility',
        grantedByUserId: opConn.userId,
        grantedVia: 'web',
        revokedAt: null,
        revokedByUserId: null,
        revokedVia: null,
      }),
    )

    const typePreview = await mcpCall(opConn.access, 'preview_admin_change', {
      kind: 'org_type_change',
      targetSlug: typeNet.slug,
      data: { type: PRACTICE },
    })
    expect(typePreview.status).toBe(200)
    expect(typePreview.body.result.isError).toBe(false)
    const typeEffects = typePreview.body.result.structuredContent.effects as {
      prunedFeatureAssignments: Array<{
        assignmentSlug: string
        userSlug: string
        featureKey: string
      }>
    }
    const typeWarnings = typePreview.body.result.structuredContent.warnings as string[]
    const prunedKeys = typeEffects.prunedFeatureAssignments.map((row) => row.featureKey)
    expect(typeEffects.prunedFeatureAssignments).toEqual(
      expect.arrayContaining([
        {
          assignmentSlug: typeAssignment.slug,
          userSlug: typeUser.slug,
          featureKey: 'operational.equipment.manage',
        },
      ]),
    )
    expect(prunedKeys).toContain('financial.dashboard.portfolio')
    expect(prunedKeys).not.toContain('vcp.calculator')
    expect(prunedKeys).not.toContain('vcp.planner')
    expect(
      typeWarnings.some((w) =>
        w.includes(
          `${typeEffects.prunedFeatureAssignments.length} per-person feature assignment(s) will be revoked`,
        ),
      ),
    ).toBe(true)

    const typeApply = await mcpCall(opConn.access, 'apply_admin_change', {
      kind: 'org_type_change',
      targetSlug: typeNet.slug,
      confirmToken: typePreview.body.result.structuredContent.confirmToken as string,
      data: { type: PRACTICE },
    })
    expect(typeApply.status).toBe(200)
    expect(typeApply.body.result.isError).toBe(false)

    const typeReloaded = await AppDataSource.getRepository(UserFeatureAssignment).findOneByOrFail({
      id: typeAssignment.id,
    })
    expect(typeReloaded.revokedAt).not.toBeNull()
    expect(typeReloaded.revokedVia).toBe('system')
  })

  it('RD171C1-4: org_relationship_delete preview lists exact pruned group memberships and narrowed vs revoked feature assignments matching apply', async () => {
    await setAssistantSetting('platform.assistant_mcp_operator', true)
    const opConn = await connect(platformOrg.id, 'opRelDel', { write: true })
    const tag = generateSlug()

    // Hierarchy: regular Network -> Practice Group -> Practices P1 & P2
    // Deleting Practice Group -> P1 prunes:
    //  - group unit membership for leafUnitP1 and locP1 on Practice Group
    //  - regular Network subset assignment [P1, P2] -> narrowed to [P2]
    //  - regular Network subset assignment [P1] -> auto-revoked
    //  - regular Network 'all' assignment -> untouched (not listed!)
    const topNet = await seedOrg(AppDataSource, {
      name: `RelDel Net ${tag}`,
      type: NETWORK,
      isPracticeGroup: false,
    })
    const groupOrg = await seedOrg(AppDataSource, {
      name: `RelDel PG ${tag}`,
      type: NETWORK,
      isPracticeGroup: true,
    })
    const p1 = await seedOrg(AppDataSource, { name: `RelDel P1 ${tag}`, type: PRACTICE })
    const p2 = await seedOrg(AppDataSource, { name: `RelDel P2 ${tag}`, type: PRACTICE })

    const relRepo = AppDataSource.getRepository(OrgRelationship)
    await relRepo.save(
      relRepo.create({
        sourceOrgId: topNet.id,
        targetOrgId: groupOrg.id,
        context: PORTFOLIO,
        isHipaaBa: false,
        deactivatedAt: null,
      }),
    )
    const edgeToP1 = await relRepo.save(
      relRepo.create({
        sourceOrgId: groupOrg.id,
        targetOrgId: p1.id,
        context: PORTFOLIO,
        isHipaaBa: false,
        deactivatedAt: null,
      }),
    )
    await relRepo.save(
      relRepo.create({
        sourceOrgId: groupOrg.id,
        targetOrgId: p2.id,
        context: PORTFOLIO,
        isHipaaBa: false,
        deactivatedAt: null,
      }),
    )

    // Seed group operating unit holding leaf unit + location from P1
    const ouRepo = AppDataSource.getRepository(OperatingUnit)
    const locRepo = AppDataSource.getRepository(Location)
    const groupUnit = await ouRepo.save(
      ouRepo.create({ orgId: groupOrg.id, name: `Group Unit ${tag}`, deactivatedAt: null }),
    )
    const leafUnitP1 = await ouRepo.save(
      ouRepo.create({ orgId: p1.id, name: `Leaf P1 ${tag}`, deactivatedAt: null }),
    )
    const locP1 = await locRepo.save(
      locRepo.create({ orgId: p1.id, name: `Loc P1 ${tag}`, type: 'clinic', deactivatedAt: null }),
    )
    await AppDataSource.getRepository(OperatingUnitMemberUnit).save({
      groupUnitId: groupUnit.id,
      leafUnitId: leafUnitP1.id,
    })
    await AppDataSource.getRepository(OperatingUnitMemberLocation).save({
      groupUnitId: groupUnit.id,
      locationId: locP1.id,
    })

    // Seed three feature assignments on topNet: narrow ([P1, P2]), revoke ([P1]), and all ('all')
    const uNarrow = await seedUser(AppDataSource, {
      orgId: topNet.id,
      email: `narrow@${tag}.opmcp.test`,
      isAdmin: true,
    })
    const uRevoke = await seedUser(AppDataSource, {
      orgId: topNet.id,
      email: `revoke@${tag}.opmcp.test`,
      isAdmin: true,
    })
    const uAll = await seedUser(AppDataSource, {
      orgId: topNet.id,
      email: `all@${tag}.opmcp.test`,
      isAdmin: true,
    })
    const aRepo = AppDataSource.getRepository(UserFeatureAssignment)
    const apRepo = AppDataSource.getRepository(UserFeatureAssignmentPractice)

    const aNarrow = await aRepo.save(
      aRepo.create({
        slug: generateSlug(),
        userId: uNarrow.id,
        orgId: topNet.id,
        featureKey: 'operational.facilities.manage',
        allPractices: false,
        reasonCode: 'role_responsibility',
        grantedByUserId: opConn.userId,
        grantedVia: 'web',
        revokedAt: null,
        revokedByUserId: null,
        revokedVia: null,
      }),
    )
    await apRepo.save([
      { assignmentId: aNarrow.id, practiceOrgId: p1.id },
      { assignmentId: aNarrow.id, practiceOrgId: p2.id },
    ])

    const aRevoke = await aRepo.save(
      aRepo.create({
        slug: generateSlug(),
        userId: uRevoke.id,
        orgId: topNet.id,
        featureKey: 'operational.equipment.manage',
        allPractices: false,
        reasonCode: 'role_responsibility',
        grantedByUserId: opConn.userId,
        grantedVia: 'web',
        revokedAt: null,
        revokedByUserId: null,
        revokedVia: null,
      }),
    )
    await apRepo.save([{ assignmentId: aRevoke.id, practiceOrgId: p1.id }])

    const aAll = await aRepo.save(
      aRepo.create({
        slug: generateSlug(),
        userId: uAll.id,
        orgId: topNet.id,
        featureKey: 'operational.facilities.manage',
        allPractices: true,
        reasonCode: 'role_responsibility',
        grantedByUserId: opConn.userId,
        grantedVia: 'web',
        revokedAt: null,
        revokedByUserId: null,
        revokedVia: null,
      }),
    )

    // Preview deleting edgeToP1
    const preview = await mcpCall(opConn.access, 'preview_admin_change', {
      kind: 'org_relationship_delete',
      targetSlug: edgeToP1.slug,
    })
    expect(preview.status).toBe(200)
    expect(preview.body.result.isError).toBe(false)
    assertNoForbiddenNumericIds(preview.body.result.structuredContent)

    const effects = preview.body.result.structuredContent.effects as {
      prunedGroupMemberships: {
        removedUnits: Array<{
          groupOrgSlug: string
          groupUnitSlug: string
          leafUnitSlug: string
          leafOrgSlug: string
        }>
        removedLocations: Array<{
          groupOrgSlug: string
          groupUnitSlug: string
          locationSlug: string
          locationOrgSlug: string
        }>
      }
      narrowedFeatureAssignments: Array<{
        assignmentSlug: string
        userSlug: string
        networkSlug: string
        featureKey: string
        removedPracticeSlugs: string[]
        remainingPracticeSlugs: string[]
      }>
      revokedFeatureAssignments: Array<{
        assignmentSlug: string
        userSlug: string
        networkSlug: string
        featureKey: string
        removedPracticeSlugs: string[]
      }>
    }
    const warnings = preview.body.result.structuredContent.warnings as string[]

    expect(effects.prunedGroupMemberships.removedUnits).toEqual([
      {
        groupOrgSlug: groupOrg.slug,
        groupUnitSlug: groupUnit.slug,
        leafUnitSlug: leafUnitP1.slug,
        leafOrgSlug: p1.slug,
      },
    ])
    expect(effects.prunedGroupMemberships.removedLocations).toEqual([
      {
        groupOrgSlug: groupOrg.slug,
        groupUnitSlug: groupUnit.slug,
        locationSlug: locP1.slug,
        locationOrgSlug: p1.slug,
      },
    ])
    expect(effects.narrowedFeatureAssignments).toEqual([
      {
        assignmentSlug: aNarrow.slug,
        userSlug: uNarrow.slug,
        networkSlug: topNet.slug,
        featureKey: 'operational.facilities.manage',
        removedPracticeSlugs: [p1.slug],
        remainingPracticeSlugs: [p2.slug],
      },
    ])
    expect(effects.revokedFeatureAssignments).toEqual([
      {
        assignmentSlug: aRevoke.slug,
        userSlug: uRevoke.slug,
        networkSlug: topNet.slug,
        featureKey: 'operational.equipment.manage',
        removedPracticeSlugs: [p1.slug],
      },
    ])
    expect(warnings.some((w) => w.includes('1 practice-group operating-unit membership(s)'))).toBe(
      true,
    )
    expect(
      warnings.some((w) => w.includes('1 per-person feature assignment(s) will be narrowed')),
    ).toBe(true)
    expect(
      warnings.some((w) => w.includes('1 per-person feature assignment(s) will be revoked')),
    ).toBe(true)

    // Apply delete and verify DB state matches preview 1-for-1
    const apply = await mcpCall(opConn.access, 'apply_admin_change', {
      kind: 'org_relationship_delete',
      targetSlug: edgeToP1.slug,
      confirmToken: preview.body.result.structuredContent.confirmToken as string,
    })
    expect(apply.status).toBe(200)
    expect(apply.body.result.isError).toBe(false)

    const [
      unitLinksAfter,
      locLinksAfter,
      narrowAfter,
      narrowPracticesAfter,
      revokeAfter,
      allAfter,
    ] = await Promise.all([
      AppDataSource.getRepository(OperatingUnitMemberUnit).find({
        where: { groupUnitId: groupUnit.id },
      }),
      AppDataSource.getRepository(OperatingUnitMemberLocation).find({
        where: { groupUnitId: groupUnit.id },
      }),
      aRepo.findOneByOrFail({ id: aNarrow.id }),
      apRepo.find({ where: { assignmentId: aNarrow.id } }),
      aRepo.findOneByOrFail({ id: aRevoke.id }),
      aRepo.findOneByOrFail({ id: aAll.id }),
    ])

    expect(unitLinksAfter).toHaveLength(0)
    expect(locLinksAfter).toHaveLength(0)
    expect(narrowAfter.revokedAt).toBeNull()
    expect(narrowPracticesAfter.map((r) => r.practiceOrgId)).toEqual([p2.id])
    expect(revokeAfter.revokedAt).not.toBeNull()
    expect(revokeAfter.revokedVia).toBe('system')
    expect(allAfter.revokedAt).toBeNull()
  })
})

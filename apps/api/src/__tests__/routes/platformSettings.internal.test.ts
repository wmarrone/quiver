/**
 * Route-level: `requireOperator` must be attached to all three platform-settings verbs.
 * A controller-only test would still pass if these routes were mounted unguarded.
 */
import express from 'express'
import request from 'supertest'
import { describe, expect, it, vi } from 'vitest'
import type { DataSource } from 'typeorm'
import type { SecretsManagerClient } from '@aws-sdk/client-secrets-manager'
import { PLATFORM_ORG_TYPE_CODE } from '@quiver/types'
import { isNeverAgentPath } from '../../mcp/assistantBearerWriteRoutes'
import { createInternalAuthDomainsRouter } from '../../routes/authDomains'
import type { CognitoProvisioningService } from '../../services/cognito/CognitoProvisioningService'
import type { PlatformSettingsService } from '../../services/platformSettings/PlatformSettingsService'
import type { SecretsLoader } from '../../services/secrets/SecretsLoader'
import { testPrincipal } from '../testPrincipal'

const meta = {
  suno: {
    apiBaseUrl: 'https://prod.suno.tech',
    appBaseUrl: 'https://app.suno.tech',
    pageDelayMs: 1000,
    maxRetries: 5,
    rateLimitMaxRetries: 12,
    autoSyncIntervalMinutes: 240,
    scheduledHarvestMaxConcurrent: 2,
    scheduledHarvestMaxConcurrentHeavy: 1,
    fileFeedMissingTypeGraceHours: 6,
    visitWindowRefreshEnabled: true,
  },
  workQueue: { maxConcurrentHeavy: 1 },
  noahEs: {
    maxConcurrentEventDrains: 2,
    eventCatchUpOrgBatch: 8,
    maxConcurrentCollapses: 1,
    eventBurstCollapseThreshold: 200,
    eventDrainClaimBatch: 25,
    webhookMaxPerConnectionHour: 300,
    eventBacklogAlarmSeconds: 3600,
    subscriptionCheckIntervalMinutes: 360,
  },
  bullseye: { defaultChart: { rings: 3, breakpoints: [5, 10, 15] } },
  platform: {
    assistantMcp: false,
    assistantMcpWrite: false,
    assistantMcpWritePerMinute: 300,
    assistantMcpWritePerDay: 0,
    assistantMcpDeactivatePerHour: 60,
    assistantMcpUserPerMinute: 300,
    assistantMcpIpPerMinute: 300,
    documentsReaperEnabled: true,
    careVisitWorkspace: false,
    patientIntakeViewEnabled: false,
  },
  sources: {
    'suno.apiBaseUrl': 'default' as const,
    'suno.appBaseUrl': 'default' as const,
    'suno.pageDelayMs': 'default' as const,
    'suno.maxRetries': 'default' as const,
    'suno.rateLimitMaxRetries': 'default' as const,
    'suno.autoSyncIntervalMinutes': 'default' as const,
    'suno.scheduledHarvestMaxConcurrent': 'default' as const,
    'suno.scheduledHarvestMaxConcurrentHeavy': 'default' as const,
    'suno.fileFeedMissingTypeGraceHours': 'default' as const,
    'suno.visitWindowRefreshEnabled': 'default' as const,
    'workQueue.maxConcurrentHeavy': 'default' as const,
    'noahEs.maxConcurrentEventDrains': 'default' as const,
    'noahEs.eventCatchUpOrgBatch': 'default' as const,
    'noahEs.maxConcurrentCollapses': 'default' as const,
    'noahEs.eventBurstCollapseThreshold': 'default' as const,
    'noahEs.eventDrainClaimBatch': 'default' as const,
    'noahEs.webhookMaxPerConnectionHour': 'default' as const,
    'noahEs.eventBacklogAlarmSeconds': 'default' as const,
    'noahEs.subscriptionCheckIntervalMinutes': 'default' as const,
    'bullseye.defaultChart': 'default' as const,
    'platform.assistant_mcp': 'default' as const,
    'platform.assistant_mcp_write': 'default' as const,
    'platform.assistant_mcp_write_per_minute': 'default' as const,
    'platform.assistant_mcp_write_per_day': 'default' as const,
    'platform.assistant_mcp_deactivate_per_hour': 'default' as const,
    'platform.assistant_mcp_user_per_minute': 'default' as const,
    'platform.assistant_mcp_ip_per_minute': 'default' as const,
    'platform.documents_reaper_enabled': 'default' as const,
    'platform.care_visit_workspace': 'default' as const,
    'platform.patient_intake_view_enabled': 'default' as const,
  },
  rejectedSources: {},
}

function fakePlatformSettings(): PlatformSettingsService {
  return {
    getEffective: vi.fn().mockResolvedValue(meta),
    replaceAll: vi.fn().mockResolvedValue({ changes: {}, envOverriddenKeys: [] }),
    clearAll: vi.fn().mockResolvedValue({ changes: {}, envOverriddenKeys: [] }),
    clearCache: vi.fn(),
    getSunoClientOptions: vi.fn(),
  } as unknown as PlatformSettingsService
}

function buildApp(opts?: { withOperator?: boolean }) {
  const app = express()
  app.use(express.json())
  if (opts?.withOperator) {
    app.use((req, _res, next) => {
      req.principal = testPrincipal({
        userId: 1,
        orgId: 1,
        isAdmin: true,
        orgType: PLATFORM_ORG_TYPE_CODE,
        homeIsAdmin: true,
        homeOrgType: PLATFORM_ORG_TYPE_CODE,
      })
      req.audit = { log: vi.fn().mockResolvedValue(undefined) } as never
      next()
    })
  }
  app.use(
    '/api/internal',
    createInternalAuthDomainsRouter({
      dataSource: {} as DataSource,
      secrets: {} as SecretsLoader,
      secretsManagerClient: {} as SecretsManagerClient,
      encryptedFields: {} as never,
      cognito: {
        listIdentityProviders: vi.fn().mockResolvedValue({ Providers: [] }),
      } as unknown as CognitoProvisioningService,
      platformSettings: fakePlatformSettings(),
    }),
  )
  return app
}

describe('platform-settings internal routes requireOperator', () => {
  it('GET without principal returns 401', async () => {
    const res = await request(buildApp()).get('/api/internal/platform-settings').timeout(3000)
    expect(res.status).toBe(401)
  })

  it('PUT without principal returns 401', async () => {
    const res = await request(buildApp())
      .put('/api/internal/platform-settings')
      .send({
        suno: {
          apiBaseUrl: 'https://prod.suno.tech',
          pageDelayMs: 1000,
          maxRetries: 5,
          rateLimitMaxRetries: 12,
          autoSyncIntervalMinutes: 240,
          scheduledHarvestMaxConcurrent: 2,
          scheduledHarvestMaxConcurrentHeavy: 1,
        },
      })
      .timeout(3000)
    expect(res.status).toBe(401)
  })

  it('DELETE without principal returns 401', async () => {
    const res = await request(buildApp()).delete('/api/internal/platform-settings').timeout(3000)
    expect(res.status).toBe(401)
  })

  it('non-operator principal is denied on GET, PUT, and DELETE', async () => {
    const app = express()
    app.use(express.json())
    app.use((req, _res, next) => {
      req.principal = testPrincipal({
        userId: 2,
        orgId: 2,
        isAdmin: false,
        orgType: 2,
        homeIsAdmin: false,
        homeOrgType: 2,
      })
      req.audit = { log: vi.fn().mockResolvedValue(undefined) } as never
      next()
    })
    const platformSettings = fakePlatformSettings()
    app.use(
      '/api/internal',
      createInternalAuthDomainsRouter({
        dataSource: {} as DataSource,
        secrets: {} as SecretsLoader,
        secretsManagerClient: {} as SecretsManagerClient,
        encryptedFields: {} as never,
        cognito: {} as CognitoProvisioningService,
        platformSettings,
      }),
    )
    const getRes = await request(app).get('/api/internal/platform-settings').timeout(3000)
    expect(getRes.status).toBe(403)
    const putRes = await request(app)
      .put('/api/internal/platform-settings')
      .send({
        suno: {
          apiBaseUrl: 'https://prod.suno.tech',
          pageDelayMs: 1000,
          maxRetries: 5,
          rateLimitMaxRetries: 12,
          autoSyncIntervalMinutes: 240,
          scheduledHarvestMaxConcurrent: 2,
          scheduledHarvestMaxConcurrentHeavy: 1,
        },
      })
      .timeout(3000)
    expect(putRes.status).toBe(403)
    const deleteRes = await request(app).delete('/api/internal/platform-settings').timeout(3000)
    expect(deleteRes.status).toBe(403)
    expect(platformSettings.getEffective).not.toHaveBeenCalled()
    expect(platformSettings.replaceAll).not.toHaveBeenCalled()
    expect(platformSettings.clearAll).not.toHaveBeenCalled()
  })

  it('impersonating operator is denied on PUT and DELETE', async () => {
    const app = express()
    app.use(express.json())
    app.use((req, _res, next) => {
      req.principal = testPrincipal({
        userId: 2,
        orgId: 2,
        isAdmin: false,
        orgType: 2,
        homeIsAdmin: true,
        homeOrgType: PLATFORM_ORG_TYPE_CODE,
        actingAsUserId: 9,
      })
      req.audit = { log: vi.fn().mockResolvedValue(undefined) } as never
      next()
    })
    const platformSettings = fakePlatformSettings()
    app.use(
      '/api/internal',
      createInternalAuthDomainsRouter({
        dataSource: {} as DataSource,
        secrets: {} as SecretsLoader,
        secretsManagerClient: {} as SecretsManagerClient,
        encryptedFields: {} as never,
        cognito: {} as CognitoProvisioningService,
        platformSettings,
      }),
    )
    const putRes = await request(app)
      .put('/api/internal/platform-settings')
      .send(meta)
      .timeout(3000)
    expect(putRes.status).toBe(403)
    const deleteRes = await request(app).delete('/api/internal/platform-settings').timeout(3000)
    expect(deleteRes.status).toBe(403)
    expect(platformSettings.replaceAll).not.toHaveBeenCalled()
    expect(platformSettings.clearAll).not.toHaveBeenCalled()
  })

  it('operator principal can GET, PUT visitWindowRefreshEnabled off, and DELETE reset with audit rows', async () => {
    const auditLog = vi.fn().mockResolvedValue(undefined)
    const platformSettings = fakePlatformSettings()
    vi.mocked(platformSettings.replaceAll).mockResolvedValue({
      changes: { 'suno.visitWindowRefreshEnabled': { before: true, after: false } },
      envOverriddenKeys: [],
    })
    vi.mocked(platformSettings.clearAll).mockResolvedValue({
      changes: { 'suno.visitWindowRefreshEnabled': { before: false, after: true } },
      envOverriddenKeys: [],
    })
    const app = express()
    app.use(express.json())
    app.use((req, _res, next) => {
      req.principal = testPrincipal({
        userId: 1,
        orgId: 1,
        isAdmin: true,
        orgType: PLATFORM_ORG_TYPE_CODE,
        homeIsAdmin: true,
        homeOrgType: PLATFORM_ORG_TYPE_CODE,
      })
      req.audit = { log: auditLog } as never
      next()
    })
    app.use(
      '/api/internal',
      createInternalAuthDomainsRouter({
        dataSource: {} as DataSource,
        secrets: {} as SecretsLoader,
        secretsManagerClient: {} as SecretsManagerClient,
        encryptedFields: {} as never,
        cognito: {
          listIdentityProviders: vi.fn().mockResolvedValue({ Providers: [] }),
        } as unknown as CognitoProvisioningService,
        platformSettings,
      }),
    )

    const getRes = await request(app).get('/api/internal/platform-settings').timeout(3000)
    expect(getRes.status).toBe(200)
    expect(getRes.body.suno.pageDelayMs).toBe(1000)
    expect(getRes.body.suno.visitWindowRefreshEnabled).toBe(true)

    const putPayload = {
      suno: { ...meta.suno, visitWindowRefreshEnabled: false },
      workQueue: meta.workQueue,
      noahEs: meta.noahEs,
      bullseye: meta.bullseye,
      platform: { ...meta.platform, assistantMcpOperator: false },
    }
    const putRes = await request(app)
      .put('/api/internal/platform-settings')
      .send(putPayload)
      .timeout(3000)
    expect(putRes.status).toBe(204)
    expect(platformSettings.replaceAll).toHaveBeenCalledWith(
      expect.objectContaining({
        suno: expect.objectContaining({ visitWindowRefreshEnabled: false }),
      }),
    )
    expect(auditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'platform_setting.updated',
        details: expect.objectContaining({
          changes: {
            'suno.visitWindowRefreshEnabled': { before: true, after: false },
          },
        }),
      }),
      expect.anything(),
    )

    const delRes = await request(app).delete('/api/internal/platform-settings').timeout(3000)
    expect(delRes.status).toBe(204)
    expect(platformSettings.clearAll).toHaveBeenCalledTimes(1)
    expect(auditLog).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'platform_setting.cleared' }),
      expect.anything(),
    )

    expect(isNeverAgentPath('/api/internal/platform-settings')).toBe(true)
  })

  it('operator PUT omitting optional platform.careVisitWorkspace succeeds with 204', async () => {
    const platformSettings = fakePlatformSettings()
    const app = express()
    app.use(express.json())
    app.use((req, _res, next) => {
      req.principal = testPrincipal({
        userId: 1,
        orgId: 1,
        isAdmin: true,
        orgType: PLATFORM_ORG_TYPE_CODE,
        homeIsAdmin: true,
        homeOrgType: PLATFORM_ORG_TYPE_CODE,
      })
      req.audit = { log: vi.fn().mockResolvedValue(undefined) } as never
      next()
    })
    app.use(
      '/api/internal',
      createInternalAuthDomainsRouter({
        dataSource: {} as DataSource,
        secrets: {} as SecretsLoader,
        secretsManagerClient: {} as SecretsManagerClient,
        encryptedFields: {} as never,
        cognito: {} as CognitoProvisioningService,
        platformSettings,
      }),
    )

    const { careVisitWorkspace: _omitted, ...legacyPlatform } = meta.platform
    const res = await request(app)
      .put('/api/internal/platform-settings')
      .send({
        suno: meta.suno,
        workQueue: meta.workQueue,
        noahEs: meta.noahEs,
        bullseye: meta.bullseye,
        platform: {
          ...legacyPlatform,
          assistantMcpOperator: false,
        },
      })
      .timeout(3000)
    expect(res.status).toBe(204)
    expect(platformSettings.replaceAll).toHaveBeenCalledTimes(1)
    const sent = vi.mocked(platformSettings.replaceAll).mock.calls[0][0]
    expect(sent.platform.careVisitWorkspace).toBeUndefined()
  })
})

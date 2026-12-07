import type { Request, Response } from 'express'
import { describe, expect, it, vi } from 'vitest'
import { PLATFORM_ORG_TYPE_CODE } from '@quiver/types'
import { PLATFORM_SETTINGS_AUDIT_ACTIONS } from '../../audit/platformSettingsAuditActions'
import { createPlatformSettingsInternalController } from '../../controllers/platformSettingsInternalController'
import type { PlatformSettingsService } from '../../services/platformSettings/PlatformSettingsService'
import type { Principal } from '../../types/principal'
import { testPrincipal } from '../testPrincipal'

const defaultMeta = {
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

function makeReq(
  body: unknown,
  audit: { log: ReturnType<typeof vi.fn> },
  principal: Principal,
): Request {
  return { body, audit, principal } as unknown as Request
}

function makeRes(): Response {
  return {
    status: vi.fn().mockReturnThis(),
    send: vi.fn().mockReturnThis(),
    type: vi.fn().mockReturnThis(),
    json: vi.fn().mockReturnThis(),
  } as unknown as Response
}

const next = vi.fn()

function fakeService(
  overrides: Partial<{
    getEffective: ReturnType<typeof vi.fn>
    replaceAll: ReturnType<typeof vi.fn>
    clearAll: ReturnType<typeof vi.fn>
  }> = {},
): PlatformSettingsService {
  return {
    getEffective: overrides.getEffective ?? vi.fn().mockResolvedValue(defaultMeta),
    replaceAll:
      overrides.replaceAll ??
      vi.fn().mockResolvedValue({
        changes: { 'suno.pageDelayMs': { before: 1000, after: 1500 } },
        envOverriddenKeys: [],
      }),
    clearAll:
      overrides.clearAll ??
      vi.fn().mockResolvedValue({
        changes: { 'suno.pageDelayMs': { before: 1500, after: 1000 } },
        envOverriddenKeys: [],
      }),
    clearCache: vi.fn(),
    getSunoClientOptions: vi.fn(),
  } as unknown as PlatformSettingsService
}

describe('platformSettingsInternalController', () => {
  it('GET returns effective meta payload', async () => {
    const svc = fakeService()
    const c = createPlatformSettingsInternalController({ platformSettings: svc })
    const res = makeRes()
    await c.get({} as Request, res, next)
    expect(svc.getEffective).toHaveBeenCalled()
    expect(res.status).toHaveBeenCalledWith(200)
    expect(res.json).toHaveBeenCalledWith(defaultMeta)
  })

  it('PUT validates body, replaces, audits, returns 204', async () => {
    const replaceAll = vi.fn().mockResolvedValue({
      changes: { 'suno.pageDelayMs': { before: 1000, after: 1500 } },
      envOverriddenKeys: ['suno.pageDelayMs'],
    })
    const svc = fakeService({ replaceAll })
    const c = createPlatformSettingsInternalController({ platformSettings: svc })
    const audit = { log: vi.fn().mockResolvedValue(undefined) }
    const principal = testPrincipal({
      userId: 1,
      orgId: 1,
      isAdmin: true,
      orgType: PLATFORM_ORG_TYPE_CODE,
      homeIsAdmin: true,
      homeOrgType: PLATFORM_ORG_TYPE_CODE,
    })
    const res = makeRes()
    await c.put(
      makeReq(
        {
          suno: {
            apiBaseUrl: 'https://prod.suno.tech',
            appBaseUrl: 'https://app.suno.tech',
            pageDelayMs: 1500,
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
            assistantMcpOperator: false,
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
        },
        audit,
        principal,
      ),
      res,
      next,
    )
    expect(replaceAll).toHaveBeenCalled()
    expect(audit.log).toHaveBeenCalledWith(
      expect.objectContaining({
        action: PLATFORM_SETTINGS_AUDIT_ACTIONS.updated,
        resourceType: 'platform_setting',
        resourceId: 0,
        details: expect.objectContaining({
          mode: 'replace',
          envOverriddenKeys: ['suno.pageDelayMs'],
        }),
      }),
      principal,
    )
    expect(res.status).toHaveBeenCalledWith(204)
  })

  it('PUT returns 400 for malformed body and does not write', async () => {
    const replaceAll = vi.fn()
    const svc = fakeService({ replaceAll })
    const c = createPlatformSettingsInternalController({ platformSettings: svc })
    const audit = { log: vi.fn() }
    const principal = testPrincipal({ userId: 1, orgId: 1 })
    const res = makeRes()
    await c.put(makeReq({ suno: { pageDelayMs: -1 } }, audit, principal), res, next)
    expect(replaceAll).not.toHaveBeenCalled()
    expect(audit.log).not.toHaveBeenCalled()
    expect(res.status).toHaveBeenCalledWith(400)
  })

  it('DELETE clears, audits, returns 204', async () => {
    const clearAll = vi.fn().mockResolvedValue({
      changes: { 'suno.pageDelayMs': { before: 1500, after: 1000 } },
      envOverriddenKeys: [],
    })
    const svc = fakeService({ clearAll })
    const c = createPlatformSettingsInternalController({ platformSettings: svc })
    const audit = { log: vi.fn().mockResolvedValue(undefined) }
    const principal = testPrincipal({
      userId: 1,
      orgId: 1,
      isAdmin: true,
      orgType: PLATFORM_ORG_TYPE_CODE,
      homeIsAdmin: true,
      homeOrgType: PLATFORM_ORG_TYPE_CODE,
    })
    const res = makeRes()
    await c.clear(makeReq({}, audit, principal), res, next)
    expect(clearAll).toHaveBeenCalled()
    expect(audit.log).toHaveBeenCalledWith(
      expect.objectContaining({
        action: PLATFORM_SETTINGS_AUDIT_ACTIONS.cleared,
        resourceType: 'platform_setting',
        resourceId: 0,
      }),
      principal,
    )
    expect(res.status).toHaveBeenCalledWith(204)
  })

  const validPut = {
    suno: {
      apiBaseUrl: 'https://prod.suno.tech',
      appBaseUrl: 'https://app.suno.tech',
      pageDelayMs: 1500,
      maxRetries: 5,
      rateLimitMaxRetries: 12,
      autoSyncIntervalMinutes: 240,
      scheduledHarvestMaxConcurrent: 2,
      scheduledHarvestMaxConcurrentHeavy: 1,
      fileFeedMissingTypeGraceHours: 6,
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
  }

  it.each([
    ['missing bullseye', { ...validPut, bullseye: undefined }],
    ['null bullseye', { ...validPut, bullseye: null }],
    ['empty bullseye', { ...validPut, bullseye: {} }],
    ['null chart', { ...validPut, bullseye: { defaultChart: null } }],
    [
      'extra chart key',
      { ...validPut, bullseye: { defaultChart: validPut.bullseye.defaultChart, weights: {} } },
    ],
    ['unknown top-level key', { ...validPut, extra: true }],
    ['rings 11', { ...validPut, bullseye: { defaultChart: { rings: 11, breakpoints: [1] } } }],
    [
      'breakpoint over cap',
      { ...validPut, bullseye: { defaultChart: { rings: 1, breakpoints: [200.5] } } },
    ],
  ])('PUT %s is 400 and does not write or audit', async (_name, body) => {
    const replaceAll = vi.fn()
    const svc = fakeService({ replaceAll })
    const c = createPlatformSettingsInternalController({ platformSettings: svc })
    const audit = { log: vi.fn() }
    const principal = testPrincipal({ userId: 1, orgId: 1 })
    const res = makeRes()
    await c.put(makeReq(body, audit, principal), res, next)
    expect(replaceAll).not.toHaveBeenCalled()
    expect(audit.log).not.toHaveBeenCalled()
    expect(res.status).toHaveBeenCalledWith(400)
  })
})

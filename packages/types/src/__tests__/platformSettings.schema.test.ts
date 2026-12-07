import { describe, expect, it } from 'vitest'
import {
  PLATFORM_SETTING_BY_KEY,
  PLATFORM_SETTING_DEFINITIONS,
  PLATFORM_SETTING_KEYS,
  isPlatformSettingKey,
} from '../platformSettingsCatalog.js'
import {
  platformSettingsMetaPayloadSchema,
  putPlatformSettingsRequestSchema,
} from '../schemas/platformSettings.js'

describe('platformSettingsCatalog defaults', () => {
  it('matches env.ts Suno fallbacks documented in the catalog', () => {
    expect(PLATFORM_SETTING_BY_KEY.get('suno.apiBaseUrl')?.defaultValue).toBe(
      'https://prod.suno.tech',
    )
    expect(PLATFORM_SETTING_BY_KEY.get('suno.appBaseUrl')?.defaultValue).toBe(
      'https://app.suno.tech',
    )
    expect(PLATFORM_SETTING_BY_KEY.get('suno.pageDelayMs')?.defaultValue).toBe(1000)
    expect(PLATFORM_SETTING_BY_KEY.get('suno.maxRetries')?.defaultValue).toBe(5)
    expect(PLATFORM_SETTING_BY_KEY.get('suno.rateLimitMaxRetries')?.defaultValue).toBe(12)
    expect(PLATFORM_SETTING_BY_KEY.get('suno.autoSyncIntervalMinutes')?.defaultValue).toBe(240)
    expect(PLATFORM_SETTING_BY_KEY.get('suno.scheduledHarvestMaxConcurrent')?.defaultValue).toBe(2)
    expect(
      PLATFORM_SETTING_BY_KEY.get('suno.scheduledHarvestMaxConcurrentHeavy')?.defaultValue,
    ).toBe(1)
    expect(PLATFORM_SETTING_BY_KEY.get('suno.fileFeedMissingTypeGraceHours')?.defaultValue).toBe(6)
    expect(PLATFORM_SETTING_BY_KEY.get('suno.visitWindowRefreshEnabled')?.defaultValue).toBe(true)
    expect(PLATFORM_SETTING_BY_KEY.get('suno.visitWindowRefreshEnabled')?.envVar).toBeNull()
    expect(PLATFORM_SETTING_BY_KEY.get('workQueue.maxConcurrentHeavy')?.defaultValue).toBe(1)
    expect(PLATFORM_SETTING_BY_KEY.get('platform.patient_intake_view_enabled')).toMatchObject({
      group: 'platform',
      field: 'patientIntakeViewEnabled',
      valueKind: 'boolean',
      defaultValue: false,
      envVar: null,
    })
  })

  it('QVR-247-AC1: exposes no visit-window duration or cadence tuning keys in PLATFORM_SETTING_KEYS', () => {
    const visitWindowKeys = PLATFORM_SETTING_KEYS.filter(
      (k) => k.startsWith('suno.') && /tier|window|catchup|catch_up/i.test(k),
    )
    expect(visitWindowKeys).toEqual(['suno.visitWindowRefreshEnabled'])
  })

  it('exposes all keys in PLATFORM_SETTING_KEYS', () => {
    expect(PLATFORM_SETTING_KEYS).toEqual(PLATFORM_SETTING_DEFINITIONS.map((d) => d.key))
  })

  it('isPlatformSettingKey narrows known keys', () => {
    expect(isPlatformSettingKey('suno.apiBaseUrl')).toBe(true)
    expect(isPlatformSettingKey('suno.unknown')).toBe(false)
  })
})

describe('putPlatformSettingsRequestSchema', () => {
  const valid = {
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
      assistantMcpOperator: false,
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

  it('accepts a valid full payload', () => {
    const r = putPlatformSettingsRequestSchema.safeParse(valid)
    expect(r.success).toBe(true)
  })

  it('accepts omitting optional platform.careVisitWorkspace so existing callers keep working', () => {
    const { careVisitWorkspace: _omitted, ...legacyPlatform } = valid.platform
    const r = putPlatformSettingsRequestSchema.safeParse({
      ...valid,
      platform: legacyPlatform,
    })
    expect(r.success).toBe(true)
    if (r.success) {
      expect(r.data.platform.careVisitWorkspace).toBeUndefined()
    }
  })

  it('rejects non-boolean platform.careVisitWorkspace when provided', () => {
    const r = putPlatformSettingsRequestSchema.safeParse({
      ...valid,
      platform: { ...valid.platform, careVisitWorkspace: 'true' },
    })
    expect(r.success).toBe(false)
  })

  it('strips trailing slash from apiBaseUrl', () => {
    const r = putPlatformSettingsRequestSchema.safeParse({
      ...valid,
      suno: { ...valid.suno, apiBaseUrl: 'https://prod.suno.tech/' },
    })
    expect(r.success).toBe(true)
    if (r.success) {
      expect(r.data.suno.apiBaseUrl).toBe('https://prod.suno.tech')
    }
  })

  it('rejects http (non-HTTPS) URLs', () => {
    const r = putPlatformSettingsRequestSchema.safeParse({
      ...valid,
      suno: { ...valid.suno, apiBaseUrl: 'http://prod.suno.tech' },
    })
    expect(r.success).toBe(false)
  })

  it('rejects pageDelayMs < 0', () => {
    const r = putPlatformSettingsRequestSchema.safeParse({
      ...valid,
      suno: { ...valid.suno, pageDelayMs: -1 },
    })
    expect(r.success).toBe(false)
  })

  it('rejects maxRetries <= 0', () => {
    const r = putPlatformSettingsRequestSchema.safeParse({
      ...valid,
      suno: { ...valid.suno, maxRetries: 0 },
    })
    expect(r.success).toBe(false)
  })

  it('rejects unknown keys (.strict)', () => {
    const r = putPlatformSettingsRequestSchema.safeParse({
      ...valid,
      extra: true,
    })
    expect(r.success).toBe(false)
  })

  it('rejects unknown suno fields (.strict)', () => {
    const r = putPlatformSettingsRequestSchema.safeParse({
      ...valid,
      suno: { ...valid.suno, extra: 1 },
    })
    expect(r.success).toBe(false)
  })

  it('rejects autoSyncIntervalMinutes below the 30-minute Scheduler tick floor', () => {
    const tooFast = putPlatformSettingsRequestSchema.safeParse({
      ...valid,
      suno: { ...valid.suno, autoSyncIntervalMinutes: 15 },
    })
    expect(tooFast.success).toBe(false)
    const atFloor = putPlatformSettingsRequestSchema.safeParse({
      ...valid,
      suno: { ...valid.suno, autoSyncIntervalMinutes: 30 },
    })
    expect(atFloor.success).toBe(true)
  })

  it('rejects heavy concurrency above the steady-state cap', () => {
    const r = putPlatformSettingsRequestSchema.safeParse({
      ...valid,
      suno: {
        ...valid.suno,
        scheduledHarvestMaxConcurrent: 2,
        scheduledHarvestMaxConcurrentHeavy: 3,
      },
    })
    expect(r.success).toBe(false)
  })
})

describe('platformSettingsMetaPayloadSchema', () => {
  it('accepts effective values with sources', () => {
    const r = platformSettingsMetaPayloadSchema.safeParse({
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
        assistantMcpOperator: false,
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
        'suno.apiBaseUrl': 'default',
        'suno.appBaseUrl': 'default',
        'suno.pageDelayMs': 'env',
        'suno.maxRetries': 'database',
        'suno.rateLimitMaxRetries': 'default',
        'suno.autoSyncIntervalMinutes': 'default',
        'suno.scheduledHarvestMaxConcurrent': 'default',
        'suno.scheduledHarvestMaxConcurrentHeavy': 'default',
        'suno.fileFeedMissingTypeGraceHours': 'default',
        'workQueue.maxConcurrentHeavy': 'default',
        'noahEs.maxConcurrentEventDrains': 'default',
        'noahEs.eventCatchUpOrgBatch': 'default',
        'noahEs.maxConcurrentCollapses': 'default',
        'noahEs.eventBurstCollapseThreshold': 'default',
        'noahEs.eventDrainClaimBatch': 'default',
        'noahEs.webhookMaxPerConnectionHour': 'default',
        'noahEs.eventBacklogAlarmSeconds': 'default',
        'noahEs.subscriptionCheckIntervalMinutes': 'default',
        'bullseye.defaultChart': 'default',
        'platform.assistant_mcp': 'default',
        'platform.assistant_mcp_write': 'default',
        'platform.assistant_mcp_operator': 'default',
        'platform.assistant_mcp_write_per_minute': 'default',
        'platform.assistant_mcp_write_per_day': 'default',
        'platform.assistant_mcp_deactivate_per_hour': 'default',
        'platform.assistant_mcp_user_per_minute': 'default',
        'platform.assistant_mcp_ip_per_minute': 'default',
        'platform.documents_reaper_enabled': 'default',
        'platform.care_visit_workspace': 'default',
        'platform.patient_intake_view_enabled': 'default',
      },
      rejectedSources: {},
    })
    expect(r.success).toBe(true)
  })

  it('accepts a leftover autoSyncIntervalMinutes of 15 so the settings page can load', () => {
    const r = platformSettingsMetaPayloadSchema.safeParse({
      suno: {
        apiBaseUrl: 'https://prod.suno.tech',
        appBaseUrl: 'https://app.suno.tech',
        pageDelayMs: 1000,
        maxRetries: 5,
        rateLimitMaxRetries: 12,
        autoSyncIntervalMinutes: 15,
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
        assistantMcpOperator: false,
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
        'suno.apiBaseUrl': 'default',
        'suno.appBaseUrl': 'default',
        'suno.pageDelayMs': 'default',
        'suno.maxRetries': 'default',
        'suno.rateLimitMaxRetries': 'default',
        'suno.autoSyncIntervalMinutes': 'database',
        'suno.scheduledHarvestMaxConcurrent': 'default',
        'suno.scheduledHarvestMaxConcurrentHeavy': 'default',
        'suno.fileFeedMissingTypeGraceHours': 'default',
        'workQueue.maxConcurrentHeavy': 'default',
        'noahEs.maxConcurrentEventDrains': 'default',
        'noahEs.eventCatchUpOrgBatch': 'default',
        'noahEs.maxConcurrentCollapses': 'default',
        'noahEs.eventBurstCollapseThreshold': 'default',
        'noahEs.eventDrainClaimBatch': 'default',
        'noahEs.webhookMaxPerConnectionHour': 'default',
        'noahEs.eventBacklogAlarmSeconds': 'default',
        'noahEs.subscriptionCheckIntervalMinutes': 'default',
        'bullseye.defaultChart': 'default',
        'platform.assistant_mcp': 'default',
        'platform.assistant_mcp_write': 'default',
        'platform.assistant_mcp_operator': 'default',
        'platform.assistant_mcp_write_per_minute': 'default',
        'platform.assistant_mcp_write_per_day': 'default',
        'platform.assistant_mcp_deactivate_per_hour': 'default',
        'platform.assistant_mcp_user_per_minute': 'default',
        'platform.assistant_mcp_ip_per_minute': 'default',
        'platform.documents_reaper_enabled': 'default',
        'platform.care_visit_workspace': 'default',
        'platform.patient_intake_view_enabled': 'default',
      },
      rejectedSources: {},
    })
    expect(r.success).toBe(true)
  })

  it('rejects invalid source values', () => {
    const r = platformSettingsMetaPayloadSchema.safeParse({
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
        assistantMcpOperator: false,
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
        'suno.apiBaseUrl': 'terraform',
        'suno.pageDelayMs': 'default',
        'suno.maxRetries': 'default',
        'suno.rateLimitMaxRetries': 'default',
        'suno.autoSyncIntervalMinutes': 'default',
        'suno.scheduledHarvestMaxConcurrent': 'default',
        'suno.scheduledHarvestMaxConcurrentHeavy': 'default',
      },
    })
    expect(r.success).toBe(false)
  })

  it('QVR-247-AC30: read schema defaults missing visitWindowRefreshEnabled and source for web-before-API rollover', () => {
    const r = platformSettingsMetaPayloadSchema.safeParse({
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
        assistantMcpOperator: false,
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
        'suno.apiBaseUrl': 'default',
        'suno.appBaseUrl': 'default',
        'suno.pageDelayMs': 'default',
        'suno.maxRetries': 'default',
        'suno.rateLimitMaxRetries': 'default',
        'suno.autoSyncIntervalMinutes': 'default',
        'suno.scheduledHarvestMaxConcurrent': 'default',
        'suno.scheduledHarvestMaxConcurrentHeavy': 'default',
        'suno.fileFeedMissingTypeGraceHours': 'default',
        'workQueue.maxConcurrentHeavy': 'default',
        'noahEs.maxConcurrentEventDrains': 'default',
        'noahEs.eventCatchUpOrgBatch': 'default',
        'noahEs.maxConcurrentCollapses': 'default',
        'noahEs.eventBurstCollapseThreshold': 'default',
        'noahEs.eventDrainClaimBatch': 'default',
        'noahEs.webhookMaxPerConnectionHour': 'default',
        'noahEs.eventBacklogAlarmSeconds': 'default',
        'noahEs.subscriptionCheckIntervalMinutes': 'default',
        'bullseye.defaultChart': 'default',
        'platform.assistant_mcp': 'default',
        'platform.assistant_mcp_write': 'default',
        'platform.assistant_mcp_operator': 'default',
        'platform.assistant_mcp_write_per_minute': 'default',
        'platform.assistant_mcp_write_per_day': 'default',
        'platform.assistant_mcp_deactivate_per_hour': 'default',
        'platform.assistant_mcp_user_per_minute': 'default',
        'platform.assistant_mcp_ip_per_minute': 'default',
        'platform.documents_reaper_enabled': 'default',
        'platform.care_visit_workspace': 'default',
        'platform.patient_intake_view_enabled': 'default',
      },
      rejectedSources: {},
    })
    expect(r.success).toBe(true)
    if (r.success) {
      expect(r.data.suno.visitWindowRefreshEnabled).toBe(true)
      expect(r.data.sources['suno.visitWindowRefreshEnabled']).toBe('default')
    }
  })

  it('QVR-45 rolling deploy: PUT allows omitting patientIntakeViewEnabled (keeps undefined) and GET defaults missing sources to default', () => {
    const putWithoutIntake = putPlatformSettingsRequestSchema.safeParse({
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
        assistantMcpOperator: false,
        assistantMcpWritePerMinute: 300,
        assistantMcpWritePerDay: 0,
        assistantMcpDeactivatePerHour: 60,
        assistantMcpUserPerMinute: 300,
        assistantMcpIpPerMinute: 300,
        documentsReaperEnabled: true,
      },
    })
    expect(putWithoutIntake.success).toBe(true)
    if (putWithoutIntake.success) {
      expect(putWithoutIntake.data.platform.patientIntakeViewEnabled).toBeUndefined()
      expect(putWithoutIntake.data.platform.careVisitWorkspace).toBeUndefined()
    }

    const getFromOlderApi = platformSettingsMetaPayloadSchema.safeParse({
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
        assistantMcpOperator: false,
        assistantMcpWritePerMinute: 300,
        assistantMcpWritePerDay: 0,
        assistantMcpDeactivatePerHour: 60,
        assistantMcpUserPerMinute: 300,
        assistantMcpIpPerMinute: 300,
        documentsReaperEnabled: true,
      },
      sources: {
        'suno.apiBaseUrl': 'database',
      },
      rejectedSources: {},
    })
    expect(getFromOlderApi.success).toBe(true)
    if (getFromOlderApi.success) {
      expect(getFromOlderApi.data.platform.patientIntakeViewEnabled).toBe(false)
      expect(getFromOlderApi.data.platform.careVisitWorkspace).toBe(false)
      expect(getFromOlderApi.data.sources['suno.apiBaseUrl']).toBe('database')
      expect(getFromOlderApi.data.sources['platform.patient_intake_view_enabled']).toBe('default')
      expect(getFromOlderApi.data.sources['platform.care_visit_workspace']).toBe('default')
      expect(getFromOlderApi.data.sources['suno.visitWindowRefreshEnabled']).toBe('default')
    }
  })
})

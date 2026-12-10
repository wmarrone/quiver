import { platformSettingsMetaPayloadSchema, type PutPlatformSettingsRequest } from '@quiver/types'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { DataSource } from 'typeorm'
import { resetJsonEnvOverrideForTests } from '../../../config/env'
import { PlatformSetting } from '../../../entities/PlatformSetting'
import { isCareVisitWorkspaceEnabled } from '../../careVisitWorkspace/careVisitWorkspaceGate'
import {
  PlatformSettingsService,
  resetPlatformSettingReadWarningsForTests,
} from '../PlatformSettingsService'

const ENV_KEYS = [
  'SUNO_API_BASE_URL',
  'SUNO_APP_BASE_URL',
  'SUNO_API_PAGE_DELAY_MS',
  'SUNO_API_MAX_RETRIES',
  'SUNO_API_RATE_LIMIT_MAX_RETRIES',
  'SUNO_AUTO_SYNC_INTERVAL_MINUTES',
  'SUNO_SCHEDULED_HARVEST_MAX_CONCURRENT',
  'SUNO_SCHEDULED_HARVEST_MAX_CONCURRENT_HEAVY',
] as const

function clearSunoEnv(): void {
  for (const k of ENV_KEYS) {
    delete process.env[k]
  }
  delete process.env.BULLSEYE_DEFAULT_CHART
  delete process.env.PLATFORM_ASSISTANT_MCP
  delete process.env.PLATFORM_ASSISTANT_MCP_WRITE
  delete process.env.PLATFORM_ASSISTANT_MCP_WRITE_PER_MINUTE
  delete process.env.PLATFORM_ASSISTANT_MCP_WRITE_PER_DAY
  delete process.env.PLATFORM_ASSISTANT_MCP_DEACTIVATE_PER_HOUR
  delete process.env.PLATFORM_ASSISTANT_MCP_USER_PER_MINUTE
  delete process.env.PLATFORM_ASSISTANT_MCP_IP_PER_MINUTE
  resetJsonEnvOverrideForTests()
  resetPlatformSettingReadWarningsForTests()
}

function mockDataSource(opts: {
  rows?: Array<{ settingKey: string; valueJson: unknown }>
  onFind?: ReturnType<typeof vi.fn>
  onDelete?: ReturnType<typeof vi.fn>
  onDeleteWhere?: ReturnType<typeof vi.fn>
  onInsert?: ReturnType<typeof vi.fn>
}): DataSource {
  let findCalls = 0
  const onDelete = opts.onDelete ?? vi.fn().mockResolvedValue(undefined)
  const onDeleteWhere = opts.onDeleteWhere ?? vi.fn()
  const onInsert = opts.onInsert ?? vi.fn().mockResolvedValue(undefined)
  const find = vi.fn(async (findOpts?: unknown) => {
    findCalls += 1
    opts.onFind?.(findOpts)
    return (opts.rows ?? []).map((r, i) => ({
      ...r,
      createdAt: new Date(),
      updatedAt: new Date(),
      id: i,
    }))
  })

  const findOne = vi.fn(async ({ where }: { where: { settingKey: string } }) => {
    const match = (opts.rows ?? []).find((r) => r.settingKey === where.settingKey)
    return match == null ? null : { ...match, createdAt: new Date(), updatedAt: new Date(), id: 1 }
  })

  const repo = {
    find,
    findOne,
    insert: onInsert,
  }

  const deleteFromChain = () => ({
    execute: onDelete,
    where: (clause: string, params?: Record<string, unknown>) => {
      onDeleteWhere(clause, params)
      return { execute: onDelete }
    },
  })

  return {
    getRepository: (cls: unknown) => {
      if (cls === PlatformSetting) {
        return repo
      }
      throw new Error(`unexpected repository: ${String(cls)}`)
    },
    createQueryBuilder: () => ({
      delete: () => ({
        from: deleteFromChain,
      }),
    }),
    transaction: async (fn: (em: unknown) => Promise<unknown>) => {
      const em = {
        getRepository: (cls: unknown) => {
          if (cls === PlatformSetting) {
            return repo
          }
          throw new Error(`unexpected repository: ${String(cls)}`)
        },
        createQueryBuilder: () => ({
          delete: () => ({
            from: deleteFromChain,
          }),
        }),
      }
      return fn(em)
    },
    _findCalls: () => findCalls,
  } as unknown as DataSource & { _findCalls: () => number }
}

describe('PlatformSettingsService', () => {
  beforeEach(() => {
    clearSunoEnv()
  })

  afterEach(() => {
    clearSunoEnv()
    vi.useRealTimers()
  })

  it('uses catalog defaults when env and DB are empty', async () => {
    const ds = mockDataSource({ rows: [] })
    const svc = new PlatformSettingsService(ds)
    const effective = await svc.getEffective()
    expect(effective.suno).toEqual({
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
    })
    expect(effective.workQueue).toEqual({ maxConcurrentHeavy: 1 })
    expect(effective.sources['suno.apiBaseUrl']).toBe('default')
    expect(effective.sources['suno.appBaseUrl']).toBe('default')
    expect(effective.sources['suno.pageDelayMs']).toBe('default')
    expect(effective.sources['suno.maxRetries']).toBe('default')
    expect(effective.sources['suno.rateLimitMaxRetries']).toBe('default')
    expect(effective.sources['suno.autoSyncIntervalMinutes']).toBe('default')
    expect(effective.sources['suno.scheduledHarvestMaxConcurrent']).toBe('default')
    expect(effective.sources['suno.scheduledHarvestMaxConcurrentHeavy']).toBe('default')
  })

  it('prefers DB over catalog default', async () => {
    const ds = mockDataSource({
      rows: [
        { settingKey: 'suno.pageDelayMs', valueJson: 1500 },
        { settingKey: 'suno.apiBaseUrl', valueJson: 'https://staging.suno.tech' },
      ],
    })
    const svc = new PlatformSettingsService(ds)
    const effective = await svc.getEffective()
    expect(effective.suno.pageDelayMs).toBe(1500)
    expect(effective.suno.apiBaseUrl).toBe('https://staging.suno.tech')
    expect(effective.sources['suno.pageDelayMs']).toBe('database')
    expect(effective.sources['suno.apiBaseUrl']).toBe('database')
    expect(effective.sources['suno.maxRetries']).toBe('default')
  })

  it('prefers env over DB', async () => {
    process.env.SUNO_API_PAGE_DELAY_MS = '2000'
    const ds = mockDataSource({
      rows: [{ settingKey: 'suno.pageDelayMs', valueJson: 1500 }],
    })
    const svc = new PlatformSettingsService(ds)
    const effective = await svc.getEffective()
    expect(effective.suno.pageDelayMs).toBe(2000)
    expect(effective.sources['suno.pageDelayMs']).toBe('env')
  })

  it('strips trailing slash from env base URL override', async () => {
    process.env.SUNO_API_BASE_URL = 'https://prod.suno.tech/'
    const ds = mockDataSource({ rows: [] })
    const svc = new PlatformSettingsService(ds)
    const effective = await svc.getEffective()
    expect(effective.suno.apiBaseUrl).toBe('https://prod.suno.tech')
    expect(effective.sources['suno.apiBaseUrl']).toBe('env')
  })

  it('getSunoClientOptions matches effective Suno fields', async () => {
    const ds = mockDataSource({
      rows: [{ settingKey: 'suno.maxRetries', valueJson: 7 }],
    })
    const svc = new PlatformSettingsService(ds)
    const opts = await svc.getSunoClientOptions()
    expect(opts).toEqual({
      baseUrl: 'https://prod.suno.tech',
      maxRetries: 7,
      maxRateLimitRetries: 12,
      pageDelayMs: 1000,
    })
  })

  it('clamps heavy concurrency to the steady-state cap', async () => {
    const ds = mockDataSource({
      rows: [
        { settingKey: 'suno.scheduledHarvestMaxConcurrent', valueJson: 2 },
        { settingKey: 'suno.scheduledHarvestMaxConcurrentHeavy', valueJson: 8 },
      ],
    })
    const svc = new PlatformSettingsService(ds)
    await expect(svc.getScheduledHarvestCaps()).resolves.toEqual({
      maxConcurrent: 2,
      maxConcurrentHeavy: 2,
    })
  })

  it('caches DB rows within TTL and refetches after clearCache', async () => {
    const ds = mockDataSource({
      rows: [{ settingKey: 'suno.pageDelayMs', valueJson: 1500 }],
    }) as DataSource & { _findCalls: () => number }
    const svc = new PlatformSettingsService(ds, { ttlMs: 60_000 })
    await svc.getEffective()
    await svc.getEffective()
    expect(ds._findCalls()).toBe(1)
    svc.clearCache()
    await svc.getEffective()
    expect(ds._findCalls()).toBe(2)
  })

  it('expires cache after TTL', async () => {
    vi.useFakeTimers()
    const ds = mockDataSource({ rows: [] }) as DataSource & { _findCalls: () => number }
    const svc = new PlatformSettingsService(ds, { ttlMs: 60_000 })
    await svc.getEffective()
    expect(ds._findCalls()).toBe(1)
    await vi.advanceTimersByTimeAsync(60_000 + 1)
    await svc.getEffective()
    expect(ds._findCalls()).toBe(2)
  })

  it('replaceAll writes all catalog keys and clears cache', async () => {
    const onDelete = vi.fn().mockResolvedValue(undefined)
    const onInsert = vi.fn().mockResolvedValue(undefined)
    const ds = mockDataSource({ rows: [], onDelete, onInsert })
    const find = (
      ds as unknown as { getRepository: (c: unknown) => { find: ReturnType<typeof vi.fn> } }
    ).getRepository(PlatformSetting).find
    find
      .mockResolvedValueOnce([]) // before
      .mockResolvedValue([
        { settingKey: 'suno.apiBaseUrl', valueJson: 'https://alt.suno.tech' },
        { settingKey: 'suno.pageDelayMs', valueJson: 500 },
        { settingKey: 'suno.maxRetries', valueJson: 3 },
        { settingKey: 'suno.rateLimitMaxRetries', valueJson: 8 },
        { settingKey: 'suno.autoSyncIntervalMinutes', valueJson: 120 },
        { settingKey: 'suno.scheduledHarvestMaxConcurrent', valueJson: 2 },
        { settingKey: 'suno.scheduledHarvestMaxConcurrentHeavy', valueJson: 1 },
        { settingKey: 'suno.fileFeedMissingTypeGraceHours', valueJson: 6 },
      ])
    const svc = new PlatformSettingsService(ds)
    const result = await svc.replaceAll({
      suno: {
        apiBaseUrl: 'https://alt.suno.tech',
        appBaseUrl: 'https://app.suno.tech',
        pageDelayMs: 500,
        maxRetries: 3,
        rateLimitMaxRetries: 8,
        autoSyncIntervalMinutes: 120,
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
    })
    expect(onDelete).toHaveBeenCalled()
    expect(onInsert).toHaveBeenCalled()
    const inserted = onInsert.mock.calls[0][0] as Array<{ settingKey: string; valueJson: unknown }>
    expect(inserted.map((r) => r.settingKey).sort()).toEqual([
      'bullseye.defaultChart',
      'noahEs.eventBacklogAlarmSeconds',
      'noahEs.eventBurstCollapseThreshold',
      'noahEs.eventCatchUpOrgBatch',
      'noahEs.eventDrainClaimBatch',
      'noahEs.maxConcurrentCollapses',
      'noahEs.maxConcurrentEventDrains',
      'noahEs.subscriptionCheckIntervalMinutes',
      'noahEs.webhookMaxPerConnectionHour',
      'platform.assistant_mcp',
      'platform.assistant_mcp_deactivate_per_hour',
      'platform.assistant_mcp_ip_per_minute',
      'platform.assistant_mcp_operator',
      'platform.assistant_mcp_user_per_minute',
      'platform.assistant_mcp_write',
      'platform.assistant_mcp_write_per_day',
      'platform.assistant_mcp_write_per_minute',
      'platform.care_visit_workspace',
      'platform.documents_reaper_enabled',
      'platform.patient_intake_view_enabled',
      'suno.apiBaseUrl',
      'suno.appBaseUrl',
      'suno.autoSyncIntervalMinutes',
      'suno.fileFeedMissingTypeGraceHours',
      'suno.maxRetries',
      'suno.pageDelayMs',
      'suno.rateLimitMaxRetries',
      'suno.scheduledHarvestMaxConcurrent',
      'suno.scheduledHarvestMaxConcurrentHeavy',
      'suno.visitWindowRefreshEnabled',
      'workQueue.maxConcurrentHeavy',
    ])
    expect(result.changes['suno.apiBaseUrl']?.after).toBe('https://alt.suno.tech')
    expect(result.changes['suno.pageDelayMs']?.after).toBe(500)
    expect(result.envOverriddenKeys).toEqual([])
  })

  it('replaceAll records stored diffs when env still shadows the key', async () => {
    process.env.SUNO_API_PAGE_DELAY_MS = '2000'
    const onDelete = vi.fn().mockResolvedValue(undefined)
    const onInsert = vi.fn().mockResolvedValue(undefined)
    const ds = mockDataSource({ rows: [], onDelete, onInsert })
    const svc = new PlatformSettingsService(ds)
    const result = await svc.replaceAll({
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
    })
    expect(result.changes['suno.pageDelayMs']).toEqual({ before: 1000, after: 1500 })
    expect(result.envOverriddenKeys).toEqual(['suno.pageDelayMs'])
    const effective = await svc.getEffective()
    expect(effective.suno.pageDelayMs).toBe(2000)
    expect(effective.sources['suno.pageDelayMs']).toBe('env')
  })

  it('clearAll deletes rows and reverts to defaults', async () => {
    const onDelete = vi.fn().mockResolvedValue(undefined)
    const ds = mockDataSource({
      rows: [{ settingKey: 'suno.pageDelayMs', valueJson: 1500 }],
      onDelete,
    })
    const svc = new PlatformSettingsService(ds)
    // First call loads DB; after clearAll the next find returns empty
    const find = (
      ds as unknown as { getRepository: (c: unknown) => { find: ReturnType<typeof vi.fn> } }
    ).getRepository(PlatformSetting).find
    find
      .mockResolvedValueOnce([
        {
          settingKey: 'suno.pageDelayMs',
          valueJson: 1500,
          createdAt: new Date(),
          updatedAt: new Date(),
        },
      ])
      .mockResolvedValue([])
    const result = await svc.clearAll()
    expect(onDelete).toHaveBeenCalled()
    expect(result.changes['suno.pageDelayMs']?.before).toBe(1500)
    expect(result.changes['suno.pageDelayMs']?.after).toBe(1000)
    expect(result.envOverriddenKeys).toEqual([])
  })

  it('clearAll keeps stored platform.care_visit_workspace unchanged while resetting other overrides (FLO268C-1)', async () => {
    const onDelete = vi.fn().mockResolvedValue(undefined)
    const onDeleteWhere = vi.fn()
    const ds = mockDataSource({
      rows: [
        { settingKey: 'suno.pageDelayMs', valueJson: 1500 },
        { settingKey: 'platform.care_visit_workspace', valueJson: true },
      ],
      onDelete,
      onDeleteWhere,
    })
    const svc = new PlatformSettingsService(ds)
    const result = await svc.clearAll()

    expect(onDeleteWhere).toHaveBeenCalledWith('setting_key != :preservedKey', {
      preservedKey: 'platform.care_visit_workspace',
    })
    expect(onDelete).toHaveBeenCalledTimes(1)
    expect(result.changes['suno.pageDelayMs']).toEqual({ before: 1500, after: 1000 })
    expect(result.changes['platform.care_visit_workspace']).toBeUndefined()
  })

  const fallbackChart = { rings: 3, breakpoints: [5, 10, 15] }

  const validPut: PutPlatformSettingsRequest = {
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
    bullseye: { defaultChart: { rings: 2, breakpoints: [4, 9] } },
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

  it('uses the catalog chart when env is unset and no row is stored', async () => {
    const svc = new PlatformSettingsService(mockDataSource({ rows: [] }))
    const effective = await svc.getEffective()
    expect(effective.bullseye.defaultChart).toEqual(fallbackChart)
    expect(effective.sources['bullseye.defaultChart']).toBe('default')
    expect(effective.rejectedSources).toEqual({})
  })

  it('lists exactly database when the stored chart fails the schema', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const svc = new PlatformSettingsService(
      mockDataSource({
        rows: [{ settingKey: 'bullseye.defaultChart', valueJson: { rings: 1, breakpoints: [0] } }],
      }),
    )
    const effective = await svc.getEffective()
    expect(effective.bullseye.defaultChart).toEqual(fallbackChart)
    expect(effective.sources['bullseye.defaultChart']).toBe('default')
    expect(effective.rejectedSources['bullseye.defaultChart']).toEqual(['database'])
    expect(warn).toHaveBeenCalledWith('bullseye.defaultChart ignored: schema')
    warn.mockRestore()
  })

  it.each([
    ['length mismatch', { rings: 2, breakpoints: [5] }],
    ['non-increasing', { rings: 2, breakpoints: [5, 5] }],
    ['non-positive', { rings: 1, breakpoints: [0] }],
    ['scalar', 4],
    ['string', 'x'],
    ['extra key', { rings: 1, breakpoints: [8], weights: true }],
    ['null', null],
    ['array', [1, 2]],
    ['large array', Array.from({ length: 10_000 }, (_, i) => i)],
  ])('falls back when the stored chart is %s', async (_name, valueJson) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const svc = new PlatformSettingsService(
      mockDataSource({ rows: [{ settingKey: 'bullseye.defaultChart', valueJson }] }),
    )
    const effective = await svc.getEffective()
    expect(effective.bullseye.defaultChart).toEqual(fallbackChart)
    expect(await svc.getBullseyeDefaultChart()).toEqual(fallbackChart)
    expect(effective.rejectedSources['bullseye.defaultChart']).toEqual(['database'])
    expect(platformSettingsMetaPayloadSchema.safeParse(effective).success).toBe(true)
    expect(warn).toHaveBeenCalledTimes(1)
    expect(warn).toHaveBeenCalledWith('bullseye.defaultChart ignored: schema')
    warn.mockRestore()
  })

  it('lists exactly env when the environment chart is longer than 1024 characters', async () => {
    const raw = `{"rings":1,"breakpoints":[${'1,'.repeat(500)}1]}`
    expect(raw.length).toBeGreaterThan(1024)
    process.env.BULLSEYE_DEFAULT_CHART = raw
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const svc = new PlatformSettingsService(mockDataSource({ rows: [] }))
    const effective = await svc.getEffective()
    expect(effective.bullseye.defaultChart).toEqual(fallbackChart)
    expect(effective.rejectedSources['bullseye.defaultChart']).toEqual(['env'])
    expect(warn).toHaveBeenCalledWith('BULLSEYE_DEFAULT_CHART ignored: too_long')
    expect(warn.mock.calls.some((call) => String(call[0]).includes(raw))).toBe(false)
    warn.mockRestore()
  })

  it.each([
    ['null', null],
    ['string', 'x'],
    ['array', [1, 2]],
    ['short object', { rings: 3 }],
    ['extra nested key', { rings: 3, breakpoints: [5, 10, 15], extra: true }],
    ['large array', Array.from({ length: 10_000 }, (_, i) => i)],
  ])('audits a stored %s as the schema marker on save and clear', async (_name, valueJson) => {
    const rows = [{ settingKey: 'bullseye.defaultChart', valueJson }]
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const cleared = await new PlatformSettingsService(mockDataSource({ rows })).clearAll()
    expect(cleared.changes['bullseye.defaultChart']).toEqual({
      before: { invalid: true, reason: 'schema' },
      after: fallbackChart,
    })
    const replaced = await new PlatformSettingsService(mockDataSource({ rows })).replaceAll(
      validPut,
    )
    expect(replaced.changes['bullseye.defaultChart']?.before).toEqual({
      invalid: true,
      reason: 'schema',
    })
    expect(warn).not.toHaveBeenCalled()
    warn.mockRestore()
  })

  it('lists exactly env when the environment chart is invalid and no row is stored', async () => {
    process.env.BULLSEYE_DEFAULT_CHART = '{not-json'
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const svc = new PlatformSettingsService(mockDataSource({ rows: [] }))
    const effective = await svc.getEffective()
    expect(effective.rejectedSources['bullseye.defaultChart']).toEqual(['env'])
    expect(effective.sources['bullseye.defaultChart']).toBe('default')
    expect(warn).toHaveBeenCalledWith('BULLSEYE_DEFAULT_CHART ignored: parse')
    warn.mockRestore()
  })

  it('lists exactly env when the environment chart is invalid and the database row is valid', async () => {
    process.env.BULLSEYE_DEFAULT_CHART = '{"rings":1,"breakpoints":[0]}'
    const svc = new PlatformSettingsService(
      mockDataSource({
        rows: [
          { settingKey: 'bullseye.defaultChart', valueJson: { rings: 2, breakpoints: [4, 9] } },
        ],
      }),
    )
    const effective = await svc.getEffective()
    expect(effective.bullseye.defaultChart).toEqual({ rings: 2, breakpoints: [4, 9] })
    expect(effective.sources['bullseye.defaultChart']).toBe('database')
    expect(effective.rejectedSources['bullseye.defaultChart']).toEqual(['env'])
  })

  it('lists exactly database when env is valid and the stored row is invalid', async () => {
    process.env.BULLSEYE_DEFAULT_CHART = '{"rings":2,"breakpoints":[4,9]}'
    const svc = new PlatformSettingsService(
      mockDataSource({
        rows: [{ settingKey: 'bullseye.defaultChart', valueJson: { rings: 1, weights: true } }],
      }),
    )
    const effective = await svc.getEffective()
    expect(effective.bullseye.defaultChart).toEqual({ rings: 2, breakpoints: [4, 9] })
    expect(effective.sources['bullseye.defaultChart']).toBe('env')
    expect(effective.rejectedSources['bullseye.defaultChart']).toEqual(['database'])
    expect(effective.rejectedSources['bullseye.defaultChart']).not.toContain('env')
  })

  it('omits rejectedSources when both env and the database row are valid', async () => {
    process.env.BULLSEYE_DEFAULT_CHART = '{"rings":2,"breakpoints":[4,9]}'
    const svc = new PlatformSettingsService(
      mockDataSource({
        rows: [{ settingKey: 'bullseye.defaultChart', valueJson: { rings: 1, breakpoints: [8] } }],
      }),
    )
    const effective = await svc.getEffective()
    expect(effective.bullseye.defaultChart).toEqual({ rings: 2, breakpoints: [4, 9] })
    expect(effective.sources['bullseye.defaultChart']).toBe('env')
    expect(effective.rejectedSources['bullseye.defaultChart']).toBeUndefined()
  })

  it('propagates a database error instead of serving the fallback chart', async () => {
    const ds = mockDataSource({ rows: [] })
    const find = (
      ds as unknown as { getRepository: (c: unknown) => { find: ReturnType<typeof vi.fn> } }
    ).getRepository(PlatformSetting).find
    find.mockRejectedValue(new Error('aurora blip'))
    const svc = new PlatformSettingsService(ds)
    await expect(svc.getEffective()).rejects.toThrow('aurora blip')
    await expect(svc.getBullseyeDefaultChart()).rejects.toThrow('aurora blip')
  })

  it('audits a real chart change and omits the key when the stored chart is unchanged', async () => {
    const chart = { rings: 2, breakpoints: [4, 9] }
    const ds = mockDataSource({
      rows: [{ settingKey: 'bullseye.defaultChart', valueJson: fallbackChart }],
    })
    const svc = new PlatformSettingsService(ds)
    const changed = await svc.replaceAll({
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
      bullseye: { defaultChart: chart },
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
    })
    expect(changed.changes['bullseye.defaultChart']).toEqual({
      before: fallbackChart,
      after: chart,
    })

    const same = mockDataSource({
      rows: [{ settingKey: 'bullseye.defaultChart', valueJson: chart }],
    })
    const unchanged = await new PlatformSettingsService(same).replaceAll({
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
      bullseye: { defaultChart: chart },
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
    })
    expect(unchanged.changes['bullseye.defaultChart']).toBeUndefined()
  })

  it('audits an invalid stored chart as the schema marker when the row is cleared', async () => {
    const ds = mockDataSource({
      rows: [{ settingKey: 'bullseye.defaultChart', valueJson: { rings: 1, breakpoints: [0] } }],
    })
    const result = await new PlatformSettingsService(ds).clearAll()
    expect(result.changes['bullseye.defaultChart']).toEqual({
      before: { invalid: true, reason: 'schema' },
      after: fallbackChart,
    })
  })

  it('reads deactivations per hour from env, then the stored row, then 60', async () => {
    const stored = {
      getRepository: () => ({
        findOne: async () => ({ valueJson: 61 }),
      }),
    } as unknown as DataSource
    const svc = new PlatformSettingsService(stored)
    process.env.PLATFORM_ASSISTANT_MCP_DEACTIVATE_PER_HOUR = '12'
    await expect(svc.getAssistantMcpDeactivatePerHour()).resolves.toBe(12)
    delete process.env.PLATFORM_ASSISTANT_MCP_DEACTIVATE_PER_HOUR
    await expect(svc.getAssistantMcpDeactivatePerHour()).resolves.toBe(61)
    const catalog = new PlatformSettingsService({
      getRepository: () => ({ findOne: async () => null }),
    } as unknown as DataSource)
    await expect(catalog.getAssistantMcpDeactivatePerHour()).resolves.toBe(60)
    process.env.PLATFORM_ASSISTANT_MCP_DEACTIVATE_PER_HOUR = 'nope'
    await expect(catalog.getAssistantMcpDeactivatePerHour()).resolves.toBe('invalid')
    process.env.PLATFORM_ASSISTANT_MCP_DEACTIVATE_PER_HOUR = '-3'
    await expect(catalog.getAssistantMcpDeactivatePerHour()).resolves.toBe(-3)
    delete process.env.PLATFORM_ASSISTANT_MCP_DEACTIVATE_PER_HOUR
  })

  it('keeps platform.care_visit_workspace DB-only with zero env override and fail-closed default (BH268P-1)', async () => {
    process.env.PLATFORM_CARE_VISIT_WORKSPACE = 'true'
    process.env.PLATFORM_CARE_VISIT_WORKSPACE_ENABLED = 'true'
    try {
      const ds = mockDataSource({ rows: [] })
      const svc = new PlatformSettingsService(ds)
      const effective = await svc.getEffective()
      expect(effective.platform.careVisitWorkspace).toBe(false)
      expect(effective.sources['platform.care_visit_workspace']).toBe('default')

      const offGate = {
        getRepository: () => ({ findOne: async () => null }),
      } as unknown as DataSource
      await expect(isCareVisitWorkspaceEnabled(offGate, 0)).resolves.toBe(false)

      const onGate = {
        getRepository: () => ({ findOne: async () => ({ valueJson: true }) }),
      } as unknown as DataSource
      await expect(isCareVisitWorkspaceEnabled(onGate, 0)).resolves.toBe(true)

      const badGate = {
        getRepository: () => ({ findOne: async () => ({ valueJson: 'true' }) }),
      } as unknown as DataSource
      await expect(isCareVisitWorkspaceEnabled(badGate, 0)).resolves.toBe(false)
    } finally {
      delete process.env.PLATFORM_CARE_VISIT_WORKSPACE
      delete process.env.PLATFORM_CARE_VISIT_WORKSPACE_ENABLED
    }
  })

  it('replaceAll omitting optional platform.careVisitWorkspace leaves the stored DB value unchanged', async () => {
    const basePayload = {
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
        patientIntakeViewEnabled: false,
      },
    }

    // 1. When DB currently stores true, omitting careVisitWorkspace locks rows with FOR UPDATE,
    // excludes platform.care_visit_workspace from delete and insert, and emits no diff (Bob 1 / BH268C-1).
    const onFindWhenTrue = vi.fn()
    const onDeleteWhereWhenTrue = vi.fn()
    const onInsertWhenTrue = vi.fn().mockResolvedValue(undefined)
    const dsTrue = mockDataSource({
      rows: [{ settingKey: 'platform.care_visit_workspace', valueJson: true }],
      onFind: onFindWhenTrue,
      onDeleteWhere: onDeleteWhereWhenTrue,
      onInsert: onInsertWhenTrue,
    })
    const svcTrue = new PlatformSettingsService(dsTrue)
    const resTrue = await svcTrue.replaceAll(basePayload)
    expect(onFindWhenTrue).toHaveBeenCalledWith({ lock: { mode: 'pessimistic_write' } })
    expect(onDeleteWhereWhenTrue).toHaveBeenCalledWith('setting_key != :preservedKey', {
      preservedKey: 'platform.care_visit_workspace',
    })
    expect(resTrue.changes['platform.care_visit_workspace']).toBeUndefined()
    const insertedWhenTrue = onInsertWhenTrue.mock.calls[0][0] as Array<{
      settingKey: string
      valueJson: unknown
    }>
    expect(
      insertedWhenTrue.find((r) => r.settingKey === 'platform.care_visit_workspace'),
    ).toBeUndefined()

    // 2. When DB has no row (default false), omitting careVisitWorkspace writes no row and emits no diff.
    const onInsertWhenAbsent = vi.fn().mockResolvedValue(undefined)
    const dsAbsent = mockDataSource({ rows: [], onInsert: onInsertWhenAbsent })
    const svcAbsent = new PlatformSettingsService(dsAbsent)
    const resAbsent = await svcAbsent.replaceAll(basePayload)
    expect(resAbsent.changes['platform.care_visit_workspace']).toBeUndefined()
    const insertedWhenAbsent = onInsertWhenAbsent.mock.calls[0][0] as Array<{
      settingKey: string
      valueJson: unknown
    }>
    expect(
      insertedWhenAbsent.find((r) => r.settingKey === 'platform.care_visit_workspace'),
    ).toBeUndefined()

    // 3. Passing explicit careVisitWorkspace writes the row and emits the stored diff.
    const onDeleteWhereExplicit = vi.fn()
    const onInsertExplicit = vi.fn().mockResolvedValue(undefined)
    const dsExplicit = mockDataSource({
      rows: [],
      onDeleteWhere: onDeleteWhereExplicit,
      onInsert: onInsertExplicit,
    })
    const svcExplicit = new PlatformSettingsService(dsExplicit)
    const resExplicit = await svcExplicit.replaceAll({
      ...basePayload,
      platform: { ...basePayload.platform, careVisitWorkspace: true },
    })
    expect(onDeleteWhereExplicit).not.toHaveBeenCalled()
    expect(resExplicit.changes['platform.care_visit_workspace']).toEqual({
      before: false,
      after: true,
    })
    const insertedExplicit = onInsertExplicit.mock.calls[0][0] as Array<{
      settingKey: string
      valueJson: unknown
    }>
    expect(insertedExplicit.find((r) => r.settingKey === 'platform.care_visit_workspace')).toEqual({
      settingKey: 'platform.care_visit_workspace',
      valueJson: true,
    })
  })

  it('QVR-247-AC30: suno.visitWindowRefreshEnabled defaults true, ignores env vars, rejects non-boolean DB values, and propagates DB errors', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    try {
      process.env.SUNO_VISIT_WINDOW_REFRESH_ENABLED = 'false'
      process.env.CDR_HARVEST_VISIT_WINDOW = 'false'

      const emptyDs = mockDataSource({ rows: [] })
      const emptySvc = new PlatformSettingsService(emptyDs)
      await expect(emptySvc.getVisitWindowRefreshEnabled()).resolves.toBe(true)
      const emptyEffective = await emptySvc.getEffective()
      expect(emptyEffective.suno.visitWindowRefreshEnabled).toBe(true)
      expect(emptyEffective.sources['suno.visitWindowRefreshEnabled']).toBe('default')

      const offDs = mockDataSource({
        rows: [{ settingKey: 'suno.visitWindowRefreshEnabled', valueJson: false }],
      })
      const offSvc = new PlatformSettingsService(offDs)
      await expect(offSvc.getVisitWindowRefreshEnabled()).resolves.toBe(false)
      const offEffective = await offSvc.getEffective()
      expect(offEffective.suno.visitWindowRefreshEnabled).toBe(false)
      expect(offEffective.sources['suno.visitWindowRefreshEnabled']).toBe('database')

      const invalidDs = mockDataSource({
        rows: [{ settingKey: 'suno.visitWindowRefreshEnabled', valueJson: 'nope' }],
      })
      const invalidSvc = new PlatformSettingsService(invalidDs)
      await expect(invalidSvc.getVisitWindowRefreshEnabled()).resolves.toBe(true)
      const invalidEffective = await invalidSvc.getEffective()
      expect(invalidEffective.suno.visitWindowRefreshEnabled).toBe(true)
      expect(invalidEffective.rejectedSources['suno.visitWindowRefreshEnabled']).toContain(
        'database',
      )
      expect(warnSpy).toHaveBeenCalled()

      const brokenDs = {
        getRepository: () => ({
          findOne: vi.fn().mockRejectedValue(new Error('db unreachable')),
        }),
      } as unknown as DataSource
      await expect(
        new PlatformSettingsService(brokenDs).getVisitWindowRefreshEnabled(),
      ).rejects.toThrow('db unreachable')
    } finally {
      delete process.env.SUNO_VISIT_WINDOW_REFRESH_ENABLED
      delete process.env.CDR_HARVEST_VISIT_WINDOW
      warnSpy.mockRestore()
    }
  })

  it('QVR-45-FLAG-UI: patient_intake_view_enabled is DB-only, fails closed on error, and ignores env overrides in prod and non-prod', async () => {
    const prevEnv = process.env.QUIVER_ENV
    const prevFlag = process.env.PLATFORM_PATIENT_INTAKE_VIEW_ENABLED
    try {
      process.env.PLATFORM_PATIENT_INTAKE_VIEW_ENABLED = 'true'

      // Prod ignores env override and defaults false
      process.env.QUIVER_ENV = 'prod'
      const emptyDs = mockDataSource({ rows: [] })
      const prodSvc = new PlatformSettingsService(emptyDs)
      await expect(prodSvc.getPatientIntakeViewEnabled()).resolves.toBe(false)
      const prodEffective = await prodSvc.getEffective()
      expect(prodEffective.platform.patientIntakeViewEnabled).toBe(false)
      expect(prodEffective.sources['platform.patient_intake_view_enabled']).toBe('default')

      // Non-prod also ignores env override (DB-only shape shared with QVR-268)
      process.env.QUIVER_ENV = 'dev'
      const devEffective = await new PlatformSettingsService(emptyDs).getEffective()
      expect(devEffective.platform.patientIntakeViewEnabled).toBe(false)
      expect(devEffective.sources['platform.patient_intake_view_enabled']).toBe('default')

      // Direct uncached DB row true returns true
      const trueDs = {
        getRepository: () => ({
          findOne: async () => ({
            settingKey: 'platform.patient_intake_view_enabled',
            valueJson: true,
          }),
          find: async () => [
            { settingKey: 'platform.patient_intake_view_enabled', valueJson: true },
          ],
        }),
      } as unknown as DataSource
      const trueSvc = new PlatformSettingsService(trueDs)
      await expect(trueSvc.getPatientIntakeViewEnabled()).resolves.toBe(true)
      const dbEffective = await trueSvc.getEffective()
      expect(dbEffective.platform.patientIntakeViewEnabled).toBe(true)
      expect(dbEffective.sources['platform.patient_intake_view_enabled']).toBe('database')

      // Invalid non-boolean DB row fails closed (false)
      const badRowDs = {
        getRepository: () => ({
          findOne: async () => ({
            settingKey: 'platform.patient_intake_view_enabled',
            valueJson: 'true',
          }),
        }),
      } as unknown as DataSource
      await expect(
        new PlatformSettingsService(badRowDs).getPatientIntakeViewEnabled(),
      ).resolves.toBe(false)

      // DB error fails closed (false)
      const throwingDs = {
        getRepository: () => ({
          findOne: async () => {
            throw new Error('db unavailable')
          },
        }),
      } as unknown as DataSource
      await expect(
        new PlatformSettingsService(throwingDs).getPatientIntakeViewEnabled(),
      ).resolves.toBe(false)
      await expect(
        new PlatformSettingsService(throwingDs).getCareVisitWorkspaceEnabled(),
      ).resolves.toBe(false)
    } finally {
      if (prevEnv == null) delete process.env.QUIVER_ENV
      else process.env.QUIVER_ENV = prevEnv
      if (prevFlag == null) delete process.env.PLATFORM_PATIENT_INTAKE_VIEW_ENABLED
      else process.env.PLATFORM_PATIENT_INTAKE_VIEW_ENABLED = prevFlag
    }
  })

  it('QVR-45 rolling deploy: replaceAll preserves stored patientIntakeViewEnabled when omitted (alone or with careVisitWorkspace)', async () => {
    const payloadWithoutIntake: PutPlatformSettingsRequest = {
      ...validPut,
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
      },
    }

    // 1. Omitting patientIntakeViewEnabled alone keeps stored true untouched and emits no diff
    const onDeleteWhereIntake = vi.fn()
    const onInsertIntake = vi.fn().mockResolvedValue(undefined)
    const dsIntakeTrue = mockDataSource({
      rows: [{ settingKey: 'platform.patient_intake_view_enabled', valueJson: true }],
      onDeleteWhere: onDeleteWhereIntake,
      onInsert: onInsertIntake,
    })
    const resIntake = await new PlatformSettingsService(dsIntakeTrue).replaceAll(
      payloadWithoutIntake,
    )
    expect(onDeleteWhereIntake).toHaveBeenCalledWith('setting_key != :preservedKey', {
      preservedKey: 'platform.patient_intake_view_enabled',
    })
    expect(resIntake.changes['platform.patient_intake_view_enabled']).toBeUndefined()
    const insertedIntake = onInsertIntake.mock.calls[0][0] as Array<{ settingKey: string }>
    expect(
      insertedIntake.find((r) => r.settingKey === 'platform.patient_intake_view_enabled'),
    ).toBeUndefined()

    // 2. Omitting both optional switches preserves both rows via NOT IN and emits no diff for either
    const payloadWithoutBoth: PutPlatformSettingsRequest = {
      ...payloadWithoutIntake,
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
    }
    const onDeleteWhereBoth = vi.fn()
    const onInsertBoth = vi.fn().mockResolvedValue(undefined)
    const dsBothTrue = mockDataSource({
      rows: [
        { settingKey: 'platform.care_visit_workspace', valueJson: true },
        { settingKey: 'platform.patient_intake_view_enabled', valueJson: true },
      ],
      onDeleteWhere: onDeleteWhereBoth,
      onInsert: onInsertBoth,
    })
    const resBoth = await new PlatformSettingsService(dsBothTrue).replaceAll(payloadWithoutBoth)
    expect(onDeleteWhereBoth).toHaveBeenCalledWith('setting_key NOT IN (:...preservedKeys)', {
      preservedKeys: ['platform.care_visit_workspace', 'platform.patient_intake_view_enabled'],
    })
    expect(resBoth.changes['platform.care_visit_workspace']).toBeUndefined()
    expect(resBoth.changes['platform.patient_intake_view_enabled']).toBeUndefined()
    const insertedBoth = onInsertBoth.mock.calls[0][0] as Array<{ settingKey: string }>
    expect(
      insertedBoth.find(
        (r) =>
          r.settingKey === 'platform.care_visit_workspace' ||
          r.settingKey === 'platform.patient_intake_view_enabled',
      ),
    ).toBeUndefined()
  })
})

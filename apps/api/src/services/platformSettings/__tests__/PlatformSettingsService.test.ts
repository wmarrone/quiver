import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { DataSource } from 'typeorm'
import { PlatformSettingsService } from '../PlatformSettingsService'
import { PlatformSetting } from '../../../entities/PlatformSetting'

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
}

function mockDataSource(opts: {
  rows?: Array<{ settingKey: string; valueJson: string | number | boolean }>
  onDelete?: ReturnType<typeof vi.fn>
  onInsert?: ReturnType<typeof vi.fn>
}): DataSource {
  let findCalls = 0
  const onDelete = opts.onDelete ?? vi.fn().mockResolvedValue(undefined)
  const onInsert = opts.onInsert ?? vi.fn().mockResolvedValue(undefined)
  const find = vi.fn(async () => {
    findCalls += 1
    return (opts.rows ?? []).map((r, i) => ({
      ...r,
      createdAt: new Date(),
      updatedAt: new Date(),
      id: i,
    }))
  })

  const repo = {
    find,
    insert: onInsert,
  }

  return {
    getRepository: (cls: unknown) => {
      if (cls === PlatformSetting) {
        return repo
      }
      throw new Error(`unexpected repository: ${String(cls)}`)
    },
    createQueryBuilder: () => ({
      delete: () => ({
        from: () => ({
          execute: onDelete,
        }),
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
            from: () => ({
              execute: onDelete,
            }),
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
    })
    expect(onDelete).toHaveBeenCalled()
    expect(onInsert).toHaveBeenCalled()
    const inserted = onInsert.mock.calls[0][0] as Array<{ settingKey: string; valueJson: unknown }>
    expect(inserted.map((r) => r.settingKey).sort()).toEqual([
      'noahEs.eventBacklogAlarmSeconds',
      'noahEs.eventBurstCollapseThreshold',
      'noahEs.eventCatchUpOrgBatch',
      'noahEs.eventDrainClaimBatch',
      'noahEs.maxConcurrentCollapses',
      'noahEs.maxConcurrentEventDrains',
      'noahEs.subscriptionCheckIntervalMinutes',
      'noahEs.webhookMaxPerConnectionHour',
      'suno.apiBaseUrl',
      'suno.appBaseUrl',
      'suno.autoSyncIntervalMinutes',
      'suno.fileFeedMissingTypeGraceHours',
      'suno.maxRetries',
      'suno.pageDelayMs',
      'suno.rateLimitMaxRetries',
      'suno.scheduledHarvestMaxConcurrent',
      'suno.scheduledHarvestMaxConcurrentHeavy',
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
})

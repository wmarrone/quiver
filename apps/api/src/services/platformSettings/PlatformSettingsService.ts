import type { DataSource } from 'typeorm'
import type {
  PlatformSettingKey,
  PlatformSettingSource,
  PlatformSettingsMetaPayload,
  PlatformSettingsPayload,
} from '@quiver/types'
import {
  PLATFORM_SETTING_DEFINITIONS,
  PLATFORM_SETTING_KEYS,
  platformSettingCatalogDefault,
} from '@quiver/types'
import {
  readSunoApiBaseUrlOverride,
  readSunoAppBaseUrlOverride,
  readSunoApiMaxRetriesOverride,
  readSunoApiPageDelayMsOverride,
  readSunoApiRateLimitMaxRetriesOverride,
  readSunoAutoSyncIntervalMinutesOverride,
  readSunoScheduledHarvestMaxConcurrentHeavyOverride,
  readSunoScheduledHarvestMaxConcurrentOverride,
  readSunoFileFeedMissingTypeGraceHoursOverride,
  readWorkQueueMaxConcurrentHeavyOverride,
} from '../../config/env'
import { PlatformSetting } from '../../entities/PlatformSetting'

export type SunoClientOptionsFromSettings = {
  baseUrl: string
  maxRetries: number
  maxRateLimitRetries: number
  pageDelayMs: number
}

export type PlatformSettingChange = {
  before: string | number | boolean
  after: string | number | boolean
}

export type PlatformSettingsMutationResult = {
  /** Stored (DB or catalog-default) before/after — not the effective-value diff. */
  changes: Partial<Record<PlatformSettingKey, PlatformSettingChange>>
  /** Keys still sourced from env after the write (shadow the stored value until cleared). */
  envOverriddenKeys: PlatformSettingKey[]
}

type CacheEntry = {
  rows: Map<PlatformSettingKey, string | number | boolean>
  deadline: number
}

const DEFAULT_TTL_MS = 60_000

function readEnvOverride(key: PlatformSettingKey): string | number | boolean | undefined {
  switch (key) {
    case 'suno.apiBaseUrl':
      return readSunoApiBaseUrlOverride()
    case 'suno.appBaseUrl':
      return readSunoAppBaseUrlOverride()
    case 'suno.pageDelayMs':
      return readSunoApiPageDelayMsOverride()
    case 'suno.maxRetries':
      return readSunoApiMaxRetriesOverride()
    case 'suno.rateLimitMaxRetries':
      return readSunoApiRateLimitMaxRetriesOverride()
    case 'suno.autoSyncIntervalMinutes':
      return readSunoAutoSyncIntervalMinutesOverride()
    case 'suno.scheduledHarvestMaxConcurrent':
      return readSunoScheduledHarvestMaxConcurrentOverride()
    case 'suno.scheduledHarvestMaxConcurrentHeavy':
      return readSunoScheduledHarvestMaxConcurrentHeavyOverride()
    case 'suno.fileFeedMissingTypeGraceHours':
      return readSunoFileFeedMissingTypeGraceHoursOverride()
    case 'workQueue.maxConcurrentHeavy':
      return readWorkQueueMaxConcurrentHeavyOverride()
    default: {
      const _exhaustive: never = key
      return _exhaustive
    }
  }
}

function payloadToFlat(
  payload: PlatformSettingsPayload,
): Record<PlatformSettingKey, string | number | boolean> {
  return {
    'suno.apiBaseUrl': payload.suno.apiBaseUrl.replace(/\/$/, ''),
    'suno.appBaseUrl': payload.suno.appBaseUrl.replace(/\/$/, ''),
    'suno.pageDelayMs': payload.suno.pageDelayMs,
    'suno.maxRetries': payload.suno.maxRetries,
    'suno.rateLimitMaxRetries': payload.suno.rateLimitMaxRetries,
    'suno.autoSyncIntervalMinutes': payload.suno.autoSyncIntervalMinutes,
    'suno.scheduledHarvestMaxConcurrent': payload.suno.scheduledHarvestMaxConcurrent,
    'suno.scheduledHarvestMaxConcurrentHeavy': payload.suno.scheduledHarvestMaxConcurrentHeavy,
    'suno.fileFeedMissingTypeGraceHours': payload.suno.fileFeedMissingTypeGraceHours,
    'workQueue.maxConcurrentHeavy': payload.workQueue.maxConcurrentHeavy,
  }
}

function flatToPayload(
  values: Record<PlatformSettingKey, string | number | boolean>,
): PlatformSettingsPayload {
  return {
    suno: {
      apiBaseUrl: String(values['suno.apiBaseUrl']),
      appBaseUrl: String(values['suno.appBaseUrl']),
      pageDelayMs: Number(values['suno.pageDelayMs']),
      maxRetries: Number(values['suno.maxRetries']),
      rateLimitMaxRetries: Number(values['suno.rateLimitMaxRetries']),
      autoSyncIntervalMinutes: Number(values['suno.autoSyncIntervalMinutes']),
      scheduledHarvestMaxConcurrent: Number(values['suno.scheduledHarvestMaxConcurrent']),
      scheduledHarvestMaxConcurrentHeavy: Number(values['suno.scheduledHarvestMaxConcurrentHeavy']),
      fileFeedMissingTypeGraceHours: Number(values['suno.fileFeedMissingTypeGraceHours']),
    },
    workQueue: {
      maxConcurrentHeavy: Number(values['workQueue.maxConcurrentHeavy']),
    },
  }
}

/**
 * Resolves global operational tunables: env override > DB row > catalog default.
 * In-process TTL cache (default 60s); busted on write and via `clearCache()`.
 */
export class PlatformSettingsService {
  private cache: CacheEntry | null = null
  private readonly ttlMs: number

  constructor(
    private readonly dataSource: DataSource,
    options?: { ttlMs?: number },
  ) {
    this.ttlMs = options?.ttlMs ?? DEFAULT_TTL_MS
  }

  clearCache(): void {
    this.cache = null
  }

  async getEffective(): Promise<PlatformSettingsMetaPayload> {
    const dbRows = await this.loadDbRows()
    const values = {} as Record<PlatformSettingKey, string | number | boolean>
    const sources = {} as Record<PlatformSettingKey, PlatformSettingSource>

    for (const key of PLATFORM_SETTING_KEYS) {
      const envVal = readEnvOverride(key)
      if (envVal !== undefined) {
        values[key] = envVal
        sources[key] = 'env'
        continue
      }
      if (dbRows.has(key)) {
        values[key] = dbRows.get(key)!
        sources[key] = 'database'
        continue
      }
      values[key] = platformSettingCatalogDefault(key)
      sources[key] = 'default'
    }

    return { ...flatToPayload(values), sources }
  }

  async getSunoClientOptions(): Promise<SunoClientOptionsFromSettings> {
    const effective = await this.getEffective()
    return {
      baseUrl: effective.suno.apiBaseUrl,
      maxRetries: effective.suno.maxRetries,
      maxRateLimitRetries: effective.suno.rateLimitMaxRetries,
      pageDelayMs: effective.suno.pageDelayMs,
    }
  }

  async getAutoSyncIntervalMinutes(): Promise<number> {
    const effective = await this.getEffective()
    return effective.suno.autoSyncIntervalMinutes
  }

  async getScheduledHarvestCaps(): Promise<{
    maxConcurrent: number
    maxConcurrentHeavy: number
  }> {
    const effective = await this.getEffective()
    const maxConcurrent = effective.suno.scheduledHarvestMaxConcurrent
    const maxConcurrentHeavy = Math.min(
      effective.suno.scheduledHarvestMaxConcurrentHeavy,
      maxConcurrent,
    )
    return { maxConcurrent, maxConcurrentHeavy }
  }

  async getWorkQueueMaxConcurrentHeavy(): Promise<number> {
    const effective = await this.getEffective()
    return effective.workQueue.maxConcurrentHeavy
  }

  async getFileFeedMissingTypeGraceHours(): Promise<number> {
    const effective = await this.getEffective()
    return effective.suno.fileFeedMissingTypeGraceHours
  }

  /**
   * Replace every catalog key in the DB. Returns the stored before/after diff for
   * audit (env-shadowed writes still appear) plus keys still overridden by env.
   */
  async replaceAll(payload: PlatformSettingsPayload): Promise<PlatformSettingsMutationResult> {
    const beforeStored = storedValues(await this.loadDbRows())
    const flat = payloadToFlat(payload)

    await this.dataSource.transaction(async (em) => {
      await em.createQueryBuilder().delete().from(PlatformSetting).execute()
      await em.getRepository(PlatformSetting).insert(
        PLATFORM_SETTING_DEFINITIONS.map((def) => ({
          settingKey: def.key,
          valueJson: flat[def.key],
        })),
      )
    })

    this.clearCache()
    return { changes: diffStored(beforeStored, flat), envOverriddenKeys: envOverriddenKeys() }
  }

  async clearAll(): Promise<PlatformSettingsMutationResult> {
    const beforeStored = storedValues(await this.loadDbRows())
    await this.dataSource.createQueryBuilder().delete().from(PlatformSetting).execute()
    this.clearCache()
    const afterStored = storedValues(new Map())
    return {
      changes: diffStored(beforeStored, afterStored),
      envOverriddenKeys: envOverriddenKeys(),
    }
  }

  private async loadDbRows(): Promise<Map<PlatformSettingKey, string | number | boolean>> {
    const now = Date.now()
    if (this.cache != null && now < this.cache.deadline) {
      return this.cache.rows
    }
    const rows = await this.dataSource.getRepository(PlatformSetting).find()
    const map = new Map<PlatformSettingKey, string | number | boolean>()
    for (const row of rows) {
      if ((PLATFORM_SETTING_KEYS as readonly string[]).includes(row.settingKey)) {
        map.set(row.settingKey as PlatformSettingKey, row.valueJson)
      }
    }
    this.cache = { rows: map, deadline: now + this.ttlMs }
    return map
  }
}

function storedValues(
  dbRows: Map<PlatformSettingKey, string | number | boolean>,
): Record<PlatformSettingKey, string | number | boolean> {
  const values = {} as Record<PlatformSettingKey, string | number | boolean>
  for (const key of PLATFORM_SETTING_KEYS) {
    values[key] = dbRows.has(key) ? dbRows.get(key)! : platformSettingCatalogDefault(key)
  }
  return values
}

function envOverriddenKeys(): PlatformSettingKey[] {
  return PLATFORM_SETTING_KEYS.filter((key) => readEnvOverride(key) !== undefined)
}

function diffStored(
  before: Record<PlatformSettingKey, string | number | boolean>,
  after: Record<PlatformSettingKey, string | number | boolean>,
): Partial<Record<PlatformSettingKey, PlatformSettingChange>> {
  const changes: Partial<Record<PlatformSettingKey, PlatformSettingChange>> = {}
  for (const key of PLATFORM_SETTING_KEYS) {
    if (before[key] !== after[key]) {
      changes[key] = { before: before[key], after: after[key] }
    }
  }
  return changes
}

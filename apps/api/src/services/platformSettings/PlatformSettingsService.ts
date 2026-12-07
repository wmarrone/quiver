import { isDeepStrictEqual } from 'node:util'
import type { DataSource } from 'typeorm'
import type {
  BullseyeDefaultChart,
  PlatformSettingInvalidMarker,
  PlatformSettingKey,
  PlatformSettingSource,
  PlatformSettingsMetaPayload,
  PlatformSettingsPayload,
  PutPlatformSettingsRequest,
} from '@quiver/types'
import {
  PLATFORM_SETTING_BY_KEY,
  PLATFORM_SETTING_DEFINITIONS,
  PLATFORM_SETTING_KEYS,
  platformSettingCatalogDefault,
} from '@quiver/types'
import {
  readBullseyeDefaultChartOverride,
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
  readAssistantLimitEnv,
  readPlatformAssistantMcpOverride,
  readPlatformAssistantMcpWriteOverride,
  readPlatformAssistantMcpOperatorOverride,
} from '../../config/env'
import { PlatformSetting } from '../../entities/PlatformSetting'

export type SunoClientOptionsFromSettings = {
  baseUrl: string
  maxRetries: number
  maxRateLimitRetries: number
  pageDelayMs: number
}

type ScalarValue = string | number | boolean

/** Validated stored value, or the schema-failure marker. Never the raw driver cell. */
export type PlatformSettingStoredValue =
  | ScalarValue
  | BullseyeDefaultChart
  | PlatformSettingInvalidMarker

export type PlatformSettingChange = {
  before: PlatformSettingStoredValue
  after: PlatformSettingStoredValue
}

export type PlatformSettingsMutationResult = {
  /** Stored (DB or catalog-default) before/after — not the effective-value diff. */
  changes: Partial<Record<PlatformSettingKey, PlatformSettingChange>>
  /** Keys still sourced from env after the write (shadow the stored value until cleared). */
  envOverriddenKeys: PlatformSettingKey[]
}

type CacheEntry = {
  rows: Map<PlatformSettingKey, PlatformSettingStoredValue>
  deadline: number
}

const DEFAULT_TTL_MS = 60_000
const INVALID_STORED: PlatformSettingInvalidMarker = { invalid: true, reason: 'schema' }

const readWarnings = new Set<string>()

/** Test hook for the deduped invalid-value warnings (R10.7). */
export function resetPlatformSettingReadWarningsForTests(): void {
  readWarnings.clear()
}

function warnOnce(message: string): void {
  if (readWarnings.has(message)) return
  readWarnings.add(message)
  console.warn(message)
}

function isInvalidMarker(value: PlatformSettingStoredValue): value is PlatformSettingInvalidMarker {
  return typeof value === 'object' && value !== null && 'invalid' in value && value.invalid === true
}

function isJsonKey(key: PlatformSettingKey): boolean {
  return PLATFORM_SETTING_BY_KEY.get(key)?.valueKind === 'json'
}

function copyChart(chart: BullseyeDefaultChart): BullseyeDefaultChart {
  return { rings: chart.rings, breakpoints: [...chart.breakpoints] }
}

function catalogDefault(key: PlatformSettingKey): PlatformSettingStoredValue {
  const value = platformSettingCatalogDefault(key)
  if (isJsonKey(key)) return copyChart(value as BullseyeDefaultChart)
  return value as ScalarValue
}

function readEnvOverride(key: PlatformSettingKey): ScalarValue | BullseyeDefaultChart | undefined {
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
    case 'suno.visitWindowRefreshEnabled':
      return undefined
    case 'workQueue.maxConcurrentHeavy':
      return readWorkQueueMaxConcurrentHeavyOverride()
    case 'noahEs.maxConcurrentEventDrains':
      return readBoundedIntEnv('NOAH_ES_MAX_CONCURRENT_EVENT_DRAINS', 1, 16)
    case 'noahEs.eventCatchUpOrgBatch':
      return readBoundedIntEnv('NOAH_ES_EVENT_CATCH_UP_ORG_BATCH', 1, 32)
    case 'noahEs.maxConcurrentCollapses':
      return readBoundedIntEnv('NOAH_ES_MAX_CONCURRENT_COLLAPSES', 1, 4)
    case 'noahEs.eventBurstCollapseThreshold':
      return readBoundedIntEnv('NOAH_ES_EVENT_BURST_COLLAPSE_THRESHOLD', 1, 10000)
    case 'noahEs.eventDrainClaimBatch':
      return readBoundedIntEnv('NOAH_ES_EVENT_DRAIN_CLAIM_BATCH', 1, 200)
    case 'noahEs.webhookMaxPerConnectionHour':
      return readBoundedIntEnv('NOAH_ES_WEBHOOK_MAX_PER_CONNECTION_HOUR', 1, 100000)
    case 'noahEs.eventBacklogAlarmSeconds':
      return readBoundedIntEnv('NOAH_ES_EVENT_BACKLOG_ALARM_SECONDS', 60, 86400)
    case 'noahEs.subscriptionCheckIntervalMinutes':
      return readBoundedIntEnv('NOAH_ES_SUBSCRIPTION_CHECK_INTERVAL_MINUTES', 15, 1440)
    case 'bullseye.defaultChart': {
      const result = readBullseyeDefaultChartOverride()
      return result.kind === 'ok' ? copyChart(result.value) : undefined
    }
    case 'platform.assistant_mcp':
      return readPlatformAssistantMcpOverride()
    case 'platform.assistant_mcp_write':
      return readPlatformAssistantMcpWriteOverride()
    case 'platform.assistant_mcp_operator':
      return readPlatformAssistantMcpOperatorOverride()
    case 'platform.assistant_mcp_write_per_minute':
      return readNonNegativeLimitEnv('PLATFORM_ASSISTANT_MCP_WRITE_PER_MINUTE')
    case 'platform.assistant_mcp_write_per_day':
      return readNonNegativeLimitEnv('PLATFORM_ASSISTANT_MCP_WRITE_PER_DAY')
    case 'platform.assistant_mcp_deactivate_per_hour':
      return readNonNegativeLimitEnv('PLATFORM_ASSISTANT_MCP_DEACTIVATE_PER_HOUR')
    case 'platform.assistant_mcp_user_per_minute':
      return readNonNegativeLimitEnv('PLATFORM_ASSISTANT_MCP_USER_PER_MINUTE')
    case 'platform.assistant_mcp_ip_per_minute':
      return readNonNegativeLimitEnv('PLATFORM_ASSISTANT_MCP_IP_PER_MINUTE')
    case 'platform.documents_reaper_enabled': {
      const raw = process.env.DOCUMENTS_REAPER_ENABLED?.trim().toLowerCase()
      if (raw === 'true') return true
      if (raw === 'false') return false
      return undefined
    }
    case 'platform.care_visit_workspace':
    case 'platform.patient_intake_view_enabled':
      // DB-only gates (`envVar: null` in catalog; BH268P-1 / QVR-45): zero env override in any environment.
      return undefined
    default: {
      const _exhaustive: never = key
      return _exhaustive
    }
  }
}

/** `'env'` when a present env value failed its schema. Unset is not a rejection. */
function readEnvRejection(key: PlatformSettingKey): 'env' | undefined {
  if (key !== 'bullseye.defaultChart') return undefined
  const result = readBullseyeDefaultChartOverride()
  if (result.kind !== 'rejected') return undefined
  warnOnce(`BULLSEYE_DEFAULT_CHART ignored: ${result.reason}`)
  return 'env'
}

function payloadToFlat(
  payload: PlatformSettingsPayload,
): Record<PlatformSettingKey, ScalarValue | BullseyeDefaultChart> {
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
    'suno.visitWindowRefreshEnabled': payload.suno.visitWindowRefreshEnabled,
    'workQueue.maxConcurrentHeavy': payload.workQueue.maxConcurrentHeavy,
    'noahEs.maxConcurrentEventDrains': payload.noahEs.maxConcurrentEventDrains,
    'noahEs.eventCatchUpOrgBatch': payload.noahEs.eventCatchUpOrgBatch,
    'noahEs.maxConcurrentCollapses': payload.noahEs.maxConcurrentCollapses,
    'noahEs.eventBurstCollapseThreshold': payload.noahEs.eventBurstCollapseThreshold,
    'noahEs.eventDrainClaimBatch': payload.noahEs.eventDrainClaimBatch,
    'noahEs.webhookMaxPerConnectionHour': payload.noahEs.webhookMaxPerConnectionHour,
    'noahEs.eventBacklogAlarmSeconds': payload.noahEs.eventBacklogAlarmSeconds,
    'noahEs.subscriptionCheckIntervalMinutes': payload.noahEs.subscriptionCheckIntervalMinutes,
    'bullseye.defaultChart': copyChart(payload.bullseye.defaultChart),
    'platform.assistant_mcp': payload.platform.assistantMcp,
    'platform.assistant_mcp_write': payload.platform.assistantMcpWrite,
    'platform.assistant_mcp_operator': payload.platform.assistantMcpOperator,
    'platform.assistant_mcp_write_per_minute': payload.platform.assistantMcpWritePerMinute,
    'platform.assistant_mcp_write_per_day': payload.platform.assistantMcpWritePerDay,
    'platform.assistant_mcp_deactivate_per_hour': payload.platform.assistantMcpDeactivatePerHour,
    'platform.assistant_mcp_user_per_minute': payload.platform.assistantMcpUserPerMinute,
    'platform.assistant_mcp_ip_per_minute': payload.platform.assistantMcpIpPerMinute,
    'platform.documents_reaper_enabled': payload.platform.documentsReaperEnabled,
    'platform.care_visit_workspace': payload.platform.careVisitWorkspace,
    'platform.patient_intake_view_enabled': payload.platform.patientIntakeViewEnabled,
  }
}

/** Settings UI keeps a non-negative integer. A negative env is not an override here. */
function readNonNegativeLimitEnv(name: string): number | undefined {
  const value = readAssistantLimitEnv(name)
  if (typeof value !== 'number' || value < 0) return undefined
  return value
}

function flatToPayload(
  values: Record<PlatformSettingKey, ScalarValue | BullseyeDefaultChart>,
): PlatformSettingsPayload {
  const chart = values['bullseye.defaultChart'] as BullseyeDefaultChart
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
      visitWindowRefreshEnabled: values['suno.visitWindowRefreshEnabled'] === true,
    },
    workQueue: {
      maxConcurrentHeavy: Number(values['workQueue.maxConcurrentHeavy']),
    },
    noahEs: {
      maxConcurrentEventDrains: Number(values['noahEs.maxConcurrentEventDrains']),
      eventCatchUpOrgBatch: Number(values['noahEs.eventCatchUpOrgBatch']),
      maxConcurrentCollapses: Number(values['noahEs.maxConcurrentCollapses']),
      eventBurstCollapseThreshold: Number(values['noahEs.eventBurstCollapseThreshold']),
      eventDrainClaimBatch: Number(values['noahEs.eventDrainClaimBatch']),
      webhookMaxPerConnectionHour: Number(values['noahEs.webhookMaxPerConnectionHour']),
      eventBacklogAlarmSeconds: Number(values['noahEs.eventBacklogAlarmSeconds']),
      subscriptionCheckIntervalMinutes: Number(values['noahEs.subscriptionCheckIntervalMinutes']),
    },
    bullseye: {
      defaultChart: copyChart(chart),
    },
    platform: {
      assistantMcp: values['platform.assistant_mcp'] === true,
      assistantMcpWrite: values['platform.assistant_mcp_write'] === true,
      assistantMcpOperator: values['platform.assistant_mcp_operator'] === true,
      assistantMcpWritePerMinute: Number(values['platform.assistant_mcp_write_per_minute']),
      assistantMcpWritePerDay: Number(values['platform.assistant_mcp_write_per_day']),
      assistantMcpDeactivatePerHour: Number(values['platform.assistant_mcp_deactivate_per_hour']),
      assistantMcpUserPerMinute: Number(values['platform.assistant_mcp_user_per_minute']),
      assistantMcpIpPerMinute: Number(values['platform.assistant_mcp_ip_per_minute']),
      documentsReaperEnabled: values['platform.documents_reaper_enabled'] === true,
      careVisitWorkspace: values['platform.care_visit_workspace'] === true,
      patientIntakeViewEnabled: values['platform.patient_intake_view_enabled'] === true,
    },
  }
}

/**
 * Uncached, fail-closed DB-only boolean lookup (Bob Nit 2).
 * Never reads environment variables; returns `false` on missing row,
 * non-boolean stored JSON, or DB read error.
 */
export async function readDbOnlyBooleanSetting(
  dataSource: DataSource,
  settingKey: PlatformSettingKey,
): Promise<boolean> {
  try {
    const repo = dataSource.getRepository(PlatformSetting)
    if (repo == null || typeof repo.findOne !== 'function') return false
    const row = await repo.findOne({ where: { settingKey } })
    return row != null && typeof row.valueJson === 'boolean' ? row.valueJson : false
  } catch {
    return false
  }
}

/**
 * Resolves global operational tunables: valid env override > valid DB row > catalog default.
 * Invalid json content falls back. A thrown DB or connection error propagates.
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

  /**
   * Assistant flag. Env wins, then a direct row read. The 60s cache is not used,
   * so a stored flip applies on the next call.
   */
  async getAssistantMcp(): Promise<boolean> {
    const env = readPlatformAssistantMcpOverride()
    if (env !== undefined) return env
    const row = await this.dataSource.getRepository(PlatformSetting).findOne({
      where: { settingKey: 'platform.assistant_mcp' },
    })
    if (row != null && typeof row.valueJson === 'boolean') return row.valueJson
    return false
  }

  /**
   * Write kill switch. Env wins, then a direct row read. The 60s cache is not
   * used, so turning it off applies on the next call. A thrown read is off.
   */
  async getDocumentsReaperEnabled(): Promise<boolean> {
    try {
      const env = readEnvOverride('platform.documents_reaper_enabled')
      if (typeof env === 'boolean') return env
      const row = await this.dataSource.getRepository(PlatformSetting).findOne({
        where: { settingKey: 'platform.documents_reaper_enabled' },
      })
      if (row != null && typeof row.valueJson === 'boolean') return row.valueJson
      return true
    } catch {
      return false
    }
  }

  async getAssistantMcpWrite(): Promise<boolean> {
    try {
      const env = readPlatformAssistantMcpWriteOverride()
      if (env !== undefined) return env
      const row = await this.dataSource.getRepository(PlatformSetting).findOne({
        where: { settingKey: 'platform.assistant_mcp_write' },
      })
      if (row != null && typeof row.valueJson === 'boolean') return row.valueJson
      return false
    } catch {
      return false
    }
  }

  /**
   * Operator assistant kill switch. Env wins, then a direct uncached row read.
   * A thrown read fails closed (`false`).
   */
  async getAssistantMcpOperator(): Promise<boolean> {
    try {
      const env = readPlatformAssistantMcpOperatorOverride()
      if (env !== undefined) return env
      const row = await this.dataSource.getRepository(PlatformSetting).findOne({
        where: { settingKey: 'platform.assistant_mcp_operator' },
      })
      if (row != null && typeof row.valueJson === 'boolean') return row.valueJson
      return false
    } catch {
      return false
    }
  }

  /**
   * Patient intake viewer kill switch (QVR-45 / BH45P-2, unified DB-only shape
   * with QVR-268). Never reads an environment variable; uncached direct DB read;
   * defaults to `false` and fails closed (`false`) if the DB read throws or the
   * stored value is not a boolean.
   */
  async getPatientIntakeViewEnabled(): Promise<boolean> {
    return this.getDbOnlyBooleanSetting('platform.patient_intake_view_enabled')
  }

  /** Care visit workspace kill switch (QVR-268), sharing the DB-only fail-closed helper. */
  async getCareVisitWorkspaceEnabled(): Promise<boolean> {
    return this.getDbOnlyBooleanSetting('platform.care_visit_workspace')
  }

  private getDbOnlyBooleanSetting(settingKey: PlatformSettingKey): Promise<boolean> {
    return readDbOnlyBooleanSetting(this.dataSource, settingKey)
  }

  /** Uncached. 0 means no limit. A negative, fractional, or non-numeric value is `'invalid'`. */
  async getAssistantMcpWritePerMinute(): Promise<number | 'invalid'> {
    return this.readLimitSetting(
      'platform.assistant_mcp_write_per_minute',
      'PLATFORM_ASSISTANT_MCP_WRITE_PER_MINUTE',
    )
  }

  async getAssistantMcpWritePerDay(): Promise<number | 'invalid'> {
    return this.readLimitSetting(
      'platform.assistant_mcp_write_per_day',
      'PLATFORM_ASSISTANT_MCP_WRITE_PER_DAY',
    )
  }

  async getAssistantMcpDeactivatePerHour(): Promise<number | 'invalid'> {
    return this.readLimitSetting(
      'platform.assistant_mcp_deactivate_per_hour',
      'PLATFORM_ASSISTANT_MCP_DEACTIVATE_PER_HOUR',
    )
  }

  async getAssistantMcpUserPerMinute(): Promise<number | 'invalid'> {
    return this.readLimitSetting(
      'platform.assistant_mcp_user_per_minute',
      'PLATFORM_ASSISTANT_MCP_USER_PER_MINUTE',
    )
  }

  async getAssistantMcpIpPerMinute(): Promise<number | 'invalid'> {
    return this.readLimitSetting(
      'platform.assistant_mcp_ip_per_minute',
      'PLATFORM_ASSISTANT_MCP_IP_PER_MINUTE',
    )
  }

  private async readLimitSetting(
    key: PlatformSettingKey,
    envName: string,
  ): Promise<number | 'invalid'> {
    const env = readAssistantLimitEnv(envName)
    if (env === 'invalid') return 'invalid'
    if (typeof env === 'number') return env
    try {
      const row = await this.dataSource.getRepository(PlatformSetting).findOne({
        where: { settingKey: key },
      })
      if (row == null) return Number(catalogDefault(key))
      if (typeof row.valueJson === 'number' && Number.isInteger(row.valueJson)) return row.valueJson
      return 'invalid'
    } catch {
      return 'invalid'
    }
  }

  async getEffective(): Promise<PlatformSettingsMetaPayload> {
    const dbRows = await this.loadDbRows()
    const values = {} as Record<PlatformSettingKey, ScalarValue | BullseyeDefaultChart>
    const sources = {} as Record<PlatformSettingKey, PlatformSettingSource>
    const rejectedSources: PlatformSettingsMetaPayload['rejectedSources'] = {}

    for (const key of PLATFORM_SETTING_KEYS) {
      const rejected: ('database' | 'env')[] = []
      const dbCell = dbRows.get(key)
      const dbInvalid = dbCell != null && isInvalidMarker(dbCell)
      if (dbInvalid) {
        rejected.push('database')
        warnOnce(`${key} ignored: schema`)
      }
      const envRejected = readEnvRejection(key)
      if (envRejected != null) rejected.push(envRejected)
      if (rejected.length > 0) rejectedSources[key] = rejected

      const envVal = readEnvOverride(key)
      if (envVal !== undefined) {
        values[key] = envVal
        sources[key] = 'env'
        continue
      }
      if (dbCell != null && !isInvalidMarker(dbCell)) {
        values[key] = isJsonKey(key) ? copyChart(dbCell as BullseyeDefaultChart) : dbCell
        sources[key] = 'database'
        continue
      }
      values[key] = catalogDefault(key) as ScalarValue | BullseyeDefaultChart
      sources[key] = 'default'
    }

    return { ...flatToPayload(values), sources, rejectedSources }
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

  async getNoahEs() {
    const effective = await this.getEffective()
    return effective.noahEs
  }

  async getNoahEsEventCatchUpOrgBatch(): Promise<number> {
    return (await this.getNoahEs()).eventCatchUpOrgBatch
  }

  async getNoahEsSubscriptionCheckIntervalMinutes(): Promise<number> {
    return (await this.getNoahEs()).subscriptionCheckIntervalMinutes
  }

  async getNoahEsEventBacklogAlarmSeconds(): Promise<number> {
    return (await this.getNoahEs()).eventBacklogAlarmSeconds
  }

  async getFileFeedMissingTypeGraceHours(): Promise<number> {
    const effective = await this.getEffective()
    return effective.suno.fileFeedMissingTypeGraceHours
  }

  /**
   * Uncached operator kill switch for the 5-minute visit-window refresh (and Wave 1
   * QVR-221 visit-day intake pull). No env override; missing or non-boolean DB values
   * fall back to catalog default (`true`). DB read errors propagate so the tick fails closed.
   */
  async getVisitWindowRefreshEnabled(): Promise<boolean> {
    const row = await this.dataSource.getRepository(PlatformSetting).findOne({
      where: { settingKey: 'suno.visitWindowRefreshEnabled' },
    })
    if (row == null) return true
    if (typeof row.valueJson === 'boolean') return row.valueJson
    warnOnce('suno.visitWindowRefreshEnabled ignored: schema')
    return true
  }

  /** Platform default chart. No second parse — `getEffective` already validated it. */
  async getBullseyeDefaultChart(): Promise<BullseyeDefaultChart> {
    const effective = await this.getEffective()
    return effective.bullseye.defaultChart
  }

  /**
   * Replace every catalog key in the DB. Returns the stored before/after diff for
   * audit (env-shadowed writes still appear) plus keys still overridden by env.
   * Reads under a pessimistic write lock inside the transaction so omitting optional
   * DB-only switches (`careVisitWorkspace`, `patientIntakeViewEnabled`) atomically
   * preserves their live DB rows against concurrent writers.
   */
  async replaceAll(payload: PutPlatformSettingsRequest): Promise<PlatformSettingsMutationResult> {
    let beforeStored!: Record<PlatformSettingKey, PlatformSettingStoredValue>
    let afterStored!: Record<PlatformSettingKey, PlatformSettingStoredValue>

    await this.dataSource.transaction(async (em) => {
      const dbRows = parseDbRows(
        await em.getRepository(PlatformSetting).find({ lock: { mode: 'pessimistic_write' } }),
      )
      beforeStored = storedValues(dbRows)
      const explicitCareWorkspace = payload.platform.careVisitWorkspace
      const explicitIntakeView = payload.platform.patientIntakeViewEnabled
      const preservedCareWorkspace = dbRows.get('platform.care_visit_workspace')
      const preservedIntakeView = dbRows.get('platform.patient_intake_view_enabled')

      const preservedKeys: PlatformSettingKey[] = []
      if (explicitCareWorkspace === undefined) preservedKeys.push('platform.care_visit_workspace')
      if (explicitIntakeView === undefined) {
        preservedKeys.push('platform.patient_intake_view_enabled')
      }

      const flat = payloadToFlat({
        ...payload,
        platform: {
          ...payload.platform,
          careVisitWorkspace: explicitCareWorkspace ?? preservedCareWorkspace === true,
          patientIntakeViewEnabled: explicitIntakeView ?? preservedIntakeView === true,
        },
      })

      if (preservedKeys.length > 0) {
        const preservedSet = new Set<PlatformSettingKey>(preservedKeys)
        const del = em.createQueryBuilder().delete().from(PlatformSetting)
        if (preservedKeys.length === 1) {
          del.where('setting_key != :preservedKey', { preservedKey: preservedKeys[0] })
        } else {
          del.where('setting_key NOT IN (:...preservedKeys)', { preservedKeys })
        }
        await del.execute()

        await em.getRepository(PlatformSetting).insert(
          PLATFORM_SETTING_DEFINITIONS.filter((def) => !preservedSet.has(def.key)).map((def) => ({
            settingKey: def.key,
            valueJson: flat[def.key],
          })),
        )
        const nextStored: Record<PlatformSettingKey, PlatformSettingStoredValue> = { ...flat }
        for (const key of preservedKeys) {
          nextStored[key] = beforeStored[key]
        }
        afterStored = nextStored
      } else {
        await em.createQueryBuilder().delete().from(PlatformSetting).execute()
        await em.getRepository(PlatformSetting).insert(
          PLATFORM_SETTING_DEFINITIONS.map((def) => ({
            settingKey: def.key,
            valueJson: flat[def.key],
          })),
        )
        afterStored = flat
      }
    })

    this.clearCache()
    return {
      changes: diffStored(beforeStored, afterStored),
      envOverriddenKeys: envOverriddenKeys(),
    }
  }

  async clearAll(): Promise<PlatformSettingsMutationResult> {
    let beforeStored!: Record<PlatformSettingKey, PlatformSettingStoredValue>
    let afterStored!: Record<PlatformSettingKey, PlatformSettingStoredValue>

    await this.dataSource.transaction(async (em) => {
      const dbRows = parseDbRows(
        await em.getRepository(PlatformSetting).find({ lock: { mode: 'pessimistic_write' } }),
      )
      beforeStored = storedValues(dbRows)
      await em
        .createQueryBuilder()
        .delete()
        .from(PlatformSetting)
        .where('setting_key != :preservedKey', {
          preservedKey: 'platform.care_visit_workspace',
        })
        .execute()

      const preservedRows = new Map<PlatformSettingKey, PlatformSettingStoredValue>()
      const preservedCareWorkspace = dbRows.get('platform.care_visit_workspace')
      if (preservedCareWorkspace !== undefined) {
        preservedRows.set('platform.care_visit_workspace', preservedCareWorkspace)
      }
      afterStored = storedValues(preservedRows)
    })

    this.clearCache()
    return {
      changes: diffStored(beforeStored, afterStored),
      envOverriddenKeys: envOverriddenKeys(),
    }
  }

  private async loadDbRows(): Promise<Map<PlatformSettingKey, PlatformSettingStoredValue>> {
    const now = Date.now()
    if (this.cache != null && now < this.cache.deadline) {
      return this.cache.rows
    }
    const map = parseDbRows(await this.dataSource.getRepository(PlatformSetting).find())
    this.cache = { rows: map, deadline: now + this.ttlMs }
    return map
  }
}

function parseDbRows(
  rows: readonly Pick<PlatformSetting, 'settingKey' | 'valueJson'>[],
): Map<PlatformSettingKey, PlatformSettingStoredValue> {
  const map = new Map<PlatformSettingKey, PlatformSettingStoredValue>()
  for (const row of rows) {
    if (!(PLATFORM_SETTING_KEYS as readonly string[]).includes(row.settingKey)) continue
    const key = row.settingKey as PlatformSettingKey
    const def = PLATFORM_SETTING_BY_KEY.get(key)
    if (def == null) continue
    if (def.valueKind === 'json') {
      const parsed = def.schema.safeParse(row.valueJson)
      map.set(key, parsed.success ? copyChart(parsed.data) : INVALID_STORED)
      continue
    }
    if (def.valueKind === 'boolean') {
      map.set(key, typeof row.valueJson === 'boolean' ? row.valueJson : INVALID_STORED)
      continue
    }
    map.set(key, row.valueJson as ScalarValue)
  }
  return map
}

function readBoundedIntEnv(name: string, min: number, max: number): number | undefined {
  const raw = process.env[name]
  if (raw == null || raw.length === 0) return undefined
  const n = parseInt(raw, 10)
  return Number.isFinite(n) && n >= min && n <= max ? n : undefined
}

function storedValues(
  dbRows: Map<PlatformSettingKey, PlatformSettingStoredValue>,
): Record<PlatformSettingKey, PlatformSettingStoredValue> {
  const values = {} as Record<PlatformSettingKey, PlatformSettingStoredValue>
  for (const key of PLATFORM_SETTING_KEYS) {
    values[key] = dbRows.has(key) ? dbRows.get(key)! : catalogDefault(key)
  }
  return values
}

function envOverriddenKeys(): PlatformSettingKey[] {
  return PLATFORM_SETTING_KEYS.filter((key) => readEnvOverride(key) !== undefined)
}

function diffStored(
  before: Record<PlatformSettingKey, PlatformSettingStoredValue>,
  after: Record<PlatformSettingKey, PlatformSettingStoredValue>,
): Partial<Record<PlatformSettingKey, PlatformSettingChange>> {
  const changes: Partial<Record<PlatformSettingKey, PlatformSettingChange>> = {}
  for (const key of PLATFORM_SETTING_KEYS) {
    const changed = isJsonKey(key)
      ? !isDeepStrictEqual(before[key], after[key])
      : before[key] !== after[key]
    if (changed) {
      changes[key] = { before: before[key], after: after[key] }
    }
  }
  return changes
}

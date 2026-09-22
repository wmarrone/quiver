/**
 * Catalog of non-secret global operational tunables stored in `platform_setting`.
 *
 * **Storage boundary:** this catalog admits only non-secret scalars (string | number |
 * boolean). A secret-bearing key is not expressible without widening this type —
 * do that deliberately, and prefer a Secrets Manager pointer rather than putting
 * ciphertext or plaintext secrets in `value_json`. See docs/secrets-and-encryption.md
 * and docs/identity-and-auth-architecture.md §10.5.
 */

export type PlatformSettingValueKind = 'string' | 'number' | 'boolean'

export type PlatformSettingDefinition = {
  readonly key: string
  /** Nested group used in the operator payload (e.g. `suno`). */
  readonly group: string
  /** Field name within the group (e.g. `apiBaseUrl`). */
  readonly field: string
  readonly label: string
  readonly helpText: string
  readonly valueKind: PlatformSettingValueKind
  /** Catalog default — must match the `env.ts` fallback for the same tunable. */
  readonly defaultValue: string | number | boolean
  /** Environment variable that wins over the DB when explicitly set. */
  readonly envVar: string
}

/**
 * v1 keys. Defaults must stay in lockstep with `apps/api/src/config/env.ts`
 * (`getSunoApiBaseUrl`, `getSunoAppBaseUrl`, `getSunoApiPageDelayMs`, `getSunoApiMaxRetries`,
 * `getSunoApiRateLimitMaxRetries`).
 */
export const PLATFORM_SETTING_DEFINITIONS = [
  {
    key: 'suno.apiBaseUrl',
    group: 'suno',
    field: 'apiBaseUrl',
    label: 'Suno API base URL',
    helpText:
      'Partner API origin with no trailing slash. Used by CDR harvest and Test connection.',
    valueKind: 'string',
    defaultValue: 'https://prod.suno.tech',
    envVar: 'SUNO_API_BASE_URL',
  },
  {
    key: 'suno.appBaseUrl',
    group: 'suno',
    field: 'appBaseUrl',
    label: 'Suno app base URL',
    helpText:
      'Web app origin with no trailing slash. Used to build patient and appointment deep links.',
    valueKind: 'string',
    defaultValue: 'https://app.suno.tech',
    envVar: 'SUNO_APP_BASE_URL',
  },
  {
    key: 'suno.pageDelayMs',
    group: 'suno',
    field: 'pageDelayMs',
    label: 'Page delay (ms)',
    helpText: 'Pause between successful Suno list pages during harvest.',
    valueKind: 'number',
    defaultValue: 1000,
    envVar: 'SUNO_API_PAGE_DELAY_MS',
  },
  {
    key: 'suno.maxRetries',
    group: 'suno',
    field: 'maxRetries',
    label: 'Max retries',
    helpText: 'Max retries per request for 5xx / network errors.',
    valueKind: 'number',
    defaultValue: 5,
    envVar: 'SUNO_API_MAX_RETRIES',
  },
  {
    key: 'suno.rateLimitMaxRetries',
    group: 'suno',
    field: 'rateLimitMaxRetries',
    label: 'Rate-limit max retries',
    helpText: 'Max retries when Suno returns 429 (honors Retry-After).',
    valueKind: 'number',
    defaultValue: 12,
    envVar: 'SUNO_API_RATE_LIMIT_MAX_RETRIES',
  },
  {
    key: 'suno.autoSyncIntervalMinutes',
    group: 'suno',
    field: 'autoSyncIntervalMinutes',
    label: 'Auto-sync interval (minutes)',
    helpText:
      'Default interval between scheduled incremental harvests for orgs that enable auto-sync. Cannot be faster than the 30-minute EventBridge Scheduler tick. Orgs may override per connection with the same 30-minute floor.',
    valueKind: 'number',
    defaultValue: 240,
    envVar: 'SUNO_AUTO_SYNC_INTERVAL_MINUTES',
  },
  {
    key: 'suno.scheduledHarvestMaxConcurrent',
    group: 'suno',
    field: 'scheduledHarvestMaxConcurrent',
    label: 'Scheduled harvest concurrency',
    helpText:
      'Max concurrent scheduled (and later Fargate CSV) harvests across practices. Protects the Aurora writer shared with live traffic; not a Suno rate limit.',
    valueKind: 'number',
    defaultValue: 2,
    envVar: 'SUNO_SCHEDULED_HARVEST_MAX_CONCURRENT',
  },
  {
    key: 'suno.scheduledHarvestMaxConcurrentHeavy',
    group: 'suno',
    field: 'scheduledHarvestMaxConcurrentHeavy',
    label: 'Scheduled harvest heavy concurrency',
    helpText:
      'Max concurrent full / first-load harvests. Must be at most the scheduled harvest concurrency. A live full walk does not block incrementals.',
    valueKind: 'number',
    defaultValue: 1,
    envVar: 'SUNO_SCHEDULED_HARVEST_MAX_CONCURRENT_HEAVY',
  },
  {
    key: 'suno.fileFeedMissingTypeGraceHours',
    group: 'suno',
    field: 'fileFeedMissingTypeGraceHours',
    label: 'File-feed missing-type grace (hours)',
    helpText:
      'Hours after the expected 02:00 UTC nightly job before a missing report type is a warning. A header-only file counts as present; a missing kind after grace is still a warning.',
    valueKind: 'number',
    defaultValue: 6,
    envVar: 'SUNO_FILE_FEED_MISSING_TYPE_GRACE_HOURS',
  },
  {
    key: 'workQueue.maxConcurrentHeavy',
    group: 'workQueue',
    field: 'maxConcurrentHeavy',
    label: 'Background work heavy concurrency',
    helpText:
      'Max concurrent heavy background jobs (planner precompute and visit-date recompute). Does not change scheduled harvest caps. A busy practice waits for the next queue wake.',
    valueKind: 'number',
    defaultValue: 1,
    envVar: 'WORK_QUEUE_MAX_CONCURRENT_HEAVY',
  },
] as const satisfies readonly PlatformSettingDefinition[]

export const PLATFORM_SETTING_KEYS = [
  'suno.apiBaseUrl',
  'suno.appBaseUrl',
  'suno.pageDelayMs',
  'suno.maxRetries',
  'suno.rateLimitMaxRetries',
  'suno.autoSyncIntervalMinutes',
  'suno.scheduledHarvestMaxConcurrent',
  'suno.scheduledHarvestMaxConcurrentHeavy',
  'suno.fileFeedMissingTypeGraceHours',
  'workQueue.maxConcurrentHeavy',
] as const

export type PlatformSettingKey = (typeof PLATFORM_SETTING_KEYS)[number]

export const PLATFORM_SETTING_BY_KEY: ReadonlyMap<string, PlatformSettingDefinition> = new Map(
  PLATFORM_SETTING_DEFINITIONS.map((d) => [d.key, d]),
)

export function isPlatformSettingKey(value: string): value is PlatformSettingKey {
  return PLATFORM_SETTING_BY_KEY.has(value)
}

export function platformSettingCatalogDefault(
  key: PlatformSettingKey,
): string | number | boolean {
  return PLATFORM_SETTING_BY_KEY.get(key)!.defaultValue
}

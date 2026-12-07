import type { ZodType } from 'zod'
import {
  bullseyeDefaultChartSchema,
  BULLSEYE_FALLBACK_CHART,
  type BullseyeDefaultChart,
} from './bullseye/defaultChart.js'

/**
 * Catalog of non-secret global operational tunables stored in `platform_setting`.
 *
 * **Storage boundary:** scalar keys are `string | number | boolean`. Json keys are
 * closed, schema-validated, non-secret structures: strict objects of numbers,
 * booleans, or enums. Credentials, tokens, and URLs that carry secrets are never
 * json settings. See docs/secrets-and-encryption.md and
 * docs/identity-and-auth-architecture.md §10.5.
 */

export type PlatformSettingValueKind = 'string' | 'number' | 'boolean' | 'json'

type PlatformSettingDefinitionBase = {
  readonly key: string
  /** Nested group used in the operator payload (e.g. `suno`). */
  readonly group: string
  /** Field name within the group (e.g. `apiBaseUrl`). */
  readonly field: string
  readonly label: string
  readonly helpText: string
  /** Environment variable that wins over the DB when explicitly set and valid, or `null` for DB-only keys that ignore the environment. */
  readonly envVar: string | null
}

export type PlatformSettingScalarDefinition = PlatformSettingDefinitionBase & {
  readonly valueKind: 'string' | 'number' | 'boolean'
  /** Catalog default — must match the `env.ts` fallback for the same tunable. */
  readonly defaultValue: string | number | boolean
}

export type PlatformSettingJsonDefinition<T> = PlatformSettingDefinitionBase & {
  readonly valueKind: 'json'
  readonly schema: ZodType<T>
  readonly defaultValue: T
}

export type PlatformSettingDefinition =
  | PlatformSettingScalarDefinition
  | PlatformSettingJsonDefinition<BullseyeDefaultChart>

export type PlatformSettingInvalidMarker = { readonly invalid: true; readonly reason: 'schema' }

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
    helpText: 'Partner API origin with no trailing slash. Used by CDR harvest and Test connection.',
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
    key: 'suno.visitWindowRefreshEnabled',
    group: 'suno',
    field: 'visitWindowRefreshEnabled',
    label: 'Visit-window refresh',
    helpText:
      'When on, practices with a visit starting in the next 2 hours, or that ended in the last 2 hours, get a Suno refresh every 5 minutes, plus a 6:00 AM Central catch-up on weekdays. This also covers the visit-day intake pull. Turning it off stops new refreshes from the next 5-minute tick, with no deploy. Intake then arrives with the scheduled sync, and the 30-minute harvest keeps running. Resetting all platform settings turns it back on.',
    valueKind: 'boolean',
    defaultValue: true,
    envVar: null,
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
  {
    key: 'noahEs.maxConcurrentEventDrains',
    group: 'noahEs',
    field: 'maxConcurrentEventDrains',
    label: 'NOAH event drain concurrency',
    helpText: 'How many practices can fetch NOAH change notices at once. Not a Suno harvest cap.',
    valueKind: 'number',
    defaultValue: 2,
    envVar: 'NOAH_ES_MAX_CONCURRENT_EVENT_DRAINS',
  },
  {
    key: 'noahEs.eventCatchUpOrgBatch',
    group: 'noahEs',
    field: 'eventCatchUpOrgBatch',
    label: 'NOAH event catch-up batch',
    helpText:
      'How many practices the 30-minute catch-up walks, one after another. Separate from drain concurrency.',
    valueKind: 'number',
    defaultValue: 8,
    envVar: 'NOAH_ES_EVENT_CATCH_UP_ORG_BATCH',
  },
  {
    key: 'noahEs.maxConcurrentCollapses',
    group: 'noahEs',
    field: 'maxConcurrentCollapses',
    label: 'NOAH event collapse concurrency',
    helpText: 'How many practices can turn a burst of notices into one harvest at once.',
    valueKind: 'number',
    defaultValue: 1,
    envVar: 'NOAH_ES_MAX_CONCURRENT_COLLAPSES',
  },
  {
    key: 'noahEs.eventBurstCollapseThreshold',
    group: 'noahEs',
    field: 'eventBurstCollapseThreshold',
    label: 'NOAH event burst threshold',
    helpText: 'Pending notices above this become one harvest instead of one fetch each.',
    valueKind: 'number',
    defaultValue: 200,
    envVar: 'NOAH_ES_EVENT_BURST_COLLAPSE_THRESHOLD',
  },
  {
    key: 'noahEs.eventDrainClaimBatch',
    group: 'noahEs',
    field: 'eventDrainClaimBatch',
    label: 'NOAH event claim batch',
    helpText: 'Notices claimed together for one practice.',
    valueKind: 'number',
    defaultValue: 25,
    envVar: 'NOAH_ES_EVENT_DRAIN_CLAIM_BATCH',
  },
  {
    key: 'noahEs.webhookMaxPerConnectionHour',
    group: 'noahEs',
    field: 'webhookMaxPerConnectionHour',
    label: 'NOAH webhook ceiling per practice',
    helpText:
      'Signed deliveries accepted per practice per hour. Extra deliveries are refused so NOAH retries them.',
    valueKind: 'number',
    defaultValue: 300,
    envVar: 'NOAH_ES_WEBHOOK_MAX_PER_CONNECTION_HOUR',
  },
  {
    key: 'noahEs.eventBacklogAlarmSeconds',
    group: 'noahEs',
    field: 'eventBacklogAlarmSeconds',
    label: 'NOAH event backlog alarm (seconds)',
    helpText:
      'Alarm when the oldest waiting notice is older than this. A quiet registered practice is not an alarm.',
    valueKind: 'number',
    defaultValue: 3600,
    envVar: 'NOAH_ES_EVENT_BACKLOG_ALARM_SECONDS',
  },
  {
    key: 'noahEs.subscriptionCheckIntervalMinutes',
    group: 'noahEs',
    field: 'subscriptionCheckIntervalMinutes',
    label: 'NOAH subscription check interval (minutes)',
    helpText:
      'How often a connected practice re-reads its NOAH registration. Zero waiting notices is not health.',
    valueKind: 'number',
    defaultValue: 360,
    envVar: 'NOAH_ES_SUBSCRIPTION_CHECK_INTERVAL_MINUTES',
  },
  {
    key: 'bullseye.defaultChart',
    group: 'bullseye',
    field: 'defaultChart',
    label: 'Default chart',
    helpText:
      'Platform-wide ring count and strictly increasing dB breakpoints. Simulator session edits and operator per-compute overrides are not saved here.',
    valueKind: 'json',
    schema: bullseyeDefaultChartSchema,
    defaultValue: BULLSEYE_FALLBACK_CHART,
    envVar: 'BULLSEYE_DEFAULT_CHART',
  },
  {
    key: 'platform.assistant_mcp',
    group: 'platform',
    field: 'assistantMcp',
    label: 'Assistant MCP',
    helpText:
      'When on, a signed-in user can connect an assistant that reads practice, location, and operating-unit data. Off by default.',
    valueKind: 'boolean',
    defaultValue: false,
    envVar: 'PLATFORM_ASSISTANT_MCP',
  },
  {
    key: 'platform.assistant_mcp_write',
    group: 'platform',
    field: 'assistantMcpWrite',
    label: 'Assistant writes',
    helpText:
      'When on, a user can let an assistant make changes within their own permissions — including IWMS records, documents, customer-org users, memberships, per-person feature assignments, reporting hours, mappings, and (when Operator assistant MCP is also on) operator org, relationship, feature-access, auth-domain, and integration actions. Off by default. Turning this off turns agent writes off, unless the agent-write environment value overrides it. A write limit of 0 does not turn writes off.',
    valueKind: 'boolean',
    defaultValue: false,
    envVar: 'PLATFORM_ASSISTANT_MCP_WRITE',
  },
  {
    key: 'platform.assistant_mcp_operator',
    group: 'platform',
    field: 'assistantMcpOperator',
    label: 'Operator assistant MCP',
    helpText:
      'When on, Platform-home users (including operators) can connect an assistant and call MCP tools. Off by default, and treated as off if unreadable. Turning this off immediately refuses existing operator grants on their next call.',
    valueKind: 'boolean',
    defaultValue: false,
    envVar: 'PLATFORM_ASSISTANT_MCP_OPERATOR',
  },
  {
    key: 'platform.assistant_mcp_write_per_minute',
    group: 'platform',
    field: 'assistantMcpWritePerMinute',
    label: 'Assistant writes per minute',
    helpText:
      'How many assistant writes one user can start in a minute. 0 means no per-minute write limit. A value above 300 is treated as 300. A negative or non-numeric value refuses writes.',
    valueKind: 'number',
    defaultValue: 300,
    envVar: 'PLATFORM_ASSISTANT_MCP_WRITE_PER_MINUTE',
  },
  {
    key: 'platform.assistant_mcp_write_per_day',
    group: 'platform',
    field: 'assistantMcpWritePerDay',
    label: 'Assistant writes per day',
    helpText:
      'How many assistant writes one user can start in a day. 0 means no daily cap. A negative or non-numeric value refuses writes.',
    valueKind: 'number',
    defaultValue: 0,
    envVar: 'PLATFORM_ASSISTANT_MCP_WRITE_PER_DAY',
  },
  {
    key: 'platform.assistant_mcp_deactivate_per_hour',
    group: 'platform',
    field: 'assistantMcpDeactivatePerHour',
    label: 'Assistant confirmed changes per hour',
    helpText:
      'How many confirmed assistant changes one user can attempt in an hour. Counts IWMS deactivations and lossy confirmed changes (deactivate, remove, delete, type change, practice-group flip, home-org change, grant practice-wide, global defaults, apply template, resync, recompute, EHR link changes) one per item, and additive batch tools (bulk invite, copy user access) one per batch. A value above 60 is treated as 60. 0 means no hourly cap. A negative or non-numeric value refuses confirmed changes.',
    valueKind: 'number',
    defaultValue: 60,
    envVar: 'PLATFORM_ASSISTANT_MCP_DEACTIVATE_PER_HOUR',
  },
  {
    key: 'platform.assistant_mcp_user_per_minute',
    group: 'platform',
    field: 'assistantMcpUserPerMinute',
    label: 'Assistant calls per user per minute',
    helpText:
      'How many MCP calls one user can make in a minute. 0 means no per-user call limit. A value above 300 is treated as 300. This is the MCP call path only.',
    valueKind: 'number',
    defaultValue: 300,
    envVar: 'PLATFORM_ASSISTANT_MCP_USER_PER_MINUTE',
  },
  {
    key: 'platform.assistant_mcp_ip_per_minute',
    group: 'platform',
    field: 'assistantMcpIpPerMinute',
    label: 'Assistant calls per IP per minute',
    helpText:
      'How many MCP calls one IP address can make in a minute. 0 means no per-IP call limit. A value above 300 is treated as 300. Direct reads and other API limits stay as they are.',
    valueKind: 'number',
    defaultValue: 300,
    envVar: 'PLATFORM_ASSISTANT_MCP_IP_PER_MINUTE',
  },
  {
    key: 'platform.documents_reaper_enabled',
    group: 'platform',
    field: 'documentsReaperEnabled',
    label: 'Document reaper',
    helpText:
      'When on, the hourly job removes abandoned pending uploads and stray object versions. Turn it off to pause that job.',
    valueKind: 'boolean',
    defaultValue: true,
    envVar: 'DOCUMENTS_REAPER_ENABLED',
  },
  {
    key: 'platform.care_visit_workspace',
    group: 'platform',
    field: 'careVisitWorkspace',
    label: 'Arrow Care visit workspace',
    helpText:
      'When on, enables the Arrow Care visit workspace and non-test Care presenter screens across practices. Database-only (no environment override); off by default and treated as off if unreadable.',
    valueKind: 'boolean',
    defaultValue: false,
    envVar: null,
  },
  {
    key: 'platform.patient_intake_view_enabled',
    group: 'platform',
    field: 'patientIntakeViewEnabled',
    label: 'Patient intake view',
    helpText:
      'When on, staff with clinical review and PHI access can view imported Suno patient intake snapshots on the patient chart and the Unmatched intake tab. Off by default and treated as off if unreadable. DB-only setting (ignores environment variables). Per-practice rollout uses practice intake form assignments.',
    valueKind: 'boolean',
    defaultValue: false,
    envVar: null,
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
  'suno.visitWindowRefreshEnabled',
  'workQueue.maxConcurrentHeavy',
  'noahEs.maxConcurrentEventDrains',
  'noahEs.eventCatchUpOrgBatch',
  'noahEs.maxConcurrentCollapses',
  'noahEs.eventBurstCollapseThreshold',
  'noahEs.eventDrainClaimBatch',
  'noahEs.webhookMaxPerConnectionHour',
  'noahEs.eventBacklogAlarmSeconds',
  'noahEs.subscriptionCheckIntervalMinutes',
  'bullseye.defaultChart',
  'platform.assistant_mcp',
  'platform.assistant_mcp_write',
  'platform.assistant_mcp_operator',
  'platform.assistant_mcp_write_per_minute',
  'platform.assistant_mcp_write_per_day',
  'platform.assistant_mcp_deactivate_per_hour',
  'platform.assistant_mcp_user_per_minute',
  'platform.assistant_mcp_ip_per_minute',
  'platform.documents_reaper_enabled',
  'platform.care_visit_workspace',
  'platform.patient_intake_view_enabled',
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
): PlatformSettingDefinition['defaultValue'] {
  return PLATFORM_SETTING_BY_KEY.get(key)!.defaultValue
}

import type { AssistantConnectorKind } from './assistantGrant.js'
import type { FeatureDecision } from './featureAccessDecisions.js'

export const ASSISTANT_SCOPE_LEVELS = ['read', 'read_write'] as const
export type AssistantScopeLevel = (typeof ASSISTANT_SCOPE_LEVELS)[number]

/** Scheduled background jobs expected to record `platform_job_run` heartbeats (R4). */
export type PlatformJobDefinition = {
  readonly key: string
  readonly dirName: string
  readonly label: string
  readonly expectedIntervalMinutes: number
}

export const PLATFORM_JOB_CATALOG = [
  {
    key: 'document_reaper',
    dirName: 'document-reaper',
    label: 'Document reaper',
    expectedIntervalMinutes: 60,
  },
  {
    key: 'vcp_precompute',
    dirName: 'precompute',
    label: 'VCP precompute (nightly)',
    expectedIntervalMinutes: 1440,
  },
  {
    key: 'cdr_harvest',
    dirName: 'cdr-harvest',
    label: 'CDR harvest',
    expectedIntervalMinutes: 30,
  },
  {
    key: 'cdr_visit_window',
    dirName: 'cdr-harvest',
    label: 'CDR visit-window refresh',
    expectedIntervalMinutes: 5,
  },
  {
    key: 'work_queue',
    dirName: 'work-queue',
    label: 'Background work queue',
    expectedIntervalMinutes: 30,
  },
  {
    key: 'suno_split',
    dirName: 'suno-split',
    label: 'Suno file feed split',
    expectedIntervalMinutes: 15,
  },
  {
    key: 'sage_publish',
    dirName: 'sage-publish',
    label: 'Sage nightly publish',
    expectedIntervalMinutes: 15,
  },
  {
    key: 'marketing_grant_purge',
    dirName: 'marketing-grant-purge',
    label: 'Marketing grant purge',
    expectedIntervalMinutes: 1440,
  },
] as const satisfies readonly PlatformJobDefinition[]

export type PlatformJobKey = (typeof PLATFORM_JOB_CATALOG)[number]['key']

export const PLATFORM_JOB_KEYS = PLATFORM_JOB_CATALOG.map((j) => j.key) as readonly PlatformJobKey[]

export const PLATFORM_JOB_BY_KEY: ReadonlyMap<string, PlatformJobDefinition> = new Map(
  PLATFORM_JOB_CATALOG.map((j) => [j.key, j]),
)

/**
 * Job directories under `apps/api/src/jobs/` that are manual/one-off commands rather than
 * scheduled tasks. Unit tests fail if a new job directory is in neither catalog.
 */
export const PLATFORM_UNSCHEDULED_JOBS = [
  'cdr-billing-reprocess',
  'clinical-measures-backfill',
  'document-version-backfill',
  'noah-es-audit-replay',
] as const

export const PLATFORM_JOB_OUTCOMES = ['ok', 'partial', 'failed'] as const
export type PlatformJobOutcome = (typeof PLATFORM_JOB_OUTCOMES)[number]

/** Threshold constants shared by finding evaluation and docs (R5). */
export const PLATFORM_FINDING_THRESHOLDS = {
  JOB_OVERDUE_MULTIPLIER: 2,
  BACKGROUND_WORK_BACKLOG_MINUTES: 30,
  INBOUND_INBOX_BACKLOG_HOURS: 2,
  NOAH_ES_EVENT_BACKLOG_MINUTES: 15,
  AUTH_DOMAIN_SYNC_GRACE_MINUTES: 30,
  AUTH_DOMAIN_UNVERIFIED_STALE_DAYS: 7,
  FINANCIAL_DATA_STALE_HOURS: 48,
  INVITED_USER_STALE_DAYS: 14,
  SPIKE_MIN_HOUR_COUNT: 10,
  SPIKE_MULTIPLIER: 3,
  ACCESS_PATH_CHANGE_WINDOW_DAYS: 7,
  INBOUND_LOOKBACK_DAYS: 7,
  BACKGROUND_WORK_FAILED_LOOKBACK_HOURS: 24,
} as const

export const PLATFORM_FINDING_SEVERITIES = ['info', 'warning', 'critical'] as const
export type PlatformFindingSeverity = (typeof PLATFORM_FINDING_SEVERITIES)[number]

export const PLATFORM_FINDING_CODES = [
  'database_down',
  'job_overdue',
  'job_failed',
  'background_work_failed',
  'background_work_backlog',
  'ehr_test_failed',
  'ehr_sync_failed',
  'ehr_sync_stale',
  'inbound_drop_failed',
  'inbound_count_mismatch',
  'inbound_missing_type',
  'inbound_inbox_backlog',
  'inbound_file_import_failed',
  'sage_publish_failed',
  'noah_es_failed',
  'noah_es_event_backlog',
  'auth_domain_sync_failed',
  'auth_domain_unverified_stale',
  'financial_data_stale',
  'org_without_admin',
  'invited_user_stale',
  'clinical_support_without_ba',
  'login_failure_spike',
  'access_denied_spike',
  'assistant_denial_spike',
  'assistant_access_path_change',
] as const

export type PlatformFindingCode = (typeof PLATFORM_FINDING_CODES)[number]

export type PlatformFinding = {
  code: PlatformFindingCode
  severity: PlatformFindingSeverity
  orgSlug?: string
  subjectSlug?: string
  since: string
  count: number
  summary: string
  adminPath: string
}

export type PlatformFindingSummaryArgs = {
  count: number
  orgSlug?: string
  subjectSlug?: string
  minutes?: number
  hours?: number
  days?: number
}

export type PlatformFindingCatalogEntry = {
  readonly code: PlatformFindingCode
  readonly severity: PlatformFindingSeverity
  readonly buildSummary: (args: PlatformFindingSummaryArgs) => string
  readonly buildAdminPath: (args: { orgSlug?: string; subjectSlug?: string }) => string
}

function safeSlug(slug: string | undefined, fallback: string): string {
  if (!slug || !/^[A-Za-z0-9_-]{1,64}$/.test(slug)) return fallback
  return slug
}

export const PLATFORM_FINDING_CATALOG: Readonly<
  Record<PlatformFindingCode, PlatformFindingCatalogEntry>
> = {
  database_down: {
    code: 'database_down',
    severity: 'critical',
    buildSummary: () => 'Database connectivity probe failed.',
    buildAdminPath: () => '/admin/status',
  },
  job_overdue: {
    code: 'job_overdue',
    severity: 'warning',
    buildSummary: ({ subjectSlug, minutes }) =>
      minutes != null
        ? `Scheduled job ${safeSlug(subjectSlug, 'unknown')} has not finished in ${minutes} minutes.`
        : `Scheduled job ${safeSlug(subjectSlug, 'unknown')} has no completed heartbeat.`,
    buildAdminPath: () => '/admin/status',
  },
  job_failed: {
    code: 'job_failed',
    severity: 'critical',
    buildSummary: ({ subjectSlug }) =>
      `Scheduled job ${safeSlug(subjectSlug, 'unknown')} failed on its latest run.`,
    buildAdminPath: () => '/admin/status',
  },
  background_work_failed: {
    code: 'background_work_failed',
    severity: 'warning',
    buildSummary: ({ count }) => `${count} background work item(s) failed in the last 24 hours.`,
    buildAdminPath: () => '/admin/background-work',
  },
  background_work_backlog: {
    code: 'background_work_backlog',
    severity: 'warning',
    buildSummary: ({ count, minutes }) =>
      `${count} pending background work item(s); oldest past due by ${minutes ?? 0} minutes.`,
    buildAdminPath: () => '/admin/background-work',
  },
  ehr_test_failed: {
    code: 'ehr_test_failed',
    severity: 'warning',
    buildSummary: ({ orgSlug }) =>
      `EHR connection test failed for organization ${safeSlug(orgSlug, 'unknown')}.`,
    buildAdminPath: ({ orgSlug }) =>
      orgSlug ? `/admin/orgs/${safeSlug(orgSlug, '')}/ehr` : '/admin/orgs',
  },
  ehr_sync_failed: {
    code: 'ehr_sync_failed',
    severity: 'warning',
    buildSummary: ({ orgSlug }) =>
      `Latest EHR sync failed for organization ${safeSlug(orgSlug, 'unknown')}.`,
    buildAdminPath: ({ orgSlug }) =>
      orgSlug ? `/admin/orgs/${safeSlug(orgSlug, '')}/ehr` : '/admin/orgs',
  },
  ehr_sync_stale: {
    code: 'ehr_sync_stale',
    severity: 'warning',
    buildSummary: ({ orgSlug, minutes }) =>
      `Auto-sync is overdue for organization ${safeSlug(orgSlug, 'unknown')} (${minutes ?? 0} minutes since last sync).`,
    buildAdminPath: ({ orgSlug }) =>
      orgSlug ? `/admin/orgs/${safeSlug(orgSlug, '')}/ehr` : '/admin/orgs',
  },
  inbound_drop_failed: {
    code: 'inbound_drop_failed',
    severity: 'critical',
    buildSummary: ({ count }) => `${count} Suno inbound file drop(s) failed in the last 7 days.`,
    buildAdminPath: () => '/admin/suno-inbound',
  },
  inbound_count_mismatch: {
    code: 'inbound_count_mismatch',
    severity: 'warning',
    buildSummary: ({ count }) =>
      `${count} Suno inbound file drop(s) reported row count mismatches in the last 7 days.`,
    buildAdminPath: () => '/admin/suno-inbound',
  },
  inbound_missing_type: {
    code: 'inbound_missing_type',
    severity: 'warning',
    buildSummary: ({ count }) =>
      `${count} expected Suno inbound file type(s) are missing past the grace window.`,
    buildAdminPath: () => '/admin/suno-inbound',
  },
  inbound_inbox_backlog: {
    code: 'inbound_inbox_backlog',
    severity: 'warning',
    buildSummary: ({ count, hours }) =>
      `${count} object(s) waiting in the Suno inbound inbox; oldest is ${hours ?? 0} hours old.`,
    buildAdminPath: () => '/admin/suno-inbound',
  },
  inbound_file_import_failed: {
    code: 'inbound_file_import_failed',
    severity: 'warning',
    buildSummary: ({ orgSlug, count }) =>
      `${count} inbound file import(s) failed for organization ${safeSlug(orgSlug, 'unknown')} in the last 7 days.`,
    buildAdminPath: ({ orgSlug }) =>
      orgSlug ? `/admin/orgs/${safeSlug(orgSlug, '')}/file-pipeline` : '/admin/suno-inbound',
  },
  sage_publish_failed: {
    code: 'sage_publish_failed',
    severity: 'warning',
    buildSummary: ({ count }) =>
      `${count} Sage nightly publish run(s) failed for the latest cycle.`,
    buildAdminPath: () => '/admin/suno-inbound',
  },
  noah_es_failed: {
    code: 'noah_es_failed',
    severity: 'warning',
    buildSummary: ({ orgSlug }) =>
      `NOAH ES connection or event subscription failed for organization ${safeSlug(orgSlug, 'unknown')}.`,
    buildAdminPath: ({ orgSlug }) =>
      orgSlug ? `/admin/orgs/${safeSlug(orgSlug, '')}/noah-es` : '/admin/orgs',
  },
  noah_es_event_backlog: {
    code: 'noah_es_event_backlog',
    severity: 'warning',
    buildSummary: ({ orgSlug, count, minutes }) =>
      `${count} pending NOAH ES event(s) for organization ${safeSlug(orgSlug, 'unknown')}; oldest waiting ${minutes ?? 0} minutes.`,
    buildAdminPath: ({ orgSlug }) =>
      orgSlug ? `/admin/orgs/${safeSlug(orgSlug, '')}/noah-es` : '/admin/orgs',
  },
  auth_domain_sync_failed: {
    code: 'auth_domain_sync_failed',
    severity: 'critical',
    buildSummary: ({ subjectSlug }) =>
      `Auth domain ${safeSlug(subjectSlug, 'unknown')} failed Cognito sync or remained stuck past grace period.`,
    buildAdminPath: ({ subjectSlug }) =>
      subjectSlug ? `/admin/auth-domains/${safeSlug(subjectSlug, '')}` : '/admin/auth-domains',
  },
  auth_domain_unverified_stale: {
    code: 'auth_domain_unverified_stale',
    severity: 'info',
    buildSummary: ({ subjectSlug, days }) =>
      `Auth domain ${safeSlug(subjectSlug, 'unknown')} has remained unverified for ${days ?? 7} days.`,
    buildAdminPath: ({ subjectSlug }) =>
      subjectSlug ? `/admin/auth-domains/${safeSlug(subjectSlug, '')}` : '/admin/auth-domains',
  },
  financial_data_stale: {
    code: 'financial_data_stale',
    severity: 'warning',
    buildSummary: ({ orgSlug, hours }) =>
      `Financial data for organization ${safeSlug(orgSlug, 'unknown')} is stale (${hours ?? 48}+ hours since latest sync).`,
    buildAdminPath: ({ orgSlug }) =>
      orgSlug ? `/admin/orgs/${safeSlug(orgSlug, '')}/ehr` : '/admin/orgs',
  },
  org_without_admin: {
    code: 'org_without_admin',
    severity: 'warning',
    buildSummary: ({ orgSlug }) =>
      `Active organization ${safeSlug(orgSlug, 'unknown')} has no active administrator.`,
    buildAdminPath: ({ orgSlug }) =>
      orgSlug ? `/admin/orgs/${safeSlug(orgSlug, '')}/users` : '/admin/orgs',
  },
  invited_user_stale: {
    code: 'invited_user_stale',
    severity: 'info',
    buildSummary: ({ orgSlug, count }) =>
      `${count} invited user(s) in organization ${safeSlug(orgSlug, 'unknown')} have not signed in after 14 days.`,
    buildAdminPath: ({ orgSlug }) =>
      orgSlug ? `/admin/orgs/${safeSlug(orgSlug, '')}/users` : '/admin/orgs',
  },
  clinical_support_without_ba: {
    code: 'clinical_support_without_ba',
    severity: 'warning',
    buildSummary: ({ orgSlug, count }) =>
      `Organization ${safeSlug(orgSlug, 'unknown')} has ${count} clinical support relationship(s) without a HIPAA BA edge.`,
    buildAdminPath: ({ orgSlug }) =>
      orgSlug ? `/admin/orgs/${safeSlug(orgSlug, '')}/relationships` : '/admin/orgs',
  },
  login_failure_spike: {
    code: 'login_failure_spike',
    severity: 'warning',
    buildSummary: ({ count }) =>
      `${count} login failures in the last hour exceed the 7-day baseline.`,
    buildAdminPath: () => '/admin/status',
  },
  access_denied_spike: {
    code: 'access_denied_spike',
    severity: 'warning',
    buildSummary: ({ count }) =>
      `${count} access-denied events in the last hour exceed the 7-day baseline.`,
    buildAdminPath: () => '/admin/status',
  },
  assistant_denial_spike: {
    code: 'assistant_denial_spike',
    severity: 'warning',
    buildSummary: ({ count }) =>
      `${count} assistant write-gate denials in the last hour exceed the 7-day baseline.`,
    buildAdminPath: () => '/admin/status',
  },
  assistant_access_path_change: {
    code: 'assistant_access_path_change',
    severity: 'info',
    buildSummary: ({ count }) =>
      `${count} sign-in or data-sharing path change(s) were made via assistant in the last 7 days.`,
    buildAdminPath: () => '/admin/status',
  },
}

/** Latest heartbeat status for one scheduled job (R4, R5). */
export type PlatformJobStatus = {
  key: PlatformJobKey
  label: string
  expectedIntervalMinutes: number
  lastRunSlug: string | null
  lastStartedAt: string | null
  lastFinishedAt: string | null
  lastOutcome: PlatformJobOutcome | null
  lastCounts: Record<string, number> | null
  lastErrorCode: string | null
  overdue: boolean
}

export type PlatformStatusResponse = {
  checkedAt: string
  release: {
    version: string
    env: string
    dbOk: boolean
    latestMigration: string | null
  }
  assistant: {
    mcpEnabled: boolean
    mcpWriteEnabled: boolean
    mcpOperatorEnabled: boolean
    activeGrantsByScope: {
      read: number
      read_write: number
    }
  }
  jobs: PlatformJobStatus[]
  backgroundWork: {
    pendingCount: number
    runningCount: number
    failedLast24hCount: number
    oldestPendingAt: string | null
  }
  sunoInbound: {
    dropsLast7d: number
    failedDropsLast7d: number
    mismatchDropsLast7d: number
    missingTypeWarningsCount: number
    inboxObjectCount: number
    inboxOldestObjectAt: string | null
    latestSagePublishStatus: string | null
    latestSagePublishDate: string | null
  }
  findings: PlatformFinding[]
}

/** Single-org PHI-free operational status (R6). */
export type OperatorOrgStatusResponse = {
  checkedAt: string
  org: {
    slug: string
    name: string
    type: number
    isPracticeGroup: boolean
    isHipaaCe: boolean
    active: boolean
    deactivatedAt: string | null
  }
  ehr: {
    configured: boolean
    ehrSystem: string | null
    tokenConfigured: boolean
    tokenRotatedAt: string | null
    autoSyncEnabled: boolean
    pendingFileImportEnabled: boolean
    pendingFullResync: boolean
    lastTestStatus: string | null
    lastTestAt: string | null
    hasTestError: boolean
    lastSyncStatus: string | null
    lastSyncAt: string | null
    hasSyncError: boolean
    cursors: {
      patientsUpdatedAt: string | null
      visitsUpdatedAt: string | null
      invoicesUpdatedAt: string | null
      paymentsUpdatedAt: string | null
      appointmentsUpdatedAt: string | null
    }
    recentRuns: Array<{
      slug: string
      mode: string
      status: string
      startedAt: string
      finishedAt: string | null
      counts: Record<string, number>
      failedPatientCount: number
      errorCountsByKind: Record<string, number>
      fatal: boolean
    }>
  }
  inboundFilesLast7d: Array<{
    slug: string
    fileType: string
    status: string
    rowCount: number | null
    importedAt: string | null
    createdAt: string
  }>
  noahEs: {
    configured: boolean
    status: string | null
    eventSubscriptionState: string | null
    lastFailureCode: string | null
    pendingEventCount: number
    oldestPendingEventAt: string | null
    lastSyncAt: string | null
  }
  authDomains: Array<{
    slug: string
    domain: string
    providerType: string
    syncStatus: string
    allowJitProvisioning: boolean
    emailOtpLoginEnabled: boolean
    verifiedAt: string | null
  }>
  backgroundWork: {
    pendingCount: number
    runningCount: number
    failedLast24hCount: number
    oldestPendingAt: string | null
  }
  financialFreshness: {
    latestSyncAt: string | null
    stale: boolean
  }
  users: {
    activeCount: number
    invitedCount: number
    deactivatedCount: number
    activeAdminCount: number
  }
  featureGrantsByRole: Record<string, number>
  findings: PlatformFinding[]
}

/** R7 security-events summary and projected event list. */
export const SECURITY_EVENTS_WINDOWS = ['1h', '24h', '7d'] as const
export type SecurityEventsWindow = (typeof SECURITY_EVENTS_WINDOWS)[number]

export type SecurityEventHourlyBucket = {
  hourStart: string
  action: string
  reasonCode: string | null
  orgSlug: string | null
  gate: string | null
  count: number
}

export type SecurityEventsPhiAccessDayCount = {
  day: string
  orgSlug: string | null
  count: number
}

export type SecurityEventsSummaryResponse = {
  window: SecurityEventsWindow
  since: string
  until: string
  loginFailures: SecurityEventHourlyBucket[]
  accessDenied: SecurityEventHourlyBucket[]
  assistantDenials: SecurityEventHourlyBucket[]
  impersonationStarted: SecurityEventHourlyBucket[]
  assistantWrites: SecurityEventHourlyBucket[]
  phiAccessByOrgAndDay: SecurityEventsPhiAccessDayCount[]
}

export type SecurityEventListItem = {
  cursor: string
  action: string
  reasonCode: string | null
  actorUserSlug: string | null
  actorOrgSlug: string | null
  effectiveOrgSlug: string | null
  via: string | null
  assistantGrantSlug: string | null
  createdAt: string
}

export type SecurityEventsListResponse = {
  items: SecurityEventListItem[]
  nextCursor: string | null
}

/** Paged operator org directory (R8, plan ruling 4). */
export type OperatorOrgSummary = {
  slug: string
  name: string
  type: number
  isPracticeGroup: boolean
  isHipaaCe: boolean
  active: boolean
  deactivatedAt: string | null
  ehrSystem: string | null
  ehrPracticeId: string | null
  createdAt: string
}

export type OperatorOrgsListResponse = {
  items: OperatorOrgSummary[]
  nextCursor: string | null
}

/** Paged cross-org operator user search (R8). */
export type OperatorUserMembershipSummary = {
  orgSlug: string
  orgName: string
  orgType: number
  isPracticeGroup: boolean
  isAdmin: boolean
  isProvider: boolean
  roleLabel: string
  nonclinicalScope: 'practice' | 'units'
}

export type OperatorUserSummary = {
  slug: string
  firstName: string | null
  lastName: string | null
  email: string
  homeOrgSlug: string
  homeOrgName: string
  status: string
  memberships: OperatorUserMembershipSummary[]
}

export type OperatorUsersSearchResponse = {
  items: OperatorUserSummary[]
  nextCursor: string | null
}

/** `get_my_account` MCP tool output (R8). */
export type MyAccountResponse = {
  email: string
  displayName: string
  userSlug: string
  connectorKind: AssistantConnectorKind
  scopeLevel: AssistantScopeLevel
  grantedAt: string
  isOperator: boolean
  assistantWritesEnabled: boolean
  operatorAgentEnabled: boolean
  actingOrgSlug: string
  actingOrgSource: 'default' | 'chosen' | 'operator'
  features: Record<string, FeatureDecision>
}

/** Mapping KPI impact (R11). */
export const MAPPING_IMPACT_KINDS = [
  'adjustment_type',
  'appointment_type',
  'fee',
  'ehr_staff_provider',
] as const

export type MappingImpactKind = (typeof MAPPING_IMPACT_KINDS)[number]

export type MappingImpactNodeSummary = {
  id: string
  label: string
}

export type MappingImpactResponse = {
  kind: MappingImpactKind
  ruleIds: string[]
  datapoints: MappingImpactNodeSummary[]
  kpis: MappingImpactNodeSummary[]
}

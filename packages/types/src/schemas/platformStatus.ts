import { z } from 'zod'
import { ASSISTANT_CONNECTOR_KINDS } from '../assistantGrant.js'
import {
  ASSISTANT_SCOPE_LEVELS,
  MAPPING_IMPACT_KINDS,
  PLATFORM_FINDING_CODES,
  PLATFORM_FINDING_SEVERITIES,
  PLATFORM_JOB_KEYS,
  PLATFORM_JOB_OUTCOMES,
  SECURITY_EVENTS_WINDOWS,
} from '../platformStatus.js'
import { orgTypeField, slugField } from './_fields.js'

const isoDatetime = z.string().min(1)
const relativeAdminPath = z
  .string()
  .min(1)
  .refine((p) => p.startsWith('/admin/'), { message: 'adminPath must start with /admin/' })

export const platformFindingSchema = z
  .object({
    code: z.enum(PLATFORM_FINDING_CODES),
    severity: z.enum(PLATFORM_FINDING_SEVERITIES),
    orgSlug: slugField.optional(),
    subjectSlug: z.string().min(1).max(64).optional(),
    since: isoDatetime,
    count: z.number().int().min(0),
    summary: z.string().min(1).max(300),
    adminPath: relativeAdminPath,
  })
  .strict()

export const platformJobStatusSchema = z
  .object({
    key: z.enum(PLATFORM_JOB_KEYS),
    label: z.string().min(1),
    expectedIntervalMinutes: z.number().int().positive(),
    lastRunSlug: z.string().min(1).nullable(),
    lastStartedAt: isoDatetime.nullable(),
    lastFinishedAt: isoDatetime.nullable(),
    lastOutcome: z.enum(PLATFORM_JOB_OUTCOMES).nullable(),
    lastCounts: z.record(z.string(), z.number()).nullable(),
    lastErrorCode: z.string().min(1).max(64).nullable(),
    overdue: z.boolean(),
  })
  .strict()

export const platformStatusResponseSchema = z
  .object({
    checkedAt: isoDatetime,
    release: z
      .object({
        version: z.string().min(1),
        env: z.string().min(1),
        dbOk: z.boolean(),
        latestMigration: z.string().min(1).nullable(),
      })
      .strict(),
    assistant: z
      .object({
        mcpEnabled: z.boolean(),
        mcpWriteEnabled: z.boolean(),
        mcpOperatorEnabled: z.boolean(),
        activeGrantsByScope: z
          .object({
            read: z.number().int().min(0),
            read_write: z.number().int().min(0),
          })
          .strict(),
      })
      .strict(),
    jobs: z.array(platformJobStatusSchema),
    backgroundWork: z
      .object({
        pendingCount: z.number().int().min(0),
        runningCount: z.number().int().min(0),
        failedLast24hCount: z.number().int().min(0),
        oldestPendingAt: isoDatetime.nullable(),
      })
      .strict(),
    sunoInbound: z
      .object({
        dropsLast7d: z.number().int().min(0),
        failedDropsLast7d: z.number().int().min(0),
        mismatchDropsLast7d: z.number().int().min(0),
        missingTypeWarningsCount: z.number().int().min(0),
        inboxObjectCount: z.number().int().min(0),
        inboxOldestObjectAt: isoDatetime.nullable(),
        latestSagePublishStatus: z.string().nullable(),
        latestSagePublishDate: z.string().nullable(),
      })
      .strict(),
    findings: z.array(platformFindingSchema),
  })
  .strict()

export const operatorOrgStatusResponseSchema = z
  .object({
    checkedAt: isoDatetime,
    org: z
      .object({
        slug: slugField,
        name: z.string().min(1),
        type: orgTypeField,
        isPracticeGroup: z.boolean(),
        isHipaaCe: z.boolean(),
        active: z.boolean(),
        deactivatedAt: isoDatetime.nullable(),
      })
      .strict(),
    ehr: z
      .object({
        configured: z.boolean(),
        ehrSystem: z.string().nullable(),
        tokenConfigured: z.boolean(),
        tokenRotatedAt: isoDatetime.nullable(),
        autoSyncEnabled: z.boolean(),
        pendingFileImportEnabled: z.boolean(),
        pendingFullResync: z.boolean(),
        lastTestStatus: z.string().nullable(),
        lastTestAt: isoDatetime.nullable(),
        hasTestError: z.boolean(),
        lastSyncStatus: z.string().nullable(),
        lastSyncAt: isoDatetime.nullable(),
        hasSyncError: z.boolean(),
        cursors: z
          .object({
            patientsUpdatedAt: isoDatetime.nullable(),
            visitsUpdatedAt: isoDatetime.nullable(),
            invoicesUpdatedAt: isoDatetime.nullable(),
            paymentsUpdatedAt: isoDatetime.nullable(),
            appointmentsUpdatedAt: isoDatetime.nullable(),
          })
          .strict(),
        recentRuns: z.array(
          z
            .object({
              slug: z.string().min(1),
              mode: z.string().min(1),
              status: z.string().min(1),
              startedAt: isoDatetime,
              finishedAt: isoDatetime.nullable(),
              counts: z.record(z.string(), z.number()),
              failedPatientCount: z.number().int().min(0),
              errorCountsByKind: z.record(z.string(), z.number().int().min(0)),
              fatal: z.boolean(),
            })
            .strict(),
        ),
      })
      .strict(),
    inboundFilesLast7d: z.array(
      z
        .object({
          slug: z.string().min(1),
          fileType: z.string().min(1),
          status: z.string().min(1),
          rowCount: z.number().int().min(0).nullable(),
          importedAt: isoDatetime.nullable(),
          createdAt: isoDatetime,
        })
        .strict(),
    ),
    noahEs: z
      .object({
        configured: z.boolean(),
        status: z.string().nullable(),
        eventSubscriptionState: z.string().nullable(),
        lastFailureCode: z.string().nullable(),
        pendingEventCount: z.number().int().min(0),
        oldestPendingEventAt: isoDatetime.nullable(),
        lastSyncAt: isoDatetime.nullable(),
      })
      .strict(),
    authDomains: z.array(
      z
        .object({
          slug: z.string().min(1),
          domain: z.string().min(1),
          providerType: z.string().min(1),
          syncStatus: z.string().min(1),
          allowJitProvisioning: z.boolean(),
          emailOtpLoginEnabled: z.boolean(),
          verifiedAt: isoDatetime.nullable(),
        })
        .strict(),
    ),
    backgroundWork: z
      .object({
        pendingCount: z.number().int().min(0),
        runningCount: z.number().int().min(0),
        failedLast24hCount: z.number().int().min(0),
        oldestPendingAt: isoDatetime.nullable(),
      })
      .strict(),
    financialFreshness: z
      .object({
        latestSyncAt: isoDatetime.nullable(),
        stale: z.boolean(),
      })
      .strict(),
    users: z
      .object({
        activeCount: z.number().int().min(0),
        invitedCount: z.number().int().min(0),
        deactivatedCount: z.number().int().min(0),
        activeAdminCount: z.number().int().min(0),
      })
      .strict(),
    featureGrantsByRole: z.record(z.string(), z.number().int().min(0)),
    findings: z.array(platformFindingSchema),
  })
  .strict()

export const securityEventsSummaryQuerySchema = z.object({
  window: z.enum(SECURITY_EVENTS_WINDOWS).default('24h'),
})

export const securityEventHourlyBucketSchema = z
  .object({
    hourStart: isoDatetime,
    action: z.string().min(1),
    reasonCode: z.string().nullable(),
    orgSlug: z.string().nullable(),
    gate: z.string().nullable(),
    count: z.number().int().min(0),
  })
  .strict()

export const securityEventsPhiAccessDayCountSchema = z
  .object({
    day: z.string().min(1),
    orgSlug: z.string().nullable(),
    count: z.number().int().min(0),
  })
  .strict()

export const securityEventsSummaryResponseSchema = z
  .object({
    window: z.enum(SECURITY_EVENTS_WINDOWS),
    since: isoDatetime,
    until: isoDatetime,
    loginFailures: z.array(securityEventHourlyBucketSchema),
    accessDenied: z.array(securityEventHourlyBucketSchema),
    assistantDenials: z.array(securityEventHourlyBucketSchema),
    impersonationStarted: z.array(securityEventHourlyBucketSchema),
    assistantWrites: z.array(securityEventHourlyBucketSchema),
    phiAccessByOrgAndDay: z.array(securityEventsPhiAccessDayCountSchema),
  })
  .strict()

export const securityEventsListQuerySchema = z.object({
  action: z.string().trim().min(1).max(64).optional(),
  orgSlug: slugField.optional(),
  actorUserSlug: slugField.optional(),
  via: z.string().trim().min(1).max(64).optional(),
  from: isoDatetime.optional(),
  to: isoDatetime.optional(),
  cursor: z.string().trim().min(1).max(64).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
})

export const securityEventListItemSchema = z
  .object({
    cursor: z.string().min(1),
    action: z.string().min(1),
    reasonCode: z.string().nullable(),
    actorUserSlug: z.string().nullable(),
    actorOrgSlug: z.string().nullable(),
    effectiveOrgSlug: z.string().nullable(),
    via: z.string().nullable(),
    assistantGrantSlug: z.string().nullable(),
    createdAt: isoDatetime,
  })
  .strict()

export const securityEventsListResponseSchema = z
  .object({
    items: z.array(securityEventListItemSchema),
    nextCursor: z.string().min(1).nullable(),
  })
  .strict()

const optionalQueryBoolean = z.preprocess((v) => {
  if (v === undefined || v === null || v === '') return undefined
  if (typeof v === 'boolean') return v
  const s = String(v).trim().toLowerCase()
  if (s === 'true' || s === '1') return true
  if (s === 'false' || s === '0') return false
  return v
}, z.boolean().optional())

export const operatorOrgsListQuerySchema = z.object({
  type: z.preprocess(
    (v) => (v === undefined || v === null || v === '' ? undefined : Number(v)),
    orgTypeField.optional(),
  ),
  active: optionalQueryBoolean,
  isPracticeGroup: optionalQueryBoolean,
  q: z.string().trim().max(120).optional(),
  cursor: z.string().trim().min(1).max(64).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
})

export const operatorOrgSummarySchema = z
  .object({
    slug: slugField,
    name: z.string().min(1),
    type: orgTypeField,
    isPracticeGroup: z.boolean(),
    isHipaaCe: z.boolean(),
    active: z.boolean(),
    deactivatedAt: isoDatetime.nullable(),
    ehrSystem: z.string().nullable(),
    ehrPracticeId: z.string().nullable(),
    createdAt: isoDatetime,
  })
  .strict()

export const operatorOrgsListResponseSchema = z
  .object({
    items: z.array(operatorOrgSummarySchema),
    nextCursor: z.string().min(1).nullable(),
  })
  .strict()

export const operatorUsersSearchQuerySchema = z.object({
  q: z.string().trim().min(3, 'q must be at least 3 characters').max(120),
  cursor: z.string().trim().min(1).max(64).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
})

export const operatorUserMembershipSummarySchema = z
  .object({
    orgSlug: slugField,
    orgName: z.string().min(1),
    orgType: orgTypeField,
    isPracticeGroup: z.boolean(),
    isAdmin: z.boolean(),
    isProvider: z.boolean(),
    roleLabel: z.string().min(1),
    nonclinicalScope: z.enum(['practice', 'units']),
  })
  .strict()

export const operatorUserSummarySchema = z
  .object({
    slug: slugField,
    firstName: z.string().nullable(),
    lastName: z.string().nullable(),
    email: z.string().min(1),
    homeOrgSlug: slugField,
    homeOrgName: z.string().min(1),
    status: z.string().min(1),
    memberships: z.array(operatorUserMembershipSummarySchema),
  })
  .strict()

export const operatorUsersSearchResponseSchema = z
  .object({
    items: z.array(operatorUserSummarySchema),
    nextCursor: z.string().min(1).nullable(),
  })
  .strict()

export const mappingImpactQuerySchema = z.object({
  kind: z.enum(MAPPING_IMPACT_KINDS),
})

export const mappingImpactNodeSummarySchema = z
  .object({
    id: z.string().min(1),
    label: z.string().min(1),
  })
  .strict()

export const mappingImpactResponseSchema = z
  .object({
    kind: z.enum(MAPPING_IMPACT_KINDS),
    ruleIds: z.array(z.string().min(1)),
    datapoints: z.array(mappingImpactNodeSummarySchema),
    kpis: z.array(mappingImpactNodeSummarySchema),
  })
  .strict()

export const operatorDocsSearchQuerySchema = z.object({
  q: z.string().trim().min(2, 'q must be at least 2 characters').max(120),
  limit: z.coerce.number().int().min(1).max(50).default(20),
})

export const operatorDocSearchHitSchema = z
  .object({
    slug: z.string().min(1),
    title: z.string().min(1),
    group: z.enum(['platform', 'identity', 'clinical', 'integrations', 'operations', 'reference']),
    snippet: z.string(),
  })
  .strict()

export const operatorDocsSearchResponseSchema = z
  .object({
    query: z.string().min(1),
    items: z.array(operatorDocSearchHitSchema),
  })
  .strict()

export const myAccountResponseSchema = z
  .object({
    email: z.string().min(1),
    displayName: z.string().min(1),
    userSlug: slugField,
    connectorKind: z.enum(ASSISTANT_CONNECTOR_KINDS),
    scopeLevel: z.enum(ASSISTANT_SCOPE_LEVELS),
    grantedAt: isoDatetime,
    isOperator: z.boolean(),
    assistantWritesEnabled: z.boolean(),
    operatorAgentEnabled: z.boolean(),
    actingOrgSlug: slugField,
    actingOrgSource: z.enum(['default', 'chosen', 'operator']),
    features: z.record(
      z.string(),
      z
        .object({
          granted: z.boolean(),
          visible: z.boolean(),
          reason: z.string().optional(),
        })
        .strict(),
    ),
  })
  .strict()
